import { GameRoom } from "./GameRoom.js";

export { GameRoom };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // WebSocket upgrade for /ws?room=CODE
    if (url.pathname === "/ws") {
      const roomCode = url.searchParams.get("room") || "default";
      const id = env.GAME_ROOM.idFromName(roomCode);
      const stub = env.GAME_ROOM.get(id);
      return stub.fetch(request);
    }

    // 5-letter room code -> serve index.html
    if (/^\/[A-Za-z]{5}$/.test(url.pathname)) {
      return env.ASSETS.fetch(new URL("/game.html", url.origin));
    }

    // Everything else (static assets, /)
    return env.ASSETS.fetch(request);
  },
};
