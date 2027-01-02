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

test("puts the best-known album of a name first", async () => {
  const apple = global.fetch;
  const reply = (results) => ({ ok: true, json: async () => ({ results }) });
  const blonde = (id, artist, artistId) => ({ ...album(id, "Blonde", artist), artistId });
  global.fetch = async (url) => {
    const u = new URL(url);
    if (u.pathname === "/lookup") return reply([blonde(9, "Frank Ocean", 5)]);
    if (u.searchParams.get("term") === "Frank Ocean") return reply([{ artistId: 5, artistName: "Frank Ocean" }]);
    return reply(u.searchParams.get("entity") === "album" ? [blonde(8, "Someone", 6)] : []);
  };
  Search.sources.popular = async () => [{ record_type: "album", title: "Blonde", artist: { name: "Frank Ocean" } }];
  const r = await Search.search("blonde");
  global.fetch = apple;
  assert.strictEqual(r.albums[0].artist, "Frank Ocean");
});

test("counts two editions of an album as one", async () => {
  const apple = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ results: [album(21, "NITROUS"), album(22, "NITROUS"), album(23, "OCTANE")] }) });
  const list = await Search.discography(77);
  global.fetch = apple;
  assert.deepStrictEqual(list.map((a) => a.title), ["NITROUS", "OCTANE"]);
});

test("shows the explicit copy, even when search only returns the clean one", async () => {
  const apple = global.fetch;
  const copy = (id, collectionExplicitness) => ({ ...album(id, "Pablo", "Ye"), artistId: 91, collectionExplicitness });
  global.fetch = async (url) => {
    const u = new URL(url);
    let results = [];
    if (u.pathname === "/lookup") results = [copy(31, "explicit"), copy(32, "cleaned")];
    else if (u.searchParams.get("entity") === "album") results = [copy(32, "cleaned")];
    return { ok: true, json: async () => ({ results }) };
  };
  Search.sources.popular = async () => [];
  const r = await Search.search("pablo");
  global.fetch = apple;
  assert.deepStrictEqual(r.albums.map((a) => a.id), [31]);
});

test("borrows the track list from another copy when one has none", async () => {
  const apple = global.fetch;
  const copy = (id) => ({ ...album(id, "Morale", "Kendrick"), artistId: 7 });
  global.fetch = async (url) => {
    const q = new URL(url).searchParams;
    let results = [copy(Number(q.get("id")))];
    if (q.get("entity") === "album") results = [copy(41), copy(42)];
    if (q.get("entity") === "song") results = q.get("id") === "42" ? [{ wrapperType: "track", trackName: "N95" }] : [];
    return { ok: true, json: async () => ({ results }) };
  };
  const names = await Search.tracks(41);
  global.fetch = apple;
  assert.deepStrictEqual(names.map((t) => t.name), ["N95"]);
});

test("spots sleep and noise loops without catching real albums", () => {
  for (const title of ["Rain Sounds For Sleep", "Brown Noise: Loops for Relaxation", "Thunderstorms For Sleep"])
    assert.ok(Search.isSoundscape({ title }), title);
  for (const title of ["Sleep Well Beast", "Purple Rain", "White Pony", "Pink Friday"])
    assert.ok(!Search.isSoundscape({ title }), title);
});

test("adds up how long an album is", () => {
  assert.strictEqual(Search.clock(185000), "3:05");
  assert.strictEqual(Search.clock(0), "");
  const song = (ms) => ({ ms });
  assert.strictEqual(Search.runtime([song(180000), song(210000)]), "2 songs · 7 min");
  assert.strictEqual(Search.runtime([song(3600000), song(1080000)]), "2 songs · 1 hr 18 min");
  assert.strictEqual(Search.runtime([song(180000), song(0)]), "2 songs");
  assert.strictEqual(Search.runtime([]), "");
});

test("an artist's name brings up their best-known albums first", async () => {
  const apple = global.fetch;
  const ye = { artistId: 505, artistName: "Mono" };
  const own = (id, title, year, artistName = "Mono") => ({ ...album(id, title, artistName), artistId: 505, releaseDate: `${year}-01-01` });
  const list = [own(1, "Newest", 2026), own(2, "Classic", 2011), own(3, "Shared", 2027, "Mono & Friend")];
  global.fetch = async (url) => {
    const u = new URL(url);
    let results = [];
    if (u.searchParams.get("entity") === "musicArtist") results = [ye];
    else if (u.pathname === "/lookup") results = list;
    return { ok: true, json: async () => ({ results }) };
  };
  Search.sources.popular = async () => [{ record_type: "album", title: "Classic (Deluxe)", artist: { name: "Mono" } }];
  const r = await Search.search("mono");
  global.fetch = apple;
  assert.deepStrictEqual(r.albums.map((a) => a.id), [2, 1, 3]);
});

test("finds Endless, which Apple doesn't sell, with its songs", async () => {
  const apple = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ results: [] }) });
  Search.sources.popular = async () => [];
  const r = await Search.search("endless frank ocean");
  assert.strictEqual(r.albums[0].title, "Endless");
  assert.strictEqual((await Search.search("channel orange")).albums.length, 0);
  assert.strictEqual((await Search.tracks(-1)).length, 19);
  assert.deepStrictEqual((await Search.discography(442122051)).map((a) => a.id), [-1]);
  global.fetch = apple;
});
