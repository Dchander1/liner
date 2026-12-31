const test = require("node:test");
const assert = require("node:assert");

const store = new Map();
global.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const cloud = new Map();
global.fetch = async (url, options) => {
  if (options?.method === "PATCH") cloud.set(url, options.body);
  return { ok: cloud.has(url), status: cloud.has(url) ? 200 : 404, json: async () => JSON.parse(cloud.get(url)) };
};
const Sync = require("./sync.js");

test("a saved list comes back with its code, however it is typed", async () => {
  const list = { loved: [{ id: 1, title: "LUX" }] };
  Sync.start(() => list);
  await Sync.turnOn();
  const { code, dirty } = Sync.info();
  assert.match(code, /^[a-z0-9]{32}$/);
  assert.strictEqual(dirty, false);
  assert.deepStrictEqual(await Sync.fetchList(Sync.clean(` ${Sync.pretty(code).toUpperCase()} `)), list);
});

test("an unknown or short code finds nothing", async () => {
  assert.strictEqual(await Sync.fetchList("a".repeat(32)), null);
  assert.strictEqual(await Sync.fetchList("abc"), null);
});
