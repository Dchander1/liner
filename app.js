const KEY = "liner.v1";
const LISTS = ["loved", "fine", "nope", "queue"];
const empty = () => ({ loved: [], fine: [], nope: [], queue: [], diary: [] });
// Backups made before the diary existed have no `diary`, and are still valid.
const isState = (d) => d && LISTS.every((k) => Array.isArray(d[k])) && (d.diary === undefined || Array.isArray(d.diary));

let state = load();
let tab = "home";
let listTab = "ranked"; // ranked | want | recs
let showDiary = false;
let sort = "score";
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

const ICONS = {
  plus: "M12 8v8M8 12h8M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z",
  bookmark: "M6 4h12v17l-6-4-6 4z",
};
function iconBtn(name, label, onclick, on = false) {
  const b = btn("", onclick, { className: on ? "icon on" : "icon", ariaLabel: label, title: label });
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`; // fixed markup, no user text
  return b;
}

// A row you can tap to open the album, with a score or buttons beside it.
function row(a, { lead, sub, extra, title } = {}) {
  return el("div", { className: "row" },
    lead,
    tappable("open", () => albumPage(a), cover(a, 200), info(title ? { ...a, title } : a, sub)),
    extra);
}

// The two round buttons: rank it, or keep it for later.
function searchActions(a, redraw) {
  const mine = scored(a.id);
  if (mine) return badge(mine);
  const queued = state.queue.some((q) => q.id === a.id);
  return el("div", { className: "actions" },
    iconBtn("plus", `Rank ${a.title}`, () => rate(a)),
    iconBtn("bookmark", queued ? `Remove ${a.title} from Want to Listen` : `Want to listen to ${a.title}`,
      () => { if (queued) { remove(a.id); save(); } else queueAlbum(a); redraw(); }, queued));
}

function go(next, list) {
  tab = next;
  if (list) listTab = list;
  showDiary = false;
  artistPage = null;
  window.scrollTo(0, 0);
  render();
}

function render() {
  document.querySelectorAll("nav button").forEach((b) =>
    b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
  view.replaceChildren();
  ({ home: renderHome, lists: renderLists, search: renderSearch, profile: renderProfile })[tab]();
}

const chip = (label, onclick) => btn(label, onclick, { className: "chip" });

/* Feed */

// The daily chart file. Loaded once per visit.
let charts;
const loadCharts = () =>
  (charts ??= fetch("charts.json", { cache: "no-cache" })
    .then((res) => { if (!res.ok) throw new Error(res.status); return res.json(); })
    .then((data) => data.albums)
    .catch((error) => { charts = undefined; throw error; }));

const SHELVES = [
  ["Rap albums", "Hip-Hop/Rap"], ["R&B right now", "R&B/Soul"], ["Pop", "Pop"],
  ["Alternative", "Alternative"], ["Country", "Country"], ["Latin", "Latin"],
];

// A sideways-scrolling row of covers.
const shelf = (title, albums) => albums.length > 0 && el("section", {}, heading(title),
  el("div", { className: "shelf" }, ...albums.map((a) =>
    tappable("card", () => albumPage(a), cover(a, 300), info(a, a.artist)))));

// Discover only shows albums you haven't ranked, saved or logged.
const unheard = (a) => !saved(a.id) && !state.diary.some((d) => d.albumId === a.id);

function renderHome() {
  view.append(
    tappable("searchbar", () => { go("search"); view.querySelector("input").focus(); },
      el("span", { textContent: "Search an album or artist" })),
    el("div", { className: "chips" },
      chip("Want to Listen", () => go("lists", "want")),
      chip("Recs", () => go("lists", "recs")),
      chip("Diary", () => { go("profile"); showDiary = true; render(); })));
  const yours = el("div");
  const chartsBox = el("div", {}, note("Loading the charts…"));
  view.append(yours, chartsBox);
  drawCharts(chartsBox);
  drawYours(yours);
}

async function drawCharts(box) {
  try {
    const albums = (await loadCharts()).filter(unheard);
    const since = new Date(Date.now() - 45 * 864e5).toLocaleDateString("en-CA");
    const fresh = albums.filter((a) => a.released >= since && a.released <= today()).slice(0, 15);
    box.replaceChildren(...[
      shelf("New this month", fresh),
      shelf("Trending now", albums.filter((a) => !fresh.includes(a)).slice(0, 15)),
      ...SHELVES.map(([title, genre]) => {
        const list = albums.filter((a) => a.genre === genre);
        return list.length >= 3 && shelf(title, list.slice(0, 15));
      }),
    ].filter(Boolean));
  } catch {
    box.replaceChildren(note("Couldn't load the charts. Check your connection."));
  }
}

async function drawYours(box) {
  const artists = (list) => [...new Set(list.map((a) => a.artistId).filter(Boolean))];
  try {
    await fillDetails();
    const fresh = (await Search.newReleases(artists([...ranked(), ...state.queue]))).filter(unheard);
    const loved = artists(ranked().filter((a) => a.tier === "loved")).slice(0, 5);
    const more = loved.length ? (await Search.moreBy(loved)).filter(unheard) : [];
    box.replaceChildren(...[
      shelf("New from your artists", fresh.slice(0, 12)),
      shelf("Because you liked them", more.slice(0, 15)),
    ].filter(Boolean));
  } catch {
    box.replaceChildren(note("Couldn't check your artists just now."));
  }
}

// What you've ranked and listened to lately, shown on your profile.
function activity() {
  const events = [
    ...ranked().map((a) => ({ a, verb: "ranked", date: a.rankedAt || "" })),
    ...state.diary.map((d) => ({
      a: scored(d.albumId) || saved(d.albumId) || { id: d.albumId, title: d.title, artist: d.artist, art: d.art },
      verb: "listened to", date: d.date,
    })),
  ].sort((x, y) => y.date.localeCompare(x.date)).slice(0, 8);

  return events.length > 0 && el("div", {}, heading("Recent activity"), ...events.map(({ a, verb, date }) =>
    el("article", {},
      tappable("story", () => albumPage(a),
        cover(a, 200),
        el("span", { className: "info" },
          el("span", { className: "headline" }, `You ${verb} `, el("strong", { textContent: a.title })),
          el("span", { className: "sub", textContent: [a.artist, date && niceDate(date)].filter(Boolean).join(" · ") })),
        a.score !== undefined && badge(a)),
      verb === "ranked" && a.note && el("p", { className: "quote" }, el("strong", { textContent: "Notes: " }), a.note),
      verb === "ranked" && a.faves?.length > 0 &&
        el("p", { className: "quote" }, el("strong", { textContent: "Favorite tracks: " }), a.faves.join(", ")))));
}

// Albums saved before genres and artist ids were stored get them added.
async function fillDetails() {
  const missing = LISTS.flatMap((k) => state[k]).filter((a) => !a.artistId).map((a) => a.id);
  if (!missing.length) return;
  for (const d of await Search.details(missing)) update(d.id, { artistId: d.artistId, genre: d.genre });
}

/* Your Lists */

const decade = (a) => (a.year ? `${a.year.slice(0, 3)}0s` : "");

function picker(label, value, values, onpick) {
  const select = el("select", { ariaLabel: label, className: "chip", onchange: () => { onpick(select.value); render(); } },
    ...values.map(([v, text]) => el("option", { value: v, textContent: text })));
  select.value = value;
  return select;
}

function renderLists() {
  view.append(
    el("p", { className: "eyebrow", textContent: "My lists" }),
    el("h2", { textContent: "Albums" }),
    el("div", { className: "subtabs" }, ...[["ranked", "Been"], ["want", "Want to Listen"], ["recs", "Recs"]].map(([key, label]) =>
      btn(label, () => { listTab = key; render(); }, { ariaPressed: String(listTab === key) }))));
  ({ ranked: renderRanked, want: renderWant, recs: renderRecs })[listTab]();
}

function renderRanked() {
  const all = ranked().map((a, i) => ({ ...a, rank: i + 1 }));
  if (!all.length) {
    view.append(emptyState("Nothing ranked yet", "Albums you rank land here, best first."));
    return;
  }
  const values = (get) => [...new Set(all.map(get).filter(Boolean))].sort().map((v) => [v, v]);
  const genres = values((a) => a.genre);
  const decades = values(decade);
  if (!genres.some(([v]) => v === filter.genre)) filter.genre = "";
  if (!decades.some(([v]) => v === filter.decade)) filter.decade = "";
  view.append(el("div", { className: "chips" },
    picker("Sort", sort, [["score", "Score"], ["recent", "Recently ranked"], ["artist", "Artist"]], (v) => (sort = v)),
    picker("Genre", filter.genre, [["", "Genre"], ...genres], (v) => (filter.genre = v)),
    picker("Decade", filter.decade, [["", "Decade"], ...decades], (v) => (filter.decade = v))));

  const list = all.filter((a) => (!filter.genre || a.genre === filter.genre) && (!filter.decade || decade(a) === filter.decade));
  if (sort === "recent") list.sort((a, b) => (b.rankedAt || "").localeCompare(a.rankedAt || ""));
  if (sort === "artist") list.sort((a, b) => a.artist.localeCompare(b.artist) || a.rank - b.rank);
  if (!list.length) view.append(note("Nothing matches both filters."));
  view.append(...list.map((a) => row(a, {
    title: `${a.rank}. ${a.title}`,
    sub: [a.artist, a.genre, a.year].filter(Boolean).join(" · "),
    extra: badge(a),
  })));
}

function renderWant() {
  if (!state.queue.length) view.append(emptyState("Nothing saved", "Tap the bookmark on any album and it waits for you here."));
  view.append(...state.queue.map((a) => row(a, { extra: searchActions(a, render) })));
}

// Recs: albums you haven't touched, by the artists you score highest.
async function renderRecs() {
  const box = el("div", {}, note("Finding albums…"));
  view.append(box);
  try {
    await fillDetails();
    const favorites = [...new Set(ranked().filter((a) => a.tier === "loved").map((a) => a.artistId).filter(Boolean))].slice(0, 5);
    if (!favorites.length) return box.replaceChildren(note("Rank an album you liked to get recs."));
    const recs = (await Search.moreBy(favorites)).filter((a) => !saved(a.id)).slice(0, 25);
    const draw = () => box.replaceChildren(
      note("More from the artists you like most."),
      ...recs.filter((a) => !scored(a.id)).map((a) => row(a, { extra: searchActions(a, draw) })));
    draw();
  } catch {
    box.replaceChildren(note("Couldn't load recs. Wait a minute, then try again."));
  }
}

/* Search */

function renderSearch() {
  const input = el("input", { type: "search", placeholder: "Artist or album", value: query, ariaLabel: "Search albums" });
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
        ? "Missing something? Add the artist's name, then open their full list."
        : "Nothing found. Try the artist's name."));
  }
}

/* Ranking */

function openSheet(kind, ...children) {
  sheet.className = kind; // "page" or "ranking"
  sheet.replaceChildren(...children.filter(Boolean));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

// The rating card, laid out like Beli's: pick a circle, then the head-to-heads
// open underneath. Nothing is saved until the album has found its spot.
function rate(album) {
  const a = record(album);
  const faves = new Set(a.faves);
  let listened = "";
  const versus = el("div");

  const circles = Object.entries(Rank.TIERS).map(([tier, t]) =>
    tappable(`circle ${tier}`, () => {
      circles.forEach((c, i) => c.setAttribute("aria-pressed", String(Object.keys(Rank.TIERS)[i] === tier)));
      compare(tier);
    }, el("span", { className: "disc" }), el("span", { textContent: t.label })));

  function finish(tier, index) {
    remove(a.id);
    state[tier].splice(index, 0, { ...a, faves: [...faves], rankedAt: today() });
    if (listened) state.diary.push({ key: `${Date.now()}`, albumId: a.id, date: listened, title: a.title, artist: a.artist, art: a.art });
    save();
    const mine = scored(a.id);
    const place = ranked().findIndex((x) => x.id === a.id) + 1;
    openSheet("ranking",
      el("div", { className: "panel center" }, cover(a, 400, "sheet-cover"),
        el("h2", { textContent: a.title }), badge(mine),
        el("p", { className: "note", textContent: `#${place} of ${ranked().length} on your list` }),
        btn("Done", () => { sheet.close(); go("lists", "ranked"); }, { className: "primary" })));
  }

  function compare(tier) {
    const others = state[tier].filter((x) => x.id !== a.id);
    const history = [];
    let step = Rank.start(others.length);
    const move = (next) => { history.push(step); step = next; draw(); };
    const choice = (album, result) =>
      tappable("choice", () => move(Rank.answer(step, result)),
        cover(album, 300),
        el("span", { className: "title", textContent: album.title }),
        el("span", { className: "sub", textContent: album.artist }));

    function draw() {
      if (Rank.done(step)) return finish(tier, step.lo);
      versus.replaceChildren(el("div", { className: "panel" },
        el("p", { className: "ask", textContent: "Which do you prefer?" }),
        el("div", { className: "versus" }, choice(a, "new"), el("span", { className: "or", textContent: "OR" }), choice(others[Rank.mid(step)], "old")),
        el("div", { className: "versus-actions" },
          btn("↶ Undo", () => { step = history.pop(); draw(); }, { className: "quiet", disabled: !history.length }),
          btn("Too tough", () => move(Rank.answer(step, "tie"))),
          btn("Skip ↷", () => move(Rank.skip(step)), { className: "quiet" }))));
      versus.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    draw();
  }

  // A row that opens to show its field.
  const option = (label, body) => el("details", {}, el("summary", { textContent: label }), body);
  const notes = el("textarea", { rows: 3, value: a.note || "", placeholder: "What stuck with you?", ariaLabel: "Your note" });
  notes.oninput = () => (a.note = notes.value);
  const date = el("input", { type: "date", max: today(), ariaLabel: "Listen date" });
  date.onchange = () => (listened = date.value);
  const picks = el("div", { className: "tracks" }, note("Loading tracks…"));
  const favorite = option("Add favorite tracks", picks);
  favorite.addEventListener("toggle", () => trackStars(a.id, picks, faves, () => {}), { once: true });

  openSheet("ranking",
    el("div", { className: "panel head" },
      cover(a, 200), info(a),
      btn("✕", () => sheet.close(), { className: "quiet", ariaLabel: "Close" })),
    el("div", { className: "panel" },
      el("p", { className: "ask", textContent: "How was it?" }),
      el("div", { className: "circles" }, ...circles)),
    versus,
    el("div", { className: "panel options" },
      option("Add notes", notes), favorite, option("Add listen date", date)));
}

// Fills a box with the album's tracks, each with a star.
function trackStars(albumId, box, faves, changed) {
  Search.tracks(albumId).then((names) => {
    box.replaceChildren(...names.map((name, i) => {
      const paint = () => {
        star.textContent = `${faves.has(name) ? "★" : "☆"}  ${i + 1}. ${name}`;
        star.setAttribute("aria-pressed", faves.has(name));
      };
      const star = btn("", () => {
        faves.has(name) ? faves.delete(name) : faves.add(name);
        changed();
        paint();
      }, { className: "track" });
      paint();
      return star;
    }));
  }).catch(() => box.replaceChildren(note("Couldn't load the tracks.")));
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
  const faves = new Set(a.faves);
  trackStars(a.id, trackList, faves, () => keep(a, { faves: [...faves] }));

  const place = ranked().findIndex((x) => x.id === a.id) + 1;
  openSheet("page",
    btn("‹ Back", () => sheet.close(), { className: "quiet back" }),
    el("div", { className: "page-head" },
      el("div", { className: "info" },
        el("h2", { textContent: a.title }),
        el("p", { className: "note", textContent: [a.artist, a.year, a.genre].filter(Boolean).join(" · ") })),
      iconBtn("plus", mine ? "Re-rank" : "Rank it", () => rate(a)),
      !mine && iconBtn("bookmark", "Want to Listen", () => {
        state.queue.some((q) => q.id === a.id) ? remove(a.id) : queueAlbum(a);
        save();
        albumPage(a);
      }, state.queue.some((q) => q.id === a.id))),
    cover(a, 600, "page-cover"),
    el("a", { className: "button play", href: `https://open.spotify.com/search/${encodeURIComponent(`${a.title} ${a.artist}`)}`, target: "_blank", rel: "noopener", textContent: "Find on Spotify ↗" }),
    heading("Scores"),
    mine
      ? el("div", { className: "card scorecard" }, badge(mine),
          el("div", {}, el("strong", { textContent: "Your score" }),
            el("span", { className: "sub", textContent: `#${place} of ${ranked().length} on your list` })))
      : note("Not ranked yet. Tap + to rank it."),
    heading("Your notes"),
    text,
    heading("Listens"),
    el("div", { className: "logger" }, date, log),
    heard,
    heading("Tracks · star your favorites"),
    trackList,
    saved(a.id) && btn(mine ? "Remove from ranking" : "Remove from Want to Listen",
      () => { remove(a.id); save(); sheet.close(); }, { className: "quiet" }));
}
// Redraw the page behind the sheet. Search keeps its own place.
sheet.addEventListener("close", () => render());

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
  view.append(
    btn("← Profile", () => { showDiary = false; render(); }, { className: "quiet" }),
    el("h2", { textContent: "Diary" }));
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
}

function goalCard(year) {
  const done = new Set(state.diary.filter((d) => d.date.startsWith(year)).map((d) => d.albumId)).size;
  const goal = state.goal || 0;
  const input = el("input", { type: "number", min: 1, max: 1000, value: goal || "", placeholder: "50", ariaLabel: "Albums to hear this year" });
  const bar = el("i");
  bar.style.width = `${goal ? Math.min(100, (done / goal) * 100) : 0}%`;
  return el("div", { className: "card goal" },
    el("strong", { textContent: `${year} listening challenge` }),
    el("span", { className: "sub", textContent: goal ? `${done} of ${count(goal, "album")} logged` : "Set a goal for the year" }),
    el("span", { className: "track-bar" }, bar),
    el("div", { className: "logger" }, input,
      btn("Set goal", () => { const n = Math.floor(Number(input.value)); if (n > 0) { state.goal = n; save(); render(); } })));
}

function renderProfile() {
  if (showDiary) return renderDiary();
  const list = ranked();
  const year = today().slice(0, 4);
  const stat = (value, label) => el("div", {}, el("b", { textContent: value }), el("span", { textContent: label }));
  const average = list.length ? (list.reduce((sum, a) => sum + a.score, 0) / list.length).toFixed(1) : "–";
  const link = (label, n, onclick) => tappable("link", onclick,
    el("span", { textContent: label }), el("span", { textContent: `${n}  ›` }));
  const chart = (title, data) => data.length > 0 && el("div", {}, heading(title),
    ...data.map(([name, n]) => {
      const bar = el("i");
      bar.style.width = `${(n / data[0][1]) * 100}%`;
      return el("div", { className: "bar" },
        el("span", { textContent: name }), el("span", { className: "track-bar" }, bar), el("span", { textContent: n }));
    }));
  const file = el("input", { type: "file", accept: "application/json", hidden: true, onchange: restore });

  view.append(...[
    el("div", { className: "avatar" }),
    el("div", { className: "stats" },
      stat(list.length, "ranked"), stat(state.diary.length, "listens"), stat(average, "avg score")),
    link("Been", list.length, () => go("lists", "ranked")),
    link("Want to Listen", state.queue.length, () => go("lists", "want")),
    link("Diary", state.diary.length, () => { showDiary = true; window.scrollTo(0, 0); render(); }),
    el("div", { className: "card streak" },
      el("strong", { textContent: count(Rank.weekStreak(state.diary.map((d) => d.date), today()), "week") }),
      el("span", { className: "sub", textContent: "Current listening streak" })),
    goalCard(year),
    activity(),
    list.length > 0 && el("h2", { className: "section", textContent: "Taste profile" }),
    chart("Top artists", mostCommon(list.map((a) => a.artist))),
    chart("Top genres", mostCommon(list.map((a) => a.genre))),
    chart("Decades", mostCommon(list.map(decade))),
    el("div", { className: "tools" },
      btn("Back up", backup, { className: "quiet" }), btn("Restore", () => file.click(), { className: "quiet" }), file),
  ].filter(Boolean));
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
