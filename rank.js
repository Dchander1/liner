// Ranking logic, kept free of the DOM so it can be tested on its own.
// Each tier is a list ordered best-first.
(function (root) {
  const TIERS = {
    loved: { label: "Loved it", lo: 6.7, hi: 10 },
    fine: { label: "It was fine", lo: 3.4, hi: 6.6 },
    nope: { label: "Not for me", lo: 0, hi: 3.3 },
  };

  // Binary insertion: each answer halves the range where the album can land.
  const start = (size) => ({ lo: 0, hi: size });
  const done = (s) => s.lo >= s.hi;
  const mid = (s) => Math.floor((s.lo + s.hi) / 2);

  function answer(s, result) {
    const m = mid(s);
    if (result === "new") return { lo: s.lo, hi: m };
    if (result === "old") return { lo: m + 1, hi: s.hi };
    return { lo: m + 1, hi: m + 1 }; // tie: place just below
  }

  // Scores are spread evenly across the tier, so they shift as you add albums.
  function score(tier, index, size) {
    const { lo, hi } = TIERS[tier];
    return Math.round((hi - ((hi - lo) * index) / size) * 10) / 10;
  }

  const api = { TIERS, start, done, mid, answer, score };
  if (typeof module !== "undefined") module.exports = api;
  else root.Rank = api;
})(this);
