// Ranking logic, kept free of the DOM so it can be tested on its own.
// Each tier is a list ordered best-first.
(function (root) {
  const TIERS = {
    loved: { label: "I liked it!", lo: 6.7, hi: 10 },
    fine: { label: "It was fine", lo: 3.4, hi: 6.6 },
    nope: { label: "I didn't like it", lo: 0, hi: 3.3 },
  };

  // Binary insertion: each answer halves the range where the album can land.
  const start = (size) => ({ lo: 0, hi: size });
  const done = (s) => s.lo >= s.hi;
  const mid = (s) => s.at ?? Math.floor((s.lo + s.hi) / 2);
  // Compare against a different album instead. With only one left, place it just below.
  const skip = (s) => {
    if (s.hi - s.lo < 2) return { lo: s.hi, hi: s.hi };
    return { ...s, at: s.lo + ((mid(s) - s.lo + 1) % (s.hi - s.lo)) };
  };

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

  // Drags an album to position `to` of the whole ranking, best first. It keeps
  // its tier if that fits between its new neighbors, and otherwise takes theirs.
  function move(lists, id, to) {
    const names = Object.keys(TIERS);
    const flat = names.flatMap((tier) => lists[tier].map((album) => ({ tier, album })));
    const from = flat.findIndex((x) => x.album.id === id);
    if (from < 0) return lists;
    const [item] = flat.splice(from, 1);
    const above = flat[to - 1] ? names.indexOf(flat[to - 1].tier) : 0;
    const below = flat[to] ? names.indexOf(flat[to].tier) : names.length - 1;
    item.tier = names[Math.min(below, Math.max(above, names.indexOf(item.tier)))];
    flat.splice(to, 0, item);
    return Object.fromEntries(names.map((t) => [t, flat.filter((x) => x.tier === t).map((x) => x.album)]));
  }

  // Weeks in a row (Monday to Sunday) with a listen. This week may still be empty.
  function weekStreak(dates, today) {
    const week = (iso) => Math.floor((Date.parse(iso) / 864e5 + 3) / 7); // 1 Jan 1970 was a Thursday
    const weeks = new Set(dates.map(week));
    let w = week(today);
    if (!weeks.has(w)) w--;
    let n = 0;
    while (weeks.has(w - n)) n++;
    return n;
  }

  const api = { TIERS, start, done, mid, skip, answer, score, move, weekStreak };
  if (typeof module !== "undefined") module.exports = api;
  else root.Rank = api;
})(this);
