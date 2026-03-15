const rooms = new Map<string, GameRoom>();

interface Card {
  id: number;
  color: number; // 0=red, 1=blue, 2=gold
  type: string;
  value: number;
}

interface GameRoom {
  players: Map<string, { ws: any; name: string }>;
  deck: Card[];
  rows: (Card | null)[][]; // 3 rows of 8 slots
  middle: Card[]; // cards in the drafting pool
}

function makeDeck(): Card[] {
  let id = 0;
  const cards: Card[] = [];
  for (let color = 0; color < 3; color++) {
    // 2x Furniture(1pt), 1x Furniture(2pt)
    cards.push({ id: id++, color, type: "furniture", value: 1 });
    cards.push({ id: id++, color, type: "furniture", value: 1 });
    cards.push({ id: id++, color, type: "furniture", value: 2 });
    // 1 of each special per color
    cards.push({ id: id++, color, type: "cascade", value: 1 });
    cards.push({ id: id++, color, type: "ensemble", value: 1 });
    cards.push({ id: id++, color, type: "grand", value: 1 });
    cards.push({ id: id++, color, type: "masterpiece", value: -1 });
  }
  // unique cards
  cards.push({ id: id++, color: -1, type: "mirror", value: 0 });
  cards.push({ id: id++, color: -1, type: "chameleon", value: 0 });
  return cards;
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createRoom(): GameRoom {
  const deck = shuffle(makeDeck());
  // Remove 3 random cards (face down)
  deck.splice(0, 3);
  return {
    players: new Map(),
    deck,
    rows: [
      Array(8).fill(null), // player 2's board (top)
      [],                  // middle (drafting area)
      Array(8).fill(null), // player 1's board (bottom)
    ],
    middle: [],
  };
}

function broadcastState(room: GameRoom) {
  const state = {
    type: "state",
    deck: room.deck.length,
    rows: room.rows,
    middle: room.middle,
  };
  const msg = JSON.stringify(state);
  for (const [, p] of room.players) {
    p.ws.send(msg);
  }
}

const server = Bun.serve({
  port: 3000,
  fetch(req, server) {
    const url = new URL(req.url);

    // Serve static files
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(Bun.file("./public/index.html"));
    }
    if (url.pathname === "/game.js") {
      return new Response(Bun.file("./public/game.js"));
    }
    if (url.pathname === "/style.css") {
      return new Response(Bun.file("./public/style.css"), {
        headers: { "Content-Type": "text/css" },
      });
    }

    // WebSocket upgrade
    if (url.pathname === "/ws") {
      const roomCode = url.searchParams.get("room") || "default";
      if (server.upgrade(req, { data: { roomCode } })) {
        return undefined;
      }
      return new Response("WebSocket upgrade failed", { status: 500 });
    }

    return new Response("Not found", { status: 404 });
  },
  websocket: {
    open(ws: any) {
      const roomCode = ws.data.roomCode;
      if (!rooms.has(roomCode)) {
        rooms.set(roomCode, createRoom());
      }
      const room = rooms.get(roomCode)!;
      const playerId = crypto.randomUUID();
      ws.data.playerId = playerId;
      room.players.set(playerId, { ws, name: `Player ${room.players.size + 1}` });
      broadcastState(room);
    },
    message(ws: any, message: string) {
      const room = rooms.get(ws.data.roomCode);
      if (!room) return;
      const msg = JSON.parse(message as string);

      if (msg.type === "draw") {
        // Draw a card from the deck into the middle
        if (room.deck.length > 0) {
          const card = room.deck.pop()!;
          room.middle.push(card);
          broadcastState(room);
        }
      }

      if (msg.type === "place") {
        // Place a card from middle onto a row slot
        const { cardId, row, slot } = msg;
        if (row !== 0 && row !== 2) return; // can only place on player boards
        if (slot < 0 || slot >= 8) return;
        if (room.rows[row][slot] !== null) return; // slot taken

        const idx = room.middle.findIndex((c) => c.id === cardId);
        if (idx === -1) return;

        const [card] = room.middle.splice(idx, 1);
        room.rows[row][slot] = card;
        broadcastState(room);
      }
    },
    close(ws: any) {
      const room = rooms.get(ws.data.roomCode);
      if (!room) return;
      room.players.delete(ws.data.playerId);
      if (room.players.size === 0) {
        rooms.delete(ws.data.roomCode);
      }
    },
  },
});

console.log(`Façade server running on http://localhost:${server.port}`);
