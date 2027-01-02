const test = require("node:test");
const assert = require("node:assert");

const store = new Map();
global.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
const cloud = new Map();
let clock = 0;
global.fetch = async (url, options) => {
  const [path, query = ""] = url.split("?currentDocument.");
  const doc = cloud.get(path);
  if (options?.method === "PATCH") {
    const [rule, value] = query.split("=");
    const allowed = rule === "exists" ? !doc : doc?.updateTime === decodeURIComponent(value);
    if (!allowed) return { ok: false, status: 400 };
    const saved = { ...JSON.parse(options.body), updateTime: `t${++clock}` };
    cloud.set(path, saved);
    return { ok: true, status: 200, json: async () => saved };
  }
  return { ok: !!doc, status: doc ? 200 : 404, json: async () => doc };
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

const album = (id, extra) => ({ id, title: `Album ${id}`, ...extra });
const list = (parts) => ({ loved: [], fine: [], nope: [], queue: [], diary: [], ...parts });
const ids = (albums) => albums.map((a) => a.id);

test("changes made on two devices are both kept", () => {
  const base = list({ loved: [album(1), album(2)], queue: [album(3)] });
  const phone = list({ loved: [album(1), album(4), album(2)], queue: [album(3)] }); // ranked 4
  const computer = list({ loved: [album(1), album(2), album(3)], queue: [album(5)] }); // ranked 3, saved 5
  const merged = Sync.merge(base, phone, computer);
  assert.deepStrictEqual(ids(merged.loved), [1, 4, 2, 3]);
  assert.deepStrictEqual(ids(merged.queue), [5]);
});

test("removing, moving tiers, reordering and notes carry over", () => {
  const base = list({ loved: [album(1), album(2), album(3)], fine: [album(4)] });
  const other = list({ loved: [album(2, { note: "hi" }), album(1)], nope: [album(4)] });
  for (const merged of [Sync.merge(base, base, other), Sync.merge(base, other, base)]) {
    assert.deepStrictEqual(ids(merged.loved), [2, 1]);
    assert.strictEqual(merged.loved[0].note, "hi");
    assert.deepStrictEqual([ids(merged.fine), ids(merged.nope)], [[], [4]]);
  }
});

test("with no shared history nothing is dropped", () => {
  const merged = Sync.merge(null, list({ loved: [album(1)] }), list({ loved: [album(2)] }));
  assert.deepStrictEqual(ids(merged.loved).sort(), [1, 2]);
});

test("a device picks up what another saved, and waits while an album is open", async () => {
  let mine = list({ loved: [album(1)] });
  let open = false;
  Sync.start(() => mine, { busy: () => open, apply: (next) => (mine = next) });
  await Sync.turnOn();
  const url = [...cloud.keys()].find((k) => k.endsWith(Sync.info().code));
  const elsewhere = list({ loved: [album(1), album(2)] });
  cloud.set(url, { fields: { data: { stringValue: JSON.stringify(elsewhere) } }, updateTime: "other" });

  open = true;
  await Sync.now();
  assert.deepStrictEqual(ids(mine.loved), [1]);
  assert.strictEqual(cloud.get(url).updateTime, "other"); // not overwritten either

  open = false;
  await Sync.now();
  assert.deepStrictEqual(ids(mine.loved), [1, 2]);
});

test("listened albums carry over, and ranking one wins over marking it", () => {
  const base = list({ queue: [album(1)] });
  const phone = list({ loved: [album(1)], heard: [album(2)] });
  const computer = list({ heard: [album(1), album(3)] });
  const merged = Sync.merge(base, phone, computer);
  assert.deepStrictEqual([ids(merged.loved), ids(merged.heard).sort(), ids(merged.queue)], [[1], [2, 3], []]);
});
