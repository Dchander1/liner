// Album search on Apple's catalog.
// Apple's text search leaves some albums out (ROSALÍA's LUX is one), but the
// artist's own album list has them. So when the query names an artist, we read
// that list too and put its matches first.
(function (root) {
  const API = "https://itunes.apple.com/";

  // Lowercase and drop accents, so "rosalia" matches "ROSALÍA".
  const words = (text) =>
    text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  async function getJson(path, params) {
    const res = await fetch(API + path + "?" + new URLSearchParams(params));
    if (!res.ok) throw new Error(res.status);
    return (await res.json()).results;
  }

  async function albums(term) {
    const query = words(term).filter((w) => w !== "by");
    if (!query.length) return [];
    const found = await getJson("search", { term: query.join(" "), entity: "album", limit: 25 });

    const artistIds = new Set(
      found.filter((r) => words(r.artistName).every((w) => query.includes(w))).map((r) => r.artistId));
    const lists = await Promise.all([...artistIds].slice(0, 3).map((id) =>
      getJson("lookup", { id, entity: "album", limit: 200 }).catch(() => [])));

    const isSingle = (r) => / - Single$/.test(r.collectionName);
    const own = lists.flat()
      .filter((r) => r.wrapperType === "collection")
      .filter((r) => {
        const have = words(`${r.artistName} ${r.collectionName}`);
        return query.every((w) => have.includes(w));
      })
      .sort((a, b) => isSingle(a) - isSingle(b) || b.releaseDate.localeCompare(a.releaseDate));

    const unique = new Map([...own, ...found].map((r) => [r.collectionId, r]));
    return [...unique.values()].map((r) => ({
      id: r.collectionId,
      title: r.collectionName,
      artist: r.artistName,
      year: (r.releaseDate || "").slice(0, 4),
      art: r.artworkUrl100,
    }));
  }

  if (typeof module !== "undefined") module.exports = { albums, words };
  else root.Search = { albums };
})(this);
