const test = require("node:test");
const assert = require("node:assert");
const Search = require("./search.js");

const album = (id, title, artist = "ROSALÍA", released = "2025-11-07") => ({
  wrapperType: "collection", collectionId: id, artistId: 1, collectionName: title, artistName: artist,
  releaseDate: released, artworkUrl100: "x/100x100.jpg",
});

// A stand-in for Apple: album search leaves LUX out, the artist's list has it.
global.fetch = async (url) => {
  const u = new URL(url);
  let results = [];
  if (u.pathname === "/lookup") results = [{ wrapperType: "artist" }, album(2, "LUX"), album(3, "MOTOMAMI")];
  else if (u.searchParams.get("entity") === "album") results = [album(3, "MOTOMAMI")];
  else if (u.searchParams.get("term") === "rosalia") results = [{ artistId: 1, artistName: "ROSALÍA" }];
  return { ok: true, json: async () => ({ results }) };
};

test("finds an album that Apple's album search leaves out", async () => {
  const r = await Search.search("LUX by rosalia");
  assert.strictEqual(r.albums[0].title, "LUX");
  assert.deepStrictEqual(r.artists.map((a) => a.name), ["ROSALÍA"]);
});
