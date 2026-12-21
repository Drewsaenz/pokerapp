// Saves the player's table, session summaries, results curve and recent hands between visits.
// On the hosted site everything lives in this browser. Opened as a Claude artifact, it's saved
// to the player's own private space on their Claude account, so it follows them across devices.

const SAVE_KEY = "pokerapp.progress.v1";
const RECENT_LIMIT = { local: 100, claude: 40 };
const CURVE_LIMIT = 5000;
const SESSION_LIMIT = 300;

const saved = { table: null, sessions: [], curve: [], recent: [] };
const saveState = { kind: "pending", saving: false, again: false, error: "" };
let saveBackend = null;

function localBackend() {
  return {
    kind: "local",
    load: function () {
      try {
        var raw = localStorage.getItem(SAVE_KEY);
        return Promise.resolve(raw ? JSON.parse(raw) : null);
      } catch (e) {
        return Promise.resolve(null);
      }
    },
    save: function (data) {
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(data));
        return Promise.resolve();
      } catch (e) {
        return Promise.reject(e);
      }
    }
  };
}

// ===== MERGING TWO DEVICES =====
// The database is last-writer-wins, so before every save the page reads what's stored. If another device
// saved since, this device's changes (everything since `base`, the last state both agreed on) are added to
// the stored version instead of replacing it.

const WRITER_ID = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }

// A hand's own id. Hands saved before v49 only have their session and number.
function handKey(h) { return h.uid || h.sessionId + "-" + h.no; }

function commonLength(a, b) {
  var i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

function mergeSession(base, mine, theirs) {
  var out = Object.assign({}, theirs || {});
  Object.keys(mine).forEach(function (k) {
    if (typeof mine[k] !== "number" || k === "startedAt" || k === "depth") { out[k] = mine[k]; return; }
    if (k === "lastAt") { out[k] = Math.max(mine[k], out[k] || 0); return; }
    // Filled in from old hands on both devices: the same count, not two to add up
    if (base && base[k] === undefined && out[k] !== undefined) { out[k] = Math.max(mine[k], out[k]); return; }
    out[k] = Math.round(((out[k] || 0) + mine[k] - ((base && base[k]) || 0)) * 10) / 10;
  });
  return out;
}

function mergeProgress(base, mine, theirs) {
  function byId(list) { var m = {}; list.forEach(function (x) { m[x.id] = x; }); return m; }
  var b = byId(base.sessions), m = byId(mine.sessions), t = byId(theirs.sessions);
  var sessions = [];
  mine.sessions.forEach(function (x) {
    if (b[x.id] && !t[x.id] && x.hands <= b[x.id].hands) return; // erased on the other device
    sessions.push(mergeSession(b[x.id], x, t[x.id]));
  });
  theirs.sessions.forEach(function (x) { if (!m[x.id] && !b[x.id]) sessions.push(x); });
  sessions.sort(function (x, y) { return y.startedAt - x.startedAt; });

  var keptByMe = commonLength(base.curve, mine.curve), keptByThem = commonLength(base.curve, theirs.curve);
  var curve = base.curve.slice(0, Math.min(keptByMe, keptByThem)).concat(theirs.curve.slice(keptByThem), mine.curve.slice(keptByMe));

  var known = {}, here = {}, there = {};
  base.recent.forEach(function (k) { known[k] = true; });
  mine.recent.forEach(function (h) { here[handKey(h)] = h; });
  theirs.recent.forEach(function (h) { there[handKey(h)] = h; });
  var recent = mine.recent.filter(function (h) {
    var k = handKey(h), other = there[k];
    if (other && other.review && !h.review) h.review = other.review;
    return other || !known[k];
  });
  theirs.recent.forEach(function (h) { var k = handKey(h); if (!here[k] && !known[k]) recent.push(h); });
  recent.sort(function (x, y) { return y.at - x.at; });
  return { sessions: sessions, curve: curve, recent: recent };
}

function baseOf(data) {
  return { sessions: clone(data.sessions || []), curve: (data.curve || []).slice(), recent: (data.recent || []).map(handKey) };
}

async function claudeBackend() {
  if (!window.claude || typeof window.claude.use !== "function") return null;
  var caps = await Promise.all([window.claude.use("db"), window.claude.use("user")]);
  var db = caps[0], user = caps[1];
  if (!db || !user) return null;
  var uid = await user.id();
  if (!uid) return null;
  var progressDoc = db.doc("data/users/" + uid + "/progress");
  var recentDoc = db.doc("data/users/" + uid + "/recent");
  var lockDoc = db.doc("data/users/" + uid + "/lock");
  var seen = null, base = { sessions: [], curve: [], recent: [] };
  // The save in flight. If its reply is lost but it did land, it must not be counted as another device's work.
  var attempt = null;

  // One device saves at a time. If the lease never frees up, save anyway: the merge still protects the data.
  async function takeTurn() {
    if (typeof lockDoc.acquire !== "function") return;
    for (var i = 0; i < 6; i++) {
      try {
        if ((await lockDoc.acquire({ holder: WRITER_ID, ttlMs: 3000 })).acquired) return;
      } catch (e) { return; }
      await new Promise(function (r) { setTimeout(r, 600 + Math.random() * 300); });
    }
  }
  async function readAll() {
    var snaps = await Promise.all([progressDoc.get(), recentDoc.get()]);
    if (!snaps[0].exists) return null;
    var data = clone(snaps[0].data());
    data.recent = snaps[1].exists ? clone(snaps[1].data().hands || []) : [];
    return data;
  }
  function revOf(data) { return data ? data.rev || "old-" + (data.curve || []).length : null; }
  function adopt(data) { seen = revOf(data); base = baseOf(data || {}); }

  return {
    kind: "claude",
    uid: uid,
    load: async function () {
      var data = await readAll();
      adopt(data);
      return data;
    },
    // What another device saved since this one last looked, or null
    changed: async function () {
      var snap = await progressDoc.get();
      if (snap.exists && attempt && revOf(snap.data()) === attempt.rev) { seen = attempt.rev; base = attempt.base; attempt = null; }
      if (!snap.exists || revOf(snap.data()) === seen) return null;
      return readAll();
    },
    merge: function (data) {
      var theirs = { sessions: data.sessions || [], curve: data.curve || [], recent: data.recent || [] };
      var merged = mergeProgress(base, saved, theirs);
      adopt(data);
      return merged;
    },
    save: async function () {
      await takeTurn();
      var other = await this.changed();
      if (other) Object.assign(saved, this.merge(other));
      trimSaved("claude");
      var rev = WRITER_ID + "-" + Date.now();
      var body = clone({ table: saved.table, sessions: saved.sessions, curve: saved.curve, rev: rev });
      var recent = clone(saved.recent.map(storableHand));
      attempt = { rev: rev, base: baseOf({ sessions: body.sessions, curve: body.curve, recent: recent }) };
      // Hands first: another device treats a new `rev` as "everything is in place"
      await recentDoc.set({ hands: recent });
      await progressDoc.set(body);
      seen = rev;
      base = attempt.base;
      attempt = null;
    },
    pending: function () { return { base: base, attempt: attempt }; }
  };
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise(function (_, reject) { setTimeout(function () { reject({ code: "timeout" }); }, ms); })
  ]);
}

async function loadProgress() {
  var backend = null;
  var data = null;
  try {
    backend = await withTimeout(claudeBackend(), 12000);
  } catch (e) {
    backend = null;
  }
  if (backend) {
    try {
      data = await withTimeout(backend.load(), 10000);
    } catch (e) {
      backend = null;
      saveState.error = "Couldn't reach your Claude account, so progress is being saved on this device for now.";
    }
  }
  if (!backend) {
    backend = localBackend();
    data = await backend.load();
  }
  saveBackend = backend;
  saveState.kind = backend.kind;
  if (backend.kind === "claude") data = applyUnsent(backend, data || {});
  if (data) {
    saved.table = data.table || null;
    saved.sessions = data.sessions || [];
    saved.curve = data.curve || [];
    saved.recent = data.recent || [];
  }
  return saved;
}

// Hands are stored without the shuffled deck, which nothing needs after the hand ends
function storableHand(h) {
  var copy = {};
  Object.keys(h).forEach(function (k) { if (k !== "deck") copy[k] = h[k]; });
  return copy;
}

function trimSaved(kind) {
  saved.recent = saved.recent.slice(0, RECENT_LIMIT[kind]);
  saved.sessions = saved.sessions.slice(0, SESSION_LIMIT);
  saved.curve = saved.curve.slice(-CURVE_LIMIT);
}

// If the Claude account can't be reached, changes wait on this device and are sent on the next save,
// a retry every 20 seconds, or the next visit.
const UNSENT_KEY = "pokerapp.unsent.v1";
let retryTimer = null;

function keepUnsent() {
  try {
    localStorage.setItem(UNSENT_KEY, JSON.stringify({
      uid: saveBackend.uid, pending: saveBackend.pending(), table: saved.table, sessions: saved.sessions, curve: saved.curve,
      recent: saved.recent.slice(0, RECENT_LIMIT.claude).map(storableHand)
    }));
  } catch (e) { /* storage blocked: the page still holds everything until it's closed */ }
}

function applyUnsent(backend, data) {
  try {
    var kept = JSON.parse(localStorage.getItem(UNSENT_KEY) || "null");
    if (!kept || kept.uid !== backend.uid) return data;
    var landed = kept.pending.attempt && data.rev === kept.pending.attempt.rev;
    var merged = mergeProgress(landed ? kept.pending.attempt.base : kept.pending.base, kept, { sessions: data.sessions || [], curve: data.curve || [], recent: data.recent || [] });
    merged.table = kept.table || data.table;
    return merged;
  } catch (e) { return data; }
}

async function persist() {
  if (!saveBackend) return;
  if (saveState.saving) { saveState.again = true; return; }
  saveState.saving = true;
  clearTimeout(retryTimer);
  try {
    if (saveBackend.kind === "claude") {
      await saveBackend.save();
      try { localStorage.removeItem(UNSENT_KEY); } catch (e) { /* nothing kept */ }
    } else {
      trimSaved("local");
      await saveBackend.save({ table: saved.table, sessions: saved.sessions, curve: saved.curve, recent: saved.recent.map(storableHand) });
    }
    saveState.error = "";
  } catch (e) {
    if (saveBackend.kind === "claude") {
      keepUnsent();
      saveState.error = "Couldn't reach your Claude account. Your latest hands are kept on this device and will be sent when it's back.";
      retryTimer = setTimeout(persist, 20000);
    } else {
      saveState.error = "Couldn't save progress in this browser. Storage may be full or blocked (for example in a private window).";
    }
  }
  saveState.saving = false;
  if (saveState.again) {
    saveState.again = false;
    persist();
  }
  if (typeof renderSaveStatus === "function") renderSaveStatus();
}

// Coming back to this device: pick up what was played on another one. True if anything changed.
async function pullProgress() {
  if (!saveBackend || saveBackend.kind !== "claude" || saveState.saving || saveState.error) return false;
  saveState.saving = true;
  var other = null;
  try {
    other = await saveBackend.changed();
    if (other) {
      Object.assign(saved, saveBackend.merge(other));
      if (other.table) saved.table = other.table;
    }
  } catch (e) { other = null; }
  saveState.saving = false;
  if (saveState.again) { saveState.again = false; persist(); }
  return !!other;
}

// ===== HAND ARCHIVE =====
// Every finished hand, kept as its written hand history (plus any review) until the player erases it.
// Claude version: players/<id>/archive/<chunk> documents, readable by the artifact's owner so Claude can
// pull them into a chat. Each open page only ever writes chunks it created, so two devices can't overwrite
// each other. A change to a hand in someone else's chunk (a review, an undo) is its own "p-" patch document.
// Hosted site: one localStorage key.

const ARCHIVE_KEY = "pokerapp.archive.v1";
const ARCHIVE_CHUNK = 50;
const UNSENT_CHUNK_KEY = "pokerapp.unsent.chunk.";

const archive = { kind: "pending", count: 0, local: [], chunk: [], chunkId: "", epoch: 0, error: "" };
let archiveRemote = null;
let archiveChain = Promise.resolve();

function queueArchive(task) {
  archiveChain = archiveChain.then(task).catch(function () {
    archive.error = "Your latest hands couldn't reach your archive yet. They're kept on this device and will be sent with the next one.";
    if (typeof renderArchive === "function") renderArchive();
  });
  return archiveChain;
}

function newChunk() {
  // "d" sorts after the older "c000000" chunks, then by time
  archive.chunkId = "d" + Date.now().toString(36).padStart(9, "0") + "-" + WRITER_ID;
  archive.chunk = [];
}

async function claudeArchive() {
  if (!window.claude || typeof window.claude.use !== "function") return null;
  var caps = await Promise.all([window.claude.use("db"), window.claude.use("user")]);
  var db = caps[0], user = caps[1];
  if (!db || !user) return null;
  var uid = await user.id();
  if (!uid) return null;
  var playerDoc = db.doc("players/" + uid);
  return { uid: uid, playerDoc: playerDoc, chunks: playerDoc.collection("archive") };
}

async function readArchiveInfo() {
  var snap = await archiveRemote.playerDoc.get();
  return snap.exists ? clone(snap.data()) : {};
}

// The count is only a label, so a rare race between two devices is harmless; the hands are what's kept
async function changeCount(by) {
  var info = await readArchiveInfo();
  info.count = Math.max(0, (info.count || 0) + by);
  info.updatedAt = Date.now();
  await archiveRemote.playerDoc.set(info);
  archive.count = info.count;
}

async function sendUnsentChunks() {
  var keys = [];
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(UNSENT_CHUNK_KEY) === 0) keys.push(k);
    }
  } catch (e) { return; }
  for (var n = 0; n < keys.length; n++) {
    try {
      var kept = JSON.parse(localStorage.getItem(keys[n]));
      if (kept.uid !== archiveRemote.uid) continue;
      await archiveRemote.chunks.doc(kept.id).set({ hands: kept.hands });
      await changeCount(kept.unsent || 0);
      localStorage.removeItem(keys[n]);
    } catch (e) { /* try again next visit */ }
  }
}

async function loadArchive() {
  try {
    archiveRemote = await withTimeout(claudeArchive(), 12000);
  } catch (e) {
    archiveRemote = null;
  }
  if (archiveRemote) {
    try {
      var info = await withTimeout(readArchiveInfo(), 10000);
      archive.count = info.count || 0;
      archive.epoch = info.epoch || 0;
      archive.kind = "claude";
      newChunk();
      await sendUnsentChunks();
      return;
    } catch (e) {
      archiveRemote = null;
    }
  }
  archive.kind = "local";
  try {
    archive.local = JSON.parse(localStorage.getItem(ARCHIVE_KEY) || "[]");
  } catch (e) {
    archive.local = [];
  }
  archive.count = archive.local.length;
}

function saveLocalArchive() {
  try {
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify(archive.local));
    archive.error = "";
  } catch (e) {
    archive.error = "This browser's storage is full. Download your hands, then erase them to keep archiving.";
  }
}

let unsentHands = 0;

async function writeOwnChunk() {
  var key = UNSENT_CHUNK_KEY + archive.chunkId;
  try {
    await archiveRemote.chunks.doc(archive.chunkId).set(clone({ hands: archive.chunk }));
  } catch (e) {
    try { localStorage.setItem(key, JSON.stringify({ uid: archiveRemote.uid, id: archive.chunkId, hands: archive.chunk, unsent: unsentHands })); } catch (e2) { /* still in memory */ }
    throw e;
  }
  try { localStorage.removeItem(key); } catch (e) { /* nothing kept */ }
  archive.error = "";
}

function archiveAdd(entry) {
  return queueArchive(async function () {
    if (archive.kind === "claude") {
      // Erased on another device since? Then don't bring this page's older hands back.
      try {
        var epoch = (await readArchiveInfo()).epoch || 0;
        if (epoch !== archive.epoch) { archive.epoch = epoch; newChunk(); unsentHands = 0; }
      } catch (e) { /* offline: the write below keeps the hand */ }
      // Never leave a full chunk behind until it has been saved
      if (archive.chunk.length >= ARCHIVE_CHUNK && !unsentHands) newChunk();
      archive.chunk.push(entry);
      unsentHands += 1;
      await writeOwnChunk();
      var sent = unsentHands;
      unsentHands = 0;
      await changeCount(sent);
    } else {
      archive.local.push(entry);
      archive.count = archive.local.length;
      saveLocalArchive();
    }
    if (typeof renderArchive === "function") renderArchive();
  });
}

function sameHand(e, id, at) { return e.id === id && (!at || !e.at || e.at === at); }

function writePatch(id, at, patch) {
  return archiveRemote.chunks.doc("p-" + id + "-" + (at || 0) + "-" + Date.now()).set(clone({ patch: { id: id, at: at || 0, set: patch, made: Date.now() } }));
}

function archiveUpdate(id, at, patch) {
  return queueArchive(async function () {
    if (archive.kind === "claude") {
      var mine = archive.chunk.find(function (e) { return sameHand(e, id, at); });
      if (mine) { Object.assign(mine, patch); await writeOwnChunk(); }
      else await writePatch(id, at, patch);
    } else {
      var entry = archive.local.find(function (e) { return sameHand(e, id, at); });
      if (entry) { Object.assign(entry, patch); saveLocalArchive(); }
    }
  });
}

// Drops one hand (the last one played) from the archive, for Undo last hand
function archiveRemove(id, at) {
  return queueArchive(async function () {
    if (archive.kind === "claude") {
      var before = archive.chunk.length;
      archive.chunk = archive.chunk.filter(function (e) { return !sameHand(e, id, at); });
      if (archive.chunk.length !== before) await writeOwnChunk();
      else await writePatch(id, at, { removed: true });
      await changeCount(-1);
    } else {
      archive.local = archive.local.filter(function (e) { return !sameHand(e, id, at); });
      archive.count = archive.local.length;
      saveLocalArchive();
    }
    if (typeof renderArchive === "function") renderArchive();
  });
}

function combineChunks(docs) {
  var all = [], patches = [];
  docs.forEach(function (d) {
    if (d.patch) patches.push(d.patch); else all = all.concat(clone(d.hands || []));
  });
  patches.sort(function (a, b) { return a.made - b.made; });
  patches.forEach(function (p) {
    all.forEach(function (e) { if (sameHand(e, p.id, p.at)) Object.assign(e, p.set); });
  });
  return all.filter(function (e) { return !e.removed; }).sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
}

async function archiveAll() {
  await archiveChain;
  if (archive.kind === "claude") {
    var snaps = await archiveRemote.chunks.get();
    return combineChunks(snaps.docs.map(function (d) { return d.data(); }));
  }
  return archive.local.slice();
}

function archiveErase() {
  return queueArchive(async function () {
    if (archive.kind === "claude") {
      archive.epoch = Date.now();
      await archiveRemote.playerDoc.set({ count: 0, epoch: archive.epoch, updatedAt: Date.now() });
      var snaps = await archiveRemote.chunks.get();
      for (var i = 0; i < snaps.docs.length; i++) await archiveRemote.chunks.doc(snaps.docs[i].id).delete();
      newChunk();
      unsentHands = 0;
      archive.count = 0;
    } else {
      archive.local = [];
      archive.count = 0;
      try { localStorage.removeItem(ARCHIVE_KEY); } catch (e) { /* nothing stored */ }
    }
    archive.error = "";
    if (typeof renderArchive === "function") renderArchive();
  });
}
