const test = require("node:test");
const assert = require("node:assert");
const R = require("./rank.js");

test("every insert position is reachable", () => {
  for (let size = 0; size <= 20; size++) {
    for (let target = 0; target <= size; target++) {
      let s = R.start(size);
      while (!R.done(s)) s = R.answer(s, target <= R.mid(s) ? "new" : "old");
      assert.strictEqual(s.lo, target);
    }
  }
});

test("a tie places the album just below the one compared", () => {
  const s = R.answer(R.start(5), "tie");
  assert.ok(R.done(s));
  assert.strictEqual(s.lo, 3);
});

test("scores stay inside their tier and fall with rank", () => {
  for (const tier of Object.keys(R.TIERS)) {
    const { lo, hi } = R.TIERS[tier];
    const scores = [0, 1, 2, 3].map((i) => R.score(tier, i, 4));
    assert.strictEqual(scores[0], hi);
    scores.forEach((v) => assert.ok(v >= lo && v <= hi));
    assert.deepStrictEqual(scores, [...scores].sort((a, b) => b - a));
  }
});
