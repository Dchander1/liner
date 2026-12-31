const KEY = "liner.v1";
const LISTS = ["loved", "fine", "nope", "queue"];
const empty = () => ({ loved: [], fine: [], nope: [], queue: [], diary: [] });
// Backups made before the diary existed have no `diary`, and are still valid.
const isState = (d) => d && LISTS.every((k) => Array.isArray(d[k])) && (d.diary === undefined || Array.isArray(d.diary));

let state = load();
let tab = "ranked";
let query = "";
let found = { albums: [], artists: [] };
let artistPage = null; // { name, albums } while browsing one artist
let filter = { genre: "", decade: "" };
const view = document.getElementById("view");
const sheet = document.getElementById("sheet");

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    return isState(d) ? { ...empty(), ...d } : empty();
  } catch {
    return empty();
  }
}
const save = () => localStorage.setItem(KEY, JSON.stringify(state));

// Builds elements with text nodes only, so album titles are never parsed as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}
const btn = (label, onclick, props = {}) => el("button", { type: "button", textContent: label, onclick, ...props });
const tappable = (className, onclick, ...children) => el("button", { type: "button", className, onclick }, ...children);
const cover = (a, px, className = "") => el("img", { src: a.art.replace("100x100", `${px}x${px}`), alt: "", className });
const note = (text) => el("p", { className: "note", textContent: text });
const heading = (text) => el("h3", { textContent: text });
const byline = (a) => [a.artist, a.year].filter(Boolean).join(" · ");
const info = (a, sub = byline(a)) => el("span", { className: "info" },
  el("span", { className: "title", textContent: a.title }),
  el("span", { className: "sub", textContent: sub }));
const badge = (a) => el("span", { className: `score ${a.tier}`, textContent: a.score.toFixed(1) });
const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time

const ranked = () =>
  Object.keys(Rank.TIERS)
    .flatMap((tier) => state[tier].map((a, i) => ({ ...a, tier, score: Rank.score(tier, i, state[tier].length) })));
const saved = (id) => LISTS.flatMap((k) => state[k]).find((a) => a.id === id);
const scored = (id) => ranked().find((a) => a.id === id);

// The stored form of an album: catalog details plus your own note and favourites.
function record(a) {
  const { tier, score, ...rest } = { ...a, ...saved(a.id) };
  return rest;
}

function remove(id) {
  for (const k of LISTS) state[k] = state[k].filter((a) => a.id !== id);
}

function update(id, changes) {
  for (const k of LISTS) state[k] = state[k].map((a) => (a.id === id ? { ...a, ...changes } : a));
  save();
}

function queueAlbum(a) {
  if (!saved(a.id)) state.queue.push(record(a));
  save();
}

function emptyState(title, text) {
  return el("div", { className: "empty" },
    el("h2", { textContent: title }),
    el("p", { textContent: text }),
    btn("Find an album", () => go("search"), { className: "primary" }));
}

// A row you can tap to open the album, with optional buttons beside it.
function row(a, { lead, sub, extra } = {}) {
  return el("div", { className: "row" },
    lead,
    tappable("open", () => albumPage(a), cover(a, 200), info(a, sub)),
    extra);
}

function searchActions(a, redraw) {
  const mine = scored(a.id);
  if (mine) return badge(mine);
  const queued = state.queue.some((q) => q.id === a.id);
  return el("div", { className: "actions" },
    btn("Rank", () => rate(a), { className: "primary" }),
    btn(queued ? "Saved" : "Later", () => { queueAlbum(a); redraw(); }, { disabled: queued }));
}

function go(next) {
  tab = next;
  artistPage = null;
  window.scrollTo(0, 0);
  render();
}

function render() {
  document.querySelectorAll("nav button").forEach((b) =>
    b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
  const n = ranked().length;
  document.getElementById("subtitle").textContent = {
    ranked: n ? `${count(n, "album")} ranked` : "Your albums, ranked",
    search: "Find something",
    queue: state.queue.length ? `${count(state.queue.length, "album")} waiting` : "Up next",
    diary: "Your listening",
  }[tab];
  view.replaceChildren();
  ({ ranked: renderRanked, search: renderSearch, queue: renderQueue, diary: renderDiary })[tab]();
}

/* Ranked */

const decade = (a) => (a.year ? `${a.year.slice(0, 3)}0s` : "");

function picker(label, key, values) {
  const select = el("select", { ariaLabel: label, onchange: () => { filter[key] = select.value; render(); } },
    el("option", { value: "", textContent: label }),
    ...values.map((v) => el("option", { value: v, textContent: v })));
  select.value = filter[key];
  return select;
}

function renderRanked() {
  const all = ranked().map((a, i) => ({ ...a, rank: i + 1 }));
  if (!all.length) {
    view.append(emptyState("Start your shelf", "Rank an album you know by heart. Everything else gets measured against it."));
    return;
  }
  const values = (get) => [...new Set(all.map(get).filter(Boolean))].sort();
  const genres = values((a) => a.genre);
  const decades = values(decade);
  if (!genres.includes(filter.genre)) filter.genre = "";
  if (!decades.includes(filter.decade)) filter.decade = "";
  if (genres.length > 1 || decades.length > 1) {
    view.append(el("div", { className: "filters" },
      picker("All genres", "genre", genres), picker("All decades", "decade", decades)));
  }

  const list = all.filter((a) => (!filter.genre || a.genre === filter.genre) && (!filter.decade || decade(a) === filter.decade));
  if (!list.length) view.append(note("Nothing matches both filters."));
  list.forEach((a) => {
    if (a.rank === 1) {
      view.append(tappable("hero", () => albumPage(a),
        el("span", { className: "sleeve" }, el("span", { className: "vinyl" }), cover(a, 600)),
        el("span", { className: "herotext" },
          el("span", { className: "flag", textContent: "No. 1" }), info(a), badge(a))));
    } else {
      view.append(row(a, { lead: el("span", { className: "num", textContent: a.rank }), extra: badge(a) }));
    }
  });
}

/* To listen */

function renderQueue() {
  if (!state.queue.length) view.append(emptyState("Nothing queued", "Save albums for later and they wait for you here."));
  state.queue.forEach((a) =>
    view.append(row(a, {
      extra: el("div", { className: "actions" },
        btn("Rank", () => rate(a), { className: "primary" }),
        btn("✕", () => { remove(a.id); save(); render(); }, { className: "quiet", ariaLabel: `Remove ${a.title}` })),
    })));
}

/* Search */

function renderSearch() {
  const input = el("input", { type: "search", placeholder: "Artist, album or Apple Music link", value: query, ariaLabel: "Search albums" });
  const out = el("div");
  let timer;
  input.oninput = () => {
    query = input.value;
    artistPage = null;
    clearTimeout(timer);
    timer = setTimeout(() => search(out), 600);
  };
  view.append(input, out);
  drawSearch(out);
}

async function search(out) {
  const term = query.trim();
  if (!term) { found = { albums: [], artists: [] }; return drawSearch(out); }
  out.replaceChildren(note("Searching…"));
  try {
    const result = await Search.search(term);
    if (term !== query.trim()) return; // a newer search has started
    found = result;
    drawSearch(out);
  } catch {
    out.replaceChildren(note("Apple's catalog didn't answer. Wait a minute, then try again."));
  }
}

async function openArtist(artist, out) {
  out.replaceChildren(note(`Loading ${artist.name}…`));
  try {
    artistPage = { name: artist.name, albums: await Search.discography(artist.id) };
    drawSearch(out);
  } catch {
    out.replaceChildren(note("Couldn't load that artist. Wait a minute, then try again."));
  }
}

function drawSearch(out) {
  const rows = (list) => list.map((a) => row(a, { extra: searchActions(a, () => drawSearch(out)) }));
  out.replaceChildren();
  if (artistPage) {
    out.append(
      btn("← Back to results", () => { artistPage = null; drawSearch(out); }, { className: "quiet" }),
      heading(`Everything by ${artistPage.name}`), ...rows(artistPage.albums));
  } else if (query.trim()) {
    out.append(
      ...found.artists.map((artist) =>
        tappable("artist", () => openArtist(artist, out),
          el("span", { className: "title", textContent: artist.name }),
          el("span", { className: "sub", textContent: "See all releases →" }))),
      ...rows(found.albums),
      note(found.albums.length
        ? "Missing something? Add the artist's name, or paste its Apple Music link."
        : "Nothing found. Try the artist's name, or paste an Apple Music link."));
  } else {
    drawNewReleases(out);
  }
}

async function drawNewReleases(out) {
  if (![...ranked(), ...state.queue].length) {
    out.append(note("New albums from artists you rank or save will show up here."));
    return;
  }
  const box = el("div", {}, heading("New from your artists"), note("Checking…"));
  out.append(box);
  try {
    await fillDetails();
    const ids = [...new Set([...ranked(), ...state.queue].map((a) => a.artistId).filter(Boolean))];
    const fresh = (await Search.newReleases(ids)).filter((a) => !scored(a.id));
    const draw = () => box.replaceChildren(heading("New from your artists"),
      ...(fresh.length
        ? fresh.map((a) => row(a, { sub: `${a.artist} · ${niceDate(a.released)}`, extra: searchActions(a, draw) }))
        : [note("Nothing new in the last four months.")]));
    draw();
  } catch {
    box.replaceChildren(heading("New from your artists"), note("Couldn't check just now."));
  }
}

// Albums saved before genres and artist ids were stored get them added.
async function fillDetails() {
  const missing = LISTS.flatMap((k) => state[k]).filter((a) => !a.artistId).map((a) => a.id);
  if (!missing.length) return;
  for (const d of await Search.details(missing)) update(d.id, { artistId: d.artistId, genre: d.genre });
}

/* Ranking */

function openSheet(...children) {
  sheet.replaceChildren(...children.filter(Boolean));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

// Nothing is saved until the last comparison, so closing the sheet cancels cleanly.
function rate(album) {
  const a = record(album);
  openSheet(
    cover(a, 400, "sheet-cover"),
    el("h2", { textContent: `How was ${a.title}?` }),
    el("div", { className: "stack" },
      ...Object.entries(Rank.TIERS).map(([tier, t]) =>
        tappable(`tier ${tier}`, () => compare(a, tier),
          el("span", { className: "dot" }), el("span", { textContent: t.label }))),
      btn("Cancel", () => sheet.close(), { className: "quiet" })));
}

function compare(a, tier) {
  const others = state[tier].filter((x) => x.id !== a.id);
  const history = [];
  let s = Rank.start(others.length);

  const pick = (result) => { history.push(s); s = Rank.answer(s, result); step(); };
  const choice = (album, result) =>
    tappable("choice", () => pick(result),
      cover(album, 400),
      el("span", { className: "title", textContent: album.title }),
      el("span", { className: "sub", textContent: album.artist }));

  function step() {
    if (Rank.done(s)) {
      remove(a.id);
      state[tier].splice(s.lo, 0, a);
      save();
      sheet.close();
      return go("ranked");
    }
    openSheet(
      el("h2", { textContent: "Which do you like more?" }),
      el("div", { className: "versus" }, choice(a, "new"), choice(others[Rank.mid(s)], "old")),
      el("div", { className: "actions" },
        btn("Too close to call", () => pick("tie")),
        history.length > 0 && btn("Undo", () => { s = history.pop(); step(); }),
        btn("Cancel", () => sheet.close(), { className: "quiet" })));
  }
  step();
}

/* Album page */

// A note or favourite makes an album worth keeping, so save it for later if it isn't saved yet.
function keep(a, changes) {
  queueAlbum(a);
  update(a.id, changes);
}

function albumPage(album) {
  const a = record(album);
  const mine = scored(a.id);

  const text = el("textarea", { rows: 3, value: a.note || "", placeholder: "What stuck with you?", ariaLabel: "Your note" });
  text.oninput = () => keep(a, { note: text.value });

  const date = el("input", { type: "date", value: today(), max: today(), ariaLabel: "Listen date" });
  const heard = el("p", { className: "note" });
  const tally = () => {
    const n = state.diary.filter((d) => d.albumId === a.id).length;
    heard.textContent = n ? `Logged ${count(n, "listen")}.` : "";
  };
  tally();
  const log = btn("Log listen", () => {
    state.diary.push({ key: `${Date.now()}`, albumId: a.id, date: date.value || today(), title: a.title, artist: a.artist, art: a.art });
    save();
    tally();
  });

  const trackList = el("div", { className: "tracks" }, note("Loading tracks…"));
  Search.tracks(a.id).then((names) => {
    const faves = new Set(saved(a.id)?.faves);
    trackList.replaceChildren(...names.map((name, i) => {
      const paint = () => {
        star.textContent = `${faves.has(name) ? "★" : "☆"}  ${i + 1}. ${name}`;
        star.setAttribute("aria-pressed", faves.has(name));
      };
      const star = btn("", () => {
        faves.has(name) ? faves.delete(name) : faves.add(name);
        keep(a, { faves: [...faves] });
        paint();
      }, { className: "track" });
      paint();
      return star;
    }));
  }).catch(() => trackList.replaceChildren(note("Couldn't load the tracks.")));

  openSheet(
    btn("Close", () => sheet.close(), { className: "quiet close" }),
    el("div", { className: "album-head" }, cover(a, 400), info(a, [byline(a), a.genre].filter(Boolean).join(" · ")), mine && badge(mine)),
    el("div", { className: "actions wide" },
      btn(mine ? "Re-rank" : "Rank it", () => rate(a), { className: "primary" }),
      !mine && !state.queue.some((q) => q.id === a.id) &&
        btn("Listen later", () => { queueAlbum(a); albumPage(a); }),
      el("a", { className: "button", href: `https://music.apple.com/album/${a.id}`, target: "_blank", rel: "noopener", textContent: "Play ↗" })),
    heading("Diary"),
    el("div", { className: "logger" }, date, log),
    heard,
    heading("Notes"),
    text,
    heading("Tracks · star your favourites"),
    trackList,
    saved(a.id) && btn(mine ? "Remove from ranking" : "Remove from To listen",
      () => { remove(a.id); save(); sheet.close(); }, { className: "quiet" }));
}
// Redraw the page behind the sheet. Search keeps its own place.
sheet.addEventListener("close", () => { if (tab !== "search") render(); });

/* Diary and stats */

function niceDate(iso, options = { month: "short", day: "numeric" }) {
  return new Date(`${iso}T12:00`).toLocaleDateString(undefined, options);
}

function mostCommon(values) {
  const totals = new Map();
  values.filter(Boolean).forEach((v) => totals.set(v, (totals.get(v) || 0) + 1));
  return [...totals].sort((a, b) => b[1] - a[1]).slice(0, 3);
}

function renderDiary() {
  const list = ranked();
  if (list.length) {
    const average = list.reduce((sum, a) => sum + a.score, 0) / list.length;
    const year = today().slice(0, 4);
    const stat = (value, label) => el("div", {}, el("b", { textContent: value }), el("span", { textContent: label }));
    const chart = (title, data) => data.length > 0 && el("div", {}, heading(title),
      ...data.map(([name, n]) => {
        const bar = el("i");
        bar.style.width = `${(n / data[0][1]) * 100}%`;
        return el("div", { className: "bar" },
          el("span", { textContent: name }), el("span", { className: "track-bar" }, bar), el("span", { textContent: n }));
      }));
    view.append(...[
      el("div", { className: "stats" },
        stat(list.length, "ranked"),
        stat(state.diary.filter((d) => d.date.startsWith(year)).length, `listens in ${year}`),
        stat(average.toFixed(1), "average")),
      chart("Top artists", mostCommon(list.map((a) => a.artist))),
      chart("Top genres", mostCommon(list.map((a) => a.genre))),
      chart("Decades", mostCommon(list.map(decade))),
    ].filter(Boolean));
  }

  view.append(heading("Diary"));
  if (!state.diary.length) view.append(note("Open any album and tap Log listen to start your diary."));
  let month = "";
  [...state.diary].sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key)).forEach((d) => {
    const label = niceDate(d.date, { month: "long", year: "numeric" });
    if (label !== month) view.append(el("p", { className: "month", textContent: (month = label) }));
    const album = saved(d.albumId) || { id: d.albumId, title: d.title, artist: d.artist, art: d.art };
    view.append(row(album, {
      lead: el("span", { className: "num", textContent: Number(d.date.slice(8)) }),
      sub: d.artist,
      extra: btn("✕", () => { state.diary = state.diary.filter((x) => x.key !== d.key); save(); render(); },
        { className: "quiet", ariaLabel: `Delete listen of ${d.title}` }),
    }));
  });

  const file = el("input", { type: "file", accept: "application/json", hidden: true, onchange: restore });
  view.append(el("div", { className: "tools" },
    btn("Back up", backup, { className: "quiet" }), btn("Restore", () => file.click(), { className: "quiet" }), file));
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
    state = { ...empty(), ...data };
    save();
    render();
  } catch {
    alert("That file is not a Liner backup.");
  }
}

document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => go(b.dataset.tab)));
render();
fillDetails().then(render).catch(() => {});
