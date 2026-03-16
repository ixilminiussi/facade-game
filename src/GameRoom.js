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

function sameColor(a, b) {
  if (!a || !b) return false;
  if (a.type === "chameleon" || b.type === "chameleon") return true;
  return a.color === b.color;
}

function resolveCard(card, slot, board, opponentBoard) {
  if (!card) return null;
  if (card.type === "mirror") {
    const facing = opponentBoard[slot];
    if (!facing || facing.type === "mirror") return { ...card, _resolved: true, value: 0, type: "mirror", color: -1 };
    return { ...card, _resolvedFrom: facing, color: facing.color, value: facing.value, type: facing.type };
  }
  return card;
}

function scoreBoard(board, opponentBoard) {
  const resolved = [];
  for (let i = 0; i < 8; i++) {
    resolved[i] = resolveCard(board[i], i, board, opponentBoard);
  }

  const discarded = new Set();
  for (let i = 0; i < 8; i++) {
    if (!resolved[i]) continue;
    if (resolved[i].type === "showstopper") {
      if (i > 0 && resolved[i - 1] && resolved[i - 1].type !== "showstopper") discarded.add(i - 1);
      if (i < 7 && resolved[i + 1] && resolved[i + 1].type !== "showstopper") discarded.add(i + 1);
    }
  }

  const cardScores = [];
  for (let i = 0; i < 8; i++) {
    const card = resolved[i];
    if (!card) { cardScores.push(null); continue; }
    if (discarded.has(i)) {
      const killer = [i - 1, i + 1].find(s => s >= 0 && s < 8 && resolved[s] && resolved[s].type === "showstopper");
      cardScores.push({ slot: i, total: 0, card: board[i], discarded: true, discardedBy: killer ?? -1, contributions: [] });
      continue;
    }

    const contribs = [];
    const base = card.value;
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

export class GameRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.connections = new Map(); // playerId -> ws
    this.initRoom();
  }

  initRoom() {
    this.playerIds = [];
    const fullDeck = shuffle(makeFurnitureDeck());
    const removedFurniture = fullDeck.splice(0, 3);
    const fullModDeck = shuffle(makeModifierDeck());
    const removedModifier = fullModDeck.splice(0, 1);
    const modHands = [fullModDeck.splice(0, 3), fullModDeck.splice(0, 3)];

    this.deck = fullDeck;
    this.removedFurniture = removedFurniture;
    this.removedModifier = removedModifier;
    this.rows = [Array(8).fill(null), [], Array(8).fill(null)];
    this.middle = [];
    this.discard = [];
    this.modHands = modHands;
    this.phase = "waiting";
    this.round = 0;
    this.turnInRound = 0;
    this.startingPlayer = 0;
    this.modTurnDone = [false, false];
    this.events = [];
    this.scores = [0, 0];
    this.lastRoundScores = null;
    this.ready = [false, false];
  }

  currentPlayerIndex() {
    return (this.startingPlayer + this.turnInRound) % 2;
  }

  currentPlayerId() {
    return this.playerIds[this.currentPlayerIndex()];
  }

  startRound() {
    this.round++;
    this.turnInRound = 0;
    this.middle = [];
    for (let i = 0; i < 5 && this.deck.length > 0; i++) {
      this.middle.push(this.deck.pop());
    }
    this.phase = "picking";
    this.events.push({ type: "deal_middle", cards: [...this.middle] });
  }

  startModifierPhase() {
    this.phase = "modifiers";
    this.modTurnDone = [false, false];
  }

  currentModifierPlayer() {
    if (!this.modTurnDone[this.startingPlayer]) return this.startingPlayer;
    const other = 1 - this.startingPlayer;
    if (!this.modTurnDone[other]) return other;
    return -1;
  }

  scoreRound() {
    const board0 = this.rows[2];
    const board1 = this.rows[0];
    const scores0 = scoreBoard(board0, board1);
    const scores1 = scoreBoard(board1, board0);

    const total0 = scores0.reduce((s, c) => s + (c ? c.total : 0), 0);
    const total1 = scores1.reduce((s, c) => s + (c ? c.total : 0), 0);

    this.scores[0] += total0;
    this.scores[1] += total1;

    this.lastRoundScores = {
      round: this.round,
      players: [
        { cardScores: scores0, roundTotal: total0, cumulative: this.scores[0] },
        { cardScores: scores1, roundTotal: total1, cumulative: this.scores[1] },
      ],
    };

    this.events.push({ type: "scoring", scores: this.lastRoundScores });
  }

  advanceTurn() {
    this.turnInRound++;
    if (this.turnInRound >= 4) {
      if (this.middle.length > 0) {
        const discarded = this.middle[0];
        this.discard.push(discarded);
        this.events.push({ type: "discard_remaining", card: discarded });
      }
      this.middle = [];

      if (this.round >= 2) {
        this.startModifierPhase();
      } else {
        this.scoreRound();
        this.startingPlayer = 1 - this.startingPlayer;
        if (this.round >= 4) {
          this.phase = "done";
        } else {
          this.startRound();
        }
      }
    }
  }

  advanceModifierPhase() {
    if (this.currentModifierPlayer() === -1) {
      this.scoreRound();
      this.startingPlayer = 1 - this.startingPlayer;
      if (this.round >= 4) {
        this.phase = "done";
      } else {
        this.startRound();
      }
    }
  }

  broadcastState() {
    for (const [pid, info] of this.connections) {
      const { ws, playerIndex } = info;
      if (ws.readyState !== 1) continue;

      const msg = {
        type: "state",
        deck: this.deck.length,
        rows: this.rows,
        middle: this.middle,
        discard: this.discard,
        phase: this.phase,
        round: this.round,
        turnInRound: this.turnInRound,
        you: playerIndex,
        currentPlayer: this.phase === "picking" ? this.currentPlayerIndex()
                     : this.phase === "modifiers" ? this.currentModifierPlayer()
                     : -1,
        modHand: playerIndex >= 0 && playerIndex < 2 ? this.modHands[playerIndex] : [],
        opponentModCount: playerIndex >= 0 && playerIndex < 2
          ? this.modHands[1 - playerIndex].length : 0,
        scores: this.scores,
        ready: this.ready,
        events: this.events.map(e => {
          if (e.type === "deal_modifiers") {
            return {
              ...e,
              yourCards: this.modHands[playerIndex],
              opponentCount: this.modHands[1 - playerIndex].length,
            };
          }
          return e;
        }),
      };
      ws.send(JSON.stringify(msg));
    }
    this.events = [];
  }

  async fetch(request) {
    const upgradeHeader = request.headers.get("Upgrade");
    if (!upgradeHeader || upgradeHeader !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    if (this.playerIds.length >= 2) {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      server.send(JSON.stringify({ type: "error", message: "Room is full" }));
      server.close(1000, "Room is full");
      return new Response(null, { status: 101, webSocket: client });
    }

    const playerId = Math.random().toString(36).slice(2);
    const playerIndex = this.playerIds.length;
    this.playerIds.push(playerId);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.connections.set(playerId, { ws: server, playerIndex });

    this.setupWebSocketHandlers(server, playerId, playerIndex);

    if (this.playerIds.length === 2 && this.phase === "waiting") {
      this.events.push(
        { type: "shuffle_deck" },
        { type: "remove_cards", cards: this.removedFurniture },
        { type: "shuffle_modifiers" },
        { type: "remove_modifier", card: this.removedModifier[0] },
        { type: "deal_modifiers" },
      );
      this.startRound();
    }

    this.broadcastState();

    return new Response(null, { status: 101, webSocket: client });
  }

  setupWebSocketHandlers(ws, playerId, playerIndex) {
    ws.addEventListener("message", (event) => {
      this.handleMessage(event.data, playerId, playerIndex);
    });

    ws.addEventListener("close", () => {
      this.connections.delete(playerId);
      const idx = this.playerIds.indexOf(playerId);
      if (idx !== -1) this.playerIds.splice(idx, 1);
    });
  }

  handleMessage(raw, playerId, playerIndex) {
    const msg = JSON.parse(raw);

    if (msg.type === "place" && this.phase === "picking") {
      if (playerId !== this.currentPlayerId()) return;
      const { cardId, row, slot } = msg;
      if (row !== 0 && row !== 2) return;
      if (slot < 0 || slot >= 8) return;
      if (this.rows[row][slot] !== null) return;
      const midIdx = this.middle.findIndex((c) => c.id === cardId);
      if (midIdx === -1) return;
      const [card] = this.middle.splice(midIdx, 1);
      this.rows[row][slot] = card;
      this.events.push({ type: "card_placed", card, fromMiddleIdx: midIdx, row, slot, player: playerIndex });
      this.advanceTurn();
      this.broadcastState();
    }

    if (msg.type === "play_modifier" && this.phase === "modifiers") {
      if (playerIndex !== this.currentModifierPlayer()) return;
      const hand = this.modHands[playerIndex];
      const idx = hand.findIndex((c) => c.id === msg.modId);
      if (idx === -1) return;
      const modCard = hand[idx];
      const t = msg.targets || {};

      let effectEvent = null;
      switch (modCard.type) {
        case "switcharoo": {
          const { row, slotA, slotB } = t;
          if (row !== 0 && row !== 2) return;
          if (Math.abs(slotA - slotB) !== 1) return;
          if (slotA < 0 || slotA >= 8 || slotB < 0 || slotB >= 8) return;
          if (!this.rows[row][slotA] && !this.rows[row][slotB]) return;
          const tmp = this.rows[row][slotA];
          this.rows[row][slotA] = this.rows[row][slotB];
          this.rows[row][slotB] = tmp;
          effectEvent = { type: "modifier_effect", modType: "switcharoo", card: modCard, player: playerIndex,
            row, slotA, slotB, cardA: this.rows[row][slotA], cardB: this.rows[row][slotB] };
          break;
        }
        case "blanket": {
          const { row, slot } = t;
          if (row !== 0 && row !== 2) return;
          if (slot < 0 || slot >= 8 || !this.rows[row][slot]) return;
          const original = this.rows[row][slot];
          this.rows[row][slot] = { id: original.id, type: "furniture", value: 1, color: -1, sprite: modCard.sprite, covered: true };
          effectEvent = { type: "modifier_effect", modType: "blanket", card: modCard, player: playerIndex,
            row, slot, target: original };
          break;
        }
        case "renovations": {
          const { row } = t;
          if (row !== 0 && row !== 2) return;
          let first = -1, last = -1;
          for (let i = 0; i < 8; i++) if (this.rows[row][i]) { first = i; break; }
          for (let i = 7; i >= 0; i--) if (this.rows[row][i]) { last = i; break; }
          if (first === -1 || first === last) return;
          const tmp = this.rows[row][first];
          this.rows[row][first] = this.rows[row][last];
          this.rows[row][last] = tmp;
          effectEvent = { type: "modifier_effect", modType: "renovations", card: modCard, player: playerIndex,
            row, slotA: first, slotB: last, cardA: this.rows[row][first], cardB: this.rows[row][last] };
          break;
        }
        case "trade": {
          const { slot } = t;
          if (slot < 0 || slot >= 8) return;
          if (!this.rows[0][slot] && !this.rows[2][slot]) return;
          const tmp = this.rows[0][slot];
          this.rows[0][slot] = this.rows[2][slot];
          this.rows[2][slot] = tmp;
          effectEvent = { type: "modifier_effect", modType: "trade", card: modCard, player: playerIndex,
            slot, cardA: this.rows[0][slot], cardB: this.rows[2][slot] };
          break;
        }
        case "yard_sale": {
          const ring = [];
          for (let i = 0; i < 8; i++) ring.push({ row: 0, slot: i });
          for (let i = 7; i >= 0; i--) ring.push({ row: 2, slot: i });
          const cards = ring.map(p => this.rows[p.row][p.slot]);
          const last = cards[cards.length - 1];
          for (let i = cards.length - 1; i > 0; i--) cards[i] = cards[i - 1];
          cards[0] = last;
          for (let i = 0; i < ring.length; i++) {
            this.rows[ring[i].row][ring[i].slot] = cards[i];
          }
          effectEvent = { type: "modifier_effect", modType: "yard_sale", card: modCard, player: playerIndex, ring };
          break;
        }
        default: return;
      }

      hand.splice(idx, 1);
      this.events.push({ type: "modifier_reveal", card: modCard, player: playerIndex });
      if (effectEvent) this.events.push(effectEvent);
      this.modTurnDone[playerIndex] = true;
      this.advanceModifierPhase();
      this.broadcastState();
    }

    if (msg.type === "ready" && this.phase === "done") {
      this.ready[playerIndex] = true;
      if (this.ready[0] && this.ready[1]) {
        const fullDeck = shuffle(makeFurnitureDeck());
        const removedFurniture = fullDeck.splice(0, 3);
        const fullModDeck = shuffle(makeModifierDeck());
        const removedModifier = fullModDeck.splice(0, 1);
        this.deck = fullDeck;
        this.removedFurniture = removedFurniture;
        this.removedModifier = removedModifier;
        this.modHands = [fullModDeck.splice(0, 3), fullModDeck.splice(0, 3)];
        this.rows = [Array(8).fill(null), [], Array(8).fill(null)];
        this.middle = [];
        this.discard = [];
        this.phase = "waiting";
        this.round = 0;
        this.turnInRound = 0;
        this.startingPlayer = 0;
        this.modTurnDone = [false, false];
        this.events = [];
        this.scores = [0, 0];
        this.lastRoundScores = null;
        this.ready = [false, false];
        this.events.push(
          { type: "shuffle_deck" },
          { type: "remove_cards", cards: this.removedFurniture },
          { type: "shuffle_modifiers" },
          { type: "remove_modifier", card: this.removedModifier[0] },
          { type: "deal_modifiers" },
        );
        this.startRound();
      }
      this.broadcastState();
      return;
    }

    if (msg.type === "skip_modifier" && this.phase === "modifiers") {
      if (playerIndex !== this.currentModifierPlayer()) return;
      this.events.push({ type: "modifier_skipped", player: playerIndex });
      this.modTurnDone[playerIndex] = true;
      this.advanceModifierPhase();
      this.broadcastState();
    }
  }

}
