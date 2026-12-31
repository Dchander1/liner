// Everything that talks to Apple's catalog. It is read live, so new releases
// appear as soon as Apple lists them.
//
// Apple's album text search leaves some albums out (ROSALÍA's LUX is one), but
// an artist's own album list has them. So search also finds the artist and reads
// that list.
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
  const isSingle = (r) => / - Single$/.test(r.collectionName);
  const albumsOnly = (list) => list.filter((r) => r.wrapperType === "collection");
  const inOrder = (a, b) => isSingle(a) - isSingle(b) || b.releaseDate.localeCompare(a.releaseDate);
  const unique = (list) => [...new Map(list.map((r) => [r.collectionId, r])).values()];

  const lookupAlbums = async (ids, extra = {}) =>
    albumsOnly(await getJson("lookup", { id: ids.join(","), entity: "album", limit: 200, ...extra }));

  // Which artist is the query talking about? Try the whole query, then its ends.
  async function findArtists(query) {
    const tries = [query, query.slice(-2), query.slice(-1), query.slice(0, 2), query.slice(0, 1)];
    for (const term of new Set(tries.map((t) => t.join(" ")))) {
      const hits = await getJson("search", { term, entity: "musicArtist", limit: 5 });
      const named = hits.filter((h) => words(h.artistName).every((w) => query.includes(w)));
      if (named.length) return named.slice(0, 3);
    }
    return [];
  }

  // Returns { albums, artists }. Artists can be opened to see everything they made.
  async function search(term) {
    const link = term.match(/music\.apple\.com\/\S*?\/(\d+)(?:[?#]|$)/);
    if (link) return { albums: (await lookupAlbums([link[1]])).map(toAlbum), artists: [] };

    const query = words(term).filter((w) => w !== "by");
    if (!query.length) return { albums: [], artists: [] };
    const found = await getJson("search", { term: query.join(" "), entity: "album", limit: 25 });
    const artists = await findArtists(query).catch(() => []);

    const ids = artists.map((a) => a.artistId);
    const theirs = ids.length ? await lookupAlbums(ids).catch(() => []) : [];
    const matching = theirs.filter((r) => {
      const have = words(`${r.artistName} ${r.collectionName}`);
      return query.every((w) => have.includes(w));
    });

    return {
      albums: unique([...matching.sort(inOrder), ...found]).map(toAlbum),
      artists: artists.map((a) => ({ id: a.artistId, name: a.artistName, genre: a.primaryGenreName })),
    };
  }

  const discography = async (artistId) => unique((await lookupAlbums([artistId])).sort(inOrder)).map(toAlbum);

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

  const tracks = async (albumId) =>
    (await getJson("lookup", { id: albumId, entity: "song", limit: 200 }))
      .filter((r) => r.wrapperType === "track")
      .sort((a, b) => a.discNumber - b.discNumber || a.trackNumber - b.trackNumber)
      .map((r) => r.trackName);

  const api = { search, moreBy, discography, newReleases, details, tracks, words };
  if (typeof module !== "undefined") module.exports = api;
  else root.Search = api;
})(this);
