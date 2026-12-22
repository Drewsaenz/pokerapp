// Practice table: hero plays full hands against 8 bots.
// Bot decisions live in bots.js; this file runs the table, the hand and the UI.

// ===== TABLE CONFIG =====

const HERO_SEAT = 0;
// Seats after the blinds, earliest first. Short-handed tables drop the earliest ones,
// so a 6-handed table runs LJ, HJ, CO, BTN, SB, BB and uses those seats' ranges.
const EARLY_TO_LATE = ["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO"];
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 9;
const PREFLOP_ORDER = ["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN", "SB", "BB"];
const POSTFLOP_ORDER = ["SB", "BB", "UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN"];
const STREET_LABELS = { preflop: "Pre-flop", flop: "Flop", turn: "Turn", river: "River" };

const BOT_NAMES = [
  "Rosa", "Dmitri", "Kenji", "Amara", "Theo", "Lucia", "Marcus", "Priya", "Sven", "Ines",
  "Olu", "Hana", "Rafa", "Mei", "Jonah", "Zara", "Tomas", "Leni", "Bo", "Carmen"
];

const CASH_BLINDS = { sb: 1, bb: 2, ante: 0 };
const TOURNEY_START = 20000;
// Big-blind ante from level 4
const TOURNEY_LEVELS = [
  { sb: 100, bb: 200, ante: 0 }, { sb: 150, bb: 300, ante: 0 }, { sb: 200, bb: 400, ante: 0 },
  { sb: 250, bb: 500, ante: 500 }, { sb: 300, bb: 600, ante: 600 }, { sb: 400, bb: 800, ante: 800 },
  { sb: 500, bb: 1000, ante: 1000 }, { sb: 600, bb: 1200, ante: 1200 }, { sb: 800, bb: 1600, ante: 1600 },
  { sb: 1000, bb: 2000, ante: 2000 }, { sb: 1500, bb: 3000, ante: 3000 }, { sb: 2000, bb: 4000, ante: 4000 }
];

const table = {
  settings: null,
  players: [],
  button: 0,
  handNo: 0,
  level: 0,
  handsAtLevel: 0,
  hand: null,
  viewing: null,
  sessionHands: [],
  running: false,
  over: false,
  topUps: 0,
  usedNames: new Set(),
  notice: ""
};

let pendingHero = null;

// ===== HELPERS =====

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function $(id) {
  return document.getElementById(id);
}

function el(tag, className, text) {
  var node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Amounts show in big blinds or in dollars (chips in tournaments), per the player's choice.
// Hand histories for Claude always use big blinds.
// Dollars by default (v45); a "bb" choice is remembered under a new key so older saved choices don't override it
let displayUnit = "money";
let historyMode = false;
try { if (localStorage.getItem("pokerapp.unit2") === "bb") displayUnit = "bb"; } catch (e) { /* default to $ */ }

function bbText(chips, bb) {
  var v = Math.round((chips / bb) * 10) / 10;
  return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + "bb";
}

function showMoney() {
  return displayUnit === "money" && !historyMode;
}

function fmtBB(chips, bb) {
  return showMoney() ? fmtChips(Math.round(chips)) : bbText(chips, bb);
}

function fmtChips(chips) {
  var money = table.settings && isCash();
  return (money ? "$" : "") + chips.toLocaleString("en-US");
}

function signedBB(chips, bb) {
  if (chips === 0) return "±0bb";
  return (chips > 0 ? "+" : "−") + fmtBB(Math.abs(chips), bb);
}

function cardText(card, ascii) {
  var suit = ascii ? ["s", "h", "d", "c"][card.suit] : SUITS[card.suit].sym;
  return (ascii ? RANKS[card.rank] : faceRank(card.rank)) + suit;
}

function cardsText(cards, ascii) {
  return cards.map(function (c) { return cardText(c, ascii); }).join(" ");
}

function players() {
  return table.players;
}

function seatCount() {
  return table.players.length || MAX_PLAYERS;
}

// Positions by seats clockwise from the button
function positionsFor(n) {
  return ["BTN", "SB", "BB"].concat(EARLY_TO_LATE.slice(MAX_PLAYERS - n));
}

function positionOf(seat) {
  var n = seatCount();
  return positionsFor(n)[(seat - table.button + n) % n];
}

// Seats in acting order for a street, skipping positions this table size doesn't have
function actingOrder(street) {
  return (street === "preflop" ? PREFLOP_ORDER : POSTFLOP_ORDER).map(seatOfPos).filter(function (s) { return s >= 0; });
}

// "Your seat" practice setting: put the button wherever the hero lands in that position.
// Seats this table size doesn't have (UTG at 6-handed) fall back to first to act.
function fixedSeatButton(pos) {
  var n = seatCount();
  var order = positionsFor(n);
  var idx = order.indexOf(pos);
  if (idx < 0) idx = n > 3 ? 3 : 0;
  return (HERO_SEAT - idx + n) % n;
}

function seatOfPos(pos) {
  var n = seatCount();
  var idx = positionsFor(n).indexOf(pos);
  return idx < 0 ? -1 : (table.button + idx) % n;
}

// Antes are dead money: in the pot, but not part of anyone's bet
function potTotal() {
  var dead = table.hand ? table.hand.dead : 0;
  return players().reduce(function (sum, p) { return sum + p.total; }, dead);
}

function liveCount() {
  return players().filter(function (p) { return !p.folded; }).length;
}

function activeCount() {
  return players().filter(function (p) { return !p.folded && !p.allIn; }).length;
}

function canAct(p) {
  return !p.folded && !p.allIn && p.stack > 0;
}

function botDelay() {
  var hero = players()[HERO_SEAT];
  if (hero.folded) return 90;
  // A replay skips ahead to your first decision
  if (table.replaying && table.hand && !table.hand.heroActed) return 30;
  return table.settings.speed === "fast" ? 220 : 650;
}

// ===== DECK & HAND EVALUATION =====

function shuffledDeck() {
  var deck = [];
  for (var r = 0; r < 13; r++) for (var s = 0; s < 4; s++) deck.push({ rank: r, suit: s });
  for (var i = deck.length - 1; i > 0; i--) {
    var j = Math.floor(rand() * (i + 1));
    var t = deck[i]; deck[i] = deck[j]; deck[j] = t;
  }
  return deck;
}

const RANK_WORDS = ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Jack", "Queen", "King", "Ace"];
const RANK_PLURAL = ["Twos", "Threes", "Fours", "Fives", "Sixes", "Sevens", "Eights", "Nines", "Tens", "Jacks", "Queens", "Kings", "Aces"];

// Highest card of a 5-card straight in the set, or -1. Ace plays low in the wheel.
function straightHigh(rankSet) {
  for (var hi = 12; hi >= 3; hi--) {
    var ok = true;
    for (var k = 0; k < 5; k++) {
      var r = hi - k;
      if (!rankSet.has(r < 0 ? 12 : r)) { ok = false; break; }
    }
    if (ok) return hi;
  }
  return -1;
}

// Best hand from 3-7 cards: score is [category, tiebreakers...], compared left to right
function evaluateHand(cards) {
  var counts = new Array(13).fill(0);
  var bySuit = [[], [], [], []];
  cards.forEach(function (c) { counts[c.rank]++; bySuit[c.suit].push(c.rank); });
  var rankSet = new Set(cards.map(function (c) { return c.rank; }));
  var uniqueDesc = Array.from(rankSet).sort(function (a, b) { return b - a; });

  function kickers(exclude, n) {
    return uniqueDesc.filter(function (r) { return exclude.indexOf(r) === -1; }).slice(0, n);
  }
  function made(cat, ranks, name) {
    return { score: [cat].concat(ranks), name: name };
  }

  var flush = bySuit.find(function (s) { return s.length >= 5; });
  if (flush) {
    var sf = straightHigh(new Set(flush));
    if (sf >= 0) return made(8, [sf], "Straight Flush, " + RANK_WORDS[sf] + "-high");
  }

  var groups = [];
  for (var r = 12; r >= 0; r--) if (counts[r]) groups.push({ r: r, n: counts[r] });
  groups.sort(function (a, b) { return b.n - a.n || b.r - a.r; });

  if (groups[0].n === 4) {
    return made(7, [groups[0].r].concat(kickers([groups[0].r], 1)), "Four of a Kind, " + RANK_PLURAL[groups[0].r]);
  }
  if (groups[0].n === 3 && groups[1] && groups[1].n >= 2) {
    return made(6, [groups[0].r, groups[1].r],
      "Full House, " + RANK_PLURAL[groups[0].r] + " full of " + RANK_PLURAL[groups[1].r]);
  }
  if (flush) {
    var top = flush.slice().sort(function (a, b) { return b - a; }).slice(0, 5);
    return made(5, top, "Flush, " + RANK_WORDS[top[0]] + "-high");
  }
  var st = straightHigh(rankSet);
  if (st >= 0) return made(4, [st], "Straight, " + RANK_WORDS[st] + "-high");
  if (groups[0].n === 3) {
    return made(3, [groups[0].r].concat(kickers([groups[0].r], 2)), "Three of a Kind, " + RANK_PLURAL[groups[0].r]);
  }
  if (groups[0].n === 2 && groups[1] && groups[1].n === 2) {
    var hiPair = groups[0].r, loPair = groups[1].r;
    return made(2, [hiPair, loPair].concat(kickers([hiPair, loPair], 1)),
      "Two Pair, " + RANK_PLURAL[hiPair] + " and " + RANK_PLURAL[loPair]);
  }
  if (groups[0].n === 2) {
    return made(1, [groups[0].r].concat(kickers([groups[0].r], 3)), "Pair of " + RANK_PLURAL[groups[0].r]);
  }
  return made(0, kickers([], 5), "High Card, " + RANK_WORDS[uniqueDesc[0]]);
}

function compareScore(a, b) {
  for (var i = 0; i < Math.max(a.length, b.length); i++) {
    var d = (a[i] === undefined ? -1 : a[i]) - (b[i] === undefined ? -1 : b[i]);
    if (d !== 0) return d;
  }
  return 0;
}

// Split total contributions into a main pot and side pots by all-in level
function buildPots() {
  var ps = players();
  var levels = Array.from(new Set(ps.map(function (p) { return p.total; }).filter(function (t) { return t > 0; })))
    .sort(function (a, b) { return a - b; });
  var pots = [];
  var prev = 0;
  levels.forEach(function (lvl) {
    var amount = 0;
    ps.forEach(function (p) { amount += Math.min(p.total, lvl) - Math.min(p.total, prev); });
    var eligible = [];
    ps.forEach(function (p, seat) { if (!p.folded && p.total >= lvl) eligible.push(seat); });
    prev = lvl;
    var last = pots[pots.length - 1];
    if (!eligible.length && last) { last.amount += amount; return; }
    if (last && last.eligible.join() === eligible.join()) { last.amount += amount; return; }
    pots.push({ amount: amount, eligible: eligible });
  });
  // Dead money above every live player's contribution goes to the last contested pot
  for (var i = pots.length - 1; i > 0; i--) {
    if (!pots[i].eligible.length) { pots[i - 1].amount += pots[i].amount; pots.splice(i, 1); }
  }
  if (pots.length) pots[0].amount += table.hand.dead;
  return pots;
}

// ===== SETTINGS & SESSION =====

function readSettings() {
  return {
    mode: $("set-mode").value,
    cashDepth: parseInt($("set-depth").value, 10),
    levelLength: parseInt($("set-level").value, 10),
    tableSize: $("set-size").value,
    speed: $("set-speed").value,
    seat: $("set-seat").value,
    mood: $("set-mood").value
  };
}

function isCash() {
  return !table.settings || table.settings.mode !== "tournament";
}

function isLive() {
  return !!table.settings && table.settings.mode === "live";
}

function modeLabel(stage, mode) {
  return mode === "live" ? "Live $1/2" : GAME_STAGES[stage].label;
}

// Live card-room bots buy in for $200-$300 (the room's max)
function botBuyIn() {
  if (!isLive()) return startingStack();
  return randomInt(100, 150) * CASH_BLINDS.bb;
}

// Sitting down at a live game that's been running: about a third of the table has already
// won, some of them $500 or more. Buy-ins and reloads are still capped at $300.
function liveSeatStack() {
  var roll = Math.random();
  if (roll < 0.15) return randomInt(250, 450) * CASH_BLINDS.bb;
  if (roll < 0.35) return randomInt(155, 245) * CASH_BLINDS.bb;
  return botBuyIn();
}

function syncSettingsVisibility() {
  var cash = $("set-mode").value !== "tournament";
  $("field-depth").hidden = !cash;
  $("field-level").hidden = cash;
  $("field-mood").hidden = $("set-mode").value !== "live";
}

// Live table mood: "passive", "typical", "wild" or "action" (the streamed nit-game tables)
function liveMood() {
  return (table.settings && table.settings.mood) || "typical";
}

function blinds() {
  if (isCash()) return CASH_BLINDS;
  return TOURNEY_LEVELS[Math.min(table.level, TOURNEY_LEVELS.length - 1)];
}

function startingTableSize() {
  var size = table.settings.tableSize;
  if (size === "varies") return randomInt(5, MAX_PLAYERS);
  return parseInt(size, 10) || MAX_PLAYERS;
}

// In a "varies" cash game, players leave and sit down between hands, like a real card room
function tableChurn() {
  var notes = [];
  var n = seatCount();
  if (n > 4 && rand() < 0.12) {
    var leave = randomInt(1, n - 1);
    var gone = table.players[leave];
    table.players.splice(leave, 1);
    table.usedNames.delete(gone.name);
    if (leave < table.button) table.button -= 1;
    table.button = table.button % table.players.length;
    notes.push(gone.name + " leaves the table.");
  } else if (n < MAX_PLAYERS && rand() < 0.15) {
    var at = randomInt(1, n);
    var fresh = makePlayer(nextBotName(), botBuyIn(), false);
    table.players.splice(at, 0, fresh);
    if (at <= table.button) table.button += 1;
    notes.push(fresh.name + " sits down.");
  }
  if (notes.length) notes.push("Now " + table.players.length + "-handed.");
  return notes;
}

function startingStack() {
  return isCash() ? table.settings.cashDepth * CASH_BLINDS.bb : TOURNEY_START;
}

function currentStage() {
  if (isCash()) return "cash";
  if (table.level <= 2) return "early";
  if (table.level <= 6) return "mid";
  if (table.level <= 9) return "late";
  return "final";
}

function nextBotName() {
  var free = BOT_NAMES.filter(function (n) { return !table.usedNames.has(n); });
  if (!free.length) { table.usedNames.clear(); free = BOT_NAMES.slice(); }
  var name = pick(free);
  table.usedNames.add(name);
  return name;
}

function makePlayer(name, stack, isHero) {
  return {
    name: name, stack: stack, isHero: isHero, cards: [], folded: false, allIn: false,
    bet: 0, total: 0, startStack: stack, pos: "", lastAction: "", shown: false, won: 0,
    style: isHero ? null : randomStyle(isLive(), liveMood()), range: null, aggr: 0
  };
}

function newSession() {
  if (table.running) return;
  table.replaying = null;
  table.replaySaved = null;
  table.justUndid = false;
  table.reads = {};
  table.readScore = { guesses: 0, correct: 0 };
  closeReadCard();
  table.settings = readSettings();
  table.level = 0;
  table.handsAtLevel = 0;
  table.handNo = 0;
  table.sessionHands = [];
  table.over = false;
  table.topUps = 0;
  table.usedNames = new Set();
  table.notice = "";
  var start = startingStack();
  table.players = [];
  var size = startingTableSize();
  for (var i = 0; i < size; i++) {
    table.players.push(i === HERO_SEAT ? makePlayer("You", start, true) : makePlayer(nextBotName(), isLive() ? liveSeatStack() : botBuyIn(), false));
  }
  table.button = randomInt(0, size - 1);
  $("session-review-out").replaceChildren();
  startSessionRecord();
  saveTable();
  renderProgress();
  renderSetupHint();
  renderUnitToggle();
  playHand();
}

// Reloads, replacements and blind levels between hands
function betweenHands() {
  var notes = [];
  var start = startingStack();
  var cash = isCash();
  var alive = players().filter(function (p) { return p.stack > 0; });
  var avg = alive.length ? Math.round(alive.reduce(function (s, p) { return s + p.stack; }, 0) / alive.length / 100) * 100 : start;

  players().forEach(function (p, seat) {
    if (p.isHero) return;
    if (cash && p.stack < start * 0.4) {
      p.stack = botBuyIn();
      notes.push(p.name + " reloads to " + fmtBB(p.stack, CASH_BLINDS.bb) + ".");
    } else if (!cash && p.stack === 0) {
      table.usedNames.delete(p.name);
      var fresh = makePlayer(nextBotName(), Math.max(avg, blinds().bb * 10), false);
      notes.push(p.name + " is out. " + fresh.name + " takes the seat.");
      table.players[seat] = fresh;
    }
  });

  if (!cash) {
    table.handsAtLevel += 1;
    if (table.handsAtLevel >= table.settings.levelLength) {
      table.level += 1;
      table.handsAtLevel = 0;
      var b = blinds();
      notes.push("Blinds up: " + b.sb + "/" + b.bb + (b.ante ? ", ante " + b.ante : "") + ".");
    }
  }
  if (cash && table.settings.tableSize === "varies") notes = notes.concat(tableChurn());
  table.button = (table.button + 1) % seatCount();
  table.notice = notes.join(" ");
}

// ===== HAND FLOW =====

function post(seat, amount, label) {
  var p = players()[seat];
  var paid = Math.min(amount, p.stack);
  p.stack -= paid;
  p.bet += paid;
  p.total += paid;
  if (p.stack === 0) p.allIn = true;
  record({ street: "preflop", seat: seat, type: "post", label: label, to: p.bet, add: paid, allIn: p.allIn });
}

function postAnte(seat, amount) {
  var p = players()[seat];
  var paid = Math.min(amount, p.stack);
  p.stack -= paid;
  table.hand.dead += paid;
  if (p.stack === 0) p.allIn = true;
  record({ street: "preflop", seat: seat, type: "post", label: "ante", to: 0, add: paid, allIn: p.allIn });
}

function record(action) {
  var p = players()[action.seat];
  action.name = p ? p.name : "";
  action.pos = p ? p.pos : "";
  action.isHero = p ? p.isHero : false;
  table.hand.actions.push(action);
}

function handNoForId() { return realTable().handNo; }

async function playHand() {
  if (table.running) return;
  if (!table.replaying && table.replaySaved) restoreAfterReplay();
  if (table.over) { renderAll(); return; }
  table.running = true;
  pendingHero = null;

  var replay = table.replaying;
  table.undoneNote = "";
  table.justUndid = false;
  undoArmed = false;
  var lock = table.settings.seat;
  if (!replay && lock && lock !== "rotate") table.button = fixedSeatButton(lock);
  var seed = replay ? replay.seed : Math.floor(Math.random() * 4294967296);
  randSource = seededRandom(seed);
  var b = blinds();
  var deck = shuffledDeck();
  players().forEach(function (p, seat) {
    var a = deck.pop(), c = deck.pop();
    p.cards = a.rank >= c.rank ? [a, c] : [c, a];
    p.folded = false; p.allIn = false; p.bet = 0; p.total = 0;
    p.startStack = p.stack; p.pos = positionOf(seat); p.lastAction = ""; p.shown = false; p.won = 0;
    p.range = { pct: 1, shove: false }; p.aggr = 0; p.probe = null;
  });

  var hero = players()[HERO_SEAT];
  table.hand = {
    no: ++table.handNo,
    mode: table.settings.mode,
    live: isLive(),
    straddle: 0,
    straddleSeat: null,
    stage: currentStage(),
    level: table.level,
    sb: b.sb, bb: b.bb, ante: b.ante,
    deck: deck,
    board: [],
    dead: 0,
    actions: [],
    seats: players().map(function (p) { return { name: p.name, pos: p.pos, stack: p.stack, isHero: p.isHero, style: p.style }; }),
    pfAggressor: null,
    heroPos: hero.pos,
    heroCards: hero.cards.slice(),
    heroHand: handNotation(hero.cards),
    checks: [],
    pendingCheck: null,
    vpip: false,
    results: [],
    showdown: [],
    heroNet: 0,
    notice: table.notice,
    sessionId: table.sessionId,
    uid: table.sessionId + "-" + handNoForId() + "-" + Math.random().toString(36).slice(2, 7),
    at: Date.now(),
    review: null,
    done: false,
    seed: seed,
    button: table.button,
    handsAtLevel: table.handsAtLevel,
    settings: Object.assign({}, table.settings),
    practice: !!replay,
    replayOf: replay ? replay.no : null,
    source: replay || null,
    heroActed: false,
    mood: isLive() ? liveMood() : null,
    unassisted: !hintsOn
  };
  table.viewing = table.hand;
  table.notice = "";

  if (b.ante) postAnte(seatOfPos("BB"), b.ante);
  post(seatOfPos("SB"), b.sb, "small blind");
  post(seatOfPos("BB"), b.bb, "big blind");
  // Live rooms: the first seat after the blinds sometimes posts a $5 straddle and acts last pre-flop
  var mood = liveMood();
  if (isLive() && seatCount() >= 4 && rand() < (mood === "wild" ? 0.45 : (mood === "passive" ? 0.18 : (mood === "action" ? 0.3 : 0.28)))) {
    var straddler = actingOrder("preflop")[0];
    // Mostly $5, sometimes $10 or $20, like the Lodge streams
    var roll = rand();
    var size = mood === "wild" ? Math.round(b.bb * (roll < 0.6 ? 2.5 : (roll < 0.85 ? 5 : 10)))
      : mood === "action" ? Math.round(b.bb * (roll < 0.7 ? 2.5 : (roll < 0.9 ? 5 : 10)))
      : Math.round(b.bb * (roll < 0.86 ? 2.5 : (roll < 0.94 ? 5 : 10)));
    if (players()[straddler].stack > size * 8) {
      table.hand.straddle = size;
      table.hand.straddleSeat = straddler;
      post(straddler, table.hand.straddle, "straddle");
    }
  }
  renderAll();

  await bettingRound("preflop");

  var streets = [["flop", 3], ["turn", 1], ["river", 1]];
  for (var i = 0; i < streets.length; i++) {
    if (liveCount() <= 1) break;
    var street = streets[i][0];
    for (var k = 0; k < streets[i][1]; k++) table.hand.board.push(deck.pop());
    players().forEach(function (p) { p.bet = 0; if (!p.folded && !p.allIn) p.lastAction = ""; });
    table.hand.actions.push({ street: street, type: "street", board: table.hand.board.slice(), pot: potTotal() });
    renderAll();
    await sleep(activeCount() >= 2 ? botDelay() : Math.max(botDelay(), 700));
    if (activeCount() >= 2) await bettingRound(street);
  }

  settle();
  randSource = Math.random;
  table.running = false;
  if (replay) table.replaying = null; // the real table comes back on the next deal
  else recordHand(table.hand);
  renderAll();
}

// ===== MISCLICK GUARD =====
// Off-chart pre-flop calls and raises, and anything over 25bb, take a second tap.
var guardArmed = null;
var guardOn = true;
try { guardOn = localStorage.getItem("pokerapp.guard") !== "off"; } catch (e) { /* default on */ }

function decisionKey(d) {
  return d.type + ":" + (d.to || "");
}

function guardReason(d) {
  if (!pendingHero || d.type === "fold" || d.type === "check") return null;
  var ctx = pendingHero.ctx;
  var me = players()[HERO_SEAT];
  var cost = d.type === "call" ? Math.min(ctx.toCall, me.stack) : d.to - me.bet;
  if (cost <= 0) return null;
  if (hintsOn && ctx.street === "preflop" && cost >= ctx.bb) {
    var chart = heroChartFor(ctx);
    if (chart && chart.action === "Fold") return "The chart says fold here.";
  }
  if (cost >= 25 * ctx.bb) return "That puts in " + fmtBB(cost, ctx.bb) + ".";
  return null;
}

// Button and keyboard path: the first tap on a guarded move arms it, the second plays it
function heroChoose(decision) {
  if (!pendingHero) return;
  var why = guardOn ? guardReason(decision) : null;
  if (why && guardArmed !== decisionKey(decision)) {
    guardArmed = decisionKey(decision);
    renderControls();
    return;
  }
  heroDecide(decision);
}

// ===== UNDO LAST HAND =====
// Takes back the most recent real hand: stacks, button and blinds go back to how they were
// before it, and it leaves your stats, saved hands and archive. Only until the next deal.
var undoArmed = false;

function lastRealHand() {
  return table.sessionHands[0] || null;
}

function canUndo() {
  var h = lastRealHand();
  return !!h && !table.justUndid && h.done && !h.practice && !table.running && !table.loading && h.button != null &&
    !!h.seats && h.no === realTable().handNo && saved.recent[0] === h;
}

function undoLastHand() {
  if (!canUndo()) return;
  if (table.replaySaved) restoreAfterReplay();
  var h = lastRealHand();
  table.button = h.button;
  table.players = h.seats.map(function (s) {
    var p = makePlayer(s.name, s.stack, s.isHero);
    p.style = s.style;
    if (!s.isHero) table.usedNames.add(s.name);
    return p;
  });
  table.players.forEach(function (p, seat) { p.pos = positionOf(seat); });
  if (h.mode === "tournament") {
    if (h.handsAtLevel != null) table.handsAtLevel = h.handsAtLevel;
    else if (table.level !== h.level) table.handsAtLevel = Math.max(0, table.settings.levelLength - 1);
    else table.handsAtLevel = Math.max(0, table.handsAtLevel - 1);
    table.level = h.level;
  }
  table.handNo = h.no - 1;
  table.over = false;
  table.notice = h.notice || "";

  table.sessionHands.shift();
  saved.recent.shift();
  var session = saved.sessions.find(function (x) { return x.id === h.sessionId; });
  if (session) {
    session.hands = Math.max(0, session.hands - 1);
    session.net = round1(session.net - h.heroNet / h.bb);
    if (h.vpip) session.vpip = Math.max(0, session.vpip - 1);
    var verdict = chartVerdict(h);
    if (verdict) {
      session.charted = Math.max(0, session.charted - 1);
      if (verdict !== "miss") session.onChart = Math.max(0, session.onChart - 1);
      if (h.unassisted) {
        session.soloCharted = Math.max(0, (session.soloCharted || 0) - 1);
        if (verdict !== "miss") session.soloOnChart = Math.max(0, (session.soloOnChart || 0) - 1);
        if (chartSaysPlay(h)) {
          session.soloPlay = Math.max(0, (session.soloPlay || 0) - 1);
          if (verdict !== "miss") session.soloPlayOk = Math.max(0, (session.soloPlayOk || 0) - 1);
        }
      }
    }
  }
  if (saved.curve.length) saved.curve.pop();
  archiveRemove(handKey(h), h.at);

  table.hand = null;
  table.viewing = table.sessionHands[0] || null;
  table.justUndid = true;
  table.undoneNote = "Hand " + h.no + " is undone: everyone's stacks are back to where they were before it, and it's out of your stats and saved hands.";
  undoArmed = false;
  saveTable();
  renderAll();
  renderPanel();
  renderSession();
  renderProgress();
}

// ===== READS & AVATARS =====
// Every bot gets a cartoon avatar drawn from its name (never from its style), and the player can hide
// the style labels and guess each bot's type from what it does at the table.
var typesHidden = false;
try { typesHidden = localStorage.getItem("pokerapp.types") === "hidden"; } catch (e) { /* default shown */ }
if (!table.reads) table.reads = {};
if (!table.readScore) table.readScore = { guesses: 0, correct: 0 };

function hashStr(s) {
  var x = 2166136261;
  for (var i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
  return x >>> 0;
}

function avatarSVG(name) {
  function pickFor(key, list) { return list[hashStr(name + "|" + key) % list.length]; }
  var bg = pickFor("bg", ["#3f7fc4", "#8a62c9", "#c2703d", "#3fae5f", "#b94848", "#2f8f8a", "#a3833a", "#5d6f82"]);
  var skin = pickFor("skin", ["#f3d2b3", "#e8b98f", "#d4a073", "#b7804f", "#8d5a36", "#603b24"]);
  var hair = pickFor("hair", ["#1f1a17", "#3b2a1e", "#6e4424", "#b5823f", "#bdb5aa", "#7a2e1e"]);
  var shirt = pickFor("shirt", ["#e9e4d8", "#2b2f36", "#d9862b", "#4b6fa8", "#7f3f6b", "#3b7d4a", "#c94f4f"]);
  var hat = pickFor("hat", ["#c94f4f", "#2b2f36", "#3f7fc4", "#e3b341", "#3b7d4a"]);
  var style = pickFor("style", ["short", "long", "bald", "bun", "curly", "spiky", "short", "long"]);
  var extra = pickFor("extra", ["none", "none", "glasses", "shades", "cap", "beanie", "headphones", "beard", "glasses", "cap"]);
  var s = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="20" fill="' + bg + '"/>';
  s += '<path d="M5 40 C7 30.5 33 30.5 35 40 Z" fill="' + shirt + '"/>';
  s += '<rect x="17" y="25" width="6" height="6" fill="' + skin + '"/>';
  if (style === "long") s += '<path d="M10.5 18 C9.5 6.5 30.5 6.5 29.5 18 L30 28 L25.5 28 L26 17 L14 17 L14.5 28 L10 28 Z" fill="' + hair + '"/>';
  s += '<ellipse cx="20" cy="19" rx="8.5" ry="9.5" fill="' + skin + '"/>';
  if (style === "short" || style === "bun") s += '<path d="M11.4 17.5 C10.6 8.5 29.4 8.5 28.6 17.5 C26 13 14 13 11.4 17.5 Z" fill="' + hair + '"/>';
  if (style === "bun") s += '<circle cx="20" cy="8" r="3.6" fill="' + hair + '"/>';
  if (style === "long") s += '<path d="M11.4 17 C10.6 8 29.4 8 28.6 17 C25 12.5 15 12.5 11.4 17 Z" fill="' + hair + '"/>';
  if (style === "curly") [12.5, 16, 20, 24, 27.5].forEach(function (cx, i) { s += '<circle cx="' + cx + '" cy="' + (i % 2 ? 10.5 : 12.5) + '" r="3.8" fill="' + hair + '"/>'; });
  if (style === "spiky") s += '<polygon points="11.4,16.5 12.5,8 15.5,12 17.5,5.5 20.5,10.5 23.5,5.5 25.5,10.5 28.5,8.5 28.6,16.5" fill="' + hair + '"/>';
  if (style === "bald") s += '<path d="M11.6 19 C11.4 16.5 12 15.5 12.6 15 L12.8 19 Z M28.4 19 C28.6 16.5 28 15.5 27.4 15 L27.2 19 Z" fill="' + hair + '"/>';
  if (extra === "beard") s += '<path d="M11.8 20 C12 27.5 16 29.6 20 29.6 C24 29.6 28 27.5 28.2 20 C26.5 24.5 23.5 25.8 20 25.8 C16.5 25.8 13.5 24.5 11.8 20 Z" fill="' + hair + '"/>';
  s += '<circle cx="16.6" cy="19.6" r="1.15" fill="#1b1b1b"/><circle cx="23.4" cy="19.6" r="1.15" fill="#1b1b1b"/>';
  s += '<path d="M17 23.8 Q20 26.2 23 23.8" stroke="#5b2f22" stroke-width="1.2" fill="none" stroke-linecap="round"/>';
  if (extra === "glasses") s += '<g stroke="#1b1b1b" stroke-width="1" fill="none"><circle cx="16.6" cy="19.6" r="2.7"/><circle cx="23.4" cy="19.6" r="2.7"/><path d="M19.3 19.4 H20.7"/></g>';
  if (extra === "shades") s += '<g fill="#111"><rect x="13.2" y="17.6" width="6" height="4" rx="1.6"/><rect x="20.8" y="17.6" width="6" height="4" rx="1.6"/><rect x="19" y="18.4" width="2" height="1"/></g>';
  if (extra === "cap") s += '<path d="M11 15.5 C11 6.8 29 6.8 29 15.5 Z" fill="' + hat + '"/><path d="M19 14.2 H31 a1.3 1.3 0 0 1 0 2.6 H19 Z" fill="' + hat + '"/>';
  if (extra === "beanie") s += '<path d="M11.2 15.5 C11 5.5 29 5.5 28.8 15.5 Z" fill="' + hat + '"/><rect x="10.8" y="13.4" width="18.4" height="3.4" rx="1.4" fill="' + hat + '" opacity="0.85"/><circle cx="20" cy="5.6" r="2.4" fill="' + hat + '"/>';
  if (extra === "headphones") s += '<path d="M10.5 19 C10.5 6.5 29.5 6.5 29.5 19" stroke="#1b1b1b" stroke-width="1.8" fill="none"/><rect x="8.6" y="16.5" width="3.6" height="6.5" rx="1.6" fill="#1b1b1b"/><rect x="27.8" y="16.5" width="3.6" height="6.5" rx="1.6" fill="#1b1b1b"/>';
  return s + "</svg>";
}

function avatarEl(name, cls) {
  var n = el("span", "avatar " + (cls || ""));
  n.innerHTML = avatarSVG(name);
  return n;
}

function readOf(name) {
  if (!table.reads[name]) table.reads[name] = { hands: 0, vpip: 0, pfr: 0, bets: 0, calls: 0, showdowns: 0, guess: null };
  return table.reads[name];
}

// Is this bot's style label visible right now?
function styleShown(p) {
  if (!p || !p.style) return false;
  if (!typesHidden) return true;
  var r = table.reads[p.name];
  return !!(r && r.guess);
}

// After each real hand, note what every bot did, the way you'd keep track at a live table
function observeHand(h) {
  h.seats.forEach(function (s, seat) {
    if (s.isHero) return;
    var r = readOf(s.name);
    r.hands += 1;
    var acts = h.actions.filter(function (a) { return a.seat === seat && a.type !== "post"; });
    var pre = acts.filter(function (a) { return a.street === "preflop"; });
    if (pre.some(function (a) { return a.type === "call" || a.type === "raise"; })) r.vpip += 1;
    if (pre.some(function (a) { return a.type === "raise"; })) r.pfr += 1;
    acts.forEach(function (a) {
      if (a.street === "preflop") return;
      if (a.type === "bet" || a.type === "raise") r.bets += 1;
      if (a.type === "call") r.calls += 1;
    });
    if (h.showdown.some(function (x) { return x.seat === seat; })) r.showdowns += 1;
  });
}

var GUESS_HELP = {
  TAG: "Plays few hands, and bets and raises them",
  LAG: "Plays lots of hands, and bets and raises a lot",
  NIT: "Plays very few hands, and rarely raises",
  CALL: "Plays lots of hands, calls a lot, rarely raises"
};

function closeReadCard() {
  var box = $("read-card");
  if (box) box.hidden = true;
}

function openReadCard(name) {
  var p = players().find(function (x) { return x.name === name; });
  if (!p || p.isHero) return;
  var r = readOf(name);
  var box = $("read-card");
  var card = $("read-card-body");
  card.replaceChildren();
  var head = el("div", "read-head");
  var who = el("div", "read-who");
  who.append(el("strong", null, p.name), el("span", null, p.pos + " · " + fmtBB(p.stack, blinds().bb)));
  head.append(avatarEl(p.name, "lg"), who);
  var close = el("button", "read-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.addEventListener("click", closeReadCard);
  head.append(close);
  card.append(head);

  function pctOf(n) { return r.hands ? Math.round(n / r.hands * 100) + "%" : "–"; }
  var dl = el("dl", "read-stats");
  [["Plays (VPIP)", pctOf(r.vpip)], ["Raises pre-flop (PFR)", pctOf(r.pfr)], ["Hands seen", String(r.hands)], ["Showdowns", String(r.showdowns)],
   ["After the flop", r.bets + " bets or raises · " + r.calls + " calls"]].forEach(function (t) {
    var d = el("div"); d.append(el("dt", null, t[0]), el("dd", null, t[1])); dl.append(d);
  });
  card.append(dl);
  if (r.hands < 15) card.append(el("p", "read-note", r.hands ? "Only " + r.hands + " hand" + (r.hands === 1 ? "" : "s") + " so far. Reads get reliable after 20 or more." : "No hands with this player yet. Watch a few first."));

  if (!typesHidden && !r.guess) {
    card.append(el("p", "read-answer", p.name + " plays " + styleOf(p).name + " (" + styleOf(p).label + ")."));
    card.append(el("p", "read-note", "Player types are shown. Set Types to Hidden in the options to practice reading players."));
  } else if (r.guess) {
    var right = r.guess === p.style;
    card.append(el("p", "read-answer " + (right ? "right" : "wrong"), (right ? "You read it right: " : "You guessed " + BOT_STYLES[r.guess].label + ". ") +
      p.name + " plays " + styleOf(p).name + " (" + styleOf(p).label + ")."));
  } else {
    card.append(el("p", "read-q", "What kind of player is " + p.name + "?"));
    var grid = el("div", "read-guesses");
    ["TAG", "LAG", "NIT", "CALL"].forEach(function (k) {
      var b = el("button", "read-guess");
      b.type = "button";
      b.append(el("strong", null, BOT_STYLES[k].label), el("span", null, GUESS_HELP[k]));
      b.addEventListener("click", function () {
        r.guess = k;
        table.readScore.guesses += 1;
        if (k === p.style) table.readScore.correct += 1;
        saveTable();
        renderAll();
        renderSession();
        openReadCard(name);
      });
      grid.append(b);
    });
    card.append(grid);
    card.append(el("p", "read-note", "Guessing reveals their type for the rest of the session, right or wrong."));
  }
  box.hidden = false;
  close.focus();
}

// ===== PLAY IT AGAIN =====
// Deals a finished hand again from the same seat, stacks and seed: same cards, same board,
// and the bots repeat their choices until you do something different. Replays are practice:
// they don't touch your stacks, stats, archive or reviews.
function canReplay(h) {
  return !!h && h.done && h.seed != null && !!h.settings && !table.running && !table.loading;
}

function replayHand(orig) {
  if (!canReplay(orig)) return;
  if (!table.replaySaved) table.replaySaved = {
    players: table.players, button: table.button, level: table.level, handsAtLevel: table.handsAtLevel,
    handNo: table.handNo, settings: table.settings, notice: table.notice, over: table.over, hand: table.hand
  };
  table.settings = Object.assign({}, orig.settings, { seat: "rotate", speed: table.settings.speed });
  table.players = orig.seats.map(function (s) {
    var p = makePlayer(s.name, s.stack, s.isHero);
    p.style = s.style;
    return p;
  });
  table.button = orig.button;
  table.level = orig.level;
  table.handNo = orig.no - 1;
  table.notice = "";
  table.over = false;
  table.replaying = orig;
  rangeOpen = false;
  playHand();
}

// The real table, even while a replay is on the felt
function realTable() {
  return table.replaySaved || table;
}

function restoreAfterReplay() {
  var s = table.replaySaved;
  table.players = s.players;
  table.button = s.button;
  table.level = s.level;
  table.handsAtLevel = s.handsAtLevel;
  table.handNo = s.handNo;
  table.notice = s.notice;
  table.over = s.over;
  var speed = table.settings.speed;
  table.settings = s.settings;
  table.settings.speed = speed;
  table.replaying = null;
  table.replaySaved = null;
  table.hand = s.hand;
}

async function bettingRound(street) {
  var h = table.hand;
  var order = actingOrder(street);
  if (street === "preflop" && h.straddle) {
    // The straddler acts last before the flop
    var at = order.indexOf(h.straddleSeat);
    order = order.slice(at + 1).concat(order.slice(0, at + 1));
  }
  var currentBet = street === "preflop" ? (h.straddle || h.bb) : 0;
  var minRaise = street === "preflop" ? (h.straddle || h.bb) : h.bb;
  var raises = 0;
  var lastRaiser = null;
  var raiserAllIn = false;
  var pending = new Set(order.filter(function (s) { return canAct(players()[s]); }));
  var ptr = 0;

  while (pending.size && liveCount() > 1) {
    var seat = null;
    for (var k = 0; k < order.length; k++) {
      var candidate = order[(ptr + k) % order.length];
      if (pending.has(candidate)) { seat = candidate; ptr = (ptr + k + 1) % order.length; break; }
    }
    var p = players()[seat];
    var toCall = Math.max(0, currentBet - p.bet);
    pending.delete(seat);
    if (activeCount() === 1 && toCall === 0) continue;

    var ctx = {
      street: street, seat: seat, toCall: toCall, currentBet: currentBet, minRaise: minRaise,
      raises: raises, lastRaiser: lastRaiser, raiserAllIn: raiserAllIn, pot: potTotal(), bb: h.bb
    };
    table.acting = seat;
    renderAll();

    var decision;
    if (p.isHero) {
      decision = await heroAct(ctx);
      h.heroActed = true;
    } else {
      await sleep(botDelay());
      decision = street === "preflop" ? botPreflop(seat, ctx) : botPostflop(seat, ctx);
    }

    var raised = applyDecision(seat, decision, ctx);
    if (raised) {
      var raiseSize = p.bet - currentBet;
      if (raiseSize >= minRaise) minRaise = raiseSize;
      currentBet = p.bet;
      raises += 1;
      lastRaiser = seat;
      raiserAllIn = p.allIn;
      pending = new Set(order.filter(function (s) { return s !== seat && canAct(players()[s]); }));
    }
  }
  table.acting = null;
}

// Applies a decision, records it, and returns true if it raised the bet
function applyDecision(seat, d, ctx) {
  var p = players()[seat];
  var h = table.hand;
  var heroPre = p.isHero && ctx.street === "preflop";
  var type = d.type;
  if (type === "check" && ctx.toCall > 0) type = "call";
  if (type === "call" && ctx.toCall === 0) type = "check";

  if (type === "fold") {
    p.folded = true;
    p.lastAction = "Fold";
    record({ street: ctx.street, seat: seat, type: "fold" });
    if (heroPre) logHeroCheck("Fold");
    return false;
  }
  if (type === "check") {
    p.lastAction = "Check";
    record({ street: ctx.street, seat: seat, type: "check" });
    if (heroPre) logHeroCheck("Check");
    return false;
  }

  var to = type === "call" ? ctx.currentBet : Math.min(d.to, p.stack + p.bet);
  if (type === "raise" && to <= ctx.currentBet) type = "call";
  if (type === "call") to = Math.min(ctx.currentBet, p.stack + p.bet);

  var add = to - p.bet;
  p.stack -= add;
  p.bet = to;
  p.total += add;
  if (p.stack === 0) p.allIn = true;
  if (p.isHero && ctx.street === "preflop") h.vpip = true;

  var kind = type === "call" ? "call" : (ctx.currentBet === 0 ? "bet" : "raise");
  // Stored as parts so the seat label can follow the bb / $ switch
  p.lastAction = { verb: kind === "call" ? "Call" : kind === "bet" ? "Bet" : "Raise", chips: kind === "call" ? add : to, allIn: p.allIn };
  record({ street: ctx.street, seat: seat, type: kind, to: to, add: add, allIn: p.allIn });
  if (ctx.street === "preflop") {
    updateRange(p, kind, ctx);
    if (kind !== "call") h.pfAggressor = seat;
  } else if (kind !== "call") {
    p.aggr += 1;
  }

  if (heroPre) {
    var label = kind === "call" ? "Call" : p.allIn ? "All-In" : (["Raise", "3-Bet", "4-Bet"][ctx.raises] || "5-Bet");
    logHeroCheck(label);
  }
  return kind !== "call";
}

function settle() {
  var h = table.hand;
  var ps = players();
  // The cards that would have been dealt next, in order, and everyone's hole cards
  h.runout = h.deck.slice(h.deck.length - (5 - h.board.length)).reverse();
  h.holeCards = ps.map(function (p) { return p.cards.slice(); });
  h.revealed = true;
  var live = [];
  ps.forEach(function (p, seat) { if (!p.folded) live.push(seat); });

  if (live.length === 1) {
    var winner = ps[live[0]];
    var pot = potTotal();
    winner.stack += pot;
    winner.won = pot;
    var uncalled = winner.total - Math.max.apply(null, ps.filter(function (p, s) { return s !== live[0]; }).map(function (p) { return p.total; }));
    h.potWon = pot - Math.max(0, uncalled);
    h.results.push(winner.name + " wins the pot (" + fmtBB(h.potWon, h.bb) + "), no showdown.");
  } else {
    while (h.board.length < 5) h.board.push(h.deck.pop());
    var hands = {};
    live.forEach(function (seat) {
      hands[seat] = evaluateHand(ps[seat].cards.concat(h.board));
      ps[seat].shown = true;
      h.showdown.push({ seat: seat, name: ps[seat].name, pos: ps[seat].pos, cards: ps[seat].cards.slice(), hand: hands[seat].name });
    });
    var pots = buildPots();
    h.potWon = pots.filter(function (pot) { return pot.eligible.length > 1; })
      .reduce(function (sum, pot) { return sum + pot.amount; }, 0);
    pots.forEach(function (pot, i) {
      if (pot.eligible.length === 1) {
        ps[pot.eligible[0]].stack += pot.amount;
        ps[pot.eligible[0]].won += pot.amount;
        h.results.push(ps[pot.eligible[0]].name + " gets " + fmtBB(pot.amount, h.bb) + " uncalled returned.");
        return;
      }
      var best = null;
      var winners = [];
      pot.eligible.forEach(function (seat) {
        var cmp = best === null ? 1 : compareScore(hands[seat].score, best);
        if (cmp > 0) { best = hands[seat].score; winners = [seat]; }
        else if (cmp === 0) winners.push(seat);
      });
      var share = Math.floor(pot.amount / winners.length);
      var odd = pot.amount - share * winners.length;
      var orderedWinners = actingOrder("flop").filter(function (s) { return winners.indexOf(s) !== -1; });
      orderedWinners.forEach(function (seat, idx) {
        var amt = share + (idx === 0 ? odd : 0);
        ps[seat].stack += amt;
        ps[seat].won += amt;
      });
      var potName = pots.length > 1 ? (i === 0 ? "the main pot" : "side pot " + i) : "the pot";
      var names = orderedWinners.map(function (s) { return ps[s].name; }).join(" and ");
      h.results.push(names + (winners.length > 1 ? " split " : " wins ") + potName + " (" + fmtBB(pot.amount, h.bb) + ") with " +
        hands[orderedWinners[0]].name + ".");
    });
  }

  var hero = ps[HERO_SEAT];
  h.heroNet = hero.stack - hero.startStack;
  h.finalStacks = ps.map(function (p) { return p.stack; });
  h.done = true;
  table.acting = null;
  if (h.practice) return;
  table.sessionHands.unshift(h);
  observeHand(h);

  if (table.settings.mode === "tournament" && hero.stack === 0) {
    table.over = true;
  } else {
    betweenHands();
  }
}

// ===== BOTS =====

function effectiveStack(seat) {
  var me = players()[seat];
  var mine = me.stack + me.bet;
  var biggestOther = 0;
  players().forEach(function (p, s) {
    if (s !== seat && !p.folded) biggestOther = Math.max(biggestOther, p.stack + p.bet);
  });
  return Math.min(mine, biggestOther);
}

// Players already in for the current bet besides the raiser (callers, or all-in for less)
function callersOfBet(seat, ctx) {
  return players().filter(function (x, s) {
    return s !== seat && s !== ctx.lastRaiser && !x.folded && x.bet > 0 && (x.bet >= ctx.currentBet || x.allIn);
  }).length;
}

// Each extra player already in shrinks the range that can profitably continue
const MULTIWAY_SHRINK = 0.3;

// Equity needed to call, counting only what this player can actually put in and win:
// a short stack calls at most its stack and wins at most that much from each opponent.
function callPrice(seat, ctx) {
  var me = players()[seat];
  var call = Math.min(ctx.toCall, me.stack);
  var cap = me.total + call;
  var winnable = table.hand.dead || 0;
  players().forEach(function (x) { winnable += Math.min(x.total, cap); });
  return call / (winnable + call);
}

function limperCount() {
  var h = table.hand;
  var level = h.straddle || h.bb;
  return players().filter(function (p, s) {
    return !p.folded && p.pos !== "BB" && s !== h.straddleSeat && p.bet >= level;
  }).length;
}

// How many straddles a live open is: 4-6x a $5 straddle, about 3-4x a $10 or $20 one
function straddleMult(h) {
  return h.straddle > h.bb * 2.5 ? 3.25 : 4;
}

// Live open size: usually $10-15 (5-7.5bb), but a quarter of opens are $20-40 (Texas rooms
// open big and still go multiway). Over a straddle, a multiple of it. Plus $3-5 per limper.
function liveOpenTo() {
  var h = table.hand;
  // Action games (36 Lodge streams): a median open near $20-25, $15-30 normal, sometimes $40+
  if (h.mood === "action") {
    var act = h.straddle ? h.straddle * (straddleMult(h) + 0.5 + rand() * 1.5)
      : h.bb * (rand() < 0.15 ? 18 + rand() * 7 : 8 + rand() * 6);
    return Math.round(act + limperCount() * h.bb * (1 + rand()));
  }
  var base = h.straddle ? h.straddle * (straddleMult(h) + rand() * 1.5)
    : h.bb * (rand() < (h.mood === "wild" ? 0.3 : 0.08) ? 10 + rand() * 6 : 5 + rand() * 2.5);
  if (h.mood === "wild") base *= 1.4;
  return Math.round(base + limperCount() * h.bb * (1.5 + rand()));
}

// Re-raise size (the pre-flop fundamentals): a 3-bet is about 3.25x in position, 4x out of position,
// plus one more raise-size per caller; a 4-bet or more is about 2.4x in position, 2.65x out of it.
function reraiseTo(seat, ctx) {
  var ip = POSTFLOP_ORDER.indexOf(players()[seat].pos) > POSTFLOP_ORDER.indexOf(players()[ctx.lastRaiser].pos);
  var callers = callersOfBet(seat, ctx);
  if (ctx.raises === 1) return ctx.currentBet * ((ip ? 3.25 : 4) + callers);
  return ctx.currentBet * ((ip ? 2.4 : 2.65) + 0.5 * callers);
}

// Did this seat limp before anyone raised? (A limp then a re-raise is usually AA, KK or AK.)
function limpedFirst(seat) {
  var acts = table.hand.actions.filter(function (a) { return a.street === "preflop" && a.type !== "post"; });
  for (var i = 0; i < acts.length; i++) {
    if (acts[i].type === "raise") return false;
    if (acts[i].seat === seat && acts[i].type === "call") return true;
  }
  return false;
}

// The chart scenario for a pre-flop spot, or null when the spot is outside what the chart covers
function preflopScenario(seat, ctx) {
  var p = players()[seat];
  var h = table.hand;
  if (ctx.raises > 1) return null;
  if (ctx.raises === 1 && (ctx.raiserAllIn || ctx.toCall >= 0.35 * (p.stack + p.bet))) return null;
  if (ctx.raises === 0 && ctx.toCall === 0) return null;
  if (ctx.raises === 0 && h.straddle && (p.pos === "SB" || p.pos === "BB")) return null;
  var effBB = Math.max(1, Math.round(effectiveStack(seat) / h.bb));
  var scenario = {
    stage: h.stage,
    stack: effBB <= 18 ? "short" : (effBB <= 60 ? "mid" : "deep"),
    stackBB: effBB,
    hero: p.pos,
    spot: ctx.raises === 0 ? "unopened" : "facingRaise",
    opener: ctx.raises === 0 ? null : players()[ctx.lastRaiser].pos,
    cards: p.cards,
    hand: handNotation(p.cards)
  };
  return scenario;
}

function sizedRaise(seat, ctx, to) {
  var p = players()[seat];
  var maxTo = p.stack + p.bet;
  to = Math.round(Math.max(to, ctx.currentBet + ctx.minRaise));
  if (to >= 0.45 * maxTo) return { type: "raise", to: maxTo };
  return { type: "raise", to: to };
}

function botPreflop(seat, ctx) {
  var p = players()[seat];
  var bb = table.hand.bb;
  var hand = handNotation(p.cards);
  var pPlay = handPercentile(hand, false);
  var pShove = handPercentile(hand, true);
  var maxTo = p.stack + p.bet;

  var live = table.hand.live;
  var st = styleOf(p);
  if (ctx.raises === 0 && ctx.toCall === 0) {
    var isoTo = live ? liveOpenTo() : bb * (3.5 + limperCount());
    return pPlay <= 0.1 ? sizedRaise(seat, ctx, isoTo) : { type: "check" };
  }
  if (live && ctx.raises === 0 && table.hand.straddle && (p.pos === "SB" || p.pos === "BB")) {
    if (pPlay <= 0.06) return sizedRaise(seat, ctx, liveOpenTo());
    return pPlay <= (p.pos === "BB" ? 0.3 : 0.18) * st.call ? { type: "call" } : { type: "fold" };
  }

  var sc = preflopScenario(seat, ctx);
  if (sc) {
    var rec = styledPreflop(seat, ctx, sc);
    if (live && sc.stack !== "short") {
      // Stations raise only their best hands and limp the rest
      if (ctx.raises === 0 && rec === "Raise" && p.style === "CALL" && pPlay > (table.hand.mood === "action" ? 0.2 : 0.06)) rec = "Call";
      // Early on, a premium (AA, KK, AK) sometimes limps, planning to re-raise when someone raises
      if (ctx.raises === 0 && rec === "Raise" && ["AA", "KK", "AKs", "AKo"].indexOf(hand) !== -1 &&
          positionGroup(p.pos) !== "late" && p.pos !== "SB" && rand() < 0.25) rec = "Call";
      // Loose players limp in, and over-limp behind other limpers
      if (ctx.raises === 0 && rec === "Fold" && pPlay <= ((LIVE_LIMP[p.style] || 0) + (limperCount() ? 0.08 : 0)) *
          (table.hand.mood === "action" ? 0.3 : 1) + (table.hand.mood === "passive" ? 0.08 : 0)) rec = "Call";
      // Action games: the loose players raise first in instead of limping
      if (table.hand.mood === "action" && ctx.raises === 0 && rec === "Fold" && p.style === "LAG" && pPlay <= 0.3 && rand() < 0.6) rec = "Raise";
      // Wild tables: aggressive players re-raise light instead of calling
      if ((table.hand.mood === "wild" || table.hand.mood === "action") && ctx.raises === 1 && rec === "Call" && (p.style === "LAG" || p.style === "TAG") &&
          pPlay <= (p.style === "LAG" ? (table.hand.mood === "action" ? 0.2 : 0.14) : (table.hand.mood === "action" ? 0.1 : 0.07)) &&
          rand() < (table.hand.mood === "action" ? 0.55 : 0.35)) rec = "3-Bet";
      // Passive players 3-bet only premiums (JJ+, AK); the rest of their 3-bets become calls
      if (rec === "3-Bet" && (p.style === "CALL" || p.style === "NIT") && pPlay > 0.035) rec = "Call";
      // Big pairs sometimes just flat a raise to trap
      if (rec === "3-Bet" && (hand === "AA" || hand === "KK") && rand() < 0.18) rec = "Call";
      // Facing a raise: call wide, wider still after limping and with more players in
      if (ctx.raises === 1 && rec === "Fold") {
        var blindIn = p.pos === "BB" ? bb : (p.pos === "SB" ? table.hand.sb : 0);
        var limped = p.bet > blindIn;
        var loose = (LIVE_CALL[p.style] || 0.15) * (limped ? 1.4 : 1) * (ctx.toCall <= bb * 8 ? 1 : (table.hand.mood === "wild" || table.hand.mood === "action" ? (ctx.toCall <= bb * 20 ? 0.95 : 0.6) : (ctx.toCall <= bb * 14 ? 0.7 : 0.4))) +
          0.08 * callersOfBet(seat, ctx);
        // Action games: a $20-30 open still drew three or four callers
        if (table.hand.mood === "action") loose = loose * 1.35 + 0.04;
        if (pPlay <= Math.min(loose, 0.6)) rec = "Call";
      }
    }
    if (rec === "All-In") return { type: "raise", to: maxTo };
    if (rec === "Call") return { type: "call" };
    if (rec === "Raise") return sizedRaise(seat, ctx, live && sc.stack !== "short" ? liveOpenTo() : bb * ((sc.stack === "short" ? 2.1 : 2.5) + limperCount()));
    if (rec === "3-Bet") {
      var threeTo = reraiseTo(seat, ctx);
      if (live && (hand === "AA" || hand === "KK") && rand() < 0.3) threeTo *= 2.5 + rand() * 1.5;
      return sizedRaise(seat, ctx, threeTo);
    }
    if (ctx.toCall === 0) return { type: "check" };
    if (ctx.raises === 0 && p.pos === "SB" && limperCount() > 0 && pPlay <= 0.35) return { type: "call" };
    return { type: "fold" };
  }

  // 3-bet pots, all-ins and big raises
  if (pPlay <= 0.025) return { type: "raise", to: maxTo };
  if (ctx.toCall === 0) return { type: "check" };
  var callers = callersOfBet(seat, ctx);
  var shrink = Math.pow(MULTIWAY_SHRINK, callers);
  var bigBet = ctx.raiserAllIn || ctx.toCall >= 0.35 * maxTo;
  if (bigBet) {
    // Calling off a stack: priced against the raiser, tighter for every player already in
    var required = callPrice(seat, ctx);
    var continuePct = clamp((0.55 - required) * 0.45 * styleOf(p).call, 0.02, 0.35) * shrink;
    // Action games: pre-flop stack-offs with 88-TT, AJ and AQ were routine
    if (live && table.hand.mood === "action") continuePct = Math.min(0.4, continuePct * 1.7);
    return pShove <= continuePct ? { type: "call" } : { type: "fold" };
  }
  // Facing a 3-bet or more: a narrow, fixed calling band that doesn't widen as the pot grows.
  // Players who already put money in (opened or called) defend more than cold callers.
  var blindPost = p.pos === "BB" ? table.hand.bb : (p.pos === "SB" ? table.hand.sb : 0);
  var invested = p.bet > blindPost;
  var band = (invested ? 0.05 : 0.012) * styleOf(p).call * shrink;
  if (live && ctx.raises === 2) {
    var smallThree = ctx.currentBet <= bb * 45;
    var sticky = smallThree ? (invested ? 0.16 : 0.05) : (invested ? 0.04 : 0.008);
    band = sticky * styleOf(p).call * Math.pow(0.75, callers);
    // Action games: about 60% of 3-bets got called, by hands as weak as ATo and suited connectors
    if (table.hand.mood === "action") band *= 1.6;
  }
  return pPlay <= 0.025 + band ? { type: "call" } : { type: "fold" };
}

// ===== HERO =====

function heroAct(ctx) {
  var h = table.hand;
  if (ctx.street === "preflop") {
    h.pendingCheck = heroChartFor(ctx);
    if (h.pendingCheck) h.pendingCheck.effBB = Math.round(effectiveStack(HERO_SEAT) / h.bb);
  }
  return new Promise(function (resolve) {
    pendingHero = { ctx: ctx, resolve: resolve };
    renderControls();
  });
}

function logHeroCheck(you) {
  var h = table.hand;
  var c = h.pendingCheck;
  h.pendingCheck = null;
  if (!c) return;
  h.checks.push({ spot: c.spot, chart: c.action, you: you, explanation: c.explanation, limpers: c.limpers || 0, effBB: c.effBB });
}

function heroActsAfter(seat) {
  var order = POSTFLOP_ORDER;
  return order.indexOf(players()[HERO_SEAT].pos) > order.indexOf(players()[seat].pos);
}

// Live isolation size, from the Lodge coach reviews: $20-25 over one limper, $25+ over two
// ($17 plus $5 per limper; over a straddle, 4-5x it plus $5 per limper)
function liveIsoSize() {
  var h = table.hand;
  return Math.round((h.straddle ? h.straddle * straddleMult(h) : h.bb * 8.5) + limperCount() * h.bb * 2.5);
}

// Live $1/2 adjustments on top of the online-style chart
function liveAdjust(base, sc, rec, ctx) {
  var h = table.hand;
  var hand = sc.hand;
  var p = handPercentile(hand, false);
  var group = positionGroup(sc.hero);
  var offsuit = hand.length === 3 && hand[2] === "o";
  var late = group === "late";
  var out = Object.assign({}, base);

  if (sc.spot === "unopened") {
    var limpers = limperCount();
    var openLine = rec.lines[0];
    if (limpers) {
      out.spot = "Limpers in front of you";
      out.limpers = 0;
      // Isolate strong hands big, over-limp hands that make big hands multiway, fold the rest
      out.action = liveLimpedAction(hand, sc.hero, openLine);
      if (out.action === "Raise") {
        out.explanation = "Live $1/2 with " + limpers + (limpers === 1 ? " limper" : " limpers") + ": isolate your strong hands with a big raise, about " +
          fmtChips(liveIsoSize()) + ", so you play against fewer, weaker hands. " + hand + " is in the top " + pct(p) + ", strong enough to raise.";
      } else if (out.action === "Call") {
        out.explanation = "Live $1/2 with limpers: " + hand + " isn't strong enough to isolate, but it makes sets, straights and flushes that get paid in " +
          "multiway pots. Over-limp" + (late ? " in position" : "") + " and play for a big hand.";
      } else {
        out.explanation = "Live $1/2 with limpers: " + hand + " is too weak to isolate and doesn't make the big hands that win multiway pots, so fold.";
      }
      return out;
    }
    // Folded to you: same range, but tighter with dominated offsuit hands early, and live sizing
    var liveLine = liveOpenLine(sc.hero, openLine);
    out.action = liveOpenAction(hand, sc.hero, openLine);
    if (rec.action === "Raise" && p > liveLine) {
      out.explanation = "Live $1/2: opens get called instead of stealing the blinds, so the " + sc.hero + " opens about the top " + pct(liveLine) +
        " here, tighter than an online chart. " + hand + " is in the top " + pct(p) + ", so fold it.";
      return out;
    }
    if (rec.action === "Raise" && out.action === "Fold") {
      out.explanation = "Live $1/2: offsuit hands like " + hand + " get dominated in the big multiway pots these games create, so fold them from " +
        sc.hero + " even though an online chart opens them.";
      return out;
    }
    if (rec.action === "Raise") out.explanation = rec.explanation.replace(pct(openLine) + " strongest", pct(liveLine) + " strongest") + " Live sizing: open to about " + fmtChips(h.straddle ? h.straddle * straddleMult(h) : h.bb * 6.5) + ".";
    return out;
  }

  // Facing a raise: live opens are big and draw callers, so call tighter unless the hand plays well multiway
  var callers = callersOfBet(HERO_SEAT, ctx);
  var threeBet = rec.lines[0];
  var callTop = rec.lines[1];
  // Action games: opens of $20-30 are the norm and come from much wider ranges (the loose players ran
  // 45-88% VPIP on the streams), and they call re-raises light. So re-raise more hands for value and
  // don't treat a $25 open as "big".
  // Only for the usual-size opens: a raise of 20bb+ (say $102 over a $20 straddle) is a real range again.
  var action = h.mood === "action" && ctx.currentBet <= h.bb * 20;
  if (action) { threeBet = Math.min(0.1, threeBet * 1.75); callTop = Math.max(callTop * 1.4, threeBet + 0.04); }
  var bigOpen = ctx.currentBet >= h.bb * (action ? 15 : 5);
  // Huge raises (25bb+) shrink the calling range again: you're paying a lot, usually out of position
  var hugeOpen = ctx.currentBet >= h.bb * 25;
  var shrink = Math.pow(0.7, callers) * (bigOpen ? 0.8 : 1) * (hugeOpen ? 0.5 : 1);
  var callLine = threeBet + (callTop - threeBet) * shrink;
  // Deep in a live game, pairs (anywhere) and suited speculative hands (in position) can call to hit a big hand
  var setMine = sc.stackBB >= 100 && sc.stackBB * h.bb >= ctx.toCall * 15 && isSpeculative(hand) && (hand.length === 2 || late) && p <= 0.4;
  var speculativeCall = false;
  var offsuitMultiway = false;
  if (p <= threeBet) out.action = "3-Bet";
  else if (callers && offsuit) { out.action = "Fold"; offsuitMultiway = true; }
  else if (p <= callLine) out.action = "Call";
  else if (setMine) { out.action = "Call"; speculativeCall = true; }
  else out.action = "Fold";
  if (offsuitMultiway) {
    out.explanation = "Live $1/2: the " + sc.opener + " raised and " + callers + (callers === 1 ? " player has" : " players have") +
      " already called. With a raise and a call in front, 3-bet or fold: offsuit hands like " + hand +
      " flop one pair that's often dominated in a multiway pot, so don't cold-call them.";
  } else if (!speculativeCall) {
    out.explanation = "Live $1/2: the " + sc.opener + " opened to " + fmtChips(ctx.currentBet) +
      (callers ? " and " + callers + (callers === 1 ? " player has" : " players have") + " already called" : "") +
      (action ? ". Action game: these openers raise far more hands than a normal chart and call re-raises light, so re-raise a wider value range, about the top " + pct(threeBet) +
        ", and call about the next " + pct(callLine - threeBet) + ". "
        : ". Big live opens and multiway pots shrink your calling range: 3-bet about the top " + pct(threeBet) +
        " for value and call only about the next " + pct(callLine - threeBet) + ". ") + hand + " is in the top " + pct(p) + ".";
  } else {
    out.explanation = "Live $1/2: " + hand + " is outside the normal calling range, but deep-stacked " +
      (hand.length === 2 ? "pairs set-mine" : "suited hands play") + " well in multiway pots where opponents pay off big hands. Call" +
      (late ? " in position" : "") + " and fold if you miss.";
  }
  return out;
}

// The chart's answer for any hero pre-flop decision
function heroChartFor(ctx, handOverride) {
  var p = players()[HERO_SEAT];
  var h = table.hand;
  var sc = preflopScenario(HERO_SEAT, ctx);
  if (sc && handOverride) sc.hand = handOverride;
  if (sc) {
    var rec = getRecommendation(sc);
    var base = {
      spot: sc.spot === "unopened" ? "Folded to you" : "Facing a raise",
      action: rec.action,
      explanation: rec.explanation,
      limpers: ctx.raises === 0 ? limperCount() : 0
    };
    return h.live && sc.stack !== "short" ? liveAdjust(base, sc, rec, ctx) : base;
  }
  var hand = handOverride || handNotation(p.cards);
  var pPlay = handPercentile(hand, false);
  var pShove = handPercentile(hand, true);
  var tight = h.stage === "late" || h.stage === "final" ? 0.8 : 1;
  var stageNote = tight < 1 ? " " + STAGE_NOTES[h.stage] : "";

  if (ctx.raises === 0 && ctx.toCall === 0) {
    var straddler = h.straddle && p.pos !== "BB";
    return {
      spot: straddler ? "Limpers, you have the straddle option" : "Limpers, you're in the big blind",
      action: pPlay <= 0.1 ? "Raise" : "Check",
      explanation: "Only limpers in front of you" + (straddler ? " and you straddled" : "") + ". Raise your top 10% or so to punish the limps" +
        (h.live ? " (about " + fmtChips(liveIsoSize()) + ")" : "") + ", and check everything else to see a free flop. " +
        hand + " is in the top " + pct(pPlay) + "."
    };
  }

  if (ctx.raises === 0 && h.straddle && (p.pos === "SB" || p.pos === "BB")) {
    var defend = p.pos === "BB" ? 0.25 : 0.15;
    return {
      spot: "Facing the straddle from the " + p.pos,
      action: pPlay <= 0.06 ? "Raise" : (pPlay <= defend ? "Call" : "Fold"),
      explanation: "The " + fmtChips(h.straddle) + " straddle makes this a bigger, deeper-priced pot and you'll be out of position. " +
        "Raise only premiums (about the top 6%), call with the next " + pct(defend - 0.06) + " of hands that play well multiway, and fold the rest. " +
        hand + " is in the top " + pct(pPlay) + "."
    };
  }

  var bigBet = ctx.raiserAllIn || ctx.toCall >= 0.35 * (p.stack + p.bet);
  if (bigBet) {
    var required = callPrice(HERO_SEAT, ctx);
    var callers = callersOfBet(HERO_SEAT, ctx);
    var callPct = clamp((0.55 - required) * 0.45 * tight, 0.02, 0.3) * Math.pow(MULTIWAY_SHRINK, callers);
    var go = pShove <= callPct;
    var multiway = callers
      ? " " + (callers === 1 ? "Another player has" : callers + " other players have") + " already called, so you have to beat " +
        (callers + 1) + " strong ranges, not one. That cuts it to"
      : " Against a range this strong that means";
    return {
      spot: ctx.raiserAllIn ? "Facing an all-in" : "Facing a raise that commits your stack",
      action: go ? (ctx.raiserAllIn ? "Call" : "All-In") : "Fold",
      explanation: "It costs " + fmtBB(Math.min(ctx.toCall, p.stack), h.bb) + " to continue, and counting only what you can win from each player, you need about " +
        pct(required) + " equity." + multiway + " roughly the top " + pct(callPct) +
        " of hands by all-in equity; " + hand + " is in the top " + pct(pShove) + "." + stageNote
    };
  }

  var heroActions = h.actions.filter(function (a) { return a.isHero && a.street === "preflop" && a.type !== "post"; });
  var heroOpened = heroActions.some(function (a) { return a.type === "raise"; });
  if (ctx.raises >= 3) {
    var line4 = 0.02 * tight;
    return {
      spot: "Facing a 4-bet",
      action: pPlay <= line4 ? "All-In" : "Fold",
      explanation: "After you 3-bet and get 4-bet, continue only with the very top, about the top " + pct(line4) +
        " (QQ+, AK suited). " + hand + " is in the top " + pct(pPlay) + "." + stageNote
    };
  }

  var premium = { AA: 1, KK: 1, AKs: 1, AKo: 1 };
  if (ctx.raises === 2 && heroOpened && limpedFirst(ctx.lastRaiser)) {
    var lr = players()[ctx.lastRaiser].pos;
    var lrAction = hand === "AA" || hand === "KK" ? "4-Bet" : (hand === "QQ" || hand === "AKs" || hand === "AKo" ? "Call" : "Fold");
    return {
      spot: "Facing a limp-reraise",
      action: lrAction,
      explanation: "The " + lr + " limped, then re-raised your raise. A limp-reraise is almost always AA, KK or AK, a trap. " +
        "4-bet only AA and KK, call with QQ and AK, and fold everything else, even hands that look good like AQ, AJ or JJ. " + hand + " is your hand."
    };
  }

  if (ctx.raises === 2 && !heroOpened) {
    var ipCold = heroActsAfter(ctx.lastRaiser);
    var coldAction = premium[hand] ? "4-Bet" : (hand === "QQ" && ipCold ? "Call" : "Fold");
    return {
      spot: heroActions.length ? "Facing a 3-bet after you called" : "Facing a raise and a 3-bet",
      action: coldAction,
      explanation: "Someone raised and the " + players()[ctx.lastRaiser].pos + " 3-bet before it got back to you, so you're up against two strong ranges, " +
        "and the first raiser can still have a monster. 4-bet only AA, KK and AK. QQ can call in position; fold it out of position. " +
        "Fold everything else, JJ included, since it doesn't block aces or kings. " + hand + " is your hand." + stageNote
    };
  }

  // Live, you opened and got 3-bet: live 3-bets are strong, so 4-bet only the very top and flat a few hands that play well
  if (ctx.raises === 2 && heroOpened && h.live && Math.round(effectiveStack(HERO_SEAT) / h.bb) > 40) {
    var ip3 = heroActsAfter(ctx.lastRaiser);
    var flat = ip3 ? { QQ: 1, JJ: 1, TT: 1, 99: 1, AQs: 1, KQs: 1, AJs: 1 } : { QQ: 1, JJ: 1, AQs: 1 };
    var act3 = premium[hand] ? "4-Bet" : (flat[hand] ? "Call" : "Fold");
    return {
      spot: "Facing a 3-bet after you opened",
      action: act3,
      explanation: "The " + players()[ctx.lastRaiser].pos + " 3-bet your open. Live players 3-bet mostly big pairs and AK, so 4-bet only AA, KK and AK, " +
        "call with " + (ip3 ? "QQ-99, AQs, AJs and KQs since you'll have position" : "QQ, JJ and AQs out of position") +
        ", and fold the rest, offsuit hands like AQ included. " + hand + " is your hand."
    };
  }

  if (ctx.raises === 2) {
    var cold = !heroOpened;
    var effBB = Math.round(effectiveStack(HERO_SEAT) / h.bb);
    var short = effBB <= 40;
    var ip = heroActsAfter(ctx.lastRaiser);
    var fourLine = (cold ? 0.03 : 0.035) * tight;
    var callBand = short ? 0 : (cold ? (ip ? 0.012 : 0) : (ip ? 0.07 : 0.04) * tight);
    // Live players 3-bet too few hands, so their 3-bets are strong: call less, and never with offsuit hands
    var live3 = h.live && !short;
    if (live3) callBand *= 0.6;
    var offsuitHand = hand.length === 3 && hand[2] === "o";
    var action = pPlay <= fourLine ? (short ? "All-In" : "4-Bet") : (pPlay <= fourLine + callBand && !(live3 && offsuitHand) ? "Call" : "Fold");
    var who = players()[ctx.lastRaiser].pos;
    return {
      spot: heroOpened ? "Facing a 3-bet after you opened" : (heroActions.length ? "Facing a 3-bet after you called" : "Facing a raise and a 3-bet"),
      action: action,
      explanation: (cold
        ? "Someone opened and the " + who + " 3-bet before it reached you, so both ranges are strong. 4-bet about the top " + pct(fourLine) +
          (callBand ? ", call the next " + pct(callBand) + " in position" : "") + ", and fold the rest."
        : "The " + who + " 3-bet your open. 4-bet about the top " + pct(fourLine) +
          (callBand ? ", call the next " + pct(callBand) + (ip ? " since you'll have position" : " out of position") : (short ? "; at " + effBB + "bb there's no room to call and play post-flop" : "")) +
          ", and fold the rest." + (live3 ? " Live players 3-bet only strong hands, so fold more than an online chart would, and don't call with offsuit hands." : "")) +
        " " + hand + " is in the top " + pct(pPlay) + "." + stageNote
    };
  }
  return null;
}

function heroDecide(decision) {
  if (!pendingHero) return;
  var resolve = pendingHero.resolve;
  pendingHero = null;
  guardArmed = null;
  renderControls();
  resolve(decision);
}

function raisePresets(ctx) {
  var hero = players()[HERO_SEAT];
  var bb = ctx.bb;
  var maxTo = hero.stack + hero.bet;
  var minTo = ctx.currentBet + ctx.minRaise;
  var list = [];
  if (ctx.street === "preflop") {
    if (ctx.raises === 0 && table.hand.live) {
      // Live sizes: $12 / $15 unopened ($15 / $20 in an action game), or a multiple of the straddle.
      // Over limpers, the coach's isolation sizes: $17 plus $5 per limper, and one bigger.
      var unit = table.hand.straddle;
      var limps = limperCount();
      var perLimper = limps * bb * 2.5;
      var m = unit ? straddleMult(table.hand) : 0;
      var act = table.hand.mood === "action";
      var sizes = unit ? [unit * m, unit * (m + 1)]
        : limps ? [bb * 8.5, bb * 11] : (act ? [bb * 7.5, bb * 10] : [bb * 6, bb * 7.5]);
      sizes.forEach(function (to) {
        to = Math.round(to + perLimper);
        list.push({ label: fmtChips(to), to: to });
      });
    } else if (ctx.raises === 0) {
      var limpers = limperCount();
      list.push({ label: "2.5bb", to: bb * (2.5 + limpers) });
      list.push({ label: "3bb", to: bb * (3 + limpers) });
    } else {
      // Standard re-raise size for position and callers, plus a bigger option
      // Live: small opens ($10-16) get re-raised about 30% bigger, since small 3-bets don't fold anyone.
      // Big opens (10bb+) are already large, so the 3-bet shrinks a little instead (about 3x in position,
      // 3.5x out of it) and doesn't swallow half a stack.
      var live1 = table.hand.live && ctx.raises === 1;
      var std = reraiseTo(HERO_SEAT, ctx) * (live1 && ctx.currentBet <= bb * 8 ? 1.3 : (live1 && ctx.currentBet >= bb * 10 ? 0.9 : 1));
      var big = std + ctx.currentBet * (ctx.raises === 1 ? 1 : 0.5);
      list.push({ label: "standard", to: std });
      list.push({ label: "big", to: big });
    }
  } else if (ctx.currentBet === 0) {
    [["⅓ pot", 1 / 3], ["½ pot", 0.5], ["¾ pot", 0.75], ["Pot", 1]].forEach(function (f) {
      list.push({ label: f[0], to: Math.max(bb, ctx.pot * f[1]) });
    });
  } else {
    list.push({ label: "2.5×", to: ctx.currentBet * 2.5 });
    list.push({ label: "3×", to: ctx.currentBet * 3 });
  }
  var seen = new Set();
  return list
    .map(function (x) { return { label: x.label, to: Math.round(Math.max(x.to, minTo)) }; })
    .filter(function (x) {
      if (x.to >= maxTo || seen.has(x.to)) return false;
      seen.add(x.to);
      return true;
    });
}

// ===== RENDERING: TABLE =====

// A little pile of casino chips for an amount: $500 purple, $100 black, $25 green, $5 red, $1 white.
// Tournament chips are scaled to the same picture (one big blind looks like $2).
function chipStackEl(amount, bb) {
  var dollars = Math.max(1, Math.round(amount / bb * 2));
  var wrap = el("span", "chips");
  wrap.setAttribute("aria-hidden", "true");
  var cols = 0;
  [[500, "c500"], [100, "c100"], [25, "c25"], [5, "c5"], [1, "c1"]].forEach(function (d) {
    var n = Math.floor(dollars / d[0]);
    dollars -= n * d[0];
    if (!n || cols >= 3) return;
    cols += 1;
    var col = el("span", "chip-col");
    for (var i = 0; i < Math.min(n, 5); i++) col.append(el("span", "chip " + d[1]));
    wrap.append(col);
  });
  return wrap;
}

function seatPoint(seat, rx, ry) {
  var angle = (90 + seat * (360 / seatCount())) * Math.PI / 180;
  return { x: 50 + rx * Math.cos(angle), y: 50 + ry * Math.sin(angle) };
}

function cardEl(card, size) {
  var node = el("div", "pcard " + (size || "") + " " + SUITS[card.suit].color);
  node.setAttribute("aria-label", faceRank(card.rank) + " of " + SUITS[card.suit].name);
  node.append(el("span", "pcard-rank", faceRank(card.rank)), el("span", "pcard-suit", SUITS[card.suit].sym));
  return node;
}

function cardBack(size) {
  var node = el("div", "pcard back " + (size || ""));
  node.setAttribute("aria-hidden", "true");
  return node;
}

function renderTable() {
  var felt = $("felt");
  felt.querySelectorAll(".seat, .bet-chip, .dealer-btn").forEach(function (n) { n.remove(); });
  var h = table.hand;
  if (!players().length) return;
  var bb = h ? h.bb : blinds().bb;
  var done = !h || h.done;

  var winnerSeats = new Set();
  if (h && h.done) players().forEach(function (p, s) { if (p.won > 0) winnerSeats.add(s); });
  var revealed = h && h.revealed && canShowRest(h) ? restOfHand(h) : null;

  players().forEach(function (p, seat) {
    var pt = seatPoint(seat, 44, 41);
    var node = el("div", "seat");
    if (p.isHero) node.classList.add("hero");
    if (p.folded) node.classList.add("folded");
    if (table.acting === seat) node.classList.add("acting");
    if (winnerSeats.has(seat)) node.classList.add("winner");
    node.style.left = pt.x + "%";
    node.style.top = pt.y + "%";

    var cards = el("div", "seat-cards");
    if (h && h.done && h.holeCards && h.holeCards[seat] && h.revealed !== false) {
      h.holeCards[seat].forEach(function (c) { cards.append(cardEl(c, p.isHero ? "hero" : "sm")); });
    } else if (!p.folded || p.isHero) {
      p.cards.forEach(function (c) {
        cards.append(p.isHero || p.shown ? cardEl(c, p.isHero ? "hero" : "sm") : cardBack("sm"));
      });
    }
    var plate = el("div", "seat-plate");
    var top = el("div", "seat-top");
    var shown = styleShown(p);
    var nameRow = el("span", "seat-namerow");
    if (!p.isHero) {
      var av = avatarEl(p.name);
      av.addEventListener("click", function () { openReadCard(p.name); });
      cards.prepend(av);
    }
    nameRow.append(el("span", "seat-name", p.name));
    top.append(nameRow, el("span", "seat-pos", p.pos));
    if (!p.isHero) {
      var rd = table.reads[p.name];
      if (rd && rd.guess) plate.classList.add(rd.guess === p.style ? "read-right" : "read-wrong");
      plate.classList.add("scout");
      plate.setAttribute("role", "button");
      plate.tabIndex = 0;
      plate.title = shown ? p.name + " plays " + styleOf(p).name + ". Tap for their stats." : "Tap to see what " + p.name + " has done and guess their type";
      plate.addEventListener("click", function () { openReadCard(p.name); });
      plate.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); openReadCard(p.name); } });
    }
    var stack = el("div", "seat-stack", p.allIn && !done ? "All-in" : fmtBB(p.stack, bb));
    stack.title = fmtChips(p.stack);
    if (shown) stack.append(el("span", "seat-style " + String(p.style).toLowerCase(), styleOf(p).label));
    plate.append(top, stack);
    var last = p.lastAction && typeof p.lastAction === "object"
      ? p.lastAction.verb + " " + fmtBB(p.lastAction.chips, bb) + (p.lastAction.allIn ? " · all-in" : "")
      : p.lastAction;
    var act = el("div", "seat-act", winnerSeats.has(seat) ? "Wins " + fmtBB(p.won, bb) : last);
    var verb = winnerSeats.has(seat) ? "win" : (p.lastAction && typeof p.lastAction === "object" ? (p.lastAction.allIn ? "allin" : p.lastAction.verb) : p.lastAction);
    if (verb) act.dataset.verb = String(verb).toLowerCase();
    node.append(cards, plate, act);
    felt.append(node);

    if (p.bet > 0 && !done) {
      var bp = seatPoint(seat, 27, 22);
      var chip = el("div", "bet-chip");
      chip.append(chipStackEl(p.bet, bb), el("span", "bet-amt", fmtBB(p.bet, bb)));
      chip.style.left = bp.x + "%";
      chip.style.top = bp.y + "%";
      felt.append(chip);
    }
  });

  // Once a hand ends table.button has already moved on, so use the hand's own button
  var btnSeat = h ? h.button : table.button;
  var dp = seatPoint(btnSeat + 0.3, 34, 30);
  var dealer = el("div", "dealer-btn", "D");
  // At your own seat the button sits on the rail beside your name plate (placed in CSS), clear of your cards
  if (btnSeat === HERO_SEAT) dealer.classList.add("at-hero");
  else {
    dealer.style.left = dp.x + "%";
    dealer.style.top = dp.y + "%";
  }
  dealer.title = "Dealer button";
  felt.append(dealer);

  if (!h) {
    $("you-have").hidden = true;
    $("win-line").hidden = true;
    $("pot").textContent = "";
    $("board").replaceChildren();
    for (var s = 0; s < 5; s++) $("board").append(el("div", "pcard slot lg"));
    var b = blinds();
    $("stage-line").textContent = modeLabel(currentStage(), table.settings.mode) + " · " + fmtChips(b.sb) + "/" + fmtChips(b.bb) + " · your saved table";
    return;
  }

  var potAmt = h.done && h.potWon !== undefined ? h.potWon : potTotal();
  $("pot").replaceChildren(el("span", null, "Pot " + fmtBB(potAmt, h.bb)));
  if (potAmt > 0) $("pot").prepend(chipStackEl(potAmt, h.bb));
  var heroP = players()[HERO_SEAT];
  var youHave = $("you-have");
  youHave.replaceChildren();
  if (heroP.folded && !h.done) {
    youHave.hidden = true;
  } else {
    youHave.hidden = false;
    youHave.append(el("span", "you-label", heroP.folded ? "You folded" : (h.done ? "You had" : "You have")),
      el("span", "you-hand", describeHolding(h.heroCards, h.board)));
  }
  // End of hand: who won, how much, and with what
  var winLine = $("win-line");
  winLine.replaceChildren();
  winLine.hidden = true;
  if (h.done && h.holeCards) {
    var top1 = -1;
    players().forEach(function (wp, ws) { if (wp.won > 0 && (top1 < 0 || wp.won > players()[top1].won)) top1 = ws; });
    if (top1 >= 0) {
      var w = players()[top1];
      var sharers = players().filter(function (x) { return x.won === w.won; });
      var heroIn = sharers.some(function (x) { return x.isHero; });
      var who = sharers.length > 1
        ? sharers.map(function (x) { return x.isHero ? "You" : x.name; }).join(" & ") + " split"
        : (w.isHero ? "You win" : w.name + " wins");
      var shownDown = h.showdown.some(function (x) { return x.seat === top1; });
      var canSee = shownDown || w.isHero || h.revealed !== false;
      winLine.hidden = false;
      winLine.className = "win-line" + (heroIn ? " hero-won" : "");
      // When you win, the banner already names your hand, so the "You had" line would only repeat it
      if (w.isHero) youHave.hidden = true;
      winLine.append(el("span", "win-who", who), el("span", "win-amt", fmtBB(w.won, h.bb)),
        el("span", "win-hand", canSee ? "with " + describeHolding(h.holeCards[top1], h.board) + (shownDown ? "" : " (no showdown)") : "everyone else folded"));
    }
  }
  var board = $("board");
  board.replaceChildren();
  for (var i = 0; i < 5; i++) {
    if (h.board[i]) board.append(cardEl(h.board[i], "lg"));
    else if (revealed) {
      var ghost = cardEl(revealed.board[i], "lg");
      ghost.classList.add("ghost");
      ghost.title = "Would have come next";
      board.append(ghost);
    } else board.append(el("div", "pcard slot lg"));
  }
  var stageLabel = modeLabel(h.stage, h.mode) + (h.straddle ? " · " + fmtChips(h.straddle) + " straddle" : "");
  $("stage-line").textContent = stageLabel + " · " + fmtChips(h.sb) + "/" + fmtChips(h.bb) + (h.ante ? " · ante " + fmtChips(h.ante) : "") +
    " · Hand " + h.no;
}

// ===== RENDERING: CONTROLS =====

// ===== RANGE VIEW =====

const RANGE_RANKS = ["A", "K", "Q", "J", "T", "9", "8", "7", "6", "5", "4", "3", "2"];
const RANGE_STYLE = {
  "Raise": ["r-raise", "Raise"], "3-Bet": ["r-3bet", "3-bet"], "4-Bet": ["r-3bet", "4-bet"],
  "All-In": ["r-allin", "All-in"], "Call": ["r-call", "Call"], "Check": ["r-check", "Check"], "Fold": ["r-fold", "Fold"]
};
let rangeOpen = false;
// Chart help while playing (mini chart, range view, chart reasons in the guard). Off = unassisted.
var hintsOn = true;
try { hintsOn = localStorage.getItem("pokerapp.hints") !== "off"; } catch (e) { /* default on */ }

function rangeHandAt(r, c) {
  if (r === c) return RANGE_RANKS[r] + RANGE_RANKS[c];
  return r < c ? RANGE_RANKS[r] + RANGE_RANKS[c] + "s" : RANGE_RANKS[c] + RANGE_RANKS[r] + "o";
}

let rangeCache = { ctx: null, data: null };

// The chart's action for every starting hand in the current decision, computed once per decision
function rangeData(ctx) {
  if (rangeCache.ctx === ctx) return rangeCache.data;
  var me = players()[HERO_SEAT];
  var cells = [];
  var combos = {};
  for (var r = 0; r < 13; r++) {
    for (var c = 0; c < 13; c++) {
      var hand = rangeHandAt(r, c);
      var chart = heroChartFor(ctx, hand);
      var action = chart ? chart.action : "Fold";
      combos[action] = (combos[action] || 0) + (hand.length === 2 ? 6 : (hand[2] === "s" ? 4 : 12));
      cells.push({ hand: hand, action: action, pair: r === c });
    }
  }
  var data = { cells: cells, combos: combos, mine: handNotation(me.cards), myChart: heroChartFor(ctx) };
  rangeCache = { ctx: ctx, data: data };
  return data;
}

// Colors-only chart in the corner of the table, with the player's hand marked
function renderMiniRange() {
  var box = $("mini-range");
  var ctx = pendingHero && pendingHero.ctx;
  box.replaceChildren();
  if (!hintsOn || !ctx || ctx.street !== "preflop") { box.hidden = true; return; }
  box.hidden = false;
  var data = rangeData(ctx);
  var myAction = data.myChart ? data.myChart.action : "Fold";
  var myStyle = RANGE_STYLE[myAction] || RANGE_STYLE.Fold;
  var label = el("span", "mini-label");
  label.append(document.createTextNode("Chart "), el("strong", "mini-act " + myStyle[0], myStyle[1]));
  var grid = el("span", "mini-grid");
  data.cells.forEach(function (cell) {
    var style = RANGE_STYLE[cell.action] || RANGE_STYLE.Fold;
    grid.append(el("span", "mini-cell " + style[0] + (cell.hand === data.mine ? " mine" : "")));
  });
  box.append(label, grid);
  box.title = data.mine + ": chart says " + myStyle[1].toLowerCase() + ". Tap for the full range view.";
}

function renderRangeView() {
  var box = $("range-view");
  var ctx = pendingHero && pendingHero.ctx;
  renderMiniRange();
  box.replaceChildren();
  if (!hintsOn || !rangeOpen || !ctx || ctx.street !== "preflop") { box.hidden = true; return; }
  box.hidden = false;

  var me = players()[HERO_SEAT];
  var data = rangeData(ctx);
  var mine = data.mine;
  var myChart = data.myChart;
  var combos = data.combos;
  var grid = el("div", "range-grid");
  data.cells.forEach(function (cell) {
    var style = RANGE_STYLE[cell.action] || RANGE_STYLE.Fold;
    var node = el("div", "range-cell " + style[0] + (cell.hand === mine ? " mine" : "") + (cell.pair ? " pair" : ""), cell.hand);
    node.title = cell.hand + ": " + style[1];
    grid.append(node);
  });

  var effBB = Math.round(effectiveStack(HERO_SEAT) / table.hand.bb);
  var head = el("header", "range-head");
  var title = el("div");
  title.append(el("h3", null, (myChart ? myChart.spot : "Pre-flop") + " · " + me.pos),
    el("p", "range-sub", effBB + "bb effective · " + modeLabel(table.hand.stage, table.hand.mode) + (table.hand.straddle ? " (straddled)" : "") +
      (ctx.raises ? " · " + players()[ctx.lastRaiser].pos + " raised last" : "")));
  var hide = el("button", "btn ghost small", "Hide");
  hide.type = "button";
  hide.addEventListener("click", function () { rangeOpen = false; renderControls(); });
  head.append(title, hide);

  var legend = el("div", "range-legend");
  ["Raise", "3-Bet", "4-Bet", "All-In", "Call", "Check", "Fold"].forEach(function (a) {
    if (!combos[a]) return;
    var item = el("span", "range-legend-item");
    item.append(el("span", "range-swatch " + RANGE_STYLE[a][0]),
      document.createTextNode(RANGE_STYLE[a][1] + " " + Math.round(combos[a] / 13.26 * 10) / 10 + "%"));
    legend.append(item);
  });

  var myAction = myChart ? myChart.action : "Fold";
  var myStyle = RANGE_STYLE[myAction] || RANGE_STYLE.Fold;
  var yours = el("p", "range-yours");
  yours.append(document.createTextNode("Your hand: "), el("strong", null, cardsText(me.cards) + " (" + mine + ")"),
    document.createTextNode(" → chart says "), el("strong", "range-act " + myStyle[0], myStyle[1].toLowerCase()));
  var side = el("div", "range-side");
  side.append(legend, yours);
  if (myChart && myChart.explanation) side.append(el("p", "range-why", myChart.explanation));
  side.append(el("p", "fb-note", "Pairs run down the diagonal, suited hands above it, offsuit below. Your hand is outlined. The action buttons use the same colors: blue is a 3-bet or 4-bet, striped purple is all-in."));

  var body = el("div", "range-body");
  body.append(grid, side);
  box.append(head, body);
}

// ===== TIP =====
// A clue for a close spot: where your hand stands against what the action says, plus the price.
// It never names the play. Using one takes the hand out of the chart-off (unassisted) score.

// What a bet or raise usually means, by the player's style (when you can see it), size and street
function betRead(p, frac, isRaise, street) {
  var known = styleShown(p);
  var late = street === "turn" || street === "river";
  var size = frac >= 0.9 ? "a pot-size bet" : frac >= 0.6 ? "a big bet" : frac >= 0.4 ? "a medium bet" : "a small bet";
  var who = p.name + (known ? " (" + BOT_STYLES[p.style].label + ")" : "");
  size += " on the " + street;
  if (isRaise && late) return who + " raised on the " + street + ". At $1/2 a late raise is almost always two pair or better; bluff-raises here are rare.";
  if (isRaise) return who + " raised. Flop raises are strong hands and big draws; the loose players raise draws more.";
  if (!known) return who + " made " + size + ". You haven't pinned their type yet (tap their seat for a read). At $1/2, big late bets lean strong and small ones lean medium.";
  if (p.style === "CALL" || p.style === "NIT") {
    if (frac >= 0.6) return who + " made " + size + ". Passive players size up with strong hands: think two pair or better, sometimes a big draw.";
    if (frac <= 0.35) return who + " made " + size + ". From a passive player that's usually a medium hand or a draw, not a monster" + (street === "river" ? "; on the river it's often a real but thin hand like top pair, weak kicker." : ".");
    return who + " made " + size + ". From a passive player it's usually a real pair or better.";
  }
  if (p.style === "LAG") return who + " made " + size + ". Loose-aggressive players bet a wide mix: strong hands, draws and some bluffs.";
  return who + " made " + size + ". A solid player's bet: usually a real hand or a good draw, with a few bluffs.";
}

function heroTip(ctx) {
  var h = table.hand;
  var me = players()[HERO_SEAT];
  var bb = h.bb;
  var lines = [];
  var live = players().filter(function (p, s) { return s !== HERO_SEAT && !p.folded; });
  var order = actingOrder(ctx.street);
  var mine = order.indexOf(HERO_SEAT);
  var behind = order.filter(function (s, i) { return i > mine && !players()[s].folded && !players()[s].allIn; }).length;

  if (ctx.street === "preflop") {
    var hand = handNotation(me.cards);
    var p = handPercentile(hand, false);
    lines.push(["Your hand", describeHolding(me.cards, []) + (p <= 0.5 ? ", in the top " + pct(p) + " of starting hands." : ", one of the weakest " + pct(1 - p) + " of starting hands.")]);
    var rangePct, rangeWho;
    if (ctx.raises === 0) {
      var limpers = limperCount();
      if (limpers) {
        lines.push(["The action", limpers + (limpers === 1 ? " player limped" : " players limped") + ". Limps are mostly medium hands, small pairs and suited cards; most strong hands raise. " +
          behind + (behind === 1 ? " player is" : " players are") + " still to act behind you."]);
        rangePct = 0.35; rangeWho = "a limper's range";
      } else if (ctx.toCall === 0) {
        lines.push(["The action", "Nobody raised. Only limpers or the straddle in front of you; you can see a flop for free."]);
      } else {
        rangePct = OPEN_PCT[me.pos] || 0.2; rangeWho = "a normal opening range from the " + me.pos;
        lines.push(["The action", "Folded to you in the " + me.pos + ", with " + behind + (behind === 1 ? " player" : " players") + " still to act behind you." +
          (h.live ? " Live, offsuit hands that get dominated play worse in big multiway pots." : "")]);
      }
    } else {
      var raiser = players()[ctx.lastRaiser];
      var known = styleShown(raiser);
      rangePct = (raiser.range && raiser.range.pct) || 0.15;
      if (h.mood === "action" || h.mood === "wild") rangePct = Math.min(0.5, rangePct * 1.5);
      if (known && (raiser.style === "LAG" || raiser.style === "CALL")) rangePct = Math.min(0.55, rangePct * 1.3);
      if (known && raiser.style === "NIT") rangePct *= 0.75;
      // An oversized raise is a stronger range than a normal-size one
      var normalOpen = h.live ? (h.mood === "action" ? bb * 15 : bb * 9) : bb * 4;
      if (ctx.raises === 1 && ctx.currentBet >= normalOpen * 2) rangePct *= 0.6;
      var callers = callersOfBet(HERO_SEAT, ctx);
      rangeWho = raiser.name + "'s range";
      lines.push(["The action", raiser.name + " (" + raiser.pos + (known ? ", " + BOT_STYLES[raiser.style].label : "") + ") " +
        (ctx.raises === 1 ? "raised" : "re-raised") + " to " + fmtBB(ctx.currentBet, bb) + (callers ? " and " + callers + (callers === 1 ? " player called" : " players called") : "") +
        ". That's roughly the top " + pct(rangePct) + " of hands" + (ctx.raises >= 2 ? ", and re-raises at $1/2 are mostly big pairs and AK" : "") + "." +
        (behind ? " " + behind + (behind === 1 ? " player" : " players") + " can still act behind you." : "")]);
    }
    if (rangePct) {
      var where = p <= rangePct * 0.3 ? "near the top of " : p <= rangePct ? "inside " : (p <= rangePct * 1.5 && p <= rangePct + 0.1) ? "just outside " : "well below ";
      lines.push(["Strength vs the action", "Your hand is " + where + rangeWho + "."]);
    }
    if (ctx.toCall > 0) {
      var eff = effectiveStack(HERO_SEAT);
      var call = Math.min(ctx.toCall, me.stack);
      lines.push(["Price and stacks", "It costs " + fmtBB(call, bb) + " to continue; effective stacks are " + fmtBB(eff, bb) + ", about " + Math.round(eff / Math.max(1, call)) +
        "× the call. Small pairs and suited hands want about 15× or more to play for a big hand."]);
    }
    return lines;
  }

  // After the flop
  var board = h.board;
  var wet = boardWetness(board);
  lines.push(["Your hand", describeHolding(me.cards, board) + ". The board is " + (wet >= 1.5 ? "wet: lots of straight and flush draws around." : wet >= 0.5 ? "a bit connected." : "dry: few draws.")]);
  var start = 0;
  for (var i = h.actions.length - 1; i >= 0; i--) if (h.actions[i].type === "street") { start = h.actions[i].pot || 0; break; }
  if (ctx.toCall > 0 && ctx.lastRaiser !== null && ctx.lastRaiser !== undefined) {
    var bettor = players()[ctx.lastRaiser];
    var frac = ctx.currentBet / Math.max(1, start);
    lines.push(["The action", betRead(bettor, frac, ctx.raises >= 2, ctx.street)]);
  } else {
    var checked = h.actions.filter(function (a) { return a.street === ctx.street && a.type === "check"; }).length;
    lines.push(["The action", (checked ? checked + (checked === 1 ? " player checked" : " players checked") + " to you. Checks are mostly medium hands and draws, though passive players slow-play big hands sometimes."
      : "You're first to act.") + " " + live.length + (live.length === 1 ? " opponent is" : " opponents are") + " in the pot."]);
  }
  // Equity against the ranges the bots' model gives each opponent. Uses Math.random so it never
  // disturbs the seeded deck (replays stay identical).
  var saved = randSource;
  randSource = Math.random;
  var eq;
  try { eq = estimateEquity(HERO_SEAT, 600); } finally { randSource = saved; }
  var fair = 1 / (live.length + 1);
  var eqText = "Against the hands their actions point to, you win about " + Math.round(eq * 100) + "% of the time (a rough estimate). Your fair share with " +
    (live.length + 1) + " players is " + Math.round(fair * 100) + "%.";
  if (ctx.toCall > 0) {
    var c = Math.min(ctx.toCall, me.stack);
    var need = c / (ctx.pot + c);
    eqText += " Calling " + fmtBB(c, bb) + " into " + fmtBB(ctx.pot, bb) + " needs about " + Math.round(need * 100) + "%" +
      (behind ? ", and " + behind + (behind === 1 ? " player" : " players") + " behind can still raise, so you need a bit more." : ".");
  }
  lines.push(["Equity and price", eqText]);
  return lines;
}

// Compact pre-flop verdict at the top of the action area, so phones don't scroll to the hand panel
function preflopCheckStrip(h) {
  if (!h || !h.checks || !h.checks.length) return null;
  var strip = el("div", "pf-check");
  h.checks.forEach(function (c) {
    if (!c.you) return;
    var verdict = checkVerdict(c.you, c.chart, c.effBB);
    var line = el("p", "pf-check-line");
    line.append(el("span", "chip " + verdict, verdict === "match" ? "✓ Matches chart" : verdict === "close" ? "≈ Close to chart" : "✗ Off chart"),
      document.createTextNode(" " + (h.checks.length > 1 ? c.spot + ": " : "Pre-flop: ") + "you " + c.you.toLowerCase() + ", chart says " + c.chart.toLowerCase()));
    if (c.explanation) line.title = c.explanation;
    strip.append(line);
  });
  return strip.childNodes.length ? strip : null;
}

function renderControls() {
  renderRangeView();
  var box = $("controls");
  box.replaceChildren();
  var h = table.hand;
  box.classList.toggle("in-hand", !!table.running && !table.loading);
  var strip = table.loading ? null : preflopCheckStrip(h);
  if (strip) box.append(strip);

  if (table.loading) {
    box.append(el("p", "controls-note waiting", "Loading your saved table…"));
    return;
  }

  if (!h && !players().length) {
    var startBtn = el("button", "btn primary big", "Deal first hand");
    startBtn.type = "button";
    startBtn.addEventListener("click", newSession);
    box.append(startBtn);
    return;
  }

  if (table.over) {
    var out = el("p", "controls-note", "You busted on hand " + table.handNo + " in level " + (table.level + 1) + ". Review the hand, then start a new tournament.");
    var again = el("button", "btn primary", "New tournament");
    again.type = "button";
    again.addEventListener("click", function () { table.over = false; newSession(); });
    box.append(out, again);
    return;
  }

  if (!table.running) {
    var hero = realTable().players[HERO_SEAT];
    var row = el("div", "controls-row between");
    var next = el("button", "btn primary big", "Deal next hand");
    next.type = "button";
    next.id = "deal-next";
    var real = realTable().settings;
    var cash = real.mode !== "tournament";
    var start = cash ? real.cashDepth * CASH_BLINDS.bb : TOURNEY_START;
    next.disabled = cash && hero.stack < CASH_BLINDS.bb;
    next.dataset.keyhint = "Space";
    next.addEventListener("click", playHand);
    row.append(next);
    var again = table.viewing;
    if (canReplay(again)) {
      var replayBtn = el("button", "btn ghost", "Play hand " + again.no + " again");
      replayBtn.type = "button";
      replayBtn.title = "Same seats, stacks and cards. The bots repeat their moves until you change yours. Practice only: not counted in your stats.";
      replayBtn.addEventListener("click", function () { replayHand(again.practice ? again.source : again); });
      row.append(replayBtn);
    }
    if (canUndo()) {
      var last = lastRealHand();
      var undoBtn = el("button", "btn ghost undo" + (undoArmed ? " armed" : ""), undoArmed ? "Tap again to undo hand " + last.no : "Undo hand " + last.no);
      undoBtn.type = "button";
      undoBtn.title = "Misclick? Put every stack back to before hand " + last.no + " and remove it from your stats and saved hands.";
      undoBtn.addEventListener("click", function () {
        if (!undoArmed) { undoArmed = true; renderControls(); return; }
        undoLastHand();
      });
      row.append(undoBtn);
    }
    if (cash && hero.stack < start) {
      var top = el("button", "btn", "Top up to " + fmtBB(start, CASH_BLINDS.bb));
      top.type = "button";
      top.addEventListener("click", function () {
        hero.stack = start;
        table.topUps += 1;
        saveTable();
        renderAll();
      });
      row.append(top);
    }
    box.append(row);
    if (table.undoneNote) box.append(el("p", "controls-note undone", table.undoneNote));
    else if (!h) box.append(el("p", "controls-note", "Welcome back. Your table, stacks and session are where you left them. A hand that was still in progress when you left isn't saved."));
    return;
  }

  if (!pendingHero) {
    var actor = table.acting !== null && table.acting !== undefined ? players()[table.acting] : null;
    box.append(el("p", "controls-note waiting", actor && !actor.isHero ? actor.name + " (" + actor.pos + ") is thinking…" : "Dealing…"));
    return;
  }

  var ctx = pendingHero.ctx;
  var me = players()[HERO_SEAT];
  var bb = ctx.bb;
  var maxTo = me.stack + me.bet;

  var info = el("p", "controls-info");
  info.append(el("span", "ci-street", STREET_LABELS[ctx.street]));
  [["Pot", fmtBB(ctx.pot, bb)], ctx.toCall > 0 ? ["To call", fmtBB(Math.min(ctx.toCall, me.stack), bb)] : null, ["Your stack", fmtBB(me.stack, bb)]].forEach(function (f) {
    if (!f) return;
    var fact = el("span", "ci-fact", f[0]);
    fact.append(" ", el("strong", null, f[1]));
    info.append(" ", fact);
  });
  box.append(info);

  var row = el("div", "controls-row actions");
  function addBtn(label, cls, decision, key) {
    var b = el("button", "btn " + cls);
    b.type = "button";
    if (key) b.dataset.key = key;
    var parts = [].concat(label);
    var armed = guardArmed === decisionKey(decision);
    if (armed) b.classList.add("armed");
    var main = el("span", "btn-main");
    main.append(el("span", "btn-verb", (armed ? "Confirm: " : "") + parts[0]));
    if (parts[1]) main.append(" ", el("span", "btn-amt", parts[1]));
    b.append(main);
    if (parts[2]) { b.classList.add("has-note"); b.append(" ", el("span", "btn-note", parts[2])); }
    b.addEventListener("click", function () { heroChoose(decision); });
    row.append(b);
    return b;
  }
  if (ctx.toCall > 0) addBtn("Fold", "fold big", { type: "fold" }, "f");
  if (ctx.toCall === 0) addBtn("Check", "check", { type: "check" }, "c");
  else addBtn(["Call", fmtBB(Math.min(ctx.toCall, me.stack), bb), me.stack <= ctx.toCall ? "all-in" : ""], "call", { type: "call" }, "c");

  var canRaise = maxTo > ctx.currentBet && me.stack > ctx.toCall;
  var reRaise = ctx.street === "preflop" && ctx.raises >= 1;
  var verb = ctx.currentBet === 0 ? "Bet" : (reRaise ? (ctx.raises === 1 ? "3-bet to" : "4-bet to") : "Raise to");
  if (canRaise) {
    raisePresets(ctx).forEach(function (preset) {
      var amount = fmtBB(preset.to, bb);
      addBtn([verb, amount, preset.label === amount ? "" : preset.label], reRaise ? "threebet" : "raise", { type: "raise", to: preset.to });
    });
    addBtn(["All-in", fmtBB(maxTo, bb)], "allin", { type: "raise", to: maxTo });
  }
  box.append(row);

  // Secondary controls (Tip, custom raise, range view) share one line to keep the panel short
  var extras = el("div", "controls-extras");
  box.append(extras);

  // Tip: a clue about hand strength against the action, never the play itself
  var tipRow = extras;
  var tipBtn = el("button", "btn ghost small tip-btn", pendingHero.tip ? "Hide tip" : "Tip");
  tipBtn.type = "button";
  tipBtn.dataset.key = "t";
  tipBtn.title = "A clue for close spots: your hand strength against the action, the price and the stacks. It doesn't say what to do. Hands where you use a tip don't count toward your chart-off score.";
  tipBtn.addEventListener("click", function () {
    if (pendingHero.tip) { pendingHero.tip = null; pendingHero.tipHidden = true; renderControls(); return; }
    pendingHero.tip = pendingHero.tipCache || (pendingHero.tipCache = heroTip(ctx));
    h.tipped = true;
    h.unassisted = false;
    renderControls();
  });
  tipRow.append(tipBtn);
  if (pendingHero.tip) {
    var tipBox = el("div", "tip-box");
    tipBox.setAttribute("aria-live", "polite");
    pendingHero.tip.forEach(function (t) {
      var line = el("p", "tip-line");
      line.append(el("strong", null, t[0] + ": "), document.createTextNode(t[1]));
      tipBox.append(line);
    });
    box.append(tipBox);
  }

  if (canRaise) {
    var form = el("form", "custom-raise");
    var minTo = Math.min(maxTo, ctx.currentBet + ctx.minRaise);
    var money = showMoney();
    var unitSize = money ? 1 : bb;
    var label = el("label", null, verb + (money ? (isCash() ? " ($)" : " (chips)") : " (bb)"));
    label.htmlFor = "custom-amount";
    var input = el("input");
    input.id = "custom-amount";
    input.type = "number";
    input.step = money ? "1" : "0.5";
    input.min = String(Math.round((minTo / unitSize) * 10) / 10);
    input.max = String(Math.round((maxTo / unitSize) * 10) / 10);
    input.placeholder = input.min + "–" + input.max;
    var go = el("button", "btn ghost", verb);
    go.type = "submit";
    var err = el("span", "custom-error");
    form.append(label, input, go, err);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var chips = Math.round(parseFloat(input.value) * unitSize);
      if (!isFinite(chips) || chips < minTo) {
        err.textContent = "Minimum is " + fmtBB(minTo, bb) + ".";
        return;
      }
      heroChoose({ type: "raise", to: Math.min(chips, maxTo) });
    });
    extras.append(form);
  }
  if (ctx.street === "preflop" && hintsOn) {
    var rangeBtn = el("button", "btn ghost small range-toggle", rangeOpen ? "Hide range" : "Range view");
    rangeBtn.type = "button";
    rangeBtn.dataset.key = "r";
    rangeBtn.setAttribute("aria-expanded", rangeOpen ? "true" : "false");
    rangeBtn.addEventListener("click", function () {
      rangeOpen = !rangeOpen;
      renderControls();
    });
    extras.append(rangeBtn);
  }
  if (guardArmed) {
    var armedWhy = guardArmedReason();
    box.insertBefore(el("p", "guard-note", (armedWhy ? armedWhy + " " : "") + "Tap the highlighted button again to confirm, or pick something else."), row);
  }
  var note = el("span", "controls-foot");
  var gt = el("button", "link-btn", "Misclick guard: " + (guardOn ? "on" : "off"));
  gt.type = "button";
  gt.title = "When on, off-chart pre-flop calls and raises, and anything over 25bb, need a second tap.";
  gt.addEventListener("click", function () {
    guardOn = !guardOn;
    guardArmed = null;
    try { localStorage.setItem("pokerapp.guard", guardOn ? "on" : "off"); } catch (e) { /* this visit only */ }
    renderControls();
  });
  note.append(gt);
  extras.append(note);
}

function guardArmedReason() {
  if (!guardArmed || !pendingHero) return null;
  var parts = guardArmed.split(":");
  return guardReason({ type: parts[0], to: parts[1] ? parseFloat(parts[1]) : undefined });
}

// ===== RENDERING: HAND PANEL =====

function actionLine(a, bb) {
  var you = a.isHero;
  var who = you ? "You" : a.name;
  function verb(base) { return you ? base : base + "s"; }
  if (a.type === "post") return who + " " + verb("post") + " " + a.label + " " + fmtBB(a.add, bb);
  if (a.type === "fold") return who + " " + verb("fold");
  if (a.type === "check") return who + " " + verb("check");
  if (a.type === "call") return who + " " + verb("call") + " " + fmtBB(a.add, bb) + (a.allIn ? (you ? " and are all-in" : " and is all-in") : "");
  if (a.type === "bet") return who + " " + verb("bet") + " " + fmtBB(a.to, bb) + (a.allIn ? " (all-in)" : "");
  return who + " " + verb("raise") + " to " + fmtBB(a.to, bb) + (a.allIn ? " (all-in)" : "");
}

function renderPanel() {
  var h = table.viewing;
  var log = $("hand-log");
  log.replaceChildren();
  $("hand-result").replaceChildren();
  $("chart-check").replaceChildren();
  if (!h) {
    $("hand-title").textContent = "No hand yet";
    $("hand-sub").textContent = "Pick a game and deal. Every hand you play is logged here for review.";
    renderReview();
    return;
  }
  $("hand-title").textContent = (h.practice ? "Replay of hand " : "Hand ") + h.no + (h === table.hand && !h.done ? " · in progress" : "");
  $("hand-sub").textContent = "You: " + h.heroPos + " with " + cardsText(h.heroCards) + " · " + modeLabel(h.stage, h.mode) +
    " · " + fmtChips(h.sb) + "/" + fmtChips(h.bb) + (h.ante ? " ante " + fmtChips(h.ante) : "");

  if (h.notice) log.append(el("li", "log-notice", h.notice));
  var street = null;
  var group = null;
  h.actions.forEach(function (a) {
    if (a.type === "street" || street === null) {
      street = a.type === "street" ? a.street : "preflop";
      var head = el("li", "log-street");
      head.append(el("span", "log-street-name", STREET_LABELS[street]));
      if (a.type === "street") head.append(el("span", "log-board", cardsText(a.board) + " · pot " + fmtBB(a.pot, h.bb)));
      log.append(head);
      group = el("li", "log-actions");
      log.append(group);
      if (a.type === "street") return;
    }
    var line = el("span", "log-action" + (a.isHero ? " hero" : ""), actionLine(a, h.bb));
    group.append(line);
  });

  if (h.done) {
    var res = $("hand-result");
    if (h.showdown.length) {
      var sd = el("ul", "showdown");
      h.showdown.forEach(function (s) {
        sd.append(el("li", null, (s.seat === HERO_SEAT ? "You" : s.name) + " (" + s.pos + "): " + cardsText(s.cards) + " · " + s.hand));
      });
      res.append(sd);
      if (h.holeCards && h.revealed !== false) {
        var shown = h.showdown.map(function (s) { return s.seat; });
        var folded = h.seats.map(function (x, seat) { return seat; }).filter(function (seat) { return shown.indexOf(seat) === -1 && h.holeCards[seat]; });
        if (folded.length) {
          res.append(el("p", "rest-folded", "Folded: " + folded.map(function (seat) {
            return seatLabel(h, seat) + " " + cardsText(h.holeCards[seat]);
          }).join(" · ")));
        }
      }
    }
    h.results.forEach(function (r) { res.append(el("p", "result-line", r.replace(/^You wins/, "You win").replace(/^You split/, "You split").replace(/^You gets/, "You get"))); });
    var net = el("p", "net " + (h.heroNet > 0 ? "up" : h.heroNet < 0 ? "down" : "flat"), "Your result: " + signedBB(h.heroNet, h.bb));
    res.append(net);
    renderChartCheck(h);
  }
  renderRest(h);
  renderReview();
}

// ===== REST OF THE HAND (hindsight) =====

function canShowRest(h) {
  return !!(h && h.done && !h.showdown.length && h.runout && h.holeCards);
}

// Who would have reached showdown if the hand had been checked down from where it stopped
function restOfHand(h) {
  var board = h.board.concat(h.runout).slice(0, 5);
  var foldedAt = {};
  h.actions.forEach(function (a, i) { if (a.type === "fold") foldedAt[a.seat] = i; });
  var heroFold = foldedAt[HERO_SEAT];
  var contenders = [];
  if (heroFold !== undefined) {
    h.seats.forEach(function (x, seat) {
      if (foldedAt[seat] === undefined || foldedAt[seat] >= heroFold) contenders.push(seat);
    });
  } else {
    var lastFold = -1, lastSeat = null;
    Object.keys(foldedAt).forEach(function (seat) {
      if (foldedAt[seat] > lastFold) { lastFold = foldedAt[seat]; lastSeat = Number(seat); }
    });
    h.seats.forEach(function (x, seat) { if (foldedAt[seat] === undefined) contenders.push(seat); });
    if (lastSeat !== null) contenders.push(lastSeat);
  }
  var hands = contenders.map(function (seat) {
    var made = evaluateHand(h.holeCards[seat].concat(board));
    return { seat: seat, cards: h.holeCards[seat], name: made.name, score: made.score };
  });
  var best = hands.reduce(function (b, x) { return !b || compareScore(x.score, b) > 0 ? x.score : b; }, null);
  hands.forEach(function (x) { x.wins = compareScore(x.score, best) === 0; });
  var splits = hands.filter(function (x) { return x.wins; }).length > 1;
  var others = h.seats.map(function (x, seat) { return seat; })
    .filter(function (seat) { return contenders.indexOf(seat) === -1; });
  return { board: board, newCards: h.runout.length, hands: hands, splits: splits, others: others };
}

function seatLabel(h, seat) {
  return seat === HERO_SEAT ? "You (" + h.seats[seat].pos + ")" : h.seats[seat].name + " (" + h.seats[seat].pos + ")";
}

function renderRest(h) {
  var box = $("rest-of-hand");
  box.replaceChildren();
  if (!canShowRest(h)) return;
  var toggle = el("button", "btn ghost", h.revealed ? "Hide the rest of the hand" :
    (h.runout.length ? "See the rest of the hand" : "See what everyone had"));
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", h.revealed ? "true" : "false");
  toggle.addEventListener("click", function () {
    h.revealed = !h.revealed;
    renderRest(h);
    if (h === table.hand) renderTable();
  });
  box.append(toggle);
  if (!h.revealed) return;

  var rest = restOfHand(h);
  var panel = el("div", "rest-panel");
  if (rest.newCards) {
    var row = el("div", "rest-board");
    row.append(el("span", "rest-label", "Run-out"));
    var cards = el("div", "rest-cards");
    rest.board.forEach(function (c, i) {
      var node = cardEl(c, "sm");
      if (i >= rest.board.length - rest.newCards) node.classList.add("new");
      cards.append(node);
    });
    row.append(cards);
    panel.append(row);
  }
  var list = el("ul", "rest-hands");
  rest.hands.forEach(function (x) {
    var li = el("li", x.wins ? "wins" : "");
    li.append(el("span", "rest-who", seatLabel(h, x.seat)), el("span", "rest-hole", cardsText(x.cards)),
      el("span", "rest-made", x.name + (x.wins ? (rest.splits ? " · would split" : " · would win") : "")));
    list.append(li);
  });
  panel.append(list);
  if (rest.others.length) {
    panel.append(el("p", "rest-folded", "Folded earlier: " + rest.others.map(function (seat) {
      return seatLabel(h, seat) + " " + cardsText(h.holeCards[seat]);
    }).join(" · ")));
  }
  panel.append(el("p", "fb-note", "Hindsight only: this assumes the next cards came off as dealt and nobody bet again. " +
    "Judge your decision by what you knew at the time."));
  box.append(panel);
}

const AGGRESSIVE = ["Raise", "3-Bet", "4-Bet", "5-Bet", "All-In"];

// Going all-in deep when the chart wants a normal raise risks the whole stack to win the blinds
const DEEP_SHOVE_BB = 25;

function checkVerdict(you, chart, effBB) {
  if (you === chart) return "match";
  if (you === "Check" && chart === "Fold") return "match";
  if (you === "All-In" && ["Raise", "3-Bet", "4-Bet"].indexOf(chart) !== -1 && effBB > DEEP_SHOVE_BB) return "miss";
  if (AGGRESSIVE.indexOf(you) !== -1 && AGGRESSIVE.indexOf(chart) !== -1) return "close";
  if ((you === "Call" && chart === "All-In") || (you === "All-In" && chart === "Call")) return "close";
  return "miss";
}

// The worst verdict across the hand's pre-flop decisions, or null if none were graded
function chartVerdict(h) {
  var list = h.checks || (h.heroChart && h.heroChart.action && h.heroFirst ? [{ chart: h.heroChart.action, you: h.heroFirst }] : []);
  if (!list.length) return null;
  var rank = { match: 0, close: 1, miss: 2 };
  return list.map(function (c) { return checkVerdict(c.you, c.chart, c.effBB); })
    .reduce(function (worst, v) { return rank[v] > rank[worst] ? v : worst; }, "match");
}

// Did the chart want Hero in this hand at all? Most hands are easy folds, so matching those says little:
// the skill is in the hands you should play. (A free check in the big blind is neither.)
function chartSaysPlay(h) {
  var list = h.checks || (h.heroChart && h.heroChart.action ? [{ chart: h.heroChart.action }] : []);
  return list.some(function (c) { return c.chart !== "Fold" && c.chart !== "Check"; });
}

// "57% of the hands you should play (51) · 97% of folds (277)", from counts
function skillText(playOk, playN, foldOk, foldN) {
  function part(ok, n, what) { return n ? Math.round(ok / n * 100) + "% on " + what + " (" + ok + " of " + n + ")" : "no " + what + " yet"; }
  return part(playOk, playN, "hands to play") + " · " + part(foldOk, foldN, "folds");
}

function renderChartCheck(h) {
  var box = $("chart-check");
  var list = h.checks || (h.heroChart && h.heroChart.action ? [{ spot: "First decision", chart: h.heroChart.action, you: h.heroFirst }] : []);
  list.forEach(function (c) {
    if (!c.you) return;
    var verdict = checkVerdict(c.you, c.chart, c.effBB);
    var chip = el("span", "chip " + verdict, verdict === "match" ? "Matches chart" : verdict === "close" ? "Close to chart" : "Off chart");
    var line = el("p", "chart-line");
    var deepShove = c.you === "All-In" && verdict === "miss" && ["Raise", "3-Bet", "4-Bet"].indexOf(c.chart) !== -1;
    line.append(chip, el("span", "chart-spot", c.spot + ": "), document.createTextNode("you " + c.you.toLowerCase() + ", chart says " +
      c.chart.toLowerCase() + (c.limpers ? " (chart assumes no limpers; there were " + c.limpers + ")" : "") + "." +
      (deepShove ? " At " + c.effBB + "bb deep, shoving risks your whole stack where a normal-size " + c.chart.toLowerCase() + " does the job." : "")));
    box.append(line);
  });
}

// ===== VERDICT GRADES =====

// Longest names first so "Big mistake" isn't read as "Mistake"; "Close spot" is the old scale's middle grade
const VERDICT_GRADES = [
  { name: "Big mistake", key: "big" },
  { name: "Questionable", key: "questionable" },
  { name: "Excellent", key: "excellent" },
  { name: "Close spot", key: "okay", label: "Okay" },
  { name: "Mistake", key: "mistake" },
  { name: "Good", key: "good" },
  { name: "Okay", key: "okay" }
];

function verdictGrade(text) {
  var t = String(text || "").replace(/\*/g, "").trim().toLowerCase();
  for (var i = 0; i < VERDICT_GRADES.length; i++) {
    if (t.indexOf(VERDICT_GRADES[i].name.toLowerCase()) === 0) {
      return { key: VERDICT_GRADES[i].key, label: VERDICT_GRADES[i].label || VERDICT_GRADES[i].name };
    }
  }
  return null;
}

function reviewGrade(review) {
  var m = String(review || "").match(/verdict\s*:\s*(.*)/i);
  return m ? verdictGrade(m[1]) : null;
}

// ===== HAND ARCHIVE (UI) =====

function archiveEntry(h) {
  var grade = reviewGrade(h.review);
  return {
    id: handKey(h),
    at: h.at,
    sessionId: h.sessionId,
    no: h.no,
    mode: h.mode,
    net: round1(h.heroNet / h.bb),
    text: historyText(h),
    review: h.review || null,
    verdict: grade ? grade.label : null,
    chartOff: !!h.unassisted,
    tipped: !!h.tipped,
    chart: chartVerdict(h),
    play: chartSaysPlay(h)
  };
}

function exportText(entries) {
  var header = "Hold'em Practice Table: " + entries.length + " hands, exported " + new Date().toLocaleString() + ".";
  return [header].concat(entries.map(function (e) {
    return e.text + (e.review ? "\nClaude's review:\n" + e.review : "");
  })).join("\n\n---\n\n") + "\n";
}

function exportFilename() {
  return "poker-hands-" + new Date().toISOString().slice(0, 10) + ".txt";
}

async function downloadArchive(note) {
  note.textContent = "Preparing your hands…";
  var entries = await archiveAll();
  if (!entries.length) { note.textContent = "No hands archived yet."; return; }
  var text = exportText(entries);
  var downloads = window.claude && typeof window.claude.use === "function" ? await window.claude.use("downloads") : null;
  if (downloads) {
    try {
      await downloads.save({ filename: exportFilename(), data: text });
      note.textContent = "Saved " + entries.length + " hands.";
    } catch (e) {
      note.textContent = e && e.code === "declined" ? "Download cancelled." : "Downloads aren't available here. Use Copy all hands instead.";
    }
    return;
  }
  var url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  var a = document.createElement("a");
  a.href = url;
  a.download = exportFilename();
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  note.textContent = "Downloaded " + entries.length + " hands.";
}

function renderArchive() {
  var box = $("archive-row");
  if (!box) return;
  box.replaceChildren();
  var head = el("p", "archive-count");
  head.append(el("strong", null, archive.count + (archive.count === 1 ? " hand" : " hands")),
    document.createTextNode(" in your archive" + (archive.kind === "claude" ? " on your Claude account. Ask Claude in your chat to review them." : " on this device.")));
  box.append(head);
  var note = el("p", "fb-note");
  if (archive.error) { note.textContent = archive.error; note.classList.add("warn"); }
  if (archive.count) {
    var row = el("div", "archive-actions");
    var dl = el("button", "btn ghost small", "Download all hands");
    dl.type = "button";
    dl.addEventListener("click", function () { downloadArchive(note); });
    var cp = el("button", "btn ghost small", "Copy all hands");
    cp.type = "button";
    var copyHost = el("div", "archive-copy");
    cp.addEventListener("click", function () {
      archiveAll().then(function (entries) { copyText(exportText(entries), copyHost); });
    });
    row.append(dl, cp);
    box.append(row, copyHost);
  }
  box.append(note);
}

// ===== HAND HISTORY TEXT (for Claude) =====

function historyText(h) {
  historyMode = true;
  try {
    return historyLines(h);
  } finally {
    historyMode = false;
  }
}

function handWords(hand) {
  if (hand.length === 2) return "pocket " + hand;
  return hand.slice(0, 2) + (hand[2] === "s" ? " suited" : " offsuit");
}

// What Hero actually holds on a street, so reviews don't invent draws: "; Hero has Pair of Jacks, no draw"
// Plain-English holding: "Top pair, King kicker · flush draw", "Overpair (Queens)", "KJ suited"
// On a paired board, "two pair" is the board's pair plus one pair of the player's own.
// Returns { own, boardPair } in that case, otherwise null.
function boardPairTwoPair(best, boardOnly) {
  if (best.score[0] !== 2 || boardOnly.score[0] !== 1) return null;
  var bp = boardOnly.score[1];
  if (best.score[1] !== bp && best.score[2] !== bp) return null;
  return { own: best.score[1] === bp ? best.score[2] : best.score[1], boardPair: bp };
}

function describeHolding(hole, board) {
  if (!board.length) {
    var n = handNotation(hole[0].rank >= hole[1].rank ? hole : [hole[1], hole[0]]);
    return n.length === 2 ? "Pocket " + RANK_PLURAL[hole[0].rank] : handWords(n);
  }
  var best = evaluateHand(hole.concat(board));
  var boardOnly = evaluateHand(board);
  var cat = best.score[0];
  var ranks = Array.from(new Set(board.map(function (c) { return c.rank; }))).sort(function (a, b) { return b - a; });
  var high = Math.max(hole[0].rank, hole[1].rank);
  var text = best.name;
  var paired = boardPairTwoPair(best, boardOnly);
  if (cat > 0 && cat === boardOnly.score[0] && best.score[1] === boardOnly.score[1]) {
    text = best.name + " on the board (" + RANK_WORDS[high] + " high)";
  } else if (cat === 1 || paired) {
    var pr = paired ? paired.own : best.score[1];
    if (hole[0].rank === hole[1].rank) {
      text = (pr > ranks[0] ? "Overpair" : "Pocket pair under the board") + " (" + RANK_PLURAL[pr] + ")";
    } else {
      var kicker = hole[0].rank === pr ? hole[1].rank : hole[0].rank;
      var place = pr === ranks[0] ? "Top pair" : (pr === ranks[1] ? "Middle pair" : "Bottom pair");
      text = place + " (" + RANK_PLURAL[pr] + "), " + RANK_WORDS[kicker] + " kicker";
    }
    if (paired) text += ", plus the board's pair of " + RANK_PLURAL[paired.boardPair];
  } else if (cat === 0) {
    text = RANK_WORDS[high] + " high";
  }
  var draws = [];
  if (board.length < 5 && cat < 4) {
    var d = drawInfo(hole, board);
    if (d.flush) draws.push("flush draw");
    if (d.straightOuts >= 2) draws.push("open-ended straight draw");
    else if (d.straightOuts === 1) draws.push("gutshot");
  }
  return text + (draws.length ? " · " + draws.join(" + ") : "");
}

function heroHolding(h, streetAction) {
  var foldedBefore = h.actions.slice(0, h.actions.indexOf(streetAction)).some(function (x) { return x.isHero && x.type === "fold"; });
  if (foldedBefore) return "";
  var best = evaluateHand(h.heroCards.concat(streetAction.board));
  var boardOnly = evaluateHand(streetAction.board);
  var onBoard = best.score[0] > 0 && best.score[0] === boardOnly.score[0] && best.score[1] === boardOnly.score[1];
  var paired = boardPairTwoPair(best, boardOnly);
  var made = paired
    ? "one pair of " + RANK_PLURAL[paired.own] + " (the " + RANK_PLURAL[paired.boardPair] + " are the board's pair, so this is not a real two pair)"
    : best.name + (onBoard ? " (from the board, not Hero's cards)" : "");
  var draws = [];
  if (streetAction.board.length < 5) {
    var d = drawInfo(h.heroCards, streetAction.board);
    if (d.flush) draws.push("flush draw");
    if (d.straightOuts >= 2) draws.push("open-ended straight draw");
    else if (d.straightOuts === 1) draws.push("gutshot straight draw");
  }
  return "; Hero has " + made + ", " + (draws.length ? draws.join(" and ") : (streetAction.board.length < 5 ? "no draw" : "final hand")) +
    " (" + describeHolding(h.heroCards, streetAction.board) + ")";
}

function historyLines(h) {
  var bb = h.bb;
  var lines = [];
  var game = h.mode === "live"
    ? "Live $1/2 cash game in a Texas card room (" + (h.mood === "wild" ? "an aggressive table tonight: bigger opens, more re-raises and bluffs"
        : h.mood === "passive" ? "a passive table tonight: lots of limping, small bets, few bluffs"
        : h.mood === "action" ? "an action game tonight: $20-30 opens, little limping, re-raises get called, wide all-ins" : "lots of limping, multiway pots") + "), blinds $" + h.sb + "/$" + h.bb +
      (h.straddle ? ", $" + h.straddle + " straddle posted by the " + h.seats[h.straddleSeat].pos + (h.straddleSeat === HERO_SEAT ? " (Hero)" : "") : "")
    : h.mode === "cash"
    ? "Cash game, blinds $" + h.sb + "/$" + h.bb
    : "Tournament, " + GAME_STAGES[h.stage].label.replace("Tournament · ", "").toLowerCase() + " stage, level " + (h.level + 1) +
      ": blinds " + h.sb + "/" + h.bb + (h.ante ? ", big-blind ante " + h.ante : "");
  lines.push("Hand #" + h.no + ": " + game + ", " + h.seats.length + "-handed. Amounts in big blinds.");
  lines.push("Hero: " + h.heroPos + " with " + cardsText(h.heroCards) + " (" + handWords(h.heroHand) + "), stack " +
    fmtBB(h.seats[HERO_SEAT].stack, bb) + ".");
  lines.push("Card notation: ♠ spades, ♥ hearts, ♦ diamonds, ♣ clubs. Hero's hole cards are exactly the two above.");
  var stacks = PREFLOP_ORDER.filter(function (pos) {
    return h.seats.some(function (x) { return x.pos === pos; });
  }).map(function (pos) {
    var s = h.seats.find(function (x) { return x.pos === pos; });
    var known = !typesHidden || (table.reads[s.name] && table.reads[s.name].guess);
    return pos + (s.isHero ? " (Hero)" : " (" + (known ? BOT_STYLES[s.style].name : "player type unknown to Hero") + ")") + " " + fmtBB(s.stack, bb);
  });
  lines.push("Stacks: " + stacks.join(", ") + ".");

  var current = "Pre-flop";
  var buffer = [];
  function flush() {
    if (buffer.length) lines.push(current + ": " + buffer.join(", ") + ".");
    buffer = [];
  }
  // Spell out bet sizes so reviews don't have to do the arithmetic
  function multiple(x) {
    var r = Math.round(x * 10) / 10;
    return (Number.isInteger(r) ? String(r) : r.toFixed(1)) + "×";
  }
  var pot = 0;
  var streetBet = 0;
  var street = "preflop";
  // Track every stack through the hand, so bets that put someone all-in are labelled as such
  var committed = h.seats.map(function () { return 0; });
  var streetTo = h.seats.map(function () { return 0; });
  var folded = h.seats.map(function () { return false; });
  function behind(s) { return h.seats[s].stack - committed[s]; }
  function label(s) { return s === HERO_SEAT ? "Hero" : h.seats[s].pos; }
  h.actions.forEach(function (a) {
    if (a.type === "street") {
      flush();
      var left = h.seats.map(function (x, s) { return s; }).filter(function (s) { return !folded[s]; })
        .map(function (s) { return label(s) + " " + (behind(s) > 0 ? fmtBB(behind(s), bb) : "all-in"); });
      current = STREET_LABELS[a.street] + " [" + cardsText(a.board) + "] (pot " + fmtBB(a.pot, bb) + heroHolding(h, a) +
        "; stacks behind: " + left.join(", ") + ")";
      street = a.street;
      pot = a.pot;
      streetBet = 0;
      streetTo = streetTo.map(function () { return 0; });
      return;
    }
    var who = a.isHero ? "Hero" : a.pos;
    var text = actionLine(Object.assign({}, a, { isHero: false, name: who }), bb);
    if (a.type === "raise" && streetBet > 0) {
      text += street === "preflop" && streetBet <= bb
        ? " (" + multiple(a.to / bb) + " the big blind)"
        : " (" + multiple(a.to / streetBet) + " the previous bet)";
    } else if (a.type === "bet" && pot > 0) {
      text += " (" + Math.round((a.to / pot) * 100) + "% of the pot)";
    }
    if (a.type === "bet" || a.type === "raise") {
      // Opponents who can still call: if this bet already covers all of them, no bigger bet could win more
      var opps = h.seats.map(function (x, s) { return s; }).filter(function (s) { return s !== a.seat && !folded[s] && behind(s) > 0; });
      var covers = opps.length && opps.every(function (s) { return streetTo[s] + behind(s) <= a.to; });
      if (covers) {
        text += opps.length === 1
          ? " (that is all of " + label(opps[0]) + "'s remaining " + fmtBB(streetTo[opps[0]] + behind(opps[0]), bb) + ", the most they can call; a bigger bet couldn't win more)"
          : " (covers every remaining stack; a bigger bet couldn't win more)";
      }
    }
    pot += a.add || 0;
    if (a.seat !== undefined && a.seat !== null) {
      committed[a.seat] += a.add || 0;
      if (a.type === "fold") folded[a.seat] = true;
      if (a.type !== "post" || a.label !== "ante") streetTo[a.seat] = Math.max(streetTo[a.seat], a.to || 0);
    }
    if (a.type !== "post" || a.label !== "ante") streetBet = Math.max(streetBet, a.to || 0);
    buffer.push(text);
  });
  flush();
  if (h.showdown.length) {
    lines.push("Board: " + cardsText(h.board) + ".");
    lines.push("Showdown: " + h.showdown.map(function (s) {
      return (s.seat === HERO_SEAT ? "Hero" : s.pos) + " " + cardsText(s.cards) + " (" + s.hand + ")";
    }).join("; ") + ".");
  }
  lines.push("Result: " + h.results.map(function (r) {
    return h.seats.reduce(function (text, s) { return s.isHero ? text.split(s.name + " ").join("Hero ") : text.split(s.name + " ").join(s.pos + " "); }, r);
  }).join(" ") + " Hero net " + signedBB(h.heroNet, bb) + ".");
  (h.checks || []).forEach(function (c) {
    lines.push("Pre-flop chart reference (" + c.spot + "): Hero chose " + c.you + ", chart says " + c.chart + ". " + c.explanation);
  });
  if (!h.checks && h.heroChart && h.heroChart.action) {
    lines.push("Pre-flop chart reference for Hero's first decision: " + h.heroChart.action + ". " + h.heroChart.explanation);
  }
  return lines.join("\n");
}

// ===== CLAUDE REVIEW =====

const BOT_RULES =
  "The opponents are bots, each with a labelled style: tight-aggressive, loose-aggressive, tight-passive or calling station. " +
  "Pre-flop they play chart ranges widened or narrowed by style. Post-flop they estimate each opponent's range from the " +
  "actions in the hand, simulate equity against it, and then value-bet, slow-play, c-bet, semi-bluff, bluff, raise, call " +
  "or fold with frequencies set by their style. They never see Hero's cards.";

const LIVE_RULES =
  "This hand simulates a live $1/2 card room in Texas: opens of $10-15 (more over limpers or a straddle), frequent limping and " +
  "limp-calling, multiway pots, occasional $5 straddles, and a table mostly of calling stations and loose players. Passive " +
  "players 3-bet only premium hands, and size their post-flop bets by strength (small = medium hands, big = strong). Judge " +
  "Hero's sizing and hand selection for that game, not an online one: bigger opens and isolation raises, value-bet heavily, " +
  "bluff rarely, and respect big bets and raises from passive players. Re-raise sizes of about 3x the raise in position and " +
  "3.5-4x out of position (plus about one raise-size per caller, and a bit more with limpers or a straddle in the pot) are " +
  "standard here; don't call a re-raise in that range too large.";

// Ground rules shared by the one-hand and the multi-hand reviews
const REVIEW_RULES =
  "Each hand ends with a \"Pre-flop chart reference\" line: the app's pre-flop chart for that exact spot, already adjusted for the game " +
  "(live sizing, limpers, straddles, stack depth). When Hero's pre-flop choice matches it, treat that as correct and don't call it a leak " +
  "or too tight. Only criticise a chart-matching decision if you name a specific reason the chart is wrong for that spot. " +
  "Judge every decision on what Hero knew when acting, never on what happened afterwards (for example, that everyone folded or checked " +
  "after Hero folded). Positions: UTG, UTG+1 and UTG+2 are early; LJ and HJ are middle; CO and BTN are late; SB and BB are the blinds. " +
  "Don't describe an early-position hand as a steal spot.";

function handPrompt(h) {
  return [
    "You are a poker coach reviewing one hand from a no-limit Texas Hold'em practice app. The player is \"Hero\".",
    BOT_RULES,
    typesHidden ? "Hero is practicing reading players, so styles Hero hasn't identified are shown as unknown. Judge those players only by what their actions show, and don't name their style." : "",
    "Judge Hero's decisions as you would against real opponents, and note where the opponent's labelled style should change Hero's play (for example, value-bet thinner against a calling station, fold more to a tight-passive player's raise).",
    "Use only the cards shown. Each street's \"Hero has\" note states Hero's made hand and draws; do not credit Hero with draws or hands it doesn't list.",
    "Each street lists the stacks behind. When a bet is marked as all of an opponent's remaining stack, its size was the most that could be called, so judge whether betting was right, not how big it was.",
    REVIEW_RULES,
    h.mode === "live" ? LIVE_RULES : "",
    "",
    historyText(h),
    "",
    "Reply in plain text, under 200 words, with exactly these four labelled lines and nothing else:",
    "Verdict: exactly one of Excellent, Good, Okay, Questionable, Mistake or Big mistake, followed by a short reason. " +
      "Excellent = optimal or a strong exploit; Good = solid, no real errors; Okay = small inaccuracies that cost little; " +
      "Questionable = a clear but small leak; Mistake = cost real money; Big mistake = cost a lot.",
    "Pre-flop: one to three sentences on Hero's pre-flop play, using position, stack depth and stage.",
    "Post-flop: one to three sentences, or \"Hand ended pre-flop.\"",
    "Takeaway: one rule of thumb Hero can use next time.",
    "Use bb for amounts. No markdown, bullet points or headings."
  ].join("\n");
}

function sessionPrompt(hands) {
  return [
    "You are a poker coach reviewing a block of hands from a no-limit Texas Hold'em practice app. The player is \"Hero\".",
    BOT_RULES,
    typesHidden ? "Hero is practicing reading players, so styles Hero hasn't identified are shown as unknown. Judge those players only by what their actions show, and don't name their style." : "",
    hands.some(function (x) { return x.mode === "live"; }) ? LIVE_RULES : "",
    "Use only the cards shown. Each street's \"Hero has\" note states Hero's made hand and draws; do not credit Hero with draws or hands it doesn't list.",
    "Each street lists the stacks behind. When a bet is marked as all of an opponent's remaining stack, its size was the most that could be called, so judge whether betting was right, not how big it was.",
    REVIEW_RULES,
    "",
    hands.map(historyText).join("\n\n"),
    "",
    "Find Hero's two or three most costly patterns across these hands (leaks), and anything Hero is doing well. " +
      "If Hero made no real mistakes, say so: \"Leak 1: none worth fixing in these hands\" is a valid answer. Don't invent a leak from correct folds.",
    "Reply in plain text, under 300 words, as labelled lines only:",
    "Leak 1: the pattern, the hand numbers that show it, and the fix.",
    "Leak 2: same format (and Leak 3 only if there is a real third).",
    "Strength: one thing Hero is doing right.",
    "Drill: one concrete exercise for the next session.",
    "Use bb for amounts. No markdown, bullet points or headings."
  ].join("\n");
}

let sampleFn = null;
let sampleState = "pending";
let activeReview = null;

(async function connectClaude() {
  try {
    sampleFn = window.claude && typeof window.claude.use === "function" ? await window.claude.use("sample") : null;
  } catch (e) {
    sampleFn = null;
  }
  sampleState = sampleFn ? "ready" : "absent";
  renderReview();
  renderSession();
})();

const REVIEW_ERRORS = {
  not_granted: "Claude access was turned off for this page. Copy the hand history and paste it into a chat instead.",
  sampling_disabled: "Claude isn't available on this account. Copy the hand history and paste it into a chat instead.",
  rate_limited: "Too many reviews in a short time. Wait a minute, then try again.",
  session_expired: "Your Claude session expired. Sign in again, then retry.",
  refused: "Claude declined to review this one. Try copying the history into a chat.",
  empty_completion: "Claude returned an empty review. Try again.",
  prompt_too_large: "That's too much history to review at once. Try fewer hands."
};

function renderFeedback(container, text) {
  container.replaceChildren();
  text.split("\n").forEach(function (raw) {
    var line = raw.replace(/\*\*/g, "").replace(/^#+\s*/, "").trim();
    if (!line) return;
    var p = el("p", "fb-line");
    var m = line.match(/^(Verdict|Pre-flop|Preflop|Post-flop|Postflop|Takeaway|Leak \d|Strength|Drill)\s*:\s*/i);
    if (m) {
      p.append(el("strong", null, m[1] + ": "), document.createTextNode(line.slice(m[0].length)));
      if (/^verdict/i.test(m[1])) {
        var grade = verdictGrade(line.slice(m[0].length));
        if (grade) p.classList.add("v-" + grade.key);
      }
    } else {
      p.textContent = line;
    }
    container.append(p);
  });
}

async function runReview(prompt, output, onDone) {
  if (!sampleFn || activeReview) return;
  var ctl = new AbortController();
  activeReview = ctl;
  output.replaceChildren(el("p", "fb-thinking", "Claude is reviewing…"));
  renderReview();
  renderSession();
  try {
    var result = await sampleFn(prompt, {
      signal: ctl.signal,
      onText: function (u) { renderFeedback(output, u.text); }
    });
    renderFeedback(output, result.text);
    if (result.truncated) output.append(el("p", "fb-note", "The review was cut short."));
    if (onDone) onDone(result.text);
  } catch (e) {
    if (e && e.text) renderFeedback(output, e.text);
    else output.replaceChildren();
    if (!e || e.code !== "cancelled") {
      output.append(el("p", "fb-note", REVIEW_ERRORS[e && e.code] || "The review didn't finish. Try again in a moment."));
    }
    if (e && (e.code === "not_granted" || e.code === "sampling_disabled")) sampleState = "absent";
  } finally {
    activeReview = null;
    renderReview();
    renderSession();
  }
}

function copyText(text, fallbackHost) {
  function fallback() {
    fallbackHost.replaceChildren();
    var area = el("textarea", "copy-fallback");
    area.value = text;
    area.readOnly = true;
    area.rows = 8;
    fallbackHost.append(el("p", "fb-note", "Copy this hand history and paste it into a chat:"), area);
    area.focus();
    area.select();
  }
  var settled = false;
  // Some app views never settle the clipboard promise; show the text after a second either way
  var timer = setTimeout(function () { if (!settled) { settled = true; fallback(); } }, 1000);
  try {
    navigator.clipboard.writeText(text).then(function () {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fallbackHost.replaceChildren(el("p", "fb-note", "Hand history copied. Paste it into a chat with Claude."));
    }, function () {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fallback();
    });
  } catch (e) {
    settled = true;
    clearTimeout(timer);
    fallback();
  }
}

function renderReview() {
  var h = table.viewing;
  var actions = $("review-actions");
  var out = $("review-out");
  actions.replaceChildren();
  if (!h || !h.done) {
    out.replaceChildren();
    if (h && !h.done) actions.append(el("p", "fb-note", "Feedback is available when the hand ends."));
    return;
  }
  if (h.review) renderFeedback(out, h.review);
  else if (!activeReview) out.replaceChildren();

  if (h.practice) {
    actions.append(el("p", "fb-note", "This was a replay of hand " + h.replayOf + ": practice only, so it isn't counted in your stats, saved to your hands, or sent for review. You knew the cards this time."));
    return;
  }
  if (sampleState === "ready") {
    var ask = el("button", "btn primary", h.review ? "Review again" : "Get Claude's feedback");
    ask.type = "button";
    ask.disabled = !!activeReview;
    ask.addEventListener("click", function () {
      runReview(handPrompt(h), out, function (text) {
        h.review = text;
        persist();
        var grade = reviewGrade(text);
        archiveUpdate(handKey(h), h.at, { review: text, verdict: grade ? grade.label : null });
        renderSession();
      });
    });
    actions.append(ask);
  } else if (sampleState === "pending") {
    var wait = el("button", "btn primary", "Connecting to Claude…");
    wait.type = "button";
    wait.disabled = true;
    actions.append(wait);
  }
  if (activeReview) {
    var stop = el("button", "btn ghost", "Stop");
    stop.type = "button";
    stop.addEventListener("click", function () { if (activeReview) activeReview.abort(); });
    actions.append(stop);
  }
  var copy = el("button", "btn ghost", "Copy hand history");
  copy.type = "button";
  copy.addEventListener("click", function () { copyText(historyText(h), out); });
  actions.append(copy);
  if (sampleState === "absent") {
    actions.append(el("p", "fb-note", "In-page feedback works when this page is opened in Claude. Here, copy the history and paste it into a chat."));
  }
}

// ===== SAVED PROGRESS =====

function round1(x) {
  return Math.round(x * 10) / 10;
}

function tableSnapshot() {
  var r = realTable();
  return {
    settings: r.settings,
    players: r.players.map(function (p) { return { name: p.name, stack: p.stack, style: p.style, isHero: p.isHero }; }),
    button: r.button,
    level: r.level,
    handsAtLevel: r.handsAtLevel,
    handNo: r.handNo,
    topUps: table.topUps,
    over: r.over,
    sessionId: table.sessionId,
    justUndid: !!table.justUndid,
    usedNames: Array.from(table.usedNames),
    reads: table.reads,
    readScore: table.readScore
  };
}

function saveTable() {
  saved.table = tableSnapshot();
  persist();
}

function startSessionRecord() {
  table.sessionId = "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  saved.sessions.unshift({
    id: table.sessionId,
    startedAt: Date.now(),
    lastAt: Date.now(),
    mode: table.settings.mode,
    depth: table.settings.mode !== "tournament" ? table.settings.cashDepth : null,
    hands: 0, net: 0, vpip: 0, charted: 0, onChart: 0, soloCharted: 0, soloOnChart: 0, soloPlay: 0, soloPlayOk: 0
  });
}

function recordHand(h) {
  saved.recent.unshift(h);
  var session = saved.sessions.find(function (x) { return x.id === h.sessionId; });
  if (session) {
    session.hands += 1;
    session.net = round1(session.net + h.heroNet / h.bb);
    if (h.vpip) session.vpip += 1;
    var verdict = chartVerdict(h);
    if (verdict) {
      session.charted += 1;
      if (verdict !== "miss") session.onChart += 1;
      // Hands played with the chart hidden are counted separately: that's the honest score
      if (h.unassisted) {
        session.soloCharted = (session.soloCharted || 0) + 1;
        if (verdict !== "miss") session.soloOnChart = (session.soloOnChart || 0) + 1;
        if (chartSaysPlay(h)) {
          session.soloPlay = (session.soloPlay || 0) + 1;
          if (verdict !== "miss") session.soloPlayOk = (session.soloPlayOk || 0) + 1;
        }
      }
    }
    session.lastAt = Date.now();
  }
  saved.curve.push(round1(h.heroNet / h.bb));
  saveTable();
  archiveAdd(archiveEntry(h));
  renderProgress();
}

// Sessions saved before chart-off hands were counted separately: rebuild what we can from the saved hands
function backfillSoloCounts() {
  saved.sessions.forEach(function (sess) {
    if (sess.soloCharted !== undefined) return;
    sess.soloCharted = 0; sess.soloOnChart = 0;
    saved.recent.forEach(function (h) {
      if (h.sessionId !== sess.id || !h.unassisted) return;
      var v = chartVerdict(h);
      if (!v) return;
      sess.soloCharted += 1;
      if (v !== "miss") sess.soloOnChart += 1;
    });
  });
}

// Sessions from before v49 don't know which hands were ones to play: count them once from the archive
async function backfillPlayCounts() {
  var need = saved.sessions.filter(function (x) { return x.soloPlay === undefined && x.soloCharted; });
  if (!need.length) return;
  var entries;
  try { entries = await archiveAll(); } catch (e) { return; }
  need.forEach(function (old) {
    var sess = saved.sessions.find(function (x) { return x.id === old.id; });
    if (!sess || sess.soloPlay !== undefined) return;
    var n = 0, ok = 0;
    entries.forEach(function (e) {
      if (e.sessionId !== sess.id || !e.chartOff || !e.chart) return;
      var play = e.play !== undefined ? e.play : /chart says (?!Fold|Check)/.test(e.text);
      if (play) { n += 1; if (e.chart !== "miss") ok += 1; }
    });
    sess.soloPlay = Math.min(n, sess.soloCharted);
    sess.soloPlayOk = Math.min(ok, sess.soloPlay);
  });
  persist();
  renderProgress();
}

// Back on this device: show what was played on another one, unless a hand is in progress here
async function resumeFromOtherDevice() {
  if (document.visibilityState !== "visible" || table.loading || table.running || table.replaying || activeReview) return;
  var changed = await pullProgress();
  if (!changed) return;
  if (!table.running && !table.replaySaved && saved.table && saved.table.players && saved.table.players.length) {
    restoreTable();
    renderAll();
    renderPanel();
    renderSession();
  }
  renderProgress();
}

function restoreTable() {
  var t = saved.table;
  table.settings = t.settings;
  $("set-mode").value = t.settings.mode;
  $("set-depth").value = String(t.settings.cashDepth);
  $("set-level").value = String(t.settings.levelLength);
  $("set-speed").value = t.settings.speed;
  syncSettingsVisibility();
  table.button = t.button;
  table.level = t.level;
  table.handsAtLevel = t.handsAtLevel;
  table.handNo = t.handNo;
  table.topUps = t.topUps || 0;
  table.over = !!t.over;
  table.sessionId = t.sessionId;
  table.justUndid = !!t.justUndid;
  table.usedNames = new Set(t.usedNames || []);
  table.reads = t.reads || {};
  table.readScore = t.readScore || { guesses: 0, correct: 0 };
  if (!t.settings.tableSize) t.settings.tableSize = "9";
  if (!t.settings.seat) t.settings.seat = "rotate";
  $("set-seat").value = t.settings.seat;
  if (!t.settings.mood) t.settings.mood = "typical";
  $("set-mood").value = t.settings.mood;
  $("set-size").value = t.settings.tableSize;
  table.players = t.players.map(function (x) {
    var p = makePlayer(x.name, x.stack, x.isHero);
    p.style = x.style;
    return p;
  });
  table.players.forEach(function (p, seat) { p.pos = positionOf(seat); });
  table.hand = null;
  table.sessionHands = saved.recent.filter(function (h) { return h.sessionId === t.sessionId; });
  table.viewing = table.sessionHands[0] || null;
  renderSetupHint();
  renderUnitToggle();
}

function renderSaveStatus() {
  var status = $("save-status");
  if (saveState.error) {
    status.textContent = saveState.error;
    status.className = "save-status warn";
    return;
  }
  status.className = "save-status";
  status.textContent = saveState.kind === "claude" ? "Saved to your Claude account"
    : saveState.kind === "local" ? "Saved on this device" : "";
}

// ===== RENDERING: PROGRESS =====

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs) {
  var node = document.createElementNS(SVG_NS, tag);
  Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
  return node;
}

function niceStep(range) {
  var raw = range / 3;
  var mag = Math.pow(10, Math.floor(Math.log10(raw)));
  var steps = [1, 2, 2.5, 5, 10];
  for (var i = 0; i < steps.length; i++) if (steps[i] * mag >= raw) return steps[i] * mag;
  return 10 * mag;
}

function fmtSignedBB(v) {
  var r = round1(v);
  return (r > 0 ? "+" : r < 0 ? "−" : "±") + Math.abs(r) + "bb";
}

function renderCurve(host, curve) {
  host.replaceChildren();
  if (curve.length < 2) {
    host.append(el("p", "chart-empty", "Play a few hands to see your results over time."));
    return;
  }
  var cum = [0];
  curve.forEach(function (v) { cum.push(round1(cum[cum.length - 1] + v)); });
  var n = cum.length - 1;
  var W = Math.max(260, Math.round(host.clientWidth || 320));
  var H = 170;
  var pad = { l: 46, r: 14, t: 22, b: 22 };
  var minV = Math.min.apply(null, cum.concat([0]));
  var maxV = Math.max.apply(null, cum.concat([0]));
  if (maxV - minV < 4) { maxV += 2; minV -= 2; }
  var step = niceStep(maxV - minV);
  var lo = Math.floor(minV / step) * step;
  var hi = Math.ceil(maxV / step) * step;
  var plotW = W - pad.l - pad.r;
  var plotH = H - pad.t - pad.b;
  function x(i) { return pad.l + (i / n) * plotW; }
  function y(v) { return pad.t + ((hi - v) / (hi - lo)) * plotH; }

  var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", height: H, role: "img",
    "aria-label": "Total winnings after each hand, now " + fmtSignedBB(cum[n]) + " over " + n + " hands" });

  for (var t = lo; t <= hi + step / 2; t += step) {
    var ty = y(t);
    svg.append(svgEl("line", { x1: pad.l, x2: W - pad.r, y1: ty, y2: ty, class: t === 0 ? "axis-zero" : "grid" }));
    var label = svgEl("text", { x: pad.l - 6, y: ty + 4, "text-anchor": "end", class: "tick" });
    label.textContent = (t > 0 ? "+" : t < 0 ? "−" : "") + Math.abs(round1(t));
    svg.append(label);
  }
  var first = svgEl("text", { x: pad.l, y: H - 6, "text-anchor": "start", class: "tick" });
  first.textContent = "Hand 1";
  var last = svgEl("text", { x: W - pad.r, y: H - 6, "text-anchor": "end", class: "tick" });
  last.textContent = "Hand " + n;
  svg.append(first, last);

  var d = cum.map(function (v, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); }).join(" ");
  svg.append(svgEl("path", { d: d, class: "curve" }));
  svg.append(svgEl("circle", { cx: x(n), cy: y(cum[n]), r: 4, class: "curve-end" }));
  var endLabel = svgEl("text", { x: x(n), y: Math.max(12, y(cum[n]) - 10), "text-anchor": "end", class: "end-label" });
  endLabel.textContent = fmtSignedBB(cum[n]);
  svg.append(endLabel);

  var cross = svgEl("line", { y1: pad.t, y2: H - pad.b, class: "crosshair", visibility: "hidden" });
  var dot = svgEl("circle", { r: 4, class: "curve-end", visibility: "hidden" });
  var hit = svgEl("rect", { x: pad.l, y: 0, width: plotW, height: H, fill: "transparent" });
  svg.append(cross, dot, hit);
  host.append(svg);

  var tip = el("div", "chart-tip");
  tip.hidden = true;
  host.append(tip);

  function show(evt) {
    var rect = svg.getBoundingClientRect();
    var px = (evt.clientX - rect.left) * (W / rect.width);
    var i = Math.max(0, Math.min(n, Math.round(((px - pad.l) / plotW) * n)));
    var cx = x(i), cy = y(cum[i]);
    cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.setAttribute("visibility", "visible");
    dot.setAttribute("cx", cx); dot.setAttribute("cy", cy); dot.setAttribute("visibility", "visible");
    tip.textContent = (i === 0 ? "Start" : "After hand " + i) + ": " + fmtSignedBB(cum[i]) +
      (i > 0 ? " (this hand " + fmtSignedBB(curve[i - 1]) + ")" : "");
    tip.hidden = false;
    var left = (cx / W) * rect.width;
    tip.style.left = Math.min(Math.max(left, 70), rect.width - 70) + "px";
    tip.style.top = Math.max(0, (cy / H) * rect.height - 40) + "px";
  }
  function hide() {
    cross.setAttribute("visibility", "hidden");
    dot.setAttribute("visibility", "hidden");
    tip.hidden = true;
  }
  hit.addEventListener("pointermove", show);
  hit.addEventListener("pointerdown", show);
  hit.addEventListener("pointerleave", hide);
}

function sessionGameLabel(sess) {
  return sess.mode === "live" ? "Live $1/2" : (sess.mode === "cash" ? "Cash " + sess.depth + "bb" : "Tournament");
}

let confirmingErase = false;

function renderProgress() {
  var sessions = saved.sessions;
  var hands = sessions.reduce(function (s, x) { return s + x.hands; }, 0);
  var net = sessions.reduce(function (s, x) { return s + x.net; }, 0);
  var charted = sessions.reduce(function (s, x) { return s + x.charted; }, 0);
  var onChart = sessions.reduce(function (s, x) { return s + x.onChart; }, 0);

  var stats = $("progress-stats");
  stats.replaceChildren();
  [
    ["Hands", String(hands)],
    ["Net", hands ? fmtSignedBB(net) : "–"],
    ["bb/100", hands >= 10 ? fmtSignedBB(net / hands * 100).replace("bb", "") : "–"],
    ["On chart", charted ? Math.round(onChart / charted * 100) + "%" : "–"]
  ].forEach(function (t) {
    var d = el("div");
    d.append(el("dt", null, t[0]), el("dd", null, t[1]));
    stats.append(d);
  });

  renderCurve($("chart-plot"), saved.curve);

  // All-time chart score split by whether the chart was showing
  var soloN = sessions.reduce(function (t, x) { return t + (x.soloCharted || 0); }, 0);
  var soloOk = sessions.reduce(function (t, x) { return t + (x.soloOnChart || 0); }, 0);
  var split = $("progress-split");
  if (!split) { split = el("p", "chart-split"); split.id = "progress-split"; stats.after(split); }
  var helpedN = charted - soloN, helpedOk = onChart - soloOk;
  var playN = sessions.reduce(function (t, x) { return t + (x.soloPlay || 0); }, 0);
  var playOk = sessions.reduce(function (t, x) { return t + (x.soloPlayOk || 0); }, 0);
  split.hidden = !charted;
  split.textContent = !charted ? "" : (soloN
    ? "With the chart hidden: " + skillText(playOk, playN, soloOk - playOk, soloN - playN) + ". Hands to play is the number to work on; folds are the easy part." +
      (helpedN ? " With it showing: " + Math.round(helpedOk / helpedN * 100) + "% (" + helpedN + ")." : "")
    : "All " + charted + " graded hands so far were played with the chart showing. Turn Chart off to test yourself.");

  var body = $("sessions-body");
  body.replaceChildren();
  var played = sessions.filter(function (x) { return x.hands > 0; }).slice(0, 8);
  $("sessions-table").hidden = played.length === 0;
  played.forEach(function (sess) {
    var tr = el("tr");
    if (sess.id === table.sessionId) tr.className = "current";
    var date = new Date(sess.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    var when = el("td", "sess-when");
    when.append(el("span", null, date + (sess.id === table.sessionId ? " · now" : "")), el("span", "sess-game", sessionGameLabel(sess)));
    tr.append(
      when,
      el("td", "num", String(sess.hands)),
      el("td", "num " + (sess.net > 0 ? "up" : sess.net < 0 ? "down" : ""), fmtSignedBB(sess.net)),
      el("td", "num", sess.charted ? Math.round(sess.onChart / sess.charted * 100) + "%" : "–")
    );
    body.append(tr);
  });

  var reset = $("reset-row");
  reset.replaceChildren();
  if (!hands) return;
  if (!confirmingErase) {
    var ask = el("button", "btn ghost small", "Erase saved progress");
    ask.type = "button";
    ask.addEventListener("click", function () { confirmingErase = true; renderProgress(); });
    reset.append(ask);
    return;
  }
  reset.append(el("span", "erase-q", "Erase all saved hands, your hand archive, sessions and stats? Download your hands first if you want to keep them. This can't be undone."));
  var yes = el("button", "btn fold small", "Erase");
  yes.type = "button";
  yes.addEventListener("click", function () {
    confirmingErase = false;
    saved.sessions = [];
    saved.curve = [];
    saved.recent = [];
    archiveErase();
    table.sessionHands = [];
    table.viewing = table.running ? table.hand : null;
    if (table.settings) startSessionRecord();
    if (table.settings && !table.running) saveTable(); else persist();
    renderProgress();
    renderSession();
    renderPanel();
  });
  var no = el("button", "btn ghost small", "Cancel");
  no.type = "button";
  no.addEventListener("click", function () { confirmingErase = false; renderProgress(); });
  reset.append(yes, no);
}

// ===== RENDERING: SESSION =====

function renderSession() {
  var hands = table.sessionHands;
  var stats = $("stats");
  stats.replaceChildren();
  var netBB = hands.reduce(function (s, h) { return s + h.heroNet / h.bb; }, 0);
  var vpip = hands.length ? Math.round(hands.filter(function (h) { return h.vpip; }).length / hands.length * 100) : 0;
  var charted = hands.filter(function (h) { return chartVerdict(h) !== null; });
  var onChart = charted.filter(function (h) { return chartVerdict(h) !== "miss"; }).length;
  var tiles = [
    ["Hands", String(hands.length)],
    ["Net", hands.length ? (netBB >= 0 ? "+" : "−") + Math.abs(Math.round(netBB * 10) / 10) + "bb" : "–"],
    ["VPIP", hands.length ? vpip + "%" : "–"],
    ["On chart", charted.length ? Math.round(onChart / charted.length * 100) + "%" : "–"]
  ];
  tiles.forEach(function (t) {
    var d = el("div");
    d.append(el("dt", null, t[0]), el("dd", null, t[1]));
    stats.append(d);
  });
  // With the chart vs without it, once there are unassisted hands to compare
  var split = $("chart-split");
  if (!split) { split = el("p", "chart-split"); split.id = "chart-split"; stats.after(split); }
  var solo = charted.filter(function (h) { return h.unassisted; });
  var helped = charted.filter(function (h) { return !h.unassisted; });
  function pct(list) { return Math.round(list.filter(function (h) { return chartVerdict(h) !== "miss"; }).length / list.length * 100) + "%"; }
  split.hidden = !solo.length;
  function okCount(list) { return list.filter(function (h) { return chartVerdict(h) !== "miss"; }).length; }
  var soloPlay = solo.filter(chartSaysPlay), soloFold = solo.filter(function (h) { return !chartSaysPlay(h); });
  split.textContent = solo.length ? "Chart hidden: " + skillText(okCount(soloPlay), soloPlay.length, okCount(soloFold), soloFold.length) +
    (helped.length ? " · chart showing: " + pct(helped) + " (" + helped.length + ")" : "") : "";

  var readLine = $("read-score");
  if (!readLine) { readLine = el("p", "chart-split"); readLine.id = "read-score"; split.after(readLine); }
  var rs = table.readScore || { guesses: 0, correct: 0 };
  readLine.hidden = !rs.guesses;
  readLine.textContent = rs.guesses ? "Player reads: " + rs.correct + " of " + rs.guesses + " right" : "";

  var sessionBtn = $("review-session");
  sessionBtn.hidden = sampleState !== "ready";
  sessionBtn.disabled = hands.length < 3 || !!activeReview;
  sessionBtn.textContent = hands.length < 3 ? "Review my session (after 3 hands)" : "Review my last " + Math.min(10, hands.length) + " hands";

  var list = $("hand-list");
  list.replaceChildren();
  hands.slice(0, 50).forEach(function (h) {
    var li = el("li");
    var b = el("button", "hand-row" + (h === table.viewing ? " current" : ""));
    b.type = "button";
    b.append(
      el("span", "hr-no", "#" + h.no),
      el("span", "hr-pos", h.heroPos),
      el("span", "hr-cards", cardsText(h.heroCards)),
      el("span", "hr-chart " + (chartVerdict(h) || "none"), chartVerdict(h) === "miss" ? "off chart" : ""),
      el("span", "hr-net " + (h.heroNet > 0 ? "up" : h.heroNet < 0 ? "down" : "flat"), signedBB(h.heroNet, h.bb))
    );
    if (h.review) {
      var grade = reviewGrade(h.review);
      b.append(el("span", "hr-reviewed" + (grade ? " v-" + grade.key : ""), grade ? grade.label : "reviewed"));
    }
    b.addEventListener("click", function () {
      table.viewing = h;
      renderPanel();
      renderSession();
    });
    li.append(b);
    list.append(li);
  });
}

function renderAll() {
  renderTable();
  renderControls();
  if (table.viewing === table.hand) renderPanel();
  renderSession();
}

// ===== WIRING =====

function renderSetupHint() {
  var hint = $("setup-hint");
  var s = realTable().settings;
  var next = readSettings();
  var changed = !!s && table.players.length > 0 &&
    (next.mode !== s.mode || next.tableSize !== s.tableSize || (next.mode === "live" && next.mood !== (s.mood || "typical")) ||
     (next.mode !== "tournament" && next.cashDepth !== s.cashDepth) ||
     (next.mode === "tournament" && next.levelLength !== s.levelLength));
  hint.hidden = !changed;
  var modeNames = { cash: "a regular cash game", live: "Live $1/2", tournament: "a tournament" };
  hint.textContent = !changed ? "" : (next.mode !== s.mode
    ? "Press New session to start playing " + modeNames[next.mode] + ". This table is still " + modeNames[s.mode] + "."
    : "Press New session to use these settings.");
  $("new-session").classList.toggle("nudge", changed);
  if (changed && !setupOpen) setupOpen = true;
  renderSetupToggle();
}

$("set-mode").addEventListener("change", function () { syncSettingsVisibility(); renderSetupHint(); });

// Settings fold into one summary line so the table and the action buttons fit on shorter screens
var setupOpen = false;
try { setupOpen = localStorage.getItem("pokerapp.setup") === "open"; } catch (e) { /* folded */ }
function renderSetupToggle() {
  function pick(id) { var sel = $(id); return sel && !sel.closest(".field").hidden && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent : null; }
  var parts = [pick("set-mode"), pick("set-size"), pick("set-depth") && "Buy-in " + pick("set-depth"),
    $("set-mode").value === "live" ? pick("set-mood") : null, pick("set-seat") === "Rotates" ? null : "Seat: " + pick("set-seat")];
  $("setup-summary").textContent = parts.filter(Boolean).join(" · ");
  $("setup").hidden = !setupOpen;
  $("setup-toggle").setAttribute("aria-expanded", setupOpen ? "true" : "false");
  $("setup-toggle").classList.toggle("open", setupOpen);
  document.body.classList.toggle("setup-folded", !setupOpen);
}
$("setup-toggle").addEventListener("click", function () {
  setupOpen = !setupOpen;
  try { localStorage.setItem("pokerapp.setup", setupOpen ? "open" : "folded"); } catch (e) { /* this visit only */ }
  renderSetupToggle();
});
$("setup").addEventListener("change", renderSetupToggle);
renderSetupToggle();
["set-size", "set-depth", "set-level", "set-mood"].forEach(function (id) { $(id).addEventListener("change", renderSetupHint); });
function renderUnitToggle() {
  var tournament = !!table.settings && !isCash();
  document.querySelectorAll("#unit-toggle button").forEach(function (b) {
    var on = b.dataset.unit === displayUnit;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    if (b.dataset.unit === "money") b.textContent = tournament ? "Chips" : "$";
  });
}

function renderTypesToggle() {
  document.querySelectorAll("#types-toggle button").forEach(function (b) {
    var on = (b.dataset.types === "hidden") === typesHidden;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}
renderTypesToggle();
document.querySelectorAll("#types-toggle button").forEach(function (b) {
  b.addEventListener("click", function () {
    typesHidden = b.dataset.types === "hidden";
    try { localStorage.setItem("pokerapp.types", typesHidden ? "hidden" : "shown"); } catch (e) { /* this visit only */ }
    renderTypesToggle();
    renderAll();
  });
});
document.addEventListener("click", function (e) { if (e.target && e.target.id === "read-card") closeReadCard(); });

function renderHintToggle() {
  document.querySelectorAll("#hint-toggle button").forEach(function (b) {
    var on = (b.dataset.hints === "on") === hintsOn;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}
renderHintToggle();
document.querySelectorAll("#hint-toggle button").forEach(function (b) {
  b.addEventListener("click", function () {
    hintsOn = b.dataset.hints === "on";
    try { localStorage.setItem("pokerapp.hints", hintsOn ? "on" : "off"); } catch (e) { /* this visit only */ }
    // Peeking mid-hand means that hand doesn't count as unassisted
    if (hintsOn && table.hand && !table.hand.done) table.hand.unassisted = false;
    if (!hintsOn) rangeOpen = false;
    guardArmed = null;
    renderHintToggle();
    renderControls();
  });
});

document.querySelectorAll("#unit-toggle button").forEach(function (b) {
  b.addEventListener("click", function () {
    displayUnit = b.dataset.unit;
    try { localStorage.setItem("pokerapp.unit2", displayUnit); } catch (e) { /* remembered for this visit only */ }
    renderUnitToggle();
    renderAll();
    renderPanel();
    renderSession();
  });
});

$("mini-range").addEventListener("click", function () {
  rangeOpen = true;
  renderControls();
  $("range-view").scrollIntoView({ behavior: "smooth", block: "nearest" });
});
$("new-session").addEventListener("click", function () {
  if (table.running) return;
  newSession();
});
$("set-speed").addEventListener("change", function () {
  if (table.settings) {
    table.settings.speed = $("set-speed").value;
    if (!table.running) saveTable();
  }
});
// Seat practice applies from the next hand, no new session needed
$("set-seat").addEventListener("change", function () {
  if (table.settings) {
    table.settings.seat = $("set-seat").value;
    if (table.replaySaved) table.replaySaved.settings.seat = table.settings.seat;
    if (!table.running) saveTable();
  }
});
$("review-session").addEventListener("click", function () {
  var hands = table.sessionHands.slice(0, 10).reverse();
  runReview(sessionPrompt(hands), $("session-review-out"));
});

document.addEventListener("keydown", function (e) {
  var rc = $("read-card");
  if (rc && !rc.hidden) {
    if (e.key === "Escape") { e.preventDefault(); closeReadCard(); }
    return;
  }
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA") return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (pendingHero) {
    var key = e.key.toLowerCase();
    var btn = document.querySelector('#controls [data-key="' + key + '"]');
    if (btn) { e.preventDefault(); btn.click(); }
    return;
  }
  var space = e.key === " " || e.key === "Spacebar";
  // A focused button or link keeps its own Space behavior
  if (space && (e.target.tagName === "BUTTON" || e.target.tagName === "A")) return;
  if ((e.key === "Enter" || space) && !table.running) {
    var next = $("deal-next");
    if (next && !next.disabled) { e.preventDefault(); next.click(); }
  }
});

table.loading = true;
syncSettingsVisibility();
renderPanel();
renderSession();
renderControls();
renderProgress();
// Desktop table size: fill the width, fit the window's height, and scale the whole table as one piece.
// TABLE_MIN is the smallest size (before scaling) where nine seats, bets and the board don't collide.
const TABLE_MIN = { w: 780, h: 450 };
function fitTable() {
  var felt = $("felt");
  if (window.matchMedia("(max-width: 640px)").matches) {
    felt.style.zoom = felt.style.width = felt.style.height = "";
    return;
  }
  var cs = getComputedStyle(felt.parentNode);
  var availW = felt.parentNode.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  var availH = window.innerHeight - (setupOpen ? 560 : 420);
  var zoom = Math.max(0.78, Math.min(1.15, availH / TABLE_MIN.h));
  zoom = Math.min(zoom, availW / TABLE_MIN.w);
  var h = Math.max(TABLE_MIN.h, Math.min(availH / zoom, availW / zoom / 1.6));
  felt.style.zoom = zoom;
  felt.style.height = h + "px";
  felt.style.width = Math.min(availW / zoom, h * 2) + "px";
}
fitTable();
$("setup-toggle").addEventListener("click", fitTable);
var resizeTimer = null;
window.addEventListener("resize", function () {
  fitTable();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(renderProgress, 150);
});
Promise.all([loadProgress(), loadArchive()]).then(function () {
  table.loading = false;
  backfillSoloCounts();
  if (saved.table && saved.table.players && saved.table.players.length) restoreTable();
  renderSaveStatus();
  renderUnitToggle();
  renderAll();
  renderPanel();
  renderProgress();
  renderArchive();
  backfillPlayCounts();
});
document.addEventListener("visibilitychange", resumeFromOtherDevice);
window.addEventListener("focus", resumeFromOtherDevice);
