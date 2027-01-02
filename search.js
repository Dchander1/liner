// Everything that talks to Apple's catalog. It is read live, so new releases
// appear as soon as Apple lists them.
//
// Apple's album text search leaves some albums out (ROSALÍA's LUX is one), but
// an artist's own album list has them. So search also finds the artist and reads
// that list.
//
// Apple also doesn't say which album of a name is the well-known one ("blonde"
// doesn't even return Frank Ocean's). Deezer's search is ordered by popularity,
// so it picks those albums and they are then read from Apple.
(function (root) {
  const API = "https://itunes.apple.com/";

  // Lowercase and drop accents, so "rosalia" matches "ROSALÍA".
  const words = (text) =>
    text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  // Apple limits how often it can be called, so repeat questions are remembered.
  const cache = new Map();
  async function getJson(path, params) {
    const url = API + path + "?" + new URLSearchParams(params);
    if (!cache.has(url)) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      cache.set(url, (await res.json()).results);
    }
    return cache.get(url);
  }

  const toAlbum = (r) => ({
    id: r.collectionId,
    artistId: r.artistId,
    title: r.collectionName,
    artist: r.artistName,
    year: (r.releaseDate || "").slice(0, 4),
    released: (r.releaseDate || "").slice(0, 10),
    genre: r.primaryGenreName,
    art: r.artworkUrl100,
  });
  // Albums Apple doesn't sell, added by hand. Their ids are negative so they can't
  // clash with Apple's. Songs are [name, seconds], from MusicBrainz.
  const extras = [{
    album: {
      id: -1,
      artistId: 442122051,
      title: "Endless",
      artist: "Frank Ocean",
      year: "2016",
      released: "2016-08-19",
      genre: "R&B/Soul",
      art: "https://coverartarchive.org/release/52a23fb7-98da-497f-b19c-f70707732142/front-500",
    },
    songs: [
      ["At Your Best (You Are Love)", 320], ["Alabama", 84], ["Mine", 32], ["Unity", 173],
      ["A Certain Way", 11], ["Comme des Garçons", 58], ["Xenons", 31], ["Honeybaby", 9],
      ["Wither", 153], ["Hublots", 108], ["In Here Somewhere", 104], ["Slide on Me", 186],
      ["Sideways", 113], ["Florida", 75], ["Impietas + Deathwish", 115], ["Rushes", 205],
      ["Rushes To", 132], ["Higgs", 218], ["Mitsubishi Sony", 170],
    ],
  }];
  const extraAlbums = extras.map((e) => e.album);
  // The hand-added albums that have every word of the query.
  const extrasFor = (query) => extraAlbums.filter((a) => {
    const have = words(`${a.artist} ${a.title}`);
    return query.every((w) => have.includes(w));
  });

  const isSingle = (r) => / - Single$/.test(r.collectionName);
  const albumsOnly = (list) => list.filter((r) => r.wrapperType === "collection");
  const inOrder = (a, b) => isSingle(a) - isSingle(b) || b.releaseDate.localeCompare(a.releaseDate);
  // Apple lists some albums twice, explicit and clean, sometimes with different
// covers. Same artist, title and year means the same album: keep the explicit one.
  const key = (a) => [a.artist, a.title, a.year].join("|").toLowerCase();
  const explicit = (r) => r.collectionExplicitness === "explicit";
  const unique = (list) => {
    const kept = new Map(); // keeps the order albums first appeared in
    for (const r of list) {
      const k = key(toAlbum(r));
      if (!kept.has(k) || (explicit(r) && !explicit(kept.get(k)))) kept.set(k, r);
    }
    return [...kept.values()];
  };

  const lookupAlbums = async (ids, extra = {}) =>
    albumsOnly(await getJson("lookup", { id: ids.join(","), entity: "album", limit: 200, ...extra }));

  // Which artist is the query talking about? Try the whole query, then its ends.
  async function findArtists(query) {
    const tries = [query, query.slice(-2), query.slice(-1), query.slice(0, 2), query.slice(0, 1)];
    for (const term of new Set(tries.map((t) => t.join(" ")))) {
      const hits = await getJson("search", { term, entity: "musicArtist", limit: 5 });
      const named = hits.filter((h) => words(h.artistName).every((w) => query.includes(w)));
      // "Frank Ocean" shouldn't also bring up an artist called "Frank".
      const exact = named.filter((h) => words(h.artistName).join(" ") === query.join(" "));
      if (named.length) return (exact.length ? exact : named).slice(0, 3);
    }
    return [];
  }

  // Deezer only answers other sites by sending a script to run. It runs in a
  // sandboxed frame, which cannot read this app's saved lists, and posts back data.
  const askDeezer = (query) => new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.sandbox = "allow-scripts";
    frame.hidden = true;
    const src = "https://api.deezer.com/search/album?output=jsonp&callback=done&limit=25&q=" + encodeURIComponent(query);
    frame.srcdoc = `<script>function done(r){parent.postMessage(r,"*")}<\/script><script src="${src}"><\/script>`;
    const finish = (settle, value) => {
      clearTimeout(timer);
      root.removeEventListener("message", heard);
      frame.remove();
      settle(value);
    };
    const heard = (e) => e.source === frame.contentWindow && finish(resolve, e.data?.data || []);
    const timer = setTimeout(() => finish(reject, new Error("timeout")), 4000);
    root.addEventListener("message", heard);
    document.body.append(frame);
  });
  const sources = { popular: askDeezer };

  // Drop "(Deluxe Edition)" and the like.
  const plain = (title) => words(String(title).replace(/[([].*$/, "")).join(" ");

  // The three best-known albums whose title starts with the query, or six by the
  // artist when the query is their name. Returns [] if Deezer can't be reached, so search still works without it.
  const known = new Map();
  async function popularTitles(query) {
    const title = query.join(" ");
    if (title.length < 3) return [];
    if (!known.has(title)) {
      try {
        const all = (await sources.popular(title))
          .filter((r) => r.record_type === "album")
          .map((r) => ({ title: plain(r.title), artist: String(r.artist?.name) }));
        const theirs = all.filter((h) => words(h.artist).join(" ") === title);
        const hits = theirs.length ? theirs : all.filter((h) => `${h.title} `.startsWith(title));
        known.set(title, [...new Map(hits.map((h) => [`${h.title}|${h.artist}`, h])).values()]
          .slice(0, theirs.length ? 6 : 3));
      } catch {
        return [];
      }
    }
    return known.get(title);
  }

  // Apple's copy of each of those albums, read from the artist's own list.
  async function inApple(hits) {
    const same = (a, b) => words(a).join(" ") === words(b).join(" ");
    const people = await Promise.all(hits.map(async (h) =>
      (await getJson("search", { term: h.artist, entity: "musicArtist", limit: 5 })).find((a) => same(a.artistName, h.artist))));
    const ids = [...new Set(people.filter(Boolean).map((a) => a.artistId))];
    if (!ids.length) return [];
    const theirs = await lookupAlbums(ids);
    return hits.map((h, i) => {
      const { title } = h;
      return theirs
        .filter((r) => r.artistId === people[i]?.artistId && !isSingle(r) && `${words(r.collectionName).join(" ")} `.startsWith(`${title} `))
        .sort((a, b) => a.collectionName.length - b.collectionName.length)[0]; // the plain edition
    }).filter(Boolean);
  }

  // Returns { albums, artists }. Artists can be opened to see everything they made.
  async function search(term) {
    const link = term.match(/music\.apple\.com\/\S*?\/(\d+)(?:[?#]|$)/);
    if (link) return { albums: (await lookupAlbums([link[1]])).map(toAlbum), artists: [] };

    const query = words(term).filter((w) => w !== "by");
    if (!query.length) return { albums: [], artists: [] };
    const popular = popularTitles(query).then(inApple).catch(() => []);
    const found = await getJson("search", { term: query.join(" "), entity: "album", limit: 25 });
    const artists = await findArtists(query).catch(() => []);

    const ids = artists.map((a) => a.artistId);
    const theirs = ids.length ? await lookupAlbums(ids).catch(() => []) : [];
    const matching = theirs.filter((r) => {
      const have = words(`${r.artistName} ${r.collectionName}`);
      return query.every((w) => have.includes(w));
    });

    // Albums of their own go before ones they share with someone else.
    const names = new Set(artists.map((a) => a.artistName));
    matching.sort((a, b) => isSingle(a) - isSingle(b) || names.has(b.artistName) - names.has(a.artistName) || inOrder(a, b));

    // Apple's album search often returns only the clean copy, so look for the
    // explicit one in the artist's own list.
    let albums = unique([...(await popular), ...matching, ...found]);
    const cleaned = albums.filter((r) => r.collectionExplicitness === "cleaned");
    if (cleaned.length) {
      const others = [...new Set(cleaned.map((r) => r.artistId))].filter((id) => !ids.includes(id)).slice(0, 5);
      const more = others.length ? await lookupAlbums(others).catch(() => []) : [];
      const twins = new Map([...theirs, ...more].filter(explicit).map((r) => [key(toAlbum(r)), r]));
      albums = albums.map((r) => twins.get(key(toAlbum(r))) || r);
    }

    // A hand-added album leads when its title was asked for, and otherwise
    // follows the best-known ones.
    const list = albums.map(toAlbum);
    for (const a of extrasFor(query)) {
      const asked = words(a.title).every((w) => query.includes(w));
      list.splice(asked ? 0 : (await popular).length, 0, a);
    }

    return {
      albums: list,
      // One row per name: several artists can share one.
      artists: [...new Map(artists.map((a) => [words(a.artistName).join(" "), a]).reverse()).values()]
        .map((a) => ({ id: a.artistId, name: a.artistName, genre: a.primaryGenreName })),
    };
  }

  async function discography(artistId) {
    const list = unique((await lookupAlbums([artistId])).sort(inOrder)).map(toAlbum);
    for (const a of extraAlbums.filter((x) => x.artistId === artistId)) {
      // Newest first, ahead of the singles.
      const at = list.findIndex((b) => / - Single$/.test(b.title) || b.released < a.released);
      list.splice(at < 0 ? list.length : at, 0, a);
    }
    return list;
  }

  // Full-length albums by several artists, taken in turn so no one artist fills the list.
  async function moreBy(artistIds) {
    const list = unique((await lookupAlbums(artistIds)).filter((r) => !isSingle(r)).sort(inOrder));
    const groups = artistIds.map((id) => list.filter((r) => r.artistId === id));
    const mixed = [];
    for (let i = 0; groups.some((g) => g[i]); i++) groups.forEach((g) => g[i] && mixed.push(g[i]));
    return mixed.map(toAlbum);
  }

  // Albums released in the last `days` days by the given artists.
  async function newReleases(artistIds, days = 120) {
    if (!artistIds.length) return [];
    const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
    const list = await lookupAlbums(artistIds.slice(0, 40), { sort: "recent", limit: 8 });
    return unique(list.filter((r) => !isSingle(r) && r.releaseDate.slice(0, 10) >= since).sort(inOrder)).map(toAlbum);
  }

  // Fills in details that albums saved by an earlier version don't have.
  const details = async (albumIds) =>
    albumsOnly(await getJson("lookup", { id: albumIds.slice(0, 150).join(",") })).map(toAlbum);

  const songs = async (albumId) =>
    (await getJson("lookup", { id: albumId, entity: "song", limit: 200 }))
      .filter((r) => r.wrapperType === "track")
      .sort((a, b) => a.discNumber - b.discNumber || a.trackNumber - b.trackNumber)
      .map((r) => ({ name: r.trackName, ms: r.trackTimeMillis || 0 }));

  // Some of Apple's copies of an album come with no songs, so borrow them from
  // another copy: explicit first.
  async function tracks(albumId) {
    const extra = extras.find((e) => e.album.id === albumId);
    if (extra) return extra.songs.map(([name, seconds]) => ({ name, ms: seconds * 1000 }));
    const names = await songs(albumId);
    if (names.length) return names;
    const [own] = albumsOnly(await getJson("lookup", { id: albumId }));
    if (!own) return names;
    const twins = (await lookupAlbums([own.artistId]))
      .filter((r) => r.collectionId !== own.collectionId && key(toAlbum(r)) === key(toAlbum(own)))
      .sort((a, b) => explicit(b) - explicit(a));
    for (const twin of twins) {
      const found = await songs(twin.collectionId);
      if (found.length) return found;
    }
    return names;
  }

  // Sleep and noise loops top the charts, but nobody is ranking them.
  const isSoundscape = (a) =>
    /(rain|thunder|ocean|brown|white|pink) ?(sounds?|noise)|for (deep )?sleep|baby lullab/i.test(a.title);

  // "14 songs · 49 min". The time is left off if Apple is missing any of it.
  function runtime(list) {
    if (!list.length) return "";
    const count = `${list.length} ${list.length === 1 ? "song" : "songs"}`;
    if (list.some((t) => !t.ms)) return count;
    const minutes = Math.round(list.reduce((sum, t) => sum + t.ms, 0) / 60000);
    const time = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
    return `${count} · ${time}`;
  }

  // A single song's length, as "3:05".
  const clock = (ms) => {
    const seconds = Math.round(ms / 1000);
    return ms ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "";
  };

  const api = { extras: extraAlbums, clock, runtime, isSoundscape, search, moreBy, discography, newReleases, details, tracks, words, sources, key };
  if (typeof module !== "undefined") module.exports = api;
  else root.Search = api;
})(this);
