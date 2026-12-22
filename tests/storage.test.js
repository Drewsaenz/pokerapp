// Run with: node --test tests/*.test.js
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), vm = require("vm"), path = require("path");
const SRC = fs.readFileSync(path.join(__dirname, "..", "storage.js"), "utf8") +
  "\n;this.api={saved,saveState,archive,loadProgress,persist,pullProgress,loadArchive,archiveAdd,archiveUpdate,archiveRemove,archiveAll,archiveErase,settle:()=>archiveChain};";

// A small stand-in for the artifact database: last writer wins, with leases and a little latency
function server() {
  const docs = {}, leases = {};
  const s = { docs, down: false, loseReply: false };
  const wait = () => new Promise((r) => setTimeout(r, Math.random() * 3));
  const gate = async () => { await wait(); if (s.down) throw { code: "unavailable" }; };
  s.doc = (p) => ({
    id: p.split("/").pop(),
    get: async () => { await gate(); const v = docs[p]; return { exists: v !== undefined, data: () => (v === undefined ? undefined : Object.freeze(JSON.parse(v))) }; },
    set: async (d) => { await gate(); docs[p] = JSON.stringify(d); if (s.loseReply && p.endsWith("/progress")) { s.loseReply = false; throw { code: "unavailable" }; } },
    delete: async () => { await gate(); delete docs[p]; },
    acquire: async (o) => { await gate(); const l = leases[p]; if (l && l.holder !== o.holder && l.until > Date.now()) return { acquired: false }; leases[p] = { holder: o.holder, until: Date.now() + 40 }; return { acquired: true }; },
    collection: (c) => ({
      doc: (id) => s.doc(p + "/" + c + "/" + id),
      get: async () => { await gate(); return { docs: Object.keys(docs).filter((k) => k.startsWith(p + "/" + c + "/")).sort().map((k) => ({ id: k.split("/").pop(), data: () => JSON.parse(docs[k]) })) }; }
    })
  });
  return s;
}
function disk() { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; }, key: (i) => Object.keys(m)[i], get length() { return Object.keys(m).length; } }; }
async function device(srv, store) {
  const ctx = vm.createContext({ window: { claude: { use: async (n) => (n === "db" ? { doc: srv.doc } : { id: async () => "me" }) } }, localStorage: store || disk(), clearTimeout,
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); if (ms > 5000) t.unref(); return t; } });
  vm.runInContext(SRC, ctx);
  const d = ctx.api; await d.loadProgress(); await d.loadArchive(); return d;
}
let clock = 1000;
const hand = (sid, no, who, net) => ({ uid: sid + "-" + no + "-" + who, sessionId: sid, no, at: ++clock, net: net || 1 });
function play(d, h) {
  let s = d.saved.sessions.find((x) => x.id === h.sessionId);
  if (!s) { s = { id: h.sessionId, startedAt: clock, lastAt: clock, hands: 0, net: 0 }; d.saved.sessions.unshift(s); }
  s.hands += 1; s.net += h.net; s.lastAt = h.at; d.saved.curve.push(h.net); d.saved.recent.unshift(h); d.saved.table = { from: h.uid };
  return Promise.all([d.persist(), d.archiveAdd({ id: h.uid, at: h.at, text: "x" })]);
}
const idle = async (d) => { while (d.saveState.saving) await new Promise((r) => setTimeout(r, 5)); await d.settle(); };
const totals = async (srv) => { const d = await device(srv); return { hands: d.saved.sessions.reduce((a, x) => a + x.hands, 0), curve: d.saved.curve.length, recent: d.saved.recent.length, archive: (await d.archiveAll()).length, count: d.archive.count, d }; };

test("two open devices taking turns keep every hand", async () => {
  const srv = server(), a = await device(srv), b = await device(srv);
  for (let i = 1; i <= 6; i++) { await play(a, hand("s", i, "laptop")); await play(b, hand("s", i, "phone")); }
  await idle(a); await idle(b);
  const t = await totals(srv);
  assert.deepStrictEqual([t.hands, t.curve, t.recent, t.archive, t.count], [12, 12, 12, 12, 12]);
});

test("two devices saving at the same moment keep every hand", async () => {
  const srv = server(), a = await device(srv), b = await device(srv);
  for (let i = 1; i <= 8; i++) await Promise.all([play(a, hand("A", i, "laptop")), play(b, hand("B", i, "phone"))]);
  await idle(a); await idle(b);
  const t = await totals(srv);
  assert.deepStrictEqual([t.hands, t.curve, t.recent, t.archive], [16, 16, 16, 16]);
});

test("coming back to a device picks up the other one's table and hands", async () => {
  const srv = server(), a = await device(srv), b = await device(srv);
  const h = hand("s", 1, "phone"); await play(b, h); await idle(b);
  assert.strictEqual(await a.pullProgress(), true);
  assert.strictEqual(a.saved.table.from, h.uid); assert.strictEqual(a.saved.recent.length, 1);
  assert.strictEqual(await a.pullProgress(), false);
});

test("hands played offline are sent on the next visit, once", async () => {
  const srv = server(), store = disk(), a = await device(srv, store);
  await play(a, hand("s", 1, "x")); await idle(a);
  srv.down = true; await play(a, hand("s", 2, "x")); await play(a, hand("s", 3, "x")); await idle(a); srv.down = false;
  assert.match(a.saveState.error, /kept on this device/);
  const again = await device(srv, store);
  assert.strictEqual(again.saved.curve.length, 3);
  await play(again, hand("s", 4, "x")); await idle(again);
  const t = await totals(srv);
  assert.deepStrictEqual([t.hands, t.curve, t.archive, t.count], [4, 4, 4, 4]);
});

test("a save that landed but lost its reply isn't counted twice", async () => {
  const srv = server(), a = await device(srv);
  srv.loseReply = true; await play(a, hand("s", 1, "x")); await idle(a);
  await play(a, hand("s", 2, "x")); await idle(a);
  const t = await totals(srv); assert.deepStrictEqual([t.hands, t.curve], [2, 2]);
});

test("undo, reviews of older hands and existing chunks", async () => {
  const srv = server();
  srv.docs["players/me"] = JSON.stringify({ count: 2, chunkIndex: 0 });
  srv.docs["players/me/archive/c000000"] = JSON.stringify({ hands: [{ id: "s-1", at: 5, text: "one" }, { id: "s-1", at: 9, text: "two" }] });
  const before = srv.docs["players/me/archive/c000000"], a = await device(srv);
  await a.archiveUpdate("s-1", 9, { review: "good" });
  const h = hand("s", 2, "x"); await play(a, h); await a.archiveRemove(h.uid, h.at);
  const all = await a.archiveAll();
  assert.strictEqual(all.map((e) => e.text + ":" + (e.review || "-")).join(" "), "one:- two:good");
  assert.strictEqual(srv.docs["players/me/archive/c000000"], before); assert.strictEqual(a.archive.count, 2);
});

test("erasing on one device isn't undone by the other", async () => {
  const srv = server(), a = await device(srv), b = await device(srv);
  await play(a, hand("A", 1, "x")); await play(b, hand("B", 1, "y")); await idle(a); await idle(b);
  await a.pullProgress();
  a.saved.sessions = []; a.saved.curve = []; a.saved.recent = []; a.archiveErase(); await a.persist(); await idle(a);
  await play(b, hand("B", 2, "y")); await idle(b);
  const t = await totals(srv);
  assert.deepStrictEqual([t.hands, t.curve, t.recent, t.archive], [1, 1, 1, 1]);
});
