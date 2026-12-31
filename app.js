const KEY = "liner.v1";
const empty = () => ({ loved: [], fine: [], nope: [], queue: [] });
const isState = (d) => d && Object.keys(empty()).every((k) => Array.isArray(d[k]));

let state = load();
let tab = "ranked";
let query = "";
let results = [];
const view = document.getElementById("view");
const sheet = document.getElementById("sheet");

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    return isState(d) ? d : empty();
  } catch {
    return empty();
  }
}
const save = () => localStorage.setItem(KEY, JSON.stringify(state));

// Builds elements with text nodes only, so album titles are never parsed as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}
const btn = (label, onclick, props = {}) => el("button", { type: "button", textContent: label, onclick, ...props });
const cover = (a, px = 120) => el("img", { src: a.art.replace("100x100", `${px}x${px}`), alt: "" });

const ranked = () =>
  Object.keys(Rank.TIERS)
    .flatMap((tier) => state[tier].map((a, i) => ({ ...a, tier, score: Rank.score(tier, i, state[tier].length) })));

function remove(id) {
  for (const k of Object.keys(state)) state[k] = state[k].filter((a) => a.id !== id);
}

function row(a, ...extra) {
  return el("div", { className: "row" },
    extra.shift(),
    cover(a),
    el("div", { className: "info" },
      el("div", { textContent: a.title }),
      el("small", { textContent: [a.artist, a.year].filter(Boolean).join(" · ") })),
    ...extra);
}

function render() {
  document.querySelectorAll("nav button").forEach((b) =>
    b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
  view.replaceChildren();
  ({ ranked: renderRanked, search: renderSearch, queue: renderQueue })[tab]();
}

function renderRanked() {
  const list = ranked();
  if (!list.length) view.append(el("p", { textContent: "Nothing ranked yet. Tap Add and search for an album you know well." }));
  list.forEach((a, i) =>
    view.append(row(a,
      el("span", { className: "num", textContent: i + 1 }),
      btn(a.score.toFixed(1), () => albumMenu(a), { className: "score", title: "Re-rank or remove" }))));

  const file = el("input", { type: "file", accept: "application/json", hidden: true, onchange: restore });
  view.append(el("div", { className: "tools" }, btn("Back up", backup), btn("Restore", () => file.click()), file));
}

function renderQueue() {
  if (!state.queue.length) view.append(el("p", { textContent: "Albums you save for later show up here." }));
  state.queue.forEach((a) =>
    view.append(row(a, null,
      el("div", { className: "actions" },
        btn("Rank", () => rate(a)),
        btn("✕", () => { remove(a.id); save(); render(); }, { ariaLabel: `Remove ${a.title}` })))));
}

function renderSearch() {
  const input = el("input", { type: "search", placeholder: "Album or artist", value: query, ariaLabel: "Search albums" });
  const out = el("div");
  let timer;
  input.oninput = () => {
    query = input.value;
    clearTimeout(timer);
    timer = setTimeout(() => search(out), 350);
  };
  view.append(input, out);
  drawResults(out);
  input.focus();
}

async function search(out) {
  const term = query.trim();
  if (!term) { results = []; return drawResults(out); }
  out.replaceChildren(el("p", { textContent: "Searching…" }));
  try {
    const found = await Search.albums(term);
    if (term !== query.trim()) return; // a newer search has started
    results = found;
    drawResults(out);
    if (!results.length) out.append(el("p", { textContent: "No albums found." }));
  } catch {
    out.replaceChildren(el("p", { textContent: "Search failed. Check your connection and try again." }));
  }
}

function drawResults(out) {
  const scores = new Map(ranked().map((a) => [a.id, a.score]));
  out.replaceChildren(...results.map((a) => {
    const queued = state.queue.some((q) => q.id === a.id);
    const actions = scores.has(a.id)
      ? el("span", { className: "score", textContent: scores.get(a.id).toFixed(1) })
      : el("div", { className: "actions" },
          btn("Rank", () => rate(a)),
          btn(queued ? "Saved" : "Later", () => { state.queue.push(a); save(); drawResults(out); }, { disabled: queued }));
    return row(a, null, actions);
  }));
}

function openSheet(...children) {
  sheet.replaceChildren(...children);
  if (!sheet.open) sheet.showModal();
}

// Nothing is saved until the last comparison, so closing the sheet cancels cleanly.
function rate(album) {
  const a = { id: album.id, title: album.title, artist: album.artist, year: album.year, art: album.art };
  openSheet(
    el("h2", { textContent: `How was ${a.title}?` }),
    el("div", { className: "stack" },
      ...Object.entries(Rank.TIERS).map(([tier, t]) => btn(t.label, () => compare(a, tier))),
      btn("Cancel", () => sheet.close())));
}

function compare(a, tier) {
  const others = state[tier].filter((x) => x.id !== a.id);
  const history = [];
  let s = Rank.start(others.length);

  const pick = (result) => { history.push(s); s = Rank.answer(s, result); step(); };
  const choice = (album, result) =>
    el("button", { type: "button", onclick: () => pick(result) },
      cover(album, 400), el("strong", { textContent: album.title }), el("small", { textContent: album.artist }));

  function step() {
    if (Rank.done(s)) {
      remove(a.id);
      state[tier].splice(s.lo, 0, a);
      save();
      sheet.close();
      tab = "ranked";
      return render();
    }
    openSheet(
      el("h2", { textContent: "Which do you like more?" }),
      el("div", { className: "versus" }, choice(a, "new"), choice(others[Rank.mid(s)], "old")),
      el("div", { className: "actions" },
        btn("Too close to call", () => pick("tie")),
        history.length ? btn("Undo", () => { s = history.pop(); step(); }) : null,
        btn("Cancel", () => sheet.close())));
  }
  step();
}

function albumMenu(a) {
  openSheet(
    el("h2", { textContent: `${a.title} — ${a.artist}` }),
    el("div", { className: "stack" },
      btn("Re-rank", () => rate(a)),
      btn("Remove", () => { remove(a.id); save(); sheet.close(); render(); }),
      btn("Cancel", () => sheet.close())));
}

function backup() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }));
  el("a", { href: url, download: "liner-backup.json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function restore(event) {
  try {
    const data = JSON.parse(await event.target.files[0].text());
    if (!isState(data)) throw new Error("shape");
    if (!confirm("Replace your current rankings with this backup?")) return;
    state = data;
    save();
    render();
  } catch {
    alert("That file is not a Liner backup.");
  }
}

document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
render();
