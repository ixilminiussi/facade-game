const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");

// ============================================================
// CONSTANTS
// ============================================================
const CARD_W = 120, CARD_H = 170, CARD_R = 9, SLOT_PAD = 14, ROW_SLOTS = 8;
const MOD_W = 110, MOD_H = 155;
const FONT = "'Chakra Petch', sans-serif";
const FONT_TITLE = "'Russo One', sans-serif";

// ============================================================
// MOBILE / SCALING
// ============================================================
let isMobile = window.innerWidth < 900 || ('ontouchstart' in window);
let scale = 1;
let cW = CARD_W, cH = CARD_H, cR = CARD_R, sPad = SLOT_PAD, mW = MOD_W, mH = MOD_H;

function recalcScale() {
  isMobile = window.innerWidth < 900 || ('ontouchstart' in window);
  scale = Math.min(1, (canvas.width - 40) / (8 * (CARD_W + SLOT_PAD) - SLOT_PAD));
  cW = CARD_W * scale;
  cH = CARD_H * scale;
  cR = CARD_R * scale;
  sPad = SLOT_PAD * scale;
  mW = MOD_W * scale;
  mH = MOD_H * scale;
}

// Touch state
let touchStartX = 0, touchStartY = 0;
let touchMoved = false;
let inspectedCard = null; // card info shown front-and-center on tap (mobile)

// ============================================================
// JUICE — screen shake, particles, glow
// ============================================================
let screenShakeAmount = 0;
let screenShakeDecay = 0.9;
let particles = []; // { x, y, vx, vy, life, maxLife, size, color }

function addScreenShake(amount) {
  screenShakeAmount = Math.max(screenShakeAmount, amount);
}

function spawnParticleBurst(x, y, count, color, speed) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const spd = (Math.random() * 0.5 + 0.5) * (speed || 3);
    particles.push({
      x, y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd - 1,
      life: 1,
      maxLife: 0.4 + Math.random() * 0.4,
      size: 2 + Math.random() * 4,
      color: color || "#fff",
    });
  }
}

function spawnScoreChips(x, y, value) {
  const color = value >= 0 ? "#2ecc71" : "#e74c3c";
  const count = Math.min(Math.abs(value) * 4 + 5, 30);
  spawnParticleBurst(x, y, count, color, 4);
  if (Math.abs(value) >= 3) addScreenShake(4 + Math.abs(value));
}

function updateParticles(dt) {
  const dtSec = dt / 1000;
  const alive = [];
  for (const p of particles) {
    p.life -= dtSec / p.maxLife;
    if (p.life <= 0) continue;
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.15; // gravity
    alive.push(p);
  }
  particles = alive;

  screenShakeAmount *= screenShakeDecay;
  if (screenShakeAmount < 0.3) screenShakeAmount = 0;
}

function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ============================================================
// CARD DESCRIPTIONS
// ============================================================
const CARD_DESC = {
  furniture:    { name: "Furniture", desc: "Worth its face value in points." },
  cascade:      { name: "Cascade-Couture", desc: "For every card in sequence of the same color to its left, add one more point than before.\nEx: 2 same-color left = +1+2, 3 = +1+2+3." },
  ensemble:     { name: "Elegant-Ensemble", desc: "Add 2 points per neighbor of the same color.\nRemove 1 point per neighbor of a different color." },
  grand:        { name: "Grand-Design", desc: "Add 2 points per second-neighbor of the same color.\nRemove 1 per second-neighbor of different color." },
  showstopper:  { name: "Showstopper", desc: "Discard its neighbors when counting points.\nShowstoppers do not affect one another." },
  masterpiece:  { name: "Masterpiece", desc: "Add one point per card of the same color you own." },
  mirror:       { name: "Mirror", desc: "Copies the color, points, and ability of the card facing it on the opponent's board." },
  chameleon:    { name: "Chameleon", desc: "Counts as all three colors at once." },
};
const MOD_DESC = {
  switcharoo:   { name: "Switcharoo", desc: "Swap two neighboring cards on any board." },
  blanket:      { name: "Blanket", desc: "Place on top of a card to cancel it. Moves with the card." },
  renovations:  { name: "Renovations", desc: "Swap the two cards closest to the ends on any board." },
  yard_sale:    { name: "Yard Sale", desc: "Move every card one position clockwise across both boards." },
  trade:        { name: "Trade", desc: "Swap two facing cards between both boards." },
};

// ============================================================
// CLIENT-SIDE SCORING PREVIEW
// ============================================================
function sameColorClient(a, b) {
  if (!a || !b) return false;
  if (a.type === "chameleon" || b.type === "chameleon") return true;
  return a.color === b.color;
}

function resolveCardClient(card, slot, board, opponentBoard) {
  if (!card) return null;
  // Covered cards are already furniture — no special resolve needed
  if (card.type === "mirror") {
    const facing = opponentBoard[slot];
    if (!facing || facing.type === "mirror") return { ...card, value: 0, type: "mirror", color: -1 };
    return { ...card, color: facing.color, value: facing.value, type: facing.type };
  }
  return card;
}

// Returns { slotOverlays: Map<slot, {color, value}>, discardedSlots: Set<slot> } for a given board row
function previewScoring(board, opponentBoard, hoveredSlot) {
  const resolved = [];
  for (let i = 0; i < 8; i++) resolved[i] = resolveCardClient(board[i], i, board, opponentBoard);

  // Find showstopper-discarded slots
  const discarded = new Set();
  for (let i = 0; i < 8; i++) {
    if (!resolved[i] || resolved[i].type !== "showstopper") continue;
    if (i > 0 && resolved[i - 1] && resolved[i - 1].type !== "showstopper") discarded.add(i - 1);
    if (i < 7 && resolved[i + 1] && resolved[i + 1].type !== "showstopper") discarded.add(i + 1);
  }

  const card = resolved[hoveredSlot];
  if (!card || discarded.has(hoveredSlot)) return { slotOverlays: new Map(), discardedSlots: discarded };

  const overlays = new Map(); // slot → { color: "green"|"red", value: number }

  // Base value on self
  overlays.set(hoveredSlot, { color: card.value >= 0 ? "green" : "red", value: card.value, label: "base" });

  switch (card.type) {
    case "cascade": {
      let chainVal = 0;
      for (let j = hoveredSlot - 1; j >= 0; j--) {
        if (discarded.has(j) || !resolved[j]) break;
        if (sameColorClient(card, resolved[j])) {
          chainVal++;
          overlays.set(j, { color: "green", value: chainVal });
        } else break;
      }
      break;
    }
    case "ensemble": {
      for (const n of [hoveredSlot - 1, hoveredSlot + 1]) {
        if (n < 0 || n >= 8 || discarded.has(n) || !resolved[n]) continue;
        const match = sameColorClient(card, resolved[n]);
        overlays.set(n, { color: match ? "green" : "red", value: match ? 2 : -1 });
      }
      break;
    }
    case "grand": {
      for (const n of [hoveredSlot - 2, hoveredSlot + 2]) {
        if (n < 0 || n >= 8 || discarded.has(n) || !resolved[n]) continue;
        const match = sameColorClient(card, resolved[n]);
        overlays.set(n, { color: match ? "green" : "red", value: match ? 2 : -1 });
      }
      break;
    }
    case "showstopper": {
      for (const n of [hoveredSlot - 1, hoveredSlot + 1]) {
        if (n < 0 || n >= 8 || !resolved[n] || resolved[n].type === "showstopper") continue;
        overlays.set(n, { color: "red", value: 0, label: "discarded" });
      }
      break;
    }
    case "masterpiece": {
      for (let j = 0; j < 8; j++) {
        if (j === hoveredSlot || discarded.has(j) || !resolved[j]) continue;
        if (sameColorClient(card, resolved[j])) {
          overlays.set(j, { color: "green", value: 1 });
        }
      }
      break;
    }
  }

  return { slotOverlays: overlays, discardedSlots: discarded };
}

// ============================================================
// IMAGE LOADING
// ============================================================
const cardImages = {}, modImages = {};
const cardBackImg = new Image(); cardBackImg.src = "/assets/ty-back.png";
const modBackImg = new Image(); modBackImg.src = "/assets/but-back.png";
let imagesLoaded = 0;
const TOTAL_IMAGES = 32;
function onImageLoad() { imagesLoaded++; if (imagesLoaded >= TOTAL_IMAGES) render(); }
cardBackImg.onload = onImageLoad;
modBackImg.onload = onImageLoad;
for (let i = 0; i < 23; i++) {
  const img = new Image();
  img.src = `/assets/cards/card_${String(i).padStart(2, "0")}.png`;
  img.onload = onImageLoad;
  cardImages[i] = img;
}
for (const s of ["mod_00","mod_01","mod_02","mod_03","mod_05","mod_06","mod_07"]) {
  const img = new Image();
  img.src = `/assets/modifiers/${s}.png`;
  img.onload = onImageLoad;
  modImages[s] = img;
}

// ============================================================
// TWEEN ENGINE
// ============================================================
// A tween: { x, y, targetX, targetY, startX, startY, t, duration, card?, isMod?, isBack?, scale?, alpha?, onDone? }
let tweens = [];
function addTween(opts) {
  tweens.push({
    x: opts.fromX, y: opts.fromY,
    startX: opts.fromX, startY: opts.fromY,
    targetX: opts.toX, targetY: opts.toY,
    t: 0, duration: opts.duration || 350,
    card: opts.card || null,
    isMod: opts.isMod || false,
    isBack: opts.isBack || false,
    isModBack: opts.isModBack || false,
    scale: opts.scale || 1,
    alpha: opts.alpha ?? 1,
    fadeOut: opts.fadeOut || false,
    onDone: opts.onDone || null,
  });
}
function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

// --- Floating text spawner ---
function spawnFloat(vRow, slot, text, color, isBig) {
  const r = getSlotRect(vRow, slot);
  const cx = r.x + cW / 2;
  const cy = r.y - 10;
  floatingTexts.push({
    x: cx, y: cy,
    text, color,
    startTime: performance.now(),
    duration: isBig ? 1200 : 800,
    isBig: !!isBig,
  });
  // Juice: particles on score
  const val = parseInt(text.replace(/[^-\d]/g, "")) || 0;
  if (val !== 0) spawnScoreChips(cx, cy, val);
  if (isBig) addScreenShake(6);
}
function updateTweens(dt) {
  const alive = [];
  for (const tw of tweens) {
    tw.t += dt / tw.duration;
    if (tw.t >= 1) {
      tw.x = tw.targetX; tw.y = tw.targetY;
      // Register landed card so it stays visible after tween ends
      if (!tw.fadeOut && (tw.card || tw.isBack || tw.isModBack)) {
        const key = tw.card ? tw.card.id : `back_${tw.targetX}_${tw.targetY}`;
        landedCards.set(key, {
          x: tw.targetX, y: tw.targetY,
          card: tw.card, isMod: tw.isMod,
          isBack: tw.isBack, isModBack: tw.isModBack,
        });
      }
      if (tw.onDone) tw.onDone();
    } else {
      const e = easeOutCubic(tw.t);
      tw.x = tw.startX + (tw.targetX - tw.startX) * e;
      tw.y = tw.startY + (tw.targetY - tw.startY) * e;
      if (tw.fadeOut) tw.alpha = 1 - tw.t;
      alive.push(tw);
    }
  }
  tweens = alive;
}

// ============================================================
// CINEMATIC QUEUE
// ============================================================
// Steps: { action: fn, duration: ms }
// action() is called at start of step; it can spawn tweens.
// After duration ms, next step runs.
let cineQueue = [];
let cineTimer = 0;
let cinePlaying = false;
let cineStepStart = 0;
let pendingState = null; // server state to apply after cinematic

function queueStep(action, duration) {
  cineQueue.push({ action, duration });
}
function queueWait(duration) {
  cineQueue.push({ action: null, duration });
}
function startCinematic() {
  if (cineQueue.length === 0) {
    finishCinematic();
    return;
  }
  cinePlaying = true;
  runNextStep();
}
function runNextStep() {
  if (cineQueue.length === 0) { finishCinematic(); return; }
  const step = cineQueue.shift();
  if (step.action) step.action();
  cineStepStart = performance.now();
  cineTimer = step.duration;
}
function updateCinematic(now) {
  if (!cinePlaying) return;
  if (now - cineStepStart >= cineTimer) {
    runNextStep();
  }
}
function finishCinematic() {
  cinePlaying = false;
  cineQueue = [];
  landedCards.clear();
  scoringOverlay = null;
  selectedCard = null;
  liftedCard = null;
  shakenCard = null;
  runningTotal = null;
  floatingTexts = [];
  modRevealCard = null;
  modTargeting = null;
  if (pendingState) {
    state = pendingState;
    displayDeckCount = pendingState.deck;
    // Sync display scores to server truth
    if (pendingState.scores) {
      displayScores[0] = pendingState.scores[0];
      displayScores[1] = pendingState.scores[1];
    }
    pendingState = null;
  }
  // Process any states that arrived while cinematic was playing
  if (stateQueue.length > 0) {
    let eventIdx = stateQueue.findIndex(s => s.events && s.events.length > 0);
    if (eventIdx === -1) {
      const latest = stateQueue[stateQueue.length - 1];
      stateQueue = [];
      processState(latest);
    } else {
      if (eventIdx > 0) {
        const base = stateQueue[eventIdx - 1];
        state = base;
        displayDeckCount = base.deck;
        if (base.scores) { displayScores[0] = base.scores[0]; displayScores[1] = base.scores[1]; }
      }
      const next = stateQueue[eventIdx];
      stateQueue = stateQueue.slice(eventIdx + 1);
      processState(next);
    }
  }
}

// ============================================================
// GAME STATE
// ============================================================
let state = {
  deck: 0, rows: [Array(8).fill(null), [], Array(8).fill(null)],
  middle: [], discard: [], phase: "waiting", round: 0, turnInRound: 0,
  you: -1, currentPlayer: -1, modHand: [], opponentModCount: 0, events: [],
  scores: [0, 0],
};

// Scoring visual state
let scoringOverlay = null; // { roundTotal } for end-of-round summary, or null
let liftedCard = null;     // { row (visual), slot, offsetY } — card currently lifted
let shakenCard = null;      // { row (visual), slot, startTime } — card being shaken
let runningTotal = null;    // { row (visual), slot, value } — accumulated score shown on lifted card
let floatingTexts = [];     // { x, y, text, color, startTime, duration }
let displayScores = [0, 0]; // animated score counters
let scoreShake = [0, 0];    // shake amount per player
// Display deck count (animated separately from state)
let displayDeckCount = 0;
let displayModDeckCount = 0;

let dragging = null, mouseX = 0, mouseY = 0; // dragging kept for compat but unused
let selectedCard = null; // { card, index } — card selected for placement via arrow
let hoverCard = null;
let hoverCardLast = null;
let hoverSlide = 0;

// Modifier targeting mode
let modTargeting = null;
let modRevealCard = null; // card being dramatically revealed // null or { mod, step, data }
// step: "select_card" | "select_neighbor" | "select_row" | "select_slot" | "auto"
// data: intermediate selections

// Cards that have finished their tween and should be drawn at their final position
// until the cinematic ends and the real state takes over.
// Map of id → { x, y, card, isMod, isModBack }
let landedCards = new Map();

// ============================================================
// WEBSOCKET
// ============================================================
let ws;
let stateQueue = []; // queued states that arrived during a cinematic

function connectWS() {
  const roomCode = location.pathname.slice(1) || "default";
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${location.host}/ws?room=${roomCode}`);

  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type !== "state") return;

    if (cinePlaying) {
      stateQueue.push(msg);
      return;
    }

    processState(msg);
  };

  ws.onclose = () => {
    setTimeout(connectWS, 1500);
  };
}
connectWS();

function processState(msg) {
  const events = msg.events || [];
  if (events.length > 0) {
    pendingState = msg;
    buildCinematic(events, msg);
    startCinematic();
    requestAnimationFrame(render);
  } else {
    const oldMiddle = state.middle || [];
    const newMiddle = msg.middle || [];
    if (oldMiddle.length !== newMiddle.length && newMiddle.length > 0) {
      for (let i = 0; i < newMiddle.length; i++) {
        const card = newMiddle[i];
        const oldIdx = oldMiddle.findIndex(c => c.id === card.id);
        if (oldIdx >= 0) {
          const from = getMiddleCardRect(oldIdx, oldMiddle.length);
          const to = getMiddleCardRect(i, newMiddle.length);
          if (Math.abs(from.x - to.x) > 1) {
            addTween({ fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, duration: 250, card });
          }
        }
      }
    }
    state = msg;
    displayDeckCount = msg.deck;
    if (msg.scores) { displayScores[0] = msg.scores[0]; displayScores[1] = msg.scores[1]; }
    render();
  }
}

function startModTargeting(mod) {
  switch (mod.type) {
    case "switcharoo":
      modTargeting = { mod, step: "select_card", data: {} };
      break;
    case "blanket":
      modTargeting = { mod, step: "select_card", data: {} };
      break;
    case "renovations":
      modTargeting = { mod, step: "select_row", data: {} };
      break;
    case "trade":
      modTargeting = { mod, step: "select_slot", data: {} };
      break;
    case "yard_sale":
      // No targeting needed — send immediately
      ws.send(JSON.stringify({ type: "play_modifier", modId: mod.id, targets: {} }));
      modTargeting = null;
      return;
  }
  render();
}

function cancelModTargeting() {
  modTargeting = null;
  render();
}

function getValidModTargets() {
  // Returns array of { row (visual), slot } that are valid targets
  if (!modTargeting) return [];
  const mt = modTargeting;
  const targets = [];

  if (mt.mod.type === "switcharoo") {
    if (mt.step === "select_card") {
      // Any occupied card on either board that has at least one neighbor
      for (const vr of [0, 2]) {
        const dr = dataRow(vr);
        for (let s = 0; s < 8; s++) {
          if (!state.rows[dr][s]) continue;
          const hasNeighbor = (s > 0 && state.rows[dr][s-1]) || (s < 7 && state.rows[dr][s+1]);
          if (hasNeighbor) targets.push({ vr, slot: s });
        }
      }
    } else if (mt.step === "select_neighbor") {
      const { vr: selVr, slot: selSlot } = mt.data;
      const dr = dataRow(selVr);
      if (selSlot > 0 && state.rows[dr][selSlot - 1]) targets.push({ vr: selVr, slot: selSlot - 1 });
      if (selSlot < 7 && state.rows[dr][selSlot + 1]) targets.push({ vr: selVr, slot: selSlot + 1 });
    }
  } else if (mt.mod.type === "blanket") {
    for (const vr of [0, 2]) {
      const dr = dataRow(vr);
      for (let s = 0; s < 8; s++) {
        if (state.rows[dr][s] && !state.rows[dr][s].covered) targets.push({ vr, slot: s });
      }
    }
  } else if (mt.mod.type === "renovations") {
    // Click any card — we use its row
    for (const vr of [0, 2]) {
      const dr = dataRow(vr);
      let first = -1, last = -1;
      for (let i = 0; i < 8; i++) if (state.rows[dr][i]) { first = i; break; }
      for (let i = 7; i >= 0; i--) if (state.rows[dr][i]) { last = i; break; }
      if (first >= 0 && first !== last) {
        targets.push({ vr, slot: first });
        targets.push({ vr, slot: last });
      }
    }
  } else if (mt.mod.type === "trade") {
    // Any slot with at least one card
    for (let s = 0; s < 8; s++) {
      if (state.rows[dataRow(0)][s] || state.rows[dataRow(2)][s]) {
        targets.push({ vr: 0, slot: s });
        targets.push({ vr: 2, slot: s });
      }
    }
  }
  return targets;
}

function handleModTargetClick(vr, slot) {
  if (!modTargeting) return false;
  const mt = modTargeting;
  const dr = dataRow(vr);

  if (mt.mod.type === "switcharoo") {
    if (mt.step === "select_card") {
      mt.data = { vr, slot };
      mt.step = "select_neighbor";
      render();
      return true;
    } else if (mt.step === "select_neighbor") {
      const { vr: selVr, slot: selSlot } = mt.data;
      const selDr = dataRow(selVr);
      ws.send(JSON.stringify({ type: "play_modifier", modId: mt.mod.id, targets: { row: selDr, slotA: selSlot, slotB: slot } }));
      modTargeting = null;
      return true;
    }
  } else if (mt.mod.type === "blanket") {
    ws.send(JSON.stringify({ type: "play_modifier", modId: mt.mod.id, targets: { row: dr, slot } }));
    modTargeting = null;
    return true;
  } else if (mt.mod.type === "renovations") {
    ws.send(JSON.stringify({ type: "play_modifier", modId: mt.mod.id, targets: { row: dr } }));
    modTargeting = null;
    return true;
  } else if (mt.mod.type === "trade") {
    ws.send(JSON.stringify({ type: "play_modifier", modId: mt.mod.id, targets: { slot } }));
    modTargeting = null;
    return true;
  }
  return false;
}

function isMyTurn() {
  return (state.phase === "picking" || state.phase === "modifiers") && state.you === state.currentPlayer;
}
function isPickingPhase() { return state.phase === "picking"; }
function isModPhase() { return state.phase === "modifiers"; }

// ============================================================
// BUILD CINEMATIC FROM EVENTS
// ============================================================
function buildCinematic(events, finalState) {
  let middleCount = (state.middle || []).length; // track middle size through events
  for (const ev of events) {
    switch (ev.type) {
      case "shuffle_deck":
        displayDeckCount = 23;
        queueStep(() => { /* shuffle wobble handled in render */ }, 600);
        break;

      case "remove_cards":
        queueStep(() => {
          const deckPos = getDeckRect();
          for (let i = 0; i < (ev.cards || []).length; i++) {
            setTimeout(() => {
              displayDeckCount--;
              addTween({
                fromX: deckPos.x, fromY: deckPos.y,
                toX: -CARD_W - 50, toY: deckPos.y + (i - 1) * 30,
                duration: 500, isBack: true, fadeOut: true,
              });
            }, i * 150);
          }
        }, 700);
        break;

      case "shuffle_modifiers":
        displayModDeckCount = 7;
        queueStep(() => {}, 400);
        break;

      case "remove_modifier":
        queueStep(() => {
          displayModDeckCount--;
          const modDeckPos = getModDeckRect();
          addTween({
            fromX: modDeckPos.x, fromY: modDeckPos.y,
            toX: -MOD_W - 50, toY: modDeckPos.y,
            duration: 500, isModBack: true, fadeOut: true,
          });
        }, 600);
        break;

      case "deal_modifiers": {
        const yourCards = ev.yourCards || [];
        const oppCount = ev.opponentCount || 0;
        queueStep(() => {
          const modDeckPos = getModDeckRect();
          // Deal to you (bottom)
          for (let i = 0; i < yourCards.length; i++) {
            setTimeout(() => {
              displayModDeckCount--;
              const target = getModHandRect(i, yourCards.length);
              addTween({
                fromX: modDeckPos.x, fromY: modDeckPos.y,
                toX: target.x, toY: target.y,
                duration: 400, card: yourCards[i], isMod: true,
              });
            }, i * 120);
          }
          // Deal to opponent (top)
          for (let i = 0; i < oppCount; i++) {
            setTimeout(() => {
              displayModDeckCount--;
              const target = getOpponentModRect();
              addTween({
                fromX: modDeckPos.x, fromY: modDeckPos.y,
                toX: target.x - i * 3, toY: target.y - i * 3,
                duration: 400, isModBack: true,
              });
            }, (yourCards.length + i) * 120);
          }
        }, yourCards.length * 120 + oppCount * 120 + 300);
        break;
      }

      case "deal_middle": {
        const cards = ev.cards || [];
        queueStep(() => {
          const deckPos = getDeckRect();
          for (let i = 0; i < cards.length; i++) {
            setTimeout(() => {
              displayDeckCount--;
              const target = getMiddleCardRect(i, cards.length);
              addTween({
                fromX: deckPos.x, fromY: deckPos.y,
                toX: target.x, toY: target.y,
                duration: 350, card: cards[i],
              });
            }, i * 100);
          }
        }, cards.length * 100 + 400);
        break;
      }

      case "card_placed": {
        const { card, fromMiddleIdx, row: serverRow, slot } = ev;
        const countAtPick = middleCount;
        middleCount--;
        queueStep(() => {
          const from = getMiddleCardRect(fromMiddleIdx, countAtPick);
          const to = getSlotRect(visualRow(serverRow), slot);
          addTween({
            fromX: from.x, fromY: from.y,
            toX: to.x, toY: to.y,
            duration: 350, card,
          });
        }, 450);
        // Sync placed card into state so scoring lift/shake can find it
        queueStep(() => {
          state.rows[serverRow][slot] = card;
          // Remove from middle
          const midIdx = state.middle.findIndex(c => c.id === card.id);
          if (midIdx >= 0) state.middle.splice(midIdx, 1);
          landedCards.clear();
        }, 50);
        break;
      }

      case "discard_remaining": {
        const { card } = ev;
        queueStep(() => {
          // Animate from first middle position to discard pile
          const from = getMiddleCardRect(0);
          const to = getDiscardRect(finalState.discard ? finalState.discard.length - 1 : 0);
          addTween({
            fromX: from.x, fromY: from.y,
            toX: to.x, toY: to.y,
            duration: 400, card,
          });
        }, 500);
        break;
      }

      case "scoring": {
        const sc = ev.scores;
        const you = finalState.you;
        const yourScores = sc.players[you];
        const oppScores = sc.players[1 - you];

        // Score each board: yours (visual row 2) then opponent (visual row 0)
        for (const [scores, vRow] of [[yourScores, 2], [oppScores, 0]]) {
          for (let i = 0; i < 8; i++) {
            const cs = scores.cardScores[i];
            if (!cs) continue;

            if (cs.discarded) {
              // Discarded animation — shake the showstopper that caused it
              ((slot, cardScore, row) => {
                const killerSlot = cardScore.discardedBy;
                queueStep(() => {
                  // Shake the showstopper
                  if (killerSlot >= 0) {
                    shakenCard = { row, slot: killerSlot, startTime: performance.now() };
                  }
                  spawnFloat(row, slot, "DISCARDED", "#e74c3c");
                  addScreenShake(3);
                }, 500);
                queueStep(() => { shakenCard = null; }, 100);
              })(i, cs, vRow);
              continue;
            }

            // Lift the card
            ((slot, cardScore, row) => {
              const contribs = cardScore.contributions || [];

              // Step 1: lift
              queueStep(() => {
                liftedCard = { row, slot, offsetY: -30 };
                runningTotal = { row, slot, value: 0 };
              }, 200);

              // Step 2+: each contribution
              for (let ci = 0; ci < contribs.length; ci++) {
                ((contrib, idx) => {
                  queueStep(() => {
                    const srcRow = row;
                    const srcSlot = contrib.sourceSlot;
                    shakenCard = { row: srcRow, slot: srcSlot, startTime: performance.now() };
                    const valStr = contrib.value >= 0 ? `+${contrib.value}` : `${contrib.value}`;
                    const color = contrib.value >= 0 ? "#2ecc71" : "#e74c3c";
                    spawnFloat(srcRow, srcSlot, valStr, color);
                    runningTotal.value += contrib.value;
                    // Update displayed score and shake it
                    const playerIdx = row === 2 ? state.you : (1 - state.you);
                    displayScores[playerIdx] += contrib.value;
                    scoreShake[playerIdx] = 8;
                  }, 450);
                  // Clear shake
                  queueStep(() => { shakenCard = null; }, 50);
                })(contribs[ci], ci);
              }

              // Step final: show total, lower card
              queueStep(() => {
                const color = runningTotal.value >= 0 ? "#2ecc71" : "#e74c3c";
                spawnFloat(row, slot, `= ${runningTotal.value}`, color, true);
              }, 600);
              queueStep(() => {
                liftedCard = null;
                runningTotal = null;
              }, 200);
            })(i, cs, vRow);
          }
        }

        // Brief pause after scoring, then continue
        queueWait(400);
        break;
      }

      case "modifier_reveal": {
        // Big dramatic reveal of the modifier card
        const { card: revealCard } = ev;
        queueStep(() => {
          modRevealCard = revealCard;
          addScreenShake(8);
          spawnParticleBurst(canvas.width / 2, canvas.height / 2, 25, "#f1c40f", 4);
        }, 1200);
        queueStep(() => { modRevealCard = null; }, 100);
        break;
      }

      case "modifier_effect": {
        const eff = ev;
        switch (eff.modType) {
          case "switcharoo": {
            const vA = visualRow(eff.row);
            queueStep(() => {
              // Animate cards swapping
              const rA = getSlotRect(vA, eff.slotA);
              const rB = getSlotRect(vA, eff.slotB);
              if (eff.cardA) addTween({ fromX: rB.x, fromY: rB.y, toX: rA.x, toY: rA.y, duration: 400, card: eff.cardA });
              if (eff.cardB) addTween({ fromX: rA.x, fromY: rA.y, toX: rB.x, toY: rB.y, duration: 400, card: eff.cardB });
              addScreenShake(4);
            }, 500);
            break;
          }
          case "blanket": {
            const vr = visualRow(eff.row);
            queueStep(() => {
              const r = getSlotRect(vr, eff.slot);
              spawnFloat(vr, eff.slot, "COVERED", "#888");
              addScreenShake(3);
            }, 500);
            break;
          }
          case "renovations": {
            const vr = visualRow(eff.row);
            queueStep(() => {
              const rA = getSlotRect(vr, eff.slotA);
              const rB = getSlotRect(vr, eff.slotB);
              if (eff.cardA) addTween({ fromX: rB.x, fromY: rB.y, toX: rA.x, toY: rA.y, duration: 500, card: eff.cardA });
              if (eff.cardB) addTween({ fromX: rA.x, fromY: rA.y, toX: rB.x, toY: rB.y, duration: 500, card: eff.cardB });
              addScreenShake(5);
            }, 600);
            break;
          }
          case "trade": {
            queueStep(() => {
              const rTop = getSlotRect(visualRow(0), eff.slot);
              const rBot = getSlotRect(visualRow(2), eff.slot);
              if (eff.cardA) addTween({ fromX: rBot.x, fromY: rBot.y, toX: rTop.x, toY: rTop.y, duration: 450, card: eff.cardA });
              if (eff.cardB) addTween({ fromX: rTop.x, fromY: rTop.y, toX: rBot.x, toY: rBot.y, duration: 450, card: eff.cardB });
              addScreenShake(5);
            }, 550);
            break;
          }
          case "yard_sale": {
            queueStep(() => {
              addScreenShake(8);
              spawnParticleBurst(canvas.width / 2, canvas.height / 2, 30, "#d4a017", 5);
              // Animate all cards shifting — complex, just shake the whole board
            }, 800);
            break;
          }
        }
        // After modifier effect animation, sync board state so scoring reads correct cards
        queueStep(() => {
          if (pendingState) {
            state.rows[0] = [...pendingState.rows[0]];
            state.rows[2] = [...pendingState.rows[2]];
          }
          landedCards.clear();
        }, 50);
        break;
      }

      case "modifier_skipped":
        queueWait(200);
        break;
    }
  }
}

// ============================================================
// LAYOUT
// ============================================================
function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  recalcScale();
  render();
}
window.addEventListener("resize", resize);

function boardLeft() {
  return (canvas.width - ROW_SLOTS * (cW + sPad) + sPad) / 2;
}
// Visual row: 0=top (opponent), 1=middle, 2=bottom (you)
// Data row: 0=P2 board, 2=P1 board
// For P1 (you=0): data row 2 is your board → visual bottom (2), data row 0 → visual top (0) — no swap
// For P2 (you=1): data row 0 is your board → visual bottom (2), data row 2 → visual top (0) — swap
function visualRow(dataRow) {
  if (dataRow === 1) return 1; // middle never swaps
  const you = (cinePlaying && pendingState) ? pendingState.you : state.you;
  if (you === 1) return dataRow === 0 ? 2 : 0; // swap for P2
  return dataRow;
}
function dataRow(visualR) {
  if (visualR === 1) return 1;
  const you = (cinePlaying && pendingState) ? pendingState.you : state.you;
  if (you === 1) return visualR === 0 ? 2 : 0;
  return visualR;
}
function getRowY(ri) {
  const gap = isMobile ? 40 * scale : 80;
  const totalH = 3 * cH + 2 * gap;
  const top = (canvas.height - totalH) / 2;
  if (ri === 0) return top;
  if (ri === 1) return top + cH + gap;
  return top + 2 * (cH + gap);
}
function getSlotRect(row, slot) {
  // row here is VISUAL row
  return { x: boardLeft() + slot * (cW + sPad), y: getRowY(row), w: cW, h: cH };
}
function getDeckRect() {
  return { x: boardLeft() - cW - 40 * scale, y: getRowY(1), w: cW, h: cH };
}
function getModDeckRect() {
  const dr = getDeckRect();
  return { x: dr.x, y: dr.y - mH - 20 * scale, w: mW, h: mH };
}
function getMiddleCardRect(i, total) {
  const n = total !== undefined ? total : (cinePlaying ? (state.middle || []).length : (state.middle || []).length);
  const count = Math.max(n, 1);
  const boardW = ROW_SLOTS * (cW + sPad) - sPad;
  const middleW = count * (cW + sPad) - sPad;
  const offsetX = (boardW - middleW) / 2;
  return { x: boardLeft() + offsetX + i * (cW + sPad), y: getRowY(1), w: cW, h: cH };
}
function getDiscardRect(stackIdx) {
  const rightEdge = boardLeft() + ROW_SLOTS * (cW + sPad) + 20 * scale;
  const offset = Math.min(stackIdx || 0, 10) * 2 * scale;
  return { x: rightEdge + offset, y: getRowY(1), w: cW, h: cH };
}
function getModHandRect(i, total) {
  const n = total || (state.modHand || []).length;
  const mwUsed = isMobile ? mW * 0.7 : mW;
  const mhUsed = isMobile ? mH * 0.7 : mH;
  const gap = 8 * scale;
  const totalW = n * (mwUsed + gap) - gap;
  const startX = (canvas.width - totalW) / 2;
  return { x: startX + i * (mwUsed + gap), y: canvas.height - mhUsed - 10 * scale, w: mwUsed, h: mhUsed };
}
function getOpponentModRect() {
  return { x: canvas.width - mW - 30 * scale, y: 50 * scale, w: mW, h: mH };
}

// ============================================================
// DRAWING PRIMITIVES
// ============================================================
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
function clipDraw(x, y, w, h, r, img) {
  ctx.save(); roundRect(x, y, w, h, r); ctx.clip();
  ctx.drawImage(img, x, y, w, h); ctx.restore();
}
function drawCard(x, y, card, dimmed, w, h) {
  const dw = w || cW, dh = h || cH, dr = cR;
  const img = cardImages[card.sprite] || modImages[card.sprite];
  ctx.globalAlpha = dimmed ? 0.4 : 1;
  if (img && img.complete) clipDraw(x, y, dw, dh, dr, img);
  else { ctx.fillStyle = "#555"; roundRect(x, y, dw, dh, dr); ctx.fill(); }
  ctx.globalAlpha = 1;
}
function drawModCard(x, y, mod, dimmed, w, h) {
  const dw = w || mW, dh = h || mH;
  const img = modImages[mod.sprite];
  ctx.globalAlpha = dimmed ? 0.5 : 1;
  if (img && img.complete) clipDraw(x, y, dw, dh, 5 * scale, img);
  else { ctx.fillStyle = "#444"; roundRect(x, y, dw, dh, 5 * scale); ctx.fill(); }
  ctx.globalAlpha = 1;
}
function drawCardBack(x, y, w, h) {
  const dw = w || cW, dh = h || cH;
  if (cardBackImg.complete) clipDraw(x, y, dw, dh, cR, cardBackImg);
  else { ctx.fillStyle = "#2c2c54"; roundRect(x, y, dw, dh, cR); ctx.fill(); }
}
function drawModBack(x, y, w, h) {
  const dw = w || mW, dh = h || mH;
  if (modBackImg.complete) clipDraw(x, y, dw, dh, 5 * scale, modBackImg);
  else { ctx.fillStyle = "#333"; roundRect(x, y, dw, dh, 5 * scale); ctx.fill(); }
}
function drawSlot(x, y) {
  ctx.strokeStyle = "rgba(255,255,255,0.2)"; ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]); roundRect(x, y, cW, cH, cR); ctx.stroke();
  ctx.setLineDash([]);
}

function drawChipBadge(cx, cy, value, labelOverride) {
  const label = labelOverride || (value >= 0 ? `+${value}` : `${value}`);
  const chipColor = value >= 0 ? "#2ecc71" : "#e74c3c";
  const chipDark = value >= 0 ? "#1a9c58" : "#b62d3a";
  ctx.save();
  const fs = Math.max(12, Math.round(24 * scale));
  ctx.font = "bold " + fs + "px " + FONT_TITLE;
  const tw = ctx.measureText(label).width + 28 * scale;
  const bh = 34 * scale, boff = 16 * scale;
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  roundRect(cx - tw / 2 + 2, cy - boff + 2, tw, bh, 8 * scale); ctx.fill();
  ctx.fillStyle = chipDark;
  roundRect(cx - tw / 2, cy - boff, tw, bh, 8 * scale); ctx.fill();
  ctx.fillStyle = chipColor;
  roundRect(cx - tw / 2 + 2, cy - boff, tw - 2, bh - 2 * scale, 7 * scale); ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.shadowColor = chipDark; ctx.shadowBlur = 4;
  ctx.fillText(label, cx, cy + 10 * scale);
  ctx.restore();
}

function wrapText(text, x, y, maxW, lh) {
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const test = line + (line ? " " : "") + word;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y); y += lh; line = word;
      } else line = test;
    }
    ctx.fillText(line, x, y); y += lh;
  }
}

// ============================================================
// MAIN RENDER
// ============================================================
let lastFrame = performance.now();
let shuffleAnimTime = 0; // >0 during shuffle wobble

function render(now) {
  if (!now) now = performance.now();
  const dt = now - lastFrame;
  lastFrame = now;

  updateTweens(dt);
  updateCinematic(now);
  updateParticles(dt);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#1a1a2e";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Screen shake
  ctx.save();
  if (screenShakeAmount > 0.5) {
    const sx = (Math.random() - 0.5) * screenShakeAmount * 2;
    const sy = (Math.random() - 0.5) * screenShakeAmount * 2;
    ctx.translate(sx, sy);
  }

  const s = cinePlaying ? (pendingState || state) : state;

  // --- Status bar ---
  const statusFs = Math.max(12, Math.round(18 * scale));
  ctx.textAlign = "center"; ctx.font = "bold " + statusFs + "px " + FONT + "";
  const sy = 30 * scale;
  if (cinePlaying) {
    ctx.fillStyle = "#aaa"; ctx.fillText("Setting up...", canvas.width / 2, sy);
  } else if (s.phase === "waiting") {
    ctx.fillStyle = "#e0e0e0"; ctx.fillText("Waiting for opponent... (open another tab)", canvas.width / 2, sy);
  } else if (s.phase === "done") {
    ctx.fillStyle = "#f1c40f"; ctx.fillText("Game over!", canvas.width / 2, sy);
  } else if (s.phase === "modifiers") {
    ctx.fillStyle = "#ccc"; ctx.fillText(`Round ${s.round}/4 — Modifier phase`, canvas.width / 2 - 100 * scale, sy);
    ctx.font = "bold " + statusFs + "px " + FONT + "";
    if (isMyTurn()) { ctx.fillStyle = "#d4a017"; ctx.fillText("Play or skip a modifier", canvas.width / 2 + 140 * scale, sy); }
    else { ctx.fillStyle = "#e74c3c"; ctx.fillText("Opponent choosing modifier...", canvas.width / 2 + 140 * scale, sy); }
  } else if (s.phase === "picking") {
    ctx.fillStyle = "#ccc"; ctx.fillText(`Round ${s.round}/4`, canvas.width / 2 - 150 * scale, sy);
    const pl = 4 - s.turnInRound;
    const smallFs = Math.max(12, Math.round(14 * scale));
    ctx.font = smallFs + "px " + FONT + ""; ctx.fillStyle = "#999";
    ctx.fillText(`${pl} pick${pl !== 1 ? "s" : ""} left`, canvas.width / 2 - 150 * scale, sy + 20 * scale);
    ctx.font = "bold " + statusFs + "px " + FONT + "";
    if (isMyTurn()) { ctx.fillStyle = "#2ecc71"; ctx.fillText("Your turn — pick a card", canvas.width / 2 + 50 * scale, sy); }
    else { ctx.fillStyle = "#e74c3c"; ctx.fillText("Opponent's turn...", canvas.width / 2 + 50 * scale, sy); }
  }

  // Collect tween card IDs to avoid double-drawing
  const tweenIds = new Set(tweens.filter(t => t.card).map(t => t.card.id));

  // --- Board slots + cards ---
  const boardSrc = cinePlaying ? state : s;
  for (const vr of [0, 2]) {
    const dr = dataRow(vr);
    for (let sl = 0; sl < ROW_SLOTS; sl++) {
      const r = getSlotRect(vr, sl);
      drawSlot(r.x, r.y);
      const card = boardSrc.rows[dr] ? boardSrc.rows[dr][sl] : null;
      if (!card || tweenIds.has(card.id)) continue;

      let dx = 0, dy = 0;

      // Lifted card — raise up with glow
      const isLifted = liftedCard && liftedCard.row === vr && liftedCard.slot === sl;
      if (isLifted) {
        dy = liftedCard.offsetY * scale;
        // Draw glow behind card
        ctx.save();
        ctx.shadowColor = "#f1c40f";
        ctx.shadowBlur = 25;
        ctx.fillStyle = "rgba(241, 196, 15, 0.15)";
        roundRect(r.x - 4, r.y + dy - 4, cW + 8, cH + 8, cR + 3);
        ctx.fill();
        ctx.restore();
      }

      // Shaken card wobble — more aggressive
      if (shakenCard && shakenCard.row === vr && shakenCard.slot === sl) {
        const elapsed = now - shakenCard.startTime;
        const wobble = Math.sin(elapsed * 0.04) * 6 * Math.max(0, 1 - elapsed / 350);
        dx = wobble;
      }

      drawCard(r.x + dx, r.y + dy, card, false);


      // Running total badge on lifted card (Balatro-style chip)
      if (runningTotal && runningTotal.row === vr && runningTotal.slot === sl) {
        drawChipBadge(r.x + cW / 2, r.y + dy - 24 * scale, runningTotal.value);
      }
    }
  }

  // --- Modifier targeting highlights ---
  if (modTargeting) {
    const validTargets = getValidModTargets();
    const pulse = 0.5 + 0.3 * Math.sin(now * 0.005);
    for (const t of validTargets) {
      const r = getSlotRect(t.vr, t.slot);
      ctx.save();
      ctx.strokeStyle = `rgba(241, 196, 15, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.shadowColor = "#f1c40f"; ctx.shadowBlur = 15;
      roundRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6, cR + 2);
      ctx.stroke();
      ctx.restore();
    }
    // Dim non-target areas
    // Show targeting prompt
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    const promptY = getRowY(1) + cH + 20 * scale;
    ctx.font = "bold " + statusFs + "px " + FONT;
    ctx.textAlign = "center"; ctx.fillStyle = "#f1c40f";
    const prompts = {
      select_card: "Select a card",
      select_neighbor: "Select a neighbor to swap with",
      select_row: "Select a card on the row to affect",
      select_slot: "Select a column to trade",
    };
    ctx.fillText(prompts[modTargeting.step] || "Select target", canvas.width / 2, promptY);
    ctx.font = "600 " + Math.max(12, Math.round(13 * scale)) + "px " + FONT; ctx.fillStyle = "#888";
    ctx.fillText(isMobile ? "Tap elsewhere to cancel" : "Right-click to cancel", canvas.width / 2, promptY + 22 * scale);
  }

  // --- Deck ---
  const deckR = getDeckRect();
  if (displayDeckCount > 0) {
    for (let i = Math.min(displayDeckCount - 1, 4); i >= 0; i--) {
      drawCardBack(deckR.x - i * 2, deckR.y - i * 2);
    }
    ctx.fillStyle = "#fff"; ctx.font = "bold " + Math.max(12, Math.round(12 * scale)) + "px " + FONT + ""; ctx.textAlign = "center";
    ctx.fillText(`${displayDeckCount}`, deckR.x + cW / 2, deckR.y + cH + 16 * scale);
  }

  // --- Modifier deck (during setup cinematic) ---
  if (cinePlaying && displayModDeckCount > 0) {
    const mdr = getModDeckRect();
    for (let i = Math.min(displayModDeckCount - 1, 3); i >= 0; i--) {
      drawModBack(mdr.x - i * 2, mdr.y - i * 2);
    }
    ctx.fillStyle = "#aaa"; ctx.font = "bold " + Math.max(12, Math.round(11 * scale)) + "px " + FONT + ""; ctx.textAlign = "center";
    ctx.fillText(`${displayModDeckCount}`, mdr.x + mW / 2, mdr.y + mH + 14 * scale);
  }

  // --- Middle cards ---
  // During cinematic, use the pre-cinematic state's middle so cards don't vanish
  const middleSrc = cinePlaying ? state.middle : s.middle;
  // Filter to only visible cards (not being tweened, not landed)
  const visibleMiddle = middleSrc.filter(card => {
    if (tweenIds.has(card.id)) return false;
    if (landedCards.has(card.id)) return false;
    return true;
  });
  for (let i = 0; i < visibleMiddle.length; i++) {
    const card = visibleMiddle[i];
    const r = getMiddleCardRect(i, visibleMiddle.length);
    const isSelected = selectedCard && selectedCard.card.id === card.id;
    const dimmed = cinePlaying || !isMyTurn() || isModPhase();
    drawCard(r.x, r.y, card, dimmed);
    // Highlight selected card
    if (isSelected) {
      ctx.strokeStyle = "#2ecc71"; ctx.lineWidth = 3;
      roundRect(r.x - 2, r.y - 2, cW + 4, cH + 4, cR + 2); ctx.stroke();
    }
  }

  // --- Discard pile ---
  const disc = cinePlaying ? [] : (s.discard || []);
  for (let i = 0; i < disc.length; i++) {
    const card = disc[i];
    if (tweenIds.has(card.id)) continue;
    const dr = getDiscardRect(i);
    drawCard(dr.x, dr.y, card, true);
  }
  if (disc.length > 0) {
    const dr = getDiscardRect(0);
    ctx.fillStyle = "#888"; ctx.font = Math.max(12, Math.round(11 * scale)) + "px " + FONT + ""; ctx.textAlign = "center";
    ctx.fillText("discard", dr.x + cW / 2 + Math.min(disc.length, 10) * scale, dr.y + cH + 14 * scale);
  }

  // --- Arrow targeting for card placement ---
  if (selectedCard) {
    const selIdx = visibleMiddle.findIndex(c => c.id === selectedCard.card.id);
    const fromRect = selIdx >= 0 ? getMiddleCardRect(selIdx, visibleMiddle.length) : getMiddleCardRect(selectedCard.index);
    const fromX = fromRect.x + cW / 2;
    const fromY = fromRect.y + cH / 2;

    // Highlight valid drop slots
    let hoverSlot = null;
    for (const vr of [0, 2]) {
      const dr = dataRow(vr);
      for (let sl = 0; sl < ROW_SLOTS; sl++) {
        if (s.rows[dr][sl] !== null) continue;
        const r = getSlotRect(vr, sl);
        const hover = pointInRect(mouseX, mouseY, r);
        if (hover) hoverSlot = r;
        ctx.fillStyle = hover ? "rgba(46,204,113,0.35)" : "rgba(255,255,255,0.06)";
        roundRect(r.x, r.y, r.w, r.h, cR); ctx.fill();
      }
    }

    // Draw curved arrow from card to mouse
    const toX = mouseX, toY = mouseY;
    const dx = toX - fromX, dy = toY - fromY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 20) {
      const angle = Math.atan2(dy, dx);
      const headLen = 30;
      const midX = (fromX + toX) / 2, midY = (fromY + toY) / 2;
      const bulge = dist * 0.2;
      const cpX = midX, cpY = midY - bulge;

      // Arrow shaft — thick solid curved line
      const col = hoverSlot ? "#2ecc71" : "rgba(255,255,255,0.6)";
      ctx.strokeStyle = col;
      ctx.lineWidth = 10;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.quadraticCurveTo(cpX, cpY, toX - Math.cos(angle) * headLen, toY - Math.sin(angle) * headLen);
      ctx.stroke();

      // Arrowhead
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(toX, toY);
      ctx.lineTo(toX - headLen * Math.cos(angle - 0.4), toY - headLen * Math.sin(angle - 0.4));
      ctx.lineTo(toX - headLen * Math.cos(angle + 0.4), toY - headLen * Math.sin(angle + 0.4));
      ctx.closePath();
      ctx.fill();
    }
  }

  // --- Landed cards (finished tweens, still during cinematic) ---
  for (const [, lc] of landedCards) {
    if (lc.card && !lc.isMod) drawCard(lc.x, lc.y, lc.card, false);
    else if (lc.card && lc.isMod) drawModCard(lc.x, lc.y, lc.card, false);
    else if (lc.isBack) drawCardBack(lc.x, lc.y);
    else if (lc.isModBack) drawModBack(lc.x, lc.y);
  }

  // --- Tweens (on top) ---
  for (const tw of tweens) {
    const s2 = 1 + 0.06 * Math.sin(tw.t * Math.PI);
    ctx.globalAlpha = tw.alpha;
    if (tw.card && !tw.isMod) {
      const sw = cW * s2, sh = cH * s2;
      drawCard(tw.x - (sw - cW) / 2, tw.y - (sh - cH) / 2, tw.card, false, sw, sh);
    } else if (tw.card && tw.isMod) {
      drawModCard(tw.x, tw.y, tw.card, false);
    } else if (tw.isBack) {
      drawCardBack(tw.x, tw.y);
    } else if (tw.isModBack) {
      drawModBack(tw.x, tw.y);
    }
    ctx.globalAlpha = 1;
  }

  // --- Modifier hand (bottom) — visible even during cinematics ---
  // On mobile during mod phase & player turn: show centered overlay instead
  {
    const modSrc = cinePlaying ? (pendingState || state) : s;
    const mh = modSrc.modHand || [];
    const showModOverlay = isMobile && !cinePlaying && isModPhase() && isMyTurn() && mh.length > 0 && !modTargeting;
    if (mh.length > 0 && !showModOverlay) {
      for (let i = 0; i < mh.length; i++) {
        const r = getModHandRect(i, mh.length);
        const hl = !cinePlaying && isModPhase() && isMyTurn();
        drawModCard(r.x, r.y, mh[i], cinePlaying || !hl, r.w, r.h);
        if (hl) { ctx.strokeStyle = "#d4a017"; ctx.lineWidth = 2; roundRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2, 6); ctx.stroke(); }
      }
    }
    // Store for touch handling
    state._modOverlayActive = showModOverlay;
  }

  // Skip button
  state._skipBtn = null;
  if (!cinePlaying && isModPhase() && isMyTurn()) {
    const bw = 100 * scale, bh = 32 * scale;
    let bx, by;
    if (state._modOverlayActive) {
      // Positioned below the centered mod overlay
      bx = canvas.width / 2 - bw / 2;
      by = canvas.height / 2 + mH * 0.75 + 20 * scale;
    } else {
      const mwUsed = isMobile ? mW * 0.7 : mW;
      bx = canvas.width / 2 + ((s.modHand || []).length * (mwUsed + 8 * scale)) / 2 + 20 * scale;
      by = canvas.height - mH / 2 - bh / 2 - 20 * scale;
    }
    ctx.fillStyle = "#555"; roundRect(bx, by, bw, bh, 6 * scale); ctx.fill();
    ctx.fillStyle = "#ddd"; ctx.font = "bold " + Math.max(12, Math.round(14 * scale)) + "px " + FONT + ""; ctx.textAlign = "center";
    ctx.fillText("Skip", bx + bw / 2, by + bh / 2 + 5 * scale);
    state._skipBtn = { x: bx, y: by, w: bw, h: bh };
  }

  // Opponent mod count
  {
    const modSrc2 = cinePlaying ? (pendingState || state) : s;
    const omc = modSrc2.opponentModCount || 0;
    if (omc > 0) {
      const omr = getOpponentModRect();
      for (let i = Math.min(omc - 1, 2); i >= 0; i--) drawModBack(omr.x - i * 3, omr.y - i * 3);
      ctx.fillStyle = "#aaa"; ctx.font = "bold " + Math.max(12, Math.round(11 * scale)) + "px " + FONT + ""; ctx.textAlign = "center";
      ctx.fillText(`${omc} mod${omc > 1 ? "s" : ""}`, omr.x + mW / 2, omr.y + mH + 14 * scale);
    }
  }

  // --- Floating texts ---
  const aliveFloats = [];
  for (const ft of floatingTexts) {
    const elapsed = now - ft.startTime;
    const t = elapsed / ft.duration;
    if (t >= 1) continue;
    const alpha = Math.min(1, (1 - t) * 2);
    const yOff = -50 * easeOutCubic(t);
    // Scale pop: starts at 1.5x, settles to 1x
    const scale = ft.isBig ? 1 + 0.8 * Math.max(0, 1 - t * 3) : 1 + 0.4 * Math.max(0, 1 - t * 4);
    const fontSize = Math.max(14, Math.round((ft.isBig ? 32 : 22) * scale));

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(ft.x, ft.y + yOff);
    ctx.scale(scale, scale);

    // Shadow / outline for readability
    ctx.font = "bold " + fontSize + "px " + FONT_TITLE;
    ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(0,0,0,0.8)";
    ctx.lineWidth = 4;
    ctx.strokeText(ft.text, 0, 0);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, 0, 0);

    ctx.restore();
    aliveFloats.push(ft);
  }
  floatingTexts = aliveFloats;

  // --- Scoring overlay (round summary) ---
  // (round summary overlay removed — scores are always visible)

  // --- Score displays (large, below your board + above opponent board) ---
  {
    scoreShake[0] *= 0.88;
    scoreShake[1] *= 0.88;
    if (scoreShake[0] < 0.3) scoreShake[0] = 0;
    if (scoreShake[1] < 0.3) scoreShake[1] = 0;

    const you = (cinePlaying && pendingState) ? pendingState.you : state.you;
    const oppIdx = 1 - you;
    const scoreGap = 48 * scale;

    // Your score — below your board (visual row 2)
    const yourY = getRowY(2) + cH + scoreGap + 40 * scale;
    const ysk = scoreShake[you];
    const ysx = ysk > 0.5 ? (Math.random() - 0.5) * ysk * 2 : 0;
    const ysy = ysk > 0.5 ? (Math.random() - 0.5) * ysk * 2 : 0;
    ctx.save();
    ctx.textAlign = "center";
    const scoreFontSize = Math.max(24, Math.round(64 * scale));
    ctx.font = "bold " + scoreFontSize + "px " + FONT_TITLE;
    ctx.fillStyle = "#2ecc71";
    ctx.shadowColor = "#2ecc71"; ctx.shadowBlur = ysk > 1 ? 30 : 8;
    ctx.fillText(`${displayScores[you]}`, canvas.width / 2 + ysx, yourY + ysy);
    ctx.restore();

    // Opponent score — above opponent board (visual row 0)
    const oppY = getRowY(0) - scoreGap;
    const osk = scoreShake[oppIdx];
    const osx = osk > 0.5 ? (Math.random() - 0.5) * osk * 2 : 0;
    const osy = osk > 0.5 ? (Math.random() - 0.5) * osk * 2 : 0;
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "bold " + scoreFontSize + "px " + FONT_TITLE;
    ctx.fillStyle = "#e74c3c";
    ctx.shadowColor = "#e74c3c"; ctx.shadowBlur = osk > 1 ? 30 : 8;
    ctx.fillText(`${displayScores[oppIdx]}`, canvas.width / 2 + osx, oppY + osy);
    ctx.restore();
  }

  // --- Ready button (game over) ---
  state._readyBtn = null;
  if (!cinePlaying && s.phase === "done") {
    const you = s.you;
    const myReady = s.ready && s.ready[you];
    const oppReady = s.ready && s.ready[1 - you];
    const bw = 160 * scale, bh = 44 * scale;
    const bx = canvas.width - bw - 30 * scale;
    const by = canvas.height / 2 - bh / 2;
    ctx.fillStyle = myReady ? "#1a6b3a" : "#2ecc71";
    roundRect(bx, by, bw, bh, 8); ctx.fill();
    ctx.fillStyle = myReady ? "#8fbc8f" : "#fff";
    ctx.font = "bold " + Math.max(14, Math.round(18 * scale)) + "px " + FONT;
    ctx.textAlign = "center";
    ctx.fillText(myReady ? "Waiting..." : "Play Again", bx + bw / 2, by + bh / 2 + 6 * scale);
    if (!myReady) state._readyBtn = { x: bx, y: by, w: bw, h: bh };
    ctx.font = Math.max(12, Math.round(13 * scale)) + "px " + FONT;
    ctx.fillStyle = oppReady ? "#2ecc71" : "#888";
    ctx.fillText(oppReady ? "Opponent is ready" : "Opponent not ready", bx + bw / 2, by + bh + 20 * scale);
  }

  // --- Hover info panel (slide from right) — desktop only ---
  if (!isMobile) {
    if (hoverCard) hoverCardLast = hoverCard;
    const hoverTarget = hoverCard ? 1 : 0;
    const hoverSpeed = 0.15;
    hoverSlide += (hoverTarget - hoverSlide) * hoverSpeed;
    if (Math.abs(hoverSlide - hoverTarget) < 0.01) hoverSlide = hoverTarget;
    if (hoverSlide > 0.01 && hoverCardLast) drawHoverPanel();
  }

  // --- Mobile: Modifier overlay (centered, larger) ---
  if (state._modOverlayActive) {
    const modSrc3 = cinePlaying ? (pendingState || state) : s;
    const mh3 = modSrc3.modHand || [];
    // Semi-transparent backdrop
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Draw mod cards centered, ~1.5x bigger than mobile size but capped at desktop size
    const overlayMW = Math.min(MOD_W, mW * 1.5);
    const overlayMH = Math.min(MOD_H, mH * 1.5);
    const overlayGap = 12;
    const overlayTotalW = mh3.length * (overlayMW + overlayGap) - overlayGap;
    const overlayStartX = (canvas.width - overlayTotalW) / 2;
    const overlayY = canvas.height / 2 - overlayMH / 2;
    state._modOverlayRects = [];
    for (let i = 0; i < mh3.length; i++) {
      const ox = overlayStartX + i * (overlayMW + overlayGap);
      drawModCard(ox, overlayY, mh3[i], false, overlayMW, overlayMH);
      ctx.strokeStyle = "#d4a017"; ctx.lineWidth = 2;
      roundRect(ox - 1, overlayY - 1, overlayMW + 2, overlayMH + 2, 6 * scale); ctx.stroke();
      state._modOverlayRects.push({ x: ox, y: overlayY, w: overlayMW, h: overlayMH, idx: i });
    }
    // Title
    ctx.fillStyle = "#d4a017"; ctx.textAlign = "center";
    ctx.font = "bold " + Math.max(14, Math.round(18 * scale)) + "px " + FONT;
    ctx.fillText("Choose a modifier", canvas.width / 2, overlayY - 16);
  }

  // --- Mobile: Inspected card overlay ---
  if (isMobile && inspectedCard) {
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const cx = canvas.width / 2, cy = canvas.height / 2;
    const isMod = inspectedCard.isMod;
    const inspW = 160, inspH = isMod ? 225 : 227;
    const inspR = isMod ? 6 : 9;
    const img = isMod ? modImages[inspectedCard.card.sprite] : (cardImages[inspectedCard.card.sprite] || modImages[inspectedCard.card.sprite]);
    if (img && img.complete) clipDraw(cx - inspW / 2, cy - inspH / 2 - 40, inspW, inspH, inspR, img);
    const desc = isMod ? MOD_DESC[inspectedCard.card.type] : CARD_DESC[inspectedCard.card.type];
    if (desc) {
      const ty = cy + inspH / 2 - 30;
      ctx.textAlign = "center";
      ctx.font = "bold 18px " + FONT; ctx.fillStyle = "#fff";
      ctx.fillText(desc.name, cx, ty);
      if (!isMod && inspectedCard.card.color >= 0) {
        ctx.font = "13px " + FONT; ctx.fillStyle = "#aaa";
        ctx.fillText(({ 0: "Renaissance", 1: "Modern", 2: "Exotic" })[inspectedCard.card.color] || "", cx, ty + 18);
      }
      if (!isMod) {
        ctx.font = "bold 14px " + FONT;
        ctx.fillStyle = inspectedCard.card.value >= 0 ? "#2ecc71" : "#e74c3c";
        ctx.fillText("Base: " + (inspectedCard.card.value >= 0 ? "+" : "") + inspectedCard.card.value, cx, ty + 36);
      }
      ctx.font = "13px " + FONT; ctx.fillStyle = "#ccc"; ctx.textAlign = "center";
      const descLines = desc.desc.split("\n");
      let lineY = ty + (isMod ? 24 : 54);
      for (const line of descLines) {
        ctx.fillText(line, cx, lineY);
        lineY += 18;
      }
    }
    ctx.font = "12px " + FONT; ctx.fillStyle = "#888"; ctx.textAlign = "center";
    ctx.fillText("Tap to dismiss", cx, canvas.height - 30);
  }

  // --- Modifier reveal overlay ---
  if (modRevealCard) {
    ctx.fillStyle = "rgba(0,0,0,0.7)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const cx = canvas.width / 2, cy = canvas.height / 2;
    const rw = 180, rh = 254;
    const img = modImages[modRevealCard.sprite];
    if (img && img.complete) clipDraw(cx - rw / 2, cy - rh / 2, rw, rh, 10, img);
    // Name
    const desc = MOD_DESC[modRevealCard.type];
    if (desc) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.font = "bold 32px " + FONT_TITLE;
      ctx.fillStyle = "#f1c40f";
      ctx.shadowColor = "#f1c40f"; ctx.shadowBlur = 20;
      ctx.fillText(desc.name.toUpperCase(), cx, cy - rh / 2 - 20);
      ctx.shadowBlur = 0;
      ctx.font = "600 16px " + FONT;
      ctx.fillStyle = "#ddd";
      ctx.fillText(desc.desc.split("\n")[0], cx, cy + rh / 2 + 30);
      ctx.restore();
    }
  }

  // Particles on top of everything
  drawParticles();

  // --- Scoring preview overlay on hover (above everything) ---
  if (!cinePlaying && hoverCard && !hoverCard.isMod && !modTargeting) {
    for (const vr of [0, 2]) {
      const dr = dataRow(vr);
      for (let sl = 0; sl < ROW_SLOTS; sl++) {
        const card = s.rows[dr] ? s.rows[dr][sl] : null;
        if (!card || card.id !== hoverCard.card.id) continue;
        const oppDr = dr === 0 ? 2 : 0;
        const preview = previewScoring(s.rows[dr], s.rows[oppDr], sl);

        for (const dSlot of preview.discardedSlots) {
          if (s.rows[dr][dSlot]) {
            const r = getSlotRect(vr, dSlot);
            ctx.globalAlpha = 0.4;
            ctx.fillStyle = "#000";
            roundRect(r.x, r.y, cW, cH, cR); ctx.fill();
            ctx.globalAlpha = 0.7;
            ctx.strokeStyle = "#e74c3c"; ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(r.x + 10 * scale, r.y + 10 * scale);
            ctx.lineTo(r.x + cW - 10 * scale, r.y + cH - 10 * scale);
            ctx.moveTo(r.x + cW - 10 * scale, r.y + 10 * scale);
            ctx.lineTo(r.x + 10 * scale, r.y + cH - 10 * scale);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }

        for (const [oSlot, ov] of preview.slotOverlays) {
          const r = getSlotRect(vr, oSlot);
          if (ov.label !== "discarded") {
            ctx.globalAlpha = 0.2;
            ctx.fillStyle = ov.color === "green" ? "#2ecc71" : "#e74c3c";
            roundRect(r.x, r.y, cW, cH, cR); ctx.fill();
            ctx.globalAlpha = 1;
          }
          if (ov.value !== 0 && ov.label !== "discarded") {
            drawChipBadge(r.x + cW / 2, r.y - 24 * scale, ov.value);
          }
        }
      }
    }
  }

  // Close screen shake transform
  ctx.restore();

  // Keep rendering if anything is animating
  if (tweens.length > 0 || cinePlaying || scoringOverlay || floatingTexts.length > 0 || shakenCard || liftedCard || particles.length > 0 || screenShakeAmount > 0.5 || scoreShake[0] > 0.5 || scoreShake[1] > 0.5 || modRevealCard || modTargeting || inspectedCard || state._modOverlayActive || (hoverSlide > 0.01 && hoverSlide < 0.99)) {
    requestAnimationFrame(render);
  }
}

function drawScoringOverlay() {
  if (!scoringOverlay || !scoringOverlay.roundTotal) return;
  const rt = scoringOverlay.roundTotal;

  // Spawn particles once when overlay appears
  if (!scoringOverlay._particled) {
    scoringOverlay._particled = true;
    addScreenShake(10);
    spawnParticleBurst(canvas.width / 2, canvas.height / 2 - 60, 40, "#f1c40f", 5);
  }

  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cx = canvas.width / 2, cy = canvas.height / 2;

  // Pulsing glow behind title
  const pulse = 0.6 + 0.4 * Math.sin(performance.now() * 0.004);
  ctx.save();
  ctx.shadowColor = "#f1c40f";
  ctx.shadowBlur = 30 * pulse;
  ctx.textAlign = "center";
  ctx.font = "bold 40px " + FONT_TITLE;
  ctx.fillStyle = "#f1c40f";
  ctx.fillText(`ROUND ${rt.round}`, cx, cy - 70);
  ctx.restore();

  // Scores in big chunky style
  ctx.font = "bold 28px " + FONT_TITLE;
  ctx.textAlign = "center";

  // Your score
  ctx.save();
  ctx.shadowColor = "#2ecc71"; ctx.shadowBlur = 15;
  ctx.fillStyle = "#2ecc71";
  ctx.fillText(`YOU  +${rt.you}`, cx, cy - 15);
  ctx.restore();
  ctx.font = "600 18px " + FONT;
  ctx.fillStyle = "#aaa";
  ctx.fillText(`Total: ${rt.cumYou}`, cx, cy + 12);

  // Opponent score
  ctx.font = "bold 28px " + FONT_TITLE;
  ctx.save();
  ctx.shadowColor = "#e74c3c"; ctx.shadowBlur = 15;
  ctx.fillStyle = "#e74c3c";
  ctx.fillText(`OPP  +${rt.opp}`, cx, cy + 50);
  ctx.restore();
  ctx.font = "600 18px " + FONT;
  ctx.fillStyle = "#aaa";
  ctx.fillText(`Total: ${rt.cumOpp}`, cx, cy + 77);

  // Lead indicator
  ctx.font = "bold 22px " + FONT_TITLE;
  if (rt.cumYou > rt.cumOpp) { ctx.fillStyle = "#2ecc71"; ctx.fillText("YOU LEAD", cx, cy + 115); }
  else if (rt.cumOpp > rt.cumYou) { ctx.fillStyle = "#e74c3c"; ctx.fillText("OPPONENT LEADS", cx, cy + 115); }
  else { ctx.fillStyle = "#f1c40f"; ctx.fillText("TIED", cx, cy + 115); }
}

function drawHoverPanel() {
  const panelW = 280, panelH = 360, margin = 16;
  const slideOffset = (1 - hoverSlide) * (panelW + margin);
  const px = canvas.width - panelW - margin + slideOffset;
  const py = canvas.height / 2 - panelH / 2;

  // Panel background
  ctx.save();
  ctx.globalAlpha = hoverSlide * 0.95;
  ctx.fillStyle = "rgba(20,20,30,0.92)";
  ctx.beginPath();
  ctx.roundRect(px, py, panelW, panelH, 12);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  ctx.stroke();

  const c = hoverCardLast.card, isMod = hoverCardLast.isMod;
  const cardW = isMod ? 100 : 120, cardH = isMod ? 141 : 170;
  const cardX = px + panelW / 2 - cardW / 2, cardY = py + 16;
  if (isMod) { const img = modImages[c.sprite]; if (img && img.complete) clipDraw(cardX, cardY, cardW, cardH, 6, img); }
  else { const img = cardImages[c.sprite]; if (img && img.complete) clipDraw(cardX, cardY, cardW, cardH, 6, img); }

  const tx = px + 16, ty = cardY + cardH + 16;
  const desc = isMod ? MOD_DESC[c.type] : CARD_DESC[c.type];
  if (desc) {
    ctx.fillStyle = "#fff"; ctx.font = "bold 18px " + FONT; ctx.textAlign = "left";
    ctx.fillText(desc.name, tx, ty + 16);
    let infoY = ty + 16;
    if (!isMod && c.color >= 0) {
      infoY += 20;
      ctx.font = "13px " + FONT; ctx.fillStyle = "#aaa";
      ctx.fillText(({ 0: "Renaissance", 1: "Modern", 2: "Exotic" })[c.color] || "", tx, infoY);
    }
    if (!isMod) {
      infoY += 22;
      ctx.font = "bold 14px " + FONT;
      ctx.fillStyle = c.value >= 0 ? "#2ecc71" : "#e74c3c";
      ctx.fillText(`Base: ${c.value >= 0 ? "+" : ""}${c.value}`, tx, infoY);
    }
    infoY += 22;
    ctx.font = "13px " + FONT; ctx.fillStyle = "#ccc"; ctx.textAlign = "left";
    wrapText(desc.desc, tx, infoY, panelW - 32, 18);
  }
  ctx.restore();
}

// ============================================================
// INPUT
// ============================================================
function pointInRect(px, py, r) { return r && px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h; }

function findCardAt(mx, my) {
  for (const vr of [0, 2]) {
    const dr = dataRow(vr);
    for (let sl = 0; sl < ROW_SLOTS; sl++) {
      const card = state.rows[dr][sl];
      if (card && pointInRect(mx, my, getSlotRect(vr, sl))) return { card, isMod: false };
    }
  }
  for (let i = state.middle.length - 1; i >= 0; i--)
    if (pointInRect(mx, my, getMiddleCardRect(i))) return { card: state.middle[i], isMod: false };
  for (let i = 0; i < (state.modHand || []).length; i++)
    if (pointInRect(mx, my, getModHandRect(i))) return { card: state.modHand[i], isMod: true };
  for (let i = (state.discard || []).length - 1; i >= 0; i--)
    if (pointInRect(mx, my, getDiscardRect(i))) return { card: state.discard[i], isMod: false };
  return null;
}

canvas.addEventListener("mousedown", (e) => {
  if (cinePlaying) return;
  const mx = e.clientX, my = e.clientY;

  // Ready button
  if (state._readyBtn && pointInRect(mx, my, state._readyBtn)) {
    ws.send(JSON.stringify({ type: "ready" }));
    return;
  }

  // Cancel targeting on right-click
  if (modTargeting && e.button === 2) { cancelModTargeting(); return; }

  // Targeting mode — click on board cards
  if (modTargeting && e.button === 0) {
    for (const vr of [0, 2]) {
      const dr = dataRow(vr);
      for (let sl = 0; sl < 8; sl++) {
        if (!state.rows[dr][sl]) continue;
        if (pointInRect(mx, my, getSlotRect(vr, sl))) {
          if (handleModTargetClick(vr, sl)) return;
        }
      }
    }
    // Clicked nothing valid — cancel
    cancelModTargeting();
    return;
  }

  if (state._skipBtn && pointInRect(mx, my, state._skipBtn)) { ws.send(JSON.stringify({ type: "skip_modifier" })); return; }

  // Click modifier card to start targeting
  if (isModPhase() && isMyTurn() && e.button === 0) {
    for (let i = 0; i < (state.modHand || []).length; i++) {
      if (pointInRect(mx, my, getModHandRect(i))) {
        startModTargeting(state.modHand[i]);
        return;
      }
    }
  }

  if (isPickingPhase() && isMyTurn() && e.button === 0) {
    // If a card is already selected, clicking a valid slot places it
    if (selectedCard) {
      for (const vr of [0, 2]) {
        const dr = dataRow(vr);
        for (let sl = 0; sl < ROW_SLOTS; sl++) {
          if (state.rows[dr][sl] !== null) continue;
          if (pointInRect(mx, my, getSlotRect(vr, sl))) {
            ws.send(JSON.stringify({ type: "place", cardId: selectedCard.card.id, row: dr, slot: sl }));
            selectedCard = null; canvas.style.cursor = "default"; render(); return;
          }
        }
      }
      // Clicked somewhere invalid — deselect
      selectedCard = null; render(); return;
    }
    // Click a middle card to select it
    for (let i = state.middle.length - 1; i >= 0; i--) {
      const r = getMiddleCardRect(i);
      if (pointInRect(mx, my, r)) {
        selectedCard = { card: state.middle[i], index: i };
        render(); return;
      }
    }
  } else if (selectedCard) {
    // Clicking outside picking context deselects
    selectedCard = null; render();
  }
});

canvas.addEventListener("contextmenu", (e) => { e.preventDefault(); });

canvas.addEventListener("mousemove", (e) => {
  mouseX = e.clientX; mouseY = e.clientY;
  if (selectedCard) { requestAnimationFrame(render); }
  if (cinePlaying) { canvas.style.cursor = "default"; return; }
  if (state._readyBtn && pointInRect(mouseX, mouseY, state._readyBtn)) { canvas.style.cursor = "pointer"; return; }
  if (state._skipBtn && pointInRect(mouseX, mouseY, state._skipBtn)) { canvas.style.cursor = "pointer"; return; }
  if (isModPhase() && isMyTurn()) for (let i = 0; i < (state.modHand || []).length; i++)
    if (pointInRect(mouseX, mouseY, getModHandRect(i))) { canvas.style.cursor = "pointer"; return; }
  let overMiddle = false;
  if (isPickingPhase() && isMyTurn() && !selectedCard) for (let i = 0; i < state.middle.length; i++)
    if (pointInRect(mouseX, mouseY, getMiddleCardRect(i))) { overMiddle = true; break; }
  const found = selectedCard ? null : findCardAt(mouseX, mouseY);
  const changed = (found && !hoverCard) || (!found && hoverCard) || (found && hoverCard && found.card.id !== hoverCard.card.id);
  hoverCard = found;
  if (changed) requestAnimationFrame(render);
  canvas.style.cursor = selectedCard ? "crosshair" : overMiddle ? "pointer" : found ? "help" : "default";
});

// Right-click cancels card selection
canvas.addEventListener("mouseup", (e) => {
  if (e.button === 2 && selectedCard) {
    selectedCard = null; render();
  }
});

// ============================================================
// TOUCH INPUT
// ============================================================
function handleTap(mx, my) {
  // Ready button
  if (state._readyBtn && pointInRect(mx, my, state._readyBtn)) {
    ws.send(JSON.stringify({ type: "ready" }));
    return;
  }

  // Skip button
  if (state._skipBtn && pointInRect(mx, my, state._skipBtn)) {
    ws.send(JSON.stringify({ type: "skip_modifier" }));
    return;
  }

  // If inspected card is showing, dismiss it first, then check if tap was on actionable element
  if (inspectedCard) {
    inspectedCard = null;
    // Still check if tap hit something actionable below
    // Fall through to other checks
  }

  // Mobile mod overlay: tap a mod card to start targeting
  if (state._modOverlayActive && state._modOverlayRects) {
    const modSrc = cinePlaying ? (pendingState || state) : state;
    const mh = modSrc.modHand || [];
    for (const rect of state._modOverlayRects) {
      if (pointInRect(mx, my, rect)) {
        startModTargeting(mh[rect.idx]);
        render();
        return;
      }
    }
  }

  // Modifier targeting mode
  if (modTargeting) {
    for (const vr of [0, 2]) {
      const dr = dataRow(vr);
      for (let sl = 0; sl < 8; sl++) {
        if (!state.rows[dr][sl]) continue;
        if (pointInRect(mx, my, getSlotRect(vr, sl))) {
          if (handleModTargetClick(vr, sl)) return;
        }
      }
    }
    // Tapped nothing valid — cancel
    cancelModTargeting();
    return;
  }

  // Modifier phase: tap a mod card (non-overlay, i.e. desktop-sized hand)
  if (isModPhase() && isMyTurn() && !state._modOverlayActive) {
    for (let i = 0; i < (state.modHand || []).length; i++) {
      if (pointInRect(mx, my, getModHandRect(i))) {
        startModTargeting(state.modHand[i]);
        return;
      }
    }
  }

  // Picking phase
  if (isPickingPhase() && isMyTurn()) {
    // If a card is selected, tap a valid slot to place it
    if (selectedCard) {
      for (const vr of [0, 2]) {
        const dr = dataRow(vr);
        for (let sl = 0; sl < ROW_SLOTS; sl++) {
          if (state.rows[dr][sl] !== null) continue;
          if (pointInRect(mx, my, getSlotRect(vr, sl))) {
            ws.send(JSON.stringify({ type: "place", cardId: selectedCard.card.id, row: dr, slot: sl }));
            selectedCard = null; render(); return;
          }
        }
      }
      // Tapped somewhere invalid — deselect
      selectedCard = null; render(); return;
    }
    // Tap a middle card to select it
    const middleSrc = cinePlaying ? state.middle : state.middle;
    for (let i = middleSrc.length - 1; i >= 0; i--) {
      if (pointInRect(mx, my, getMiddleCardRect(i))) {
        selectedCard = { card: middleSrc[i], index: i };
        render(); return;
      }
    }
  } else if (selectedCard) {
    selectedCard = null; render(); return;
  }

  // Otherwise: inspect card at tap position
  const found = findCardAt(mx, my);
  if (found) {
    inspectedCard = found;
    render();
  }
}

function handleDragDrop(mx, my) {
  if (!selectedCard) return;
  // Try to find a valid slot under position
  for (const vr of [0, 2]) {
    const dr = dataRow(vr);
    for (let sl = 0; sl < ROW_SLOTS; sl++) {
      if (state.rows[dr][sl] !== null) continue;
      if (pointInRect(mx, my, getSlotRect(vr, sl))) {
        ws.send(JSON.stringify({ type: "place", cardId: selectedCard.card.id, row: dr, slot: sl }));
        selectedCard = null; render(); return;
      }
    }
  }
  // No valid slot — deselect
  selectedCard = null; render();
}

canvas.addEventListener("touchstart", (e) => {
  e.preventDefault();
  const t = e.touches[0];
  touchStartX = t.clientX;
  touchStartY = t.clientY;
  touchMoved = false;
  mouseX = t.clientX;
  mouseY = t.clientY;
}, { passive: false });

canvas.addEventListener("touchmove", (e) => {
  e.preventDefault();
  const t = e.touches[0];
  const dx = t.clientX - touchStartX, dy = t.clientY - touchStartY;
  if (Math.abs(dx) > 8 || Math.abs(dy) > 8) touchMoved = true;
  mouseX = t.clientX;
  mouseY = t.clientY;
  if (selectedCard) requestAnimationFrame(render);
}, { passive: false });

canvas.addEventListener("touchend", (e) => {
  e.preventDefault();
  if (cinePlaying) return;

  if (!touchMoved) {
    handleTap(mouseX, mouseY);
  } else if (selectedCard) {
    handleDragDrop(mouseX, mouseY);
  }
}, { passive: false });

// ============================================================
// INIT
// ============================================================
recalcScale();
resize();
