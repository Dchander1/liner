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

test("week streak counts back from this week or last", () => {
  const today = "2026-12-31"; // a Thursday
  assert.strictEqual(R.weekStreak([], today), 0);
  assert.strictEqual(R.weekStreak(["2026-12-28", "2026-12-27", "2026-12-14"], today), 3);
  assert.strictEqual(R.weekStreak(["2026-12-27"], today), 1);
  assert.strictEqual(R.weekStreak(["2026-12-20"], today), 0);
});

test("skip offers a different album and stays in range", () => {
  let s = R.start(3);
  const seen = new Set();
  for (let i = 0; i < 3; i++) { seen.add(R.mid(s)); s = R.skip(s); }
  assert.deepStrictEqual([...seen].sort(), [0, 1, 2]);
  assert.ok(R.done(R.skip(R.start(1))));
});
