const KEY = "liner.v1";
const LISTS = ["loved", "fine", "nope", "queue", "heard"]; // heard: listened to, not ranked
const empty = () => ({ loved: [], fine: [], nope: [], queue: [], heard: [], diary: [] });
// Backups made before the diary existed have no `diary`, and are still valid.
// Lists added since the first version may be missing from older copies.
const isState = (d) => d && ["loved", "fine", "nope", "queue"].every((k) => Array.isArray(d[k])) &&
  ["heard", "diary"].every((k) => d[k] === undefined || Array.isArray(d[k]));

let state = load();
let tab = "home";
let listTab = "ranked"; // ranked | heard | want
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
const save = () => {
  localStorage.setItem(KEY, JSON.stringify(state));
  Sync.changed();
};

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
const isHeard = (id) => state.heard.some((a) => a.id === id);
// Everything you've listened to, ranked or not.
const listened = () => [...ranked(), ...state.heard];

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

// Marks an album as listened to without ranking it.
function hear(a) {
  const entry = record(a);
  entry.heardOn ??= today();
  remove(a.id);
  state.heard.push(entry);
  save();
}

function emptyState(title, text) {
  return el("div", { className: "empty" },
    el("h2", { textContent: title }),
    el("p", { textContent: text }),
    btn("Find an album", () => go("search"), { className: "primary" }));
}

const ICONS = {
  check: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM8 12l3 3 5-6",
  calendar: "M5 5h14v15H5zM5 10h14M9 3v4M15 3v4",
  plus: "M12 8v8M8 12h8M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z",
  bookmark: "M6 4h12v17l-6-4-6 4z",
};
const icon = (name) => {
  const span = el("span", { className: "icon" });
  span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`; // fixed markup, no user text
  return span;
};
function iconBtn(name, label, onclick, on = false) {
  const b = btn("", onclick, { className: on ? "icon on" : "icon", ariaLabel: label, title: label });
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`; // fixed markup, no user text
  return b;
}

// A row you can tap to open the album, with a score or buttons beside it.
function row(a, { lead, sub, extra, title, open = () => albumPage(a) } = {}) {
  return el("div", { className: "row" },
    lead,
    tappable("open", open, cover(a, 200), info(title ? { ...a, title } : a, sub)),
    extra);
}

// The two round buttons: rank it, or keep it for later.
function searchActions(a, redraw) {
  const mine = scored(a.id);
  if (mine) return badge(mine);
  const queued = state.queue.some((q) => q.id === a.id);
  return el("div", { className: "actions" },
    iconBtn("plus", `Rank ${a.title}`, () => rate(a)),
    isHeard(a.id) ? el("span", { className: "heard-mark", title: "Listened" }, icon("check")) : iconBtn("bookmark", queued ? `Remove ${a.title} from Want to Listen` : `Want to listen to ${a.title}`,
      () => { if (queued) { remove(a.id); save(); } else queueAlbum(a); redraw(); }, queued));
}

function go(next, list) {
  tab = next;
  if (list) listTab = list;
  artistPage = null;
  window.scrollTo(0, 0);
  view.replaceChildren(); // a tab starts fresh, shelves included
  shelfAt = {};
  render();
  window.scrollTo(0, 0);
  enter(view, { opacity: 0, transform: "translateY(8px)" }, 320);
}

// What the page was last drawn from, and how far along each shelf was.
let drawn;
let shelfAt = {};
let lastYours = [];
let lastCharts;
const keepShelves = (box) => box.querySelectorAll(".shelf").forEach((row) => {
  row.scrollLeft = shelfAt[row.id] || 0;
});

function render() {
  view.querySelectorAll(".shelf").forEach((row) => { shelfAt[row.id] = row.scrollLeft; });
  drawn = localStorage.getItem(KEY);
  const y = window.scrollY;
  document.querySelectorAll("nav button").forEach((b) =>
    b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
  document.body.dataset.tab = tab; // the wordmark only shows on Discover
  view.replaceChildren();
  ({ home: renderHome, lists: renderLists, search: renderSearch, profile: renderProfile })[tab]();
  window.scrollTo(0, y);
}

const chip = (label, onclick) => btn(label, onclick, { className: "chip" });

/* Feed */

// The daily chart file. Loaded once per visit.
let charts;
const loadCharts = () =>
  (charts ??= fetch("charts.json", { cache: "no-cache" })
    .then((res) => { if (!res.ok) throw new Error(res.status); return res.json(); })
    .then((data) => data.albums.filter((a) => !Search.isSoundscape(a)))
    .catch((error) => { charts = undefined; throw error; }));

const SHELVES = [
  ["Rap albums", "Hip-Hop/Rap"], ["R&B right now", "R&B/Soul"], ["Pop", "Pop"],
  ["Alternative", "Alternative"], ["Country", "Country"], ["Latin", "Latin"],
];

// A sideways-scrolling row of covers, with the whole list behind "See all".
const shelf = (title, albums) => albums.length > 0 && el("section", {},
  el("div", { className: "section-head" },
    el("h3", { textContent: title }),
    albums.length > 3 && btn("See all", () => listPage(title, albums), { className: "more" })),
  Object.assign(el("div", { className: "shelf" }, ...albums.slice(0, 12).map((a) =>
    tappable("card", () => albumPage(a), cover(a, 300), info(a, a.artist)))), { id: `shelf ${title}` }));

function listPage(title, albums) {
  const draw = () => openSheet("page",
    btn("‹ Back", closeSheet, { className: "quiet back" }),
    el("h2", { textContent: title }),
    ...albums.map((a) => row(a, { extra: searchActions(a, draw) })));
  draw();
  sheet.scrollTop = 0;
}

// Discover only shows albums you haven't ranked, saved or logged.
const unheard = (a) => !saved(a.id) && !state.diary.some((d) => d.albumId === a.id) &&
  !LISTS.some((k) => state[k].some((b) => Search.key(b) === Search.key(a))); // another edition of one you have

function renderHome() {
  view.append(
    tappable("searchbar", () => { go("search"); view.querySelector("input").focus(); },
      el("span", { textContent: "Search an album or artist" })),
    el("div", { className: "chips" },
      chip("Want to Listen", () => go("lists", "want"))));
  const yours = el("div", {}, ...lastYours); // shown while it checks again
  const chartsBox = el("div", {}, ...(lastCharts || [note("Loading the charts…")]));
  view.append(yours, chartsBox);
  keepShelves(yours);
  keepShelves(chartsBox);
  drawCharts(chartsBox);
  drawYours(yours);
}

async function drawCharts(box) {
  try {
    const albums = (await loadCharts()).filter(unheard);
    const since = new Date(Date.now() - 45 * 864e5).toLocaleDateString("en-CA");
    const fresh = albums.filter((a) => a.released >= since && a.released <= today()).slice(0, 30);
    lastCharts = [
      shelf("New this month", fresh),
      shelf("Trending now", albums.filter((a) => !fresh.includes(a)).slice(0, 30)),
      ...SHELVES.map(([title, genre]) => {
        const list = albums.filter((a) => a.genre === genre);
        return list.length >= 3 && shelf(title, list.slice(0, 30));
      }),
    ].filter(Boolean);
    box.querySelectorAll(".shelf").forEach((row) => { shelfAt[row.id] = row.scrollLeft; });
    box.replaceChildren(...lastCharts);
    keepShelves(box);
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
    lastYours = [
      shelf("New from your artists", fresh),
      shelf("Because you liked them", more.slice(0, 30)),
    ].filter(Boolean);
    box.querySelectorAll(".shelf").forEach((row) => { shelfAt[row.id] = row.scrollLeft; });
    box.replaceChildren(...lastYours);
    keepShelves(box);
  } catch {
    box.replaceChildren(note("Couldn't check your artists just now."));
  }
}

// What you've ranked and listened to lately, shown on your profile.
function activity() {
  const events = listened().sort((a, b) => when(b).localeCompare(when(a))).slice(0, 8);

  return events.length > 0 && el("div", {}, heading("Recent activity"), ...events.map((a) =>
    el("article", {},
      tappable("story", () => albumPage(a),
        cover(a, 200),
        el("span", { className: "info" },
          el("span", { className: "headline" }, a.tier ? "You ranked " : "You listened to ", el("strong", { textContent: a.title })),
          el("span", { className: "sub", textContent: [a.artist, when(a) && niceDate(when(a))].filter(Boolean).join(" · ") })),
        a.tier && badge(a)),
      a.note && el("p", { className: "quote" }, el("strong", { textContent: "Notes: " }), a.note),
      a.faves?.length > 0 &&
        el("p", { className: "quote" }, el("strong", { textContent: "Favorite tracks: " }), a.faves.join(", ")))));
}

// Albums saved before genres and artist ids were stored get them added.
async function fillDetails() {
  const missing = LISTS.flatMap((k) => state[k]).filter((a) => !a.artistId || a.released === undefined).map((a) => a.id);
  if (!missing.length) return;
  for (const d of await Search.details(missing)) update(d.id, { artistId: d.artistId, genre: d.genre, released: d.released });
}

/* Your Lists */

// The day you listened. Only `heardOn` counts: the dates older versions filled in
// (`listened`, `rankedAt`) are ignored, so a sync can't bring them back.
// LUX keeps the day it was really listened to.
const when = (a) => a.heardOn ?? (/^lux\b/i.test(a.title) && /rosal[ií]a/i.test(a.artist) ? "2026-12-29" : "");

const decade = (a) => (a.year ? `${a.year.slice(0, 3)}0s` : "");

function picker(label, value, values, onpick) {
  const select = el("select", { ariaLabel: label, className: "chip", onchange: () => { onpick(select.value); render(); } },
    ...values.map(([v, text]) => el("option", { value: v, textContent: text })));
  select.value = value;
  return select;
}

function renderLists() {
  view.append(
    el("h2", { textContent: "Your Lists" }),
    el("div", { className: "subtabs" }, ...[["ranked", "Ranked"], ["heard", "Listened"], ["want", "Want to Listen"]].map(([key, label]) =>
      btn(label, () => { listTab = key; render(); }, { ariaPressed: String(listTab === key) }))));
  ({ ranked: renderRanked, heard: renderHeard, want: renderWant })[listTab]();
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
    picker("Sort", sort, [["score", "Score"], ["recent", "Recent"], ["artist", "Artist"]], (v) => (sort = v)),
    picker("Genre", filter.genre, [["", "Genre"], ...genres], (v) => (filter.genre = v)),
    picker("Decade", filter.decade, [["", "Decade"], ...decades], (v) => (filter.decade = v))));

  const list = all.filter((a) => (!filter.genre || a.genre === filter.genre) && (!filter.decade || decade(a) === filter.decade));
  if (sort === "recent") list.sort((a, b) => when(b).localeCompare(when(a)));
  if (sort === "artist") list.sort((a, b) => a.artist.localeCompare(b.artist) || a.rank - b.rank);
  if (!list.length) view.append(note("Nothing matches both filters."));
  const rows = list.map((a) => row(a, {
    title: `${a.rank}. ${a.title}`,
    sub: [a.artist, a.genre, when(a) && niceDate(when(a))].filter(Boolean).join(" · "),
    extra: badge(a),
  }));
  // Dragging only makes sense on the full list in score order.
  if (sort !== "score" || filter.genre || filter.decade || list.length < 2) return view.append(...rows);
  view.append(note("Press and hold an album to move it."), el("div", { className: "sortable" }, ...rows));
  draggable(rows, (from, to) => {
    Object.assign(state, Rank.move(state, list[from].id, to));
    save();
    render();
  });
}

// Press and hold a row, then drag it. The others step aside as you go.
function draggable(rows, drop) {
  rows.forEach((node, from) => {
    let timer, held, start, pointer, frame, to, moved;
    const offset = () => pointer.y + window.scrollY - start.pageY;

    const place = () => {
      const height = node.offsetHeight;
      const center = node.offsetTop + height / 2 + offset();
      to = rows.filter((other) => other !== node && other.offsetTop + other.offsetHeight / 2 < center).length;
      node.style.transform = `translateY(${offset()}px)`;
      rows.forEach((other, i) => {
        if (other === node) return;
        const shift = i > from && i <= to ? -height : i < from && i >= to ? height : 0;
        other.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    // Near the top or bottom of the screen, the page scrolls along.
    const follow = () => {
      if (!held || !node.isConnected) return;
      const step = pointer.y < 90 ? -8 : pointer.y > window.innerHeight - 150 ? 8 : 0;
      if (step) { window.scrollBy(0, step); place(); }
      frame = requestAnimationFrame(follow);
    };
    const end = (commit) => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (!held) return;
      held = false;
      node.classList.remove("held");
      node.parentElement?.classList.remove("sorting");
      rows.forEach((other) => (other.style.transform = ""));
      if (commit && to !== from) drop(from, to);
    };

    node.onpointerdown = (event) => {
      if (event.button) return;
      moved = false;
      pointer = { x: event.clientX, y: event.clientY };
      start = { ...pointer, pageY: event.clientY + window.scrollY };
      clearTimeout(timer);
      timer = setTimeout(() => {
        held = moved = true;
        to = from;
        node.setPointerCapture?.(event.pointerId);
        node.classList.add("held");
        node.parentElement.classList.add("sorting");
        navigator.vibrate?.(10);
        follow();
      }, 350);
    };
    node.onpointermove = (event) => {
      if (!pointer) return;
      pointer = { x: event.clientX, y: event.clientY };
      if (held) place();
      else if (Math.hypot(pointer.x - start.x, pointer.y - start.y) > 8) clearTimeout(timer); // a scroll
    };
    node.onpointerup = () => end(true);
    node.onpointercancel = () => end(false);
    node.oncontextmenu = (event) => event.preventDefault();
    // Stops the page scrolling under a held row.
    node.addEventListener("touchmove", (event) => { if (held) event.preventDefault(); }, { passive: false });
    // Letting go after a hold shouldn't also open the album.
    node.addEventListener("click", (event) => { if (moved) { event.stopPropagation(); event.preventDefault(); } }, true);
  });
}

// Grouped by artist, each one's newest release on top. The ones without a score
// can be ranked from here.
function renderHeard() {
  const all = listened();
  if (!all.length) {
    view.append(emptyState("Nothing here yet", "Tap Listened on any album you've heard."));
    return;
  }
  const released = (a) => a.released || a.year || "";
  all.sort((a, b) => a.artist.localeCompare(b.artist) || released(b).localeCompare(released(a)) || a.title.localeCompare(b.title));
  view.append(el("p", { className: "tally" }, el("b", { textContent: all.length }),
    ` ${all.length === 1 ? "album" : "albums"} listened`));
  all.forEach((a, i) => {
    if (a.artist !== all[i - 1]?.artist) view.append(el("h3", { className: "artist-name", textContent: a.artist }));
    view.append(row(a, {
      sub: [a.year, when(a) && `Heard ${niceDate(when(a))}`].filter(Boolean).join(" · "),
      extra: a.tier ? badge(a) : iconBtn("plus", `Rank ${a.title}`, () => rate(a)),
    }));
  });
  // Albums saved by an earlier version have only a year until their dates arrive.
  if (all.some((a) => a.released === undefined)) {
    fillDetails().then(() => { if (tab === "lists" && listTab === "heard" && !sheet.open) render(); }).catch(() => {});
  }
}

function renderWant() {
  if (!state.queue.length) view.append(emptyState("Nothing saved", "Tap the bookmark on any album and it waits for you here."));
  view.append(...state.queue.map((a) => row(a, { extra: searchActions(a, render) })));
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
  // The keyboard's Search key runs it at once and puts the keyboard away.
  input.enterKeyHint = "search";
  input.onkeydown = (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    clearTimeout(timer);
    input.blur();
    search(out);
  };
  view.append(el("h2", { textContent: "Search" }), input, out);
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

async function drawPopular(out) {
  try {
    const albums = (await loadCharts()).filter(unheard).slice(0, 20);
    if (query.trim() || !out.isConnected) return; // typing has started
    const draw = () => out.replaceChildren(el("h4", { textContent: "Popular right now" }),
      ...albums.map((a) => row(a, { extra: searchActions(a, draw) })));
    draw();
  } catch {
    out.replaceChildren(note("Search for any album or artist."));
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
  } else {
    drawPopular(out);
  }
}

/* Ranking */

// Motion: new pages slide in from the side, Back reverses it, the rating card drops in.
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const enter = (node, from, ms = 450) => {
  if (!still()) node.animate?.([from, { transform: "none", opacity: 1 }], { duration: ms, easing: "cubic-bezier(.22,.8,.24,1)" });
};
const offstage = (kind) => (kind === "page" ? { transform: "translateX(100%)" } : { transform: "translateY(-32px)", opacity: 0 });

let goingBack = false;
let leaving = null; // the close that is still sliding away

function openSheet(kind, ...children) {
  if (leaving) {
    clearTimeout(leaving.timer);
    leaving.motion.cancel();
    leaving = null;
    sheet.classList.remove("leaving");
  }
  const was = sheet.open ? sheet.dataset.screen : "";
  sheet.className = kind; // "page" or "ranking"
  sheet.replaceChildren(...children.filter(Boolean));
  sheet.dataset.screen = `${kind}|${sheet.querySelector("h2")?.textContent ?? ""}`;
  if (!sheet.open) sheet.showModal();
  // Focus the sheet itself, or iPhones draw a focus ring around the first button.
  sheet.tabIndex = -1;
  sheet.focus({ preventScroll: true });
  sheet.scrollTop = 0;
  if (!was) enter(sheet, offstage(kind));
  else if (was.startsWith("ranking|") && kind === "page") {
    sheet.classList.add("arriving");
    enter(sheet, { opacity: 0 }, 600);
  }
  else if (was !== sheet.dataset.screen) { // redrawing the same screen stays still
    const from = { transform: `translateX(${goingBack ? -36 : 36}px)`, opacity: 0 };
    [...sheet.children].forEach((child) => enter(child, from, 400));
  }
  goingBack = false;
}

function closeSheet() {
  if (!sheet.open || leaving) return;
  if (still() || !sheet.animate) return sheet.close();
  sheet.classList.add("leaving");
  // A swipe may have moved the page already, so carry on from there.
  const at = sheet.style.transform || "none";
  sheet.style.transform = "";
  const motion = sheet.animate([{ transform: at, opacity: 1 }, offstage(sheet.className.split(" ")[0])],
    { duration: 340, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" });
  leaving = { motion, timer: setTimeout(() => {
    leaving = null;
    sheet.close();
    motion.cancel();
    sheet.classList.remove("leaving");
  }, 340) };
}
// Swipe right anywhere on a page to go back, with the page following your finger.
let drag = null;
sheet.addEventListener("touchstart", (e) => {
  const usable = sheet.classList.contains("page") && !leaving && e.touches.length === 1 && !e.target.closest("input, textarea");
  drag = usable ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, began: e.timeStamp, on: false } : null;
}, { passive: true });
sheet.addEventListener("touchmove", (e) => {
  if (!drag) return;
  const dx = e.touches[0].clientX - drag.x;
  const dy = Math.abs(e.touches[0].clientY - drag.y);
  if (!drag.on) {
    if (dy > 10 && dy > Math.abs(dx)) drag = null; // scrolling
    if (!drag || dx < 12 || dx < dy * 1.5) return;
    drag.on = true;
    const back = sheet.querySelector(".back");
    // If Back would close the page, show what's underneath while dragging.
    sheet.classList.toggle("dragging", !back || back.onclick === closeSheet);
  }
  e.preventDefault();
  drag.dx = Math.max(0, dx);
  sheet.style.transform = `translateX(${drag.dx}px)`;
}, { passive: false });
function release(e) {
  const d = drag;
  drag = null;
  if (!d?.on) return;
  const flick = d.dx > 40 && d.dx / (e.timeStamp - d.began) > 0.5;
  const back = sheet.querySelector(".back");
  if (e.type === "touchend" && (d.dx > sheet.clientWidth * 0.3 || flick)) {
    if (!back || back.onclick === closeSheet) return closeSheet();
    sheet.style.transform = "";
    back.click();
  } else {
    const from = sheet.style.transform;
    sheet.style.transform = "";
    sheet.animate?.([{ transform: from }, { transform: "none" }], { duration: 280, easing: "ease-out" });
    sheet.classList.remove("dragging");
  }
}
sheet.addEventListener("touchend", release);
sheet.addEventListener("touchcancel", release);

sheet.addEventListener("cancel", (e) => { e.preventDefault(); closeSheet(); });
sheet.addEventListener("click", (e) => { if (e.target.closest(".back")) goingBack = true; }, true);
// Tapping the greyed-out area around the ranking cards closes it. A press that
// began on a card and slid off doesn't count.
let pressedOutside = false;
sheet.addEventListener("pointerdown", (e) => { pressedOutside = e.target === sheet; });
sheet.addEventListener("click", (e) => {
  if (pressedOutside && e.target === sheet && sheet.classList.contains("ranking")) closeSheet();
});

// The rating card, laid out like Beli's: pick a circle, then the head-to-heads
// open underneath. Nothing is saved until the album has found its spot.
function rate(album) {
  const a = record(album);
  const faves = new Set(a.faves);
  const versus = el("div");

  const circles = Object.entries(Rank.TIERS).map(([tier, t]) =>
    tappable(`circle ${tier}`, () => {
      circles.forEach((c, i) => c.setAttribute("aria-pressed", String(Object.keys(Rank.TIERS)[i] === tier)));
      compare(tier);
    }, el("span", { className: "disc" }), el("span", { textContent: t.label })));

  function finish(tier, index) {
    // A newly heard album is dated today. One already on your list keeps what it had.
    const heardOn = a.heardOn ?? (scored(a.id) || isHeard(a.id) ? undefined : today());
    remove(a.id);
    state[tier].splice(index, 0, { ...a, faves: [...faves], heardOn });
    save();
    // Let the last pick register: the rating card fades away, then the score arrives.
    const cards = [...sheet.children];
    cards.forEach((card) => {
      card.style.pointerEvents = "none";
      if (!still()) card.animate?.([{ opacity: 1 }, { opacity: 0, transform: "translateY(-12px)" }],
        { duration: 350, delay: 250, fill: "forwards", easing: "ease-in" });
    });
    setTimeout(() => {
      if (sheet.open && !leaving && cards[0]?.isConnected) reveal(a.id);
    }, still() ? 0 : 600);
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
      const first = !versus.firstChild;
      versus.replaceChildren(el("div", { className: "panel" },
        el("p", { className: "ask", textContent: "Which do you prefer?" }),
        el("div", { className: "versus" }, choice(a, "new"), el("span", { className: "or", textContent: "OR" }), choice(others[Rank.mid(step)], "old")),
        el("div", { className: "versus-actions" },
          btn("↶ Undo", () => { step = history.pop(); draw(); }, { className: "quiet", disabled: !history.length }),
          btn("Too tough", () => move(Rank.answer(step, "tie"))),
          btn("Skip ↷", () => move(Rank.skip(step)), { className: "quiet" }))));
      enter(first ? versus.firstChild : versus.querySelector(".versus"), { opacity: 0, transform: "translateY(10px)" }, 320);
      versus.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    draw();
  }

  // A row that opens to show its field.
  const option = (label, body) => el("details", {}, el("summary", { textContent: label }), body);
  const notes = el("textarea", { rows: 3, value: a.note || "", placeholder: "What stuck with you?", ariaLabel: "Your note" });
  notes.oninput = () => (a.note = notes.value);
  const date = el("input", { type: "date", max: today(), value: when(a), ariaLabel: "Listen date" });
  date.onchange = () => (a.heardOn = date.value);
  const picks = el("div", { className: "tracks" }, note("Loading tracks…"));
  const favorite = option("Add favorite tracks", picks);
  favorite.addEventListener("toggle", () => trackStars(a.id, picks, faves, () => {}), { once: true });

  openSheet("ranking",
    el("div", { className: "panel head" },
      cover(a, 200), info(a),
      btn("✕", closeSheet, { className: "quiet", ariaLabel: "Close" })),
    el("div", { className: "panel" },
      el("p", { className: "ask", textContent: "How was it?" }),
      el("div", { className: "circles" }, ...circles)),
    versus,
    el("div", { className: "panel options" },
      option("Add notes", notes), favorite, option("Add listen date", dateField(date))));
}

// The pay-off after ranking: the score counts up, then you see where it landed.
function reveal(id) {
  const list = ranked();
  const at = list.findIndex((x) => x.id === id);
  const mine = list[at];
  const place = at + 1;

  const big = el("div", { className: `dial ${mine.tier}`, ariaLabel: `Score ${mine.score.toFixed(1)}` });
  const number = el("b", { textContent: "0.0" });
  big.append(number);

  // Where it ranks among the same artist and genre, once there is something to compare with.
  const within = (key, label) => {
    const group = mine[key] ? list.filter((x) => x[key] === mine[key]) : [];
    return group.length > 1 && el("li", {}, el("b", { textContent: `#${group.findIndex((x) => x.id === id) + 1}` }),
      el("span", { textContent: `of ${group.length} ${label}` }));
  };
  const facts = [
    el("li", {}, el("b", { textContent: `#${place}` }), el("span", { textContent: `of ${list.length} overall` })),
    within("artistId", `by ${mine.artist}`),
    within("genre", `in ${mine.genre}`),
  ].filter(Boolean);

  const around = list.slice(Math.max(0, at - 2), at + 3);
  const neighbours = around.map((x) => el("div", { className: x.id === id ? "row here" : "row" },
    el("span", { className: "num", textContent: list.indexOf(x) + 1 }),
    cover(x, 200), info(x, x.artist), badge(x)));


  openSheet("page",
    el("div", { className: "reveal" },
      el("p", { className: "eyebrow", textContent: place === 1 && list.length > 1 ? "New number one" : "Ranked" }),
      cover(mine, 600, "reveal-cover"),
      el("h2", { textContent: mine.title }),
      el("p", { className: "meta", textContent: mine.artist }),
      big,
      el("ul", { className: "facts" }, ...facts)),
    list.length > 1 && el("h4", { textContent: "Where it landed" }),
    list.length > 1 && el("div", {}, ...neighbours),
    list.length === 1 && note("Your first one. Rank another and you'll be picking between them."),
    el("div", { className: "pills reveal-actions" },
      btn("Done", () => { closeSheet(); go("lists", "ranked"); }, { className: "primary" }),
      btn("More by them", () => artistSheet(mine, () => reveal(id)))));

  const instant = still();
  const began = performance.now();
  const tick = (now) => {
    const t = instant ? 1 : Math.min(1, Math.max(0, (now - began - 550) / 1400)); // starts once the ring is on screen
    const eased = 1 - (1 - t) ** 3;
    number.textContent = (mine.score * eased).toFixed(1);
    big.style.setProperty("--turn", `${mine.score * eased * 36}deg`);
    if (t < 1 && big.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Fills a box with the album's tracks, each with a star.
function trackStars(albumId, box, faves, changed, loaded) {
  Search.tracks(albumId).then((songs) => {
    loaded?.(songs);
    box.replaceChildren(...songs.map(({ name, ms }, i) => {
      const mark = el("span", { className: "star" });
      const star = tappable("track", () => {
        faves.has(name) ? faves.delete(name) : faves.add(name);
        changed();
        paint();
      }, el("span", { className: "no", textContent: i + 1 }), el("span", { className: "name", textContent: name }),
        el("span", { className: "time", textContent: Search.clock(ms) }), mark);
      const paint = () => {
        mark.textContent = faves.has(name) ? "★" : "☆";
        star.setAttribute("aria-pressed", faves.has(name));
      };
      paint();
      return star;
    }));
  }).catch(() => box.replaceChildren(note("Couldn't load the tracks.")));
}

/* Album page */

// iPhones draw an empty date field as a blank box, so it gets a label.
function dateField(input) {
  const hint = el("span", { textContent: "Add date" });
  const box = el("span", { className: "datebox" }, input, hint);
  const mark = () => box.classList.toggle("blank", !input.value);
  input.addEventListener("change", mark);
  mark();
  return box;
}

// A note or favourite makes an album worth keeping, so save it for later if it isn't saved yet.
function keep(a, changes) {
  const added = !saved(a.id);
  queueAlbum(a);
  update(a.id, changes);
  if (added) {
    const button = sheet.querySelector(".want");
    if (button) button.textContent = "✓ Saved";
    toast("Saved to Want to Listen");
  }
}

// A short message at the bottom of the open page.
function toast(message) {
  sheet.querySelector(".toast")?.remove();
  const node = el("div", { className: "toast", role: "status", textContent: message });
  sheet.append(node);
  setTimeout(() => node.remove(), 2400);
}

// Everything by one artist, opened from their name on an album page.
async function artistSheet(a, back) {
  const status = note(`Loading ${a.artist}…`);
  const list = el("div", {}, status);
  openSheet("page",
    btn("‹ Back", back, { className: "quiet back" }),
    el("h2", { textContent: a.artist }),
    list);
  try {
    const id = a.artistId || (await Search.details([a.id]))[0]?.artistId;
    const albums = (await Search.discography(id)).filter((x) => !/ - Single$/.test(x.title));
    const draw = () => list.replaceChildren(...albums.map((x) =>
      row(x, { extra: searchActions(x, draw), open: () => albumPage(x, () => artistSheet(a, back)) })));
    if (albums.length) draw();
    else status.textContent = "No albums found.";
  } catch {
    status.textContent = "Couldn't load that artist. Wait a minute, then try again.";
  }
}

function albumPage(album, back = closeSheet) {
  const a = record(album);
  const mine = scored(a.id);

  const text = el("textarea", { rows: 3, value: a.note || "", placeholder: "What stuck with you?", ariaLabel: "Your note" });
  text.oninput = () => keep(a, { note: text.value });

  const date = el("input", { type: "date", value: when(a), max: today(), ariaLabel: "Date listened" });
  date.onchange = () => keep(a, { heardOn: date.value });

  const trackList = el("div", { className: "tracks" }, note("Loading tracks…"));
  const faves = new Set(a.faves);
  const facts = [a.year, a.genre];
  const meta = el("p", { className: "meta" });
  const describe = (length) => (meta.textContent = [...facts, length].filter(Boolean).join(" · "));
  describe();
  trackStars(a.id, trackList, faves, () => keep(a, { faves: [...faves] }), (songs) => describe(Search.runtime(songs)));

  const place = ranked().findIndex((x) => x.id === a.id) + 1;
  const queued = state.queue.some((q) => q.id === a.id);
  const heard = isHeard(a.id);
  const toggleHeard = () => {
    if (!heard) {
      hear(a);
      return albumPage(a, back);
    }
    const now = record(a);
    if ((now.note || now.faves?.length) && !confirm(`Remove ${a.title} from Listened? Its notes and favorite tracks go too.`)) return;
    remove(a.id);
    save();
    const { note, faves, heardOn, ...fresh } = a;
    albumPage(fresh, back);
  };
  const spotify = `https://open.spotify.com/search/${encodeURIComponent(`${a.title} ${a.artist}`)}`;
  const noteRow = el("details", { open: Boolean(a.note) }, el("summary", { textContent: "Notes" }), text);
  openSheet("page",
    btn("‹ Back", back, { className: "quiet back" }),
    el("div", { className: "album-top" },
      cover(a, 600),
      el("h2", { textContent: a.title }),
      btn(`${a.artist} ›`, () => artistSheet(a, () => albumPage(a, back)), { className: "by" }),
      meta),
    el("div", { className: "pills" },
      btn(mine ? "Re-rank" : "Rank", () => rate(a), { className: "primary" }),
      !mine && btn(heard ? "✓ Listened" : "Listened", toggleHeard, { ariaPressed: String(heard) }),
      !mine && !heard && btn(queued ? "✓ Saved" : "Want to Listen", () => {
        state.queue.some((q) => q.id === a.id) ? remove(a.id) : queueAlbum(a);
        save();
        albumPage(a, back);
      }, { className: "want" }),
      el("a", { className: "button", href: spotify, target: "_blank", rel: "noopener", textContent: "Spotify ↗" })),
    mine && el("div", { className: "scoreline" }, badge(mine),
      el("span", { textContent: `#${place} of ${ranked().length} on your list` })),
    mine && btn("Remove ranking", () => {
      if (!confirm(`Remove ${a.title} from your rankings? Its notes, favorite tracks and date go too.`)) return;
      remove(a.id);
      save();
      const { note, faves, heardOn, ...fresh } = a;
      albumPage(fresh, back);
    }, { className: "quiet unrank" }),
    el("div", { className: "details" },
      noteRow,
      (mine || heard) && el("label", { className: "daterow" }, el("span", { textContent: "Date listened" }), dateField(date))),
    el("h4", { textContent: "Tracks" }),
    trackList,
    queued && btn("Remove from Want to Listen",
      () => { remove(a.id); save(); closeSheet(); }, { className: "quiet remove" }));
}
// Redraw the page behind the sheet only if something changed, so it stays put.
sheet.addEventListener("close", () => { if (localStorage.getItem(KEY) !== drawn) render(); });

/* Diary and stats */

function niceDate(iso, options = { month: "short", day: "numeric" }) {
  return new Date(`${iso}T12:00`).toLocaleDateString(undefined, options);
}

function mostCommon(values) {
  const totals = new Map();
  values.filter(Boolean).forEach((v) => totals.set(v, (totals.get(v) || 0) + 1));
  return [...totals].sort((a, b) => b[1] - a[1]).slice(0, 3);
}

// The profile photo is cropped square, shrunk, and kept only on this device (and in backups).
function avatar() {
  const photo = state.photo?.startsWith("data:image/") ? state.photo : "";
  const pick = el("input", { type: "file", accept: "image/*", hidden: true });
  pick.onchange = async () => {
    const file = pick.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = el("canvas", { width: 320, height: 320 });
      canvas.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 320, 320);
      state.photo = canvas.toDataURL("image/jpeg", 0.85);
      save();
      render();
    } catch {
      alert("Couldn't use that photo. Try another one.");
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  const circle = btn("", () => pick.click(), { className: "avatar", ariaLabel: photo ? "Change profile photo" : "Add profile photo" });
  if (photo) circle.style.backgroundImage = `url("${photo}")`;
  return el("div", { className: "me" }, circle,
    btn(photo ? "Change photo" : "Add photo", () => pick.click(), { className: "quiet" }), pick);
}

function goalCard(year) {
  const done = listened().filter((a) => when(a).startsWith(year)).length;
  const goal = state.goal || 0;
  const input = el("input", { type: "number", min: 1, max: 1000, value: goal || "", placeholder: "50", ariaLabel: "Albums to hear this year" });
  const bar = el("i");
  bar.style.width = `${goal ? Math.min(100, (done / goal) * 100) : 0}%`;
  return el("div", { className: "card goal" },
    el("strong", { textContent: `${year} listening challenge` }),
    el("span", { className: "sub", textContent: goal ? `${done} of ${count(goal, "album")}` : "Set a goal for the year" }),
    el("span", { className: "track-bar" }, bar),
    el("div", { className: "logger" }, input,
      btn("Set goal", () => { const n = Math.floor(Number(input.value)); if (n > 0) { state.goal = n; save(); render(); } })));
}

function renderProfile() {
  const list = ranked();
  const all = listened();
  const year = today().slice(0, 4);
  const stat = (value, label) => el("div", {}, el("b", { textContent: value }), el("span", { textContent: label }));
  const average = list.length ? (list.reduce((sum, a) => sum + a.score, 0) / list.length).toFixed(1) : "–";
  const link = (name, label, n, onclick) => tappable("link", onclick,
    icon(name), el("span", { textContent: label }), el("b", { textContent: n }), el("span", { className: "chev", textContent: "›" }));
  const chart = (title, data) => data.length > 0 && el("div", {}, heading(title),
    ...data.map(([name, n]) => {
      const bar = el("i");
      bar.style.width = `${(n / data[0][1]) * 100}%`;
      return el("div", { className: "bar" },
        el("span", { textContent: name }), el("span", { className: "track-bar" }, bar), el("span", { textContent: n }));
    }));
  const file = el("input", { type: "file", accept: "application/json", hidden: true, onchange: restore });

  view.append(...[
    el("h2", { textContent: "Profile" }),
    avatar(),
    el("div", { className: "stats" },
      stat(all.length, "listened"), stat(list.length, "ranked"), stat(average, "avg score")),
    link("plus", "Ranked", list.length, () => go("lists", "ranked")),
    link("check", "Listened", all.length, () => go("lists", "heard")),
    link("bookmark", "Want to Listen", state.queue.length, () => go("lists", "want")),
    el("div", { className: "card streak" },
      el("strong", { textContent: count(Rank.weekStreak(all.map(when).filter(Boolean), today()), "week") }),
      el("span", { className: "sub", textContent: "Current listening streak" })),
    goalCard(year),
    activity(),
    all.length > 0 && el("h2", { className: "section", textContent: "Taste profile" }),
    chart("Top artists", mostCommon(all.map((a) => a.artist))),
    chart("Top genres", mostCommon(all.map((a) => a.genre))),
    chart("Decades", mostCommon(all.map(decade))),
    syncCard(),
    el("div", { className: "tools" },
      btn("Back up", backup, { className: "quiet" }), btn("Restore", () => file.click(), { className: "quiet" }), file),
  ].filter(Boolean));
}

// The online copy: turn it on once, keep the code, and it saves itself.
function syncCard() {
  const info = Sync.info();
  const card = el("div", { className: "card sync" });
  const input = el("input", { placeholder: "Paste your code", autocomplete: "off", autocapitalize: "off", ariaLabel: "Sync code" });
  const use = btn("Get my list", async () => {
    const code = Sync.clean(input.value);
    try {
      const data = await Sync.fetchList(code);
      if (!data || !isState(data)) return alert("No list found for that code. Check that you pasted all of it.");
      if (ranked().length + state.queue.length && !confirm("Replace the list on this device with the saved one?")) return;
      Sync.adopt(code, data);
      state = { ...empty(), ...data };
      localStorage.setItem(KEY, JSON.stringify(state));
      render();
      Sync.now();
    } catch {
      alert("Couldn't reach the saved list. Check your connection and try again.");
    }
  });
  const enter = (label) => el("details", {}, el("summary", { textContent: label }), el("div", { className: "logger" }, input, use));
  if (info) {
    const shown = Sync.pretty(info.code);
    const copy = btn("Copy code", async () => {
      try {
        await navigator.clipboard.writeText(shown);
        copy.textContent = "Copied ✓";
      } catch {
        alert(shown);
      }
    });
    card.append(
      el("strong", { textContent: "Sync is on" }),
      el("span", { className: "sub", textContent: info.dirty ? "Waiting to save…" : "Your list is saved online." }),
      el("p", { className: "code", textContent: shown }),
      note("Enter this code on your other devices to see the same list there. Keep it private."),
      copy,
      enter("Use a different code"));
    return card;
  }
  card.append(
    el("strong", { textContent: "Sync" }),
    el("span", { className: "sub", textContent: "Keep the same list on all your devices. No sign-in." }),
    btn("Turn on sync", async () => { await Sync.turnOn(); render(); }, { className: "primary" }),
    enter("I already have a code"));
  return card;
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
const typing = () => !!view.querySelector("input:focus");
sheet.addEventListener("close", () => Sync.now());
const synced = Sync.start(() => state, {
  // Don't redraw under an open album, a search being typed or a drag.
  busy: () => sheet.open || typing() || !!view.querySelector(".dragging"),
  // Changes made on another device.
  apply: (list) => {
    state = { ...empty(), ...list };
    localStorage.setItem(KEY, JSON.stringify(state));
    render();
  },
  // Refresh the Profile card once a save finishes.
  changed: () => { if (tab === "profile" && !sheet.open && !typing()) render(); },
});

// Added once, as asked: Endless, listened to, with no date. It waits for the first
// sync, so removing it on one device isn't undone by another.
Promise.resolve(synced).then(() => {
  const [endless] = Search.extras;
  if (state.addedEndless || !listened().length) return;
  state.addedEndless = true;
  if (saved(endless.id)) save();
  else hear({ ...endless, heardOn: "" });
  if (!sheet.open && !typing()) render();
});
