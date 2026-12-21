// Every real hand in the drill must be a legal, gradable spot. Run: node --test tests/*.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "multiway-hands.js"), "utf8"), ctx);
const spots = ctx.REAL_SPOTS;

test("hand ids are unique", () => {
  assert.strictEqual(new Set(spots.map((s) => s.id)).size, spots.length);
});

for (const s of spots) {
  test(s.id + " is a legal spot", () => {
    const cards = (s.hero.cards + " " + s.board).split(" ");
    cards.forEach((c) => assert.match(c, /^[2-9TJQKA][shdc]$/));
    assert.strictEqual(new Set(cards).size, cards.length, "no card appears twice");
    assert.strictEqual(s.board.split(" ").length, { flop: 3, turn: 4, river: 5 }[s.street]);

    const plays = Array.from(s.options, (o) => o[0]);
    assert.ok(plays.includes(s.best), "best play is one of the buttons");
    s.ok.forEach((o) => assert.ok(plays.includes(o) && o !== s.best));
    assert.strictEqual(new Set(Array.from(s.options, (o) => o[2])).size, plays.length, "keys don't clash");

    const bet = Math.max(0, ...Array.from(s.villains, (v) => v.bet || 0));
    const toCall = Math.min(s.hero.stack, Math.max(0, bet - (s.heroBet || 0)));
    const call = Array.from(s.options).find((o) => o[0] === "call");
    if (call) assert.ok(call[1].includes("$" + toCall), "Call button shows the price: " + call[1] + " vs $" + toCall);
    if (bet > 0) assert.ok(!plays.includes("check"), "can't check when facing a bet");
    else assert.ok(!plays.includes("fold") && !plays.includes("call"), "nothing to fold to or call");
    s.villains.forEach((v) => {
      assert.match(v.style, /^(TAG|LAG|NIT|CALL)$/);
      v.range.split(",").forEach((r) => assert.match(r.trim(), /^[2-9TJQKA]{2}[so]?(-[2-9TJQKA]{2}[so]?)?(:[01](\.\d+)?)?$/));
    });
    ["title", "line", "filled", "why", "happened", "source"].forEach((k) => assert.ok(s[k] && !s[k].includes("\u2014"), k));
  });
}
