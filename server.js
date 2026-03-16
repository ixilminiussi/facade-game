const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = 3000;
const rooms = new Map();

// --- Card definitions ---
const FURN_SPRITE = {
  furniture2: { 1: 0, 2: 1, 0: 2 },
  furniture1: { 1: 3, 2: 4, 0: 5 },
  ensemble:   { 1: 6, 0: 7, 2: 8 },
  cascade:    { 1: 9, 0: 10, 2: 11 },
  showstopper:{ 2: 12, 0: 13, 1: 14 },
  grand:      { 0: 15, 2: 16, 1: 17 },
  masterpiece:{ 2: 18, 1: 19, 0: 20 },
};

function makeFurnitureDeck() {
  let id = 0;
  const cards = [];
  for (let color = 0; color < 3; color++) {
    cards.push({ id: id++, color, type: "furniture", value: 2, sprite: FURN_SPRITE.furniture2[color] });
    cards.push({ id: id++, color, type: "furniture", value: 1, sprite: FURN_SPRITE.furniture1[color] });
    cards.push({ id: id++, color, type: "cascade", value: 1, sprite: FURN_SPRITE.cascade[color] });
    cards.push({ id: id++, color, type: "ensemble", value: 1, sprite: FURN_SPRITE.ensemble[color] });
    cards.push({ id: id++, color, type: "grand", value: 1, sprite: FURN_SPRITE.grand[color] });
    cards.push({ id: id++, color, type: "showstopper", value: 3, sprite: FURN_SPRITE.showstopper[color] });
    cards.push({ id: id++, color, type: "masterpiece", value: -1, sprite: FURN_SPRITE.masterpiece[color] });
  }
  cards.push({ id: id++, color: -1, type: "mirror", value: 0, sprite: 21 });
  cards.push({ id: id++, color: -1, type: "chameleon", value: 0, sprite: 22 });
  return cards;
}

function makeModifierDeck() {
  return [
    { id: 100, type: "switcharoo", sprite: "mod_00" },
    { id: 101, type: "switcharoo", sprite: "mod_06" },
    { id: 102, type: "blanket", sprite: "mod_01" },
    { id: 103, type: "blanket", sprite: "mod_07" },
    { id: 104, type: "renovations", sprite: "mod_02" },
    { id: 105, type: "yard_sale", sprite: "mod_03" },
    { id: 106, type: "trade", sprite: "mod_05" },
  ];
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createRoom() {
  const fullDeck = shuffle(makeFurnitureDeck());
  const removedFurniture = fullDeck.splice(0, 3);

  const fullModDeck = shuffle(makeModifierDeck());
  const removedModifier = fullModDeck.splice(0, 1);
  const modHands = [fullModDeck.splice(0, 3), fullModDeck.splice(0, 3)];

  return {
    playerIds: [],
    players: new Map(),
    deck: fullDeck,
    removedFurniture,
    removedModifier,
    rows: [Array(8).fill(null), [], Array(8).fill(null)],
    middle: [],
    discard: [],
    modHands,
    phase: "waiting",
    round: 0,
    turnInRound: 0,
    startingPlayer: 0,
    modTurnDone: [false, false],
    events: [],
    scores: [0, 0],         // cumulative scores [p1, p2]
    lastRoundScores: null,   // detailed breakdown from last scoring
    ready: [false, false],   // rematch ready state
  };
}

function currentPlayerIndex(room) {
  return (room.startingPlayer + room.turnInRound) % 2;
}

function currentPlayerId(room) {
  return room.playerIds[currentPlayerIndex(room)];
}

function startRound(room) {
  room.round++;
  room.turnInRound = 0;
  room.middle = [];
  for (let i = 0; i < 5 && room.deck.length > 0; i++) {
    room.middle.push(room.deck.pop());
  }
  room.phase = "picking";
  room.events.push({ type: "deal_middle", cards: [...room.middle] });
}

function startModifierPhase(room) {
  room.phase = "modifiers";
  room.modTurnDone = [false, false];
}

function currentModifierPlayer(room) {
  if (!room.modTurnDone[room.startingPlayer]) return room.startingPlayer;
  const other = 1 - room.startingPlayer;
  if (!room.modTurnDone[other]) return other;
  return -1;
}

// ============================================================
// SCORING ENGINE
// ============================================================
function sameColor(a, b) {
  // Chameleon matches all colors
  if (!a || !b) return false;
  if (a.type === "chameleon" || b.type === "chameleon") return true;
  return a.color === b.color;
}

function resolveCard(card, slot, board, opponentBoard) {
  if (!card) return null;
  // Blanketed cards are nullified
  // Covered cards are already replaced with furniture — no special resolve needed
  if (card.type === "mirror") {
    const facing = opponentBoard[slot];
    if (!facing || facing.type === "mirror") return { ...card, _resolved: true, value: 0, type: "mirror", color: -1 };
    // Copy the facing card's properties but keep mirror's id/sprite
    return { ...card, _resolvedFrom: facing, color: facing.color, value: facing.value, type: facing.type };
  }
  return card;
}

function scoreBoard(board, opponentBoard) {
  // First resolve mirrors
  const resolved = [];
  for (let i = 0; i < 8; i++) {
    resolved[i] = resolveCard(board[i], i, board, opponentBoard);
  }

  // Find showstopper-discarded slots
  const discarded = new Set();
  for (let i = 0; i < 8; i++) {
    if (!resolved[i]) continue;
    if (resolved[i].type === "showstopper") {
      // Discard neighbors, but not other showstoppers
      if (i > 0 && resolved[i - 1] && resolved[i - 1].type !== "showstopper") discarded.add(i - 1);
      if (i < 7 && resolved[i + 1] && resolved[i + 1].type !== "showstopper") discarded.add(i + 1);
    }
  }

  const cardScores = [];
  for (let i = 0; i < 8; i++) {
    const card = resolved[i];
    if (!card) { cardScores.push(null); continue; }
    if (discarded.has(i)) {
      // Find which showstopper discarded this card
      const killer = [i - 1, i + 1].find(s => s >= 0 && s < 8 && resolved[s] && resolved[s].type === "showstopper");
      cardScores.push({ slot: i, total: 0, card: board[i], discarded: true, discardedBy: killer ?? -1, contributions: [] });
      continue;
    }

    const contribs = []; // { sourceSlot, value, label }
    const base = card.value;

    // Base value contribution (source is self)
    contribs.push({ sourceSlot: i, value: base, label: "base" });

    switch (card.type) {
      case "furniture":
        break;

      case "cascade": {
        let chainVal = 0;
        for (let j = i - 1; j >= 0; j--) {
          if (discarded.has(j) || !resolved[j]) break;
          if (sameColor(card, resolved[j])) {
            chainVal++;
            contribs.push({ sourceSlot: j, value: chainVal, label: "chain" });
          } else break;
        }
        break;
      }

      case "ensemble": {
        for (const n of [i - 1, i + 1]) {
          if (n < 0 || n >= 8 || discarded.has(n) || !resolved[n]) continue;
          const v = sameColor(card, resolved[n]) ? 2 : -1;
          contribs.push({ sourceSlot: n, value: v, label: "neighbor" });
        }
        break;
      }

      case "grand": {
        for (const n of [i - 2, i + 2]) {
          if (n < 0 || n >= 8 || discarded.has(n) || !resolved[n]) continue;
          const v = sameColor(card, resolved[n]) ? 2 : -1;
          contribs.push({ sourceSlot: n, value: v, label: "second-neighbor" });
        }
        break;
      }

      case "showstopper":
        // Base value only; discarding is handled above
        break;

      case "masterpiece": {
        for (let j = 0; j < 8; j++) {
          if (j === i || discarded.has(j) || !resolved[j]) continue;
          if (sameColor(card, resolved[j])) {
            contribs.push({ sourceSlot: j, value: 1, label: "same-color" });
          }
        }
        break;
      }

      case "chameleon":
        break;

      case "mirror":
        break;
    }

    const total = contribs.reduce((s, c) => s + c.value, 0);
    cardScores.push({ slot: i, total, card: board[i], discarded: false, contributions: contribs });
  }

  return cardScores;
}

function scoreRound(room) {
  // Row 0 = player index 1's board (top), Row 2 = player index 0's board (bottom)
  // Player 0's board is row 2, player 1's board is row 0
  const board0 = room.rows[2]; // player 0
  const board1 = room.rows[0]; // player 1
  const scores0 = scoreBoard(board0, board1);
  const scores1 = scoreBoard(board1, board0);

  const total0 = scores0.reduce((s, c) => s + (c ? c.total : 0), 0);
  const total1 = scores1.reduce((s, c) => s + (c ? c.total : 0), 0);

  room.scores[0] += total0;
  room.scores[1] += total1;

  room.lastRoundScores = {
    round: room.round,
    players: [
      { cardScores: scores0, roundTotal: total0, cumulative: room.scores[0] },
      { cardScores: scores1, roundTotal: total1, cumulative: room.scores[1] },
    ],
  };

  room.events.push({
    type: "scoring",
    scores: room.lastRoundScores,
  });
}

function advanceTurn(room) {
  room.turnInRound++;
  if (room.turnInRound >= 4) {
    // Discard the remaining 5th card to the visible discard pile
    if (room.middle.length > 0) {
      const discarded = room.middle[0];
      room.discard.push(discarded);
      room.events.push({ type: "discard_remaining", card: discarded });
    }
    room.middle = [];

    // Rounds 2-4: modifier phase first, then scoring
    // Round 1: no modifiers, score immediately
    if (room.round >= 2) {
      startModifierPhase(room);
    } else {
      scoreRound(room);
      room.startingPlayer = 1 - room.startingPlayer;
      if (room.round >= 4) {
        room.phase = "done";
      } else {
        startRound(room);
      }
    }
  }
}

function advanceModifierPhase(room) {
  if (currentModifierPlayer(room) === -1) {
    // Both modifiers played — now score
    scoreRound(room);
    room.startingPlayer = 1 - room.startingPlayer;
    if (room.round >= 4) {
      room.phase = "done";
    } else {
      startRound(room);
    }
  }
}

function broadcastState(room) {
  for (const [pid, p] of room.players) {
    if (p.ws.readyState !== 1) continue;
    const playerIndex = room.playerIds.indexOf(pid);
    const msg = {
      type: "state",
      deck: room.deck.length,
      rows: room.rows,
      middle: room.middle,
      discard: room.discard,
      phase: room.phase,
      round: room.round,
      turnInRound: room.turnInRound,
      you: playerIndex,
      currentPlayer: room.phase === "picking" ? currentPlayerIndex(room)
                   : room.phase === "modifiers" ? currentModifierPlayer(room)
                   : -1,
      modHand: playerIndex >= 0 && playerIndex < 2 ? room.modHands[playerIndex] : [],
      opponentModCount: playerIndex >= 0 && playerIndex < 2
        ? room.modHands[1 - playerIndex].length : 0,
      scores: room.scores,
      ready: room.ready,
      events: room.events.map(e => {
        // Personalize deal_modifiers event per player
        if (e.type === "deal_modifiers") {
          return {
            ...e,
            yourCards: room.modHands[playerIndex],
            opponentCount: room.modHands[1 - playerIndex].length,
          };
        }
        return e;
      }),
    };
    p.ws.send(JSON.stringify(msg));
  }
  room.events = [];
}

// --- Static file server ---
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
};
const publicDir = path.join(__dirname, "public");

const ROOM_RE = /^\/([A-Za-z]{5})$/;

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsed.pathname;

  // Room code in URL → serve the game page
  if (ROOM_RE.test(pathname)) {
    return fs.readFile(path.join(publicDir, "index.html"), (err, data) => {
      if (err) { res.writeHead(500); res.end("Error"); return; }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(data);
    });
  }

  // Root → lobby
  let filePath = pathname === "/" ? "/lobby.html" : pathname;
  const full = path.join(publicDir, filePath);
  const ext = path.extname(full);
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); res.end("Not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const roomCode = url.searchParams.get("room") || "default";

  if (!rooms.has(roomCode)) rooms.set(roomCode, createRoom());
  const room = rooms.get(roomCode);

  if (room.playerIds.length >= 2) {
    ws.send(JSON.stringify({ type: "error", message: "Room is full" }));
    ws.close();
    return;
  }

  const playerId = Math.random().toString(36).slice(2);
  room.playerIds.push(playerId);
  room.players.set(playerId, { ws });

  if (room.playerIds.length === 2 && room.phase === "waiting") {
    // Emit setup events
    room.events.push(
      { type: "shuffle_deck" },
      { type: "remove_cards", cards: room.removedFurniture },
      { type: "shuffle_modifiers" },
      { type: "remove_modifier", card: room.removedModifier[0] },
      { type: "deal_modifiers" }, // personalized in broadcastState
    );
    startRound(room); // pushes deal_middle event
  }

  broadcastState(room);

  ws.on("message", (raw) => {
    const msg = JSON.parse(raw);
    const playerIndex = room.playerIds.indexOf(playerId);

    if (msg.type === "place" && room.phase === "picking") {
      if (playerId !== currentPlayerId(room)) return;
      const { cardId, row, slot } = msg;
      if (row !== 0 && row !== 2) return;
      if (slot < 0 || slot >= 8) return;
      if (room.rows[row][slot] !== null) return;
      const midIdx = room.middle.findIndex((c) => c.id === cardId);
      if (midIdx === -1) return;
      const [card] = room.middle.splice(midIdx, 1);
      room.rows[row][slot] = card;
      room.events.push({ type: "card_placed", card, fromMiddleIdx: midIdx, row, slot, player: playerIndex });
      advanceTurn(room);
      broadcastState(room);
    }

    if (msg.type === "play_modifier" && room.phase === "modifiers") {
      if (playerIndex !== currentModifierPlayer(room)) return;
      const hand = room.modHands[playerIndex];
      const idx = hand.findIndex((c) => c.id === msg.modId);
      if (idx === -1) return;
      const modCard = hand[idx];
      const t = msg.targets || {};

      // Validate and apply modifier effect
      let effectEvent = null;
      switch (modCard.type) {
        case "switcharoo": {
          // targets: { row, slotA, slotB } — must be neighbors
          const { row, slotA, slotB } = t;
          if (row !== 0 && row !== 2) return;
          if (Math.abs(slotA - slotB) !== 1) return;
          if (slotA < 0 || slotA >= 8 || slotB < 0 || slotB >= 8) return;
          if (!room.rows[row][slotA] && !room.rows[row][slotB]) return;
          const tmp = room.rows[row][slotA];
          room.rows[row][slotA] = room.rows[row][slotB];
          room.rows[row][slotB] = tmp;
          effectEvent = { type: "modifier_effect", modType: "switcharoo", card: modCard, player: playerIndex,
            row, slotA, slotB, cardA: room.rows[row][slotA], cardB: room.rows[row][slotB] };
          break;
        }
        case "blanket": {
          // targets: { row, slot }
          const { row, slot } = t;
          if (row !== 0 && row !== 2) return;
          if (slot < 0 || slot >= 8 || !room.rows[row][slot]) return;
          // Mark card as blanketed (nullify it — store original for display)
          const original = room.rows[row][slot];
          // Replace the card entirely with a cover furniture card
          room.rows[row][slot] = { id: original.id, type: "furniture", value: 1, color: -1, sprite: modCard.sprite, covered: true };
          effectEvent = { type: "modifier_effect", modType: "blanket", card: modCard, player: playerIndex,
            row, slot, target: original };
          break;
        }
        case "renovations": {
          // targets: { row } — swaps two outermost occupied cards
          const { row } = t;
          if (row !== 0 && row !== 2) return;
          let first = -1, last = -1;
          for (let i = 0; i < 8; i++) if (room.rows[row][i]) { first = i; break; }
          for (let i = 7; i >= 0; i--) if (room.rows[row][i]) { last = i; break; }
          if (first === -1 || first === last) return;
          const tmp = room.rows[row][first];
          room.rows[row][first] = room.rows[row][last];
          room.rows[row][last] = tmp;
          effectEvent = { type: "modifier_effect", modType: "renovations", card: modCard, player: playerIndex,
            row, slotA: first, slotB: last, cardA: room.rows[row][first], cardB: room.rows[row][last] };
          break;
        }
        case "trade": {
          // targets: { slot } — swap cards in same slot between both boards
          const { slot } = t;
          if (slot < 0 || slot >= 8) return;
          if (!room.rows[0][slot] && !room.rows[2][slot]) return;
          const tmp = room.rows[0][slot];
          room.rows[0][slot] = room.rows[2][slot];
          room.rows[2][slot] = tmp;
          effectEvent = { type: "modifier_effect", modType: "trade", card: modCard, player: playerIndex,
            slot, cardA: room.rows[0][slot], cardB: room.rows[2][slot] };
          break;
        }
        case "yard_sale": {
          // No targets — rotate all cards clockwise: row0 left→right, row2 right→left
          // Clockwise across both boards:
          // Top row shifts right, rightmost drops to bottom row same slot,
          // Bottom row shifts left, leftmost goes to top row same slot
          // Actually simpler: collect all cards in order, rotate by 1
          const ring = [];
          // Top row left to right
          for (let i = 0; i < 8; i++) ring.push({ row: 0, slot: i });
          // Bottom row right to left
          for (let i = 7; i >= 0; i--) ring.push({ row: 2, slot: i });

          const cards = ring.map(p => room.rows[p.row][p.slot]);
          // Rotate: each card moves to next position
          const last = cards[cards.length - 1];
          for (let i = cards.length - 1; i > 0; i--) cards[i] = cards[i - 1];
          cards[0] = last;
          // Apply
          for (let i = 0; i < ring.length; i++) {
            room.rows[ring[i].row][ring[i].slot] = cards[i];
          }
          effectEvent = { type: "modifier_effect", modType: "yard_sale", card: modCard, player: playerIndex, ring };
          break;
        }
        default: return;
      }

      // Remove card from hand
      hand.splice(idx, 1);
      // Push reveal event first, then effect
      room.events.push({ type: "modifier_reveal", card: modCard, player: playerIndex });
      if (effectEvent) room.events.push(effectEvent);
      room.modTurnDone[playerIndex] = true;
      advanceModifierPhase(room);
      broadcastState(room);
    }

    if (msg.type === "ready" && room.phase === "done") {
      room.ready[playerIndex] = true;
      if (room.ready[0] && room.ready[1]) {
        const fullDeck = shuffle(makeFurnitureDeck());
        const removedFurniture = fullDeck.splice(0, 3);
        const fullModDeck = shuffle(makeModifierDeck());
        const removedModifier = fullModDeck.splice(0, 1);
        room.deck = fullDeck;
        room.removedFurniture = removedFurniture;
        room.removedModifier = removedModifier;
        room.modHands = [fullModDeck.splice(0, 3), fullModDeck.splice(0, 3)];
        room.rows = [Array(8).fill(null), [], Array(8).fill(null)];
        room.middle = [];
        room.discard = [];
        room.phase = "waiting";
        room.round = 0;
        room.turnInRound = 0;
        room.startingPlayer = 0;
        room.modTurnDone = [false, false];
        room.events = [];
        room.scores = [0, 0];
        room.lastRoundScores = null;
        room.ready = [false, false];
        room.events.push(
          { type: "shuffle_deck" },
          { type: "remove_cards", cards: room.removedFurniture },
          { type: "shuffle_modifiers" },
          { type: "remove_modifier", card: room.removedModifier[0] },
          { type: "deal_modifiers" },
        );
        startRound(room);
      }
      broadcastState(room);
      return;
    }

    if (msg.type === "skip_modifier" && room.phase === "modifiers") {
      if (playerIndex !== currentModifierPlayer(room)) return;
      room.events.push({ type: "modifier_skipped", player: playerIndex });
      room.modTurnDone[playerIndex] = true;
      advanceModifierPhase(room);
      broadcastState(room);
    }
  });

  ws.on("close", () => {
    room.players.delete(playerId);
    const idx = room.playerIds.indexOf(playerId);
    if (idx !== -1) room.playerIds.splice(idx, 1);
    if (room.players.size === 0) rooms.delete(roomCode);
  });
});

server.listen(PORT, () => {
  console.log(`Façade → http://localhost:${PORT}`);
});
