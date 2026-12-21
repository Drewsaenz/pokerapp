// Run with: node --test tests/*.test.js
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), vm = require("vm"), path = require("path");
const c = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "engine.js"), "utf8") + ";this.api={PLAY_RANKING,handPercentile,OPEN_PCT,liveOpenAction,liveLimpedAction,getRecommendation}", c);
const { PLAY_RANKING, handPercentile, OPEN_PCT, liveOpenAction, liveLimpedAction } = c.api;
const live = (h, pos) => liveOpenAction(h, pos, OPEN_PCT[pos]), limp = (h, pos) => liveLimpedAction(h, pos, OPEN_PCT[pos] || 0);

test("the ranking has all 169 hands once", () => { assert.strictEqual(new Set(PLAY_RANKING).size, 169); assert.strictEqual(PLAY_RANKING.length, 169); assert.ok(Math.abs(handPercentile(PLAY_RANKING[168]) - 1) < 1e-9); });

test("a better hand of the same kind never ranks below a worse one", () => {
  const R = "23456789TJQKA";
  for (const h of PLAY_RANKING) {
    if (h.length === 2) { const i = R.indexOf(h[0]); if (i) assert.ok(handPercentile(h) < handPercentile(R[i - 1] + R[i - 1]), h); continue; }
    const k = R.indexOf(h[1]);
    // Same high card, kicker one lower. Wheel aces (A5s-A2s) are allowed to jump A6s-A8s.
    if (k > 0 && !(h[0] === "A" && k <= 7)) assert.ok(handPercentile(h) < handPercentile(h[0] + R[k - 1] + h[2]), h);
    if (h[2] === "o") assert.ok(handPercentile(h.slice(0, 2) + "s") < handPercentile(h), h);
  }
});

test("the button opens K8o and A2o, not suited junk", () => {
  for (const h of ["K8o", "A2o", "Q9o", "98o"]) assert.ok(handPercentile(h) <= OPEN_PCT.BTN, h);
  for (const h of ["62s", "J2s", "42s", "52s"]) assert.ok(handPercentile(h) > OPEN_PCT.BTN, h);
});

test("live opens never get looser than the online chart, and late seats are tighter", () => {
  for (const pos of Object.keys(OPEN_PCT)) for (const h of PLAY_RANKING) if (live(h, pos) === "Raise") assert.ok(handPercentile(h) <= OPEN_PCT[pos] + 1e-9, pos + h);
  assert.strictEqual(live("43s", "BTN"), "Fold"); assert.strictEqual(live("22", "CO"), "Raise"); assert.strictEqual(live("K9o", "BTN"), "Raise");
});

test("over limpers: raise for value, limp behind with hands that flop big, fold the rest", () => {
  for (const [h, pos, want] of [["K9o", "BTN", "Fold"], ["K2s", "SB", "Fold"], ["AQo", "SB", "Raise"], ["ATo", "BTN", "Raise"], ["44", "UTG+1", "Call"], ["86s", "UTG+2", "Call"], ["62s", "BTN", "Fold"], ["72o", "BB", "Check"]]) assert.strictEqual(limp(h, pos), want, h + " " + pos);
});
