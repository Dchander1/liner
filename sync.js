// Keeps your list in Firebase under a long secret code, so the devices that
// share the code show the same list, without an account. The database rules
// allow reading or writing one list only if you know its code, and nobody can
// browse the lists.
(function (root) {
  const DOCS = "https://firestore.googleapis.com/v1/projects/liner-f0b19/databases/(default)/documents/liners/";
  const KEY = "liner.sync"; // { code, dirty, savedAt, seen: time of the online copy last read }
  const BASE = "liner.sync.base"; // the list as this device and the online copy last agreed on it
  const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789x"; // 32, without look-alikes

  const read = () => JSON.parse(localStorage.getItem(KEY) || "null");
  const write = (info) => localStorage.setItem(KEY, JSON.stringify(info));

  const newCode = () => [...crypto.getRandomValues(new Uint8Array(32))].map((n) => ALPHABET[n % 32]).join("");
  // Accept the code however it was pasted: spaces, dashes or capitals.
  const clean = (text) => String(text).toLowerCase().replace(/[^a-z0-9]/g, "");
  const pretty = (code) => code.match(/.{1,4}/g).join("-");

  // The same text for the same content, whatever order the keys are in.
  const text = (value) => JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);

  // Combines the lists that hold one kind of placement (the three ranking tiers,
  // or Want to Listen), keeping what each side changed since `base`.
  function mergeLists(names, base, mine, theirs) {
    const index = (state) => new Map(names.flatMap((name) => (state[name] || []).map((a) => [a.id, { name, a }])));
    const [was, here, there] = [base, mine, theirs].map(index);
    const layout = (state) => text(names.map((name) => (state[name] || []).map((a) => a.id)));
    // Follow the order of whichever side rearranged things, this one if both did.
    const [lead, other, leadAt, otherAt] = layout(mine) === layout(base) ? [theirs, mine, there, here] : [mine, theirs, here, there];
    const out = Object.fromEntries(names.map((name) => [name, (lead[name] || []).slice()]));
    for (const name of names) {
      const list = other[name] || [];
      // Then add what only the other side added, moved to another tier, or removed.
      for (const id of new Set([...list.map((a) => a.id), ...was.keys()])) {
        const [before, theirPlace, ourPlace] = [was.get(id)?.name, otherAt.get(id)?.name, leadAt.get(id)?.name];
        if (theirPlace === before || ourPlace !== before || (theirPlace || before) !== name) continue;
        for (const n of names) out[n] = out[n].filter((a) => a.id !== id);
        if (!theirPlace) continue;
        const above = list.slice(0, list.findIndex((a) => a.id === id)).reverse()
          .find((a) => out[name].some((b) => b.id === a.id));
        const at = above ? out[name].findIndex((b) => b.id === above.id) + 1 : 0;
        out[name].splice(at, 0, otherAt.get(id).a);
      }
    }
    // For notes and dates, take this side's copy only if it was edited here.
    for (const name of names) {
      out[name] = out[name].map(({ id }) => {
        const [b, m, t] = [was, here, there].map((side) => side.get(id)?.a);
        return m && (!t || text(m) !== text(b)) ? m : t;
      });
    }
    return out;
  }

  // Three-way merge of two copies of the list. Without a `base`, nothing is dropped.
  function merge(base, mine, theirs) {
    base = base || {};
    const out = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      out[key] = text(mine[key]) !== text(base[key]) ? mine[key] : theirs[key];
    }
    // The old diary is no longer edited, so keeping every entry is enough.
    out.diary = [...new Map([...(theirs.diary || []), ...(mine.diary || [])].map((d) => [text(d), d])).values()];
    for (const names of [["loved", "fine", "nope"], ["queue"], ["heard"]]) Object.assign(out, mergeLists(names, base, mine, theirs));
    // Ranking beats marking as listened, which beats saving for later.
    const taken = new Set();
    for (const name of ["loved", "fine", "nope", "heard", "queue"]) {
      out[name] = out[name].filter((a) => !taken.has(a.id));
      out[name].forEach((a) => taken.add(a.id));
    }
    return out;
  }

  let source = () => null; // gives the current list
  let app = {}; // apply(list), busy(), changed()
  let timer;
  let version = 0;
  let running = Promise.resolve();

  const readBase = () => JSON.parse(localStorage.getItem(BASE) || "null");

  // The online copy and when it was written, or null if there is none.
  async function get(code) {
    const res = await fetch(DOCS + code, { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(res.status);
    const doc = await res.json();
    return { list: JSON.parse(doc.fields.data.stringValue), time: doc.updateTime };
  }

  // Bring in what other devices saved, then save what is new here.
  async function exchange() {
    clearTimeout(timer);
    if (!read()) return;
    try {
      // A save is refused if another device wrote in between, so read again.
      for (let tries = 0; tries < 3; tries++) {
        const { code } = read();
        const online = await get(code);
        const info = read();
        if (info?.code !== code) return;
        const sending = version;
        let list = source();
        if (online && online.time !== info.seen) {
          const merged = merge(readBase(), list, online.list);
          if (text(merged) !== text(list)) {
            if (app.busy?.()) return; // not while an album is open; tried again when it closes
            app.apply?.(merged);
            list = merged;
          }
        }
        const agreed = JSON.stringify(list);
        let seen = online?.time;
        if (!online || text(list) !== text(online.list)) {
          const only = online ? `updateTime=${encodeURIComponent(online.time)}` : "exists=false";
          const body = JSON.stringify({ fields: { data: { stringValue: agreed } } });
          // keepalive lets a save finish while the app is closing; browsers cap it at 64 KB.
          const res = await fetch(`${DOCS}${code}?currentDocument.${only}`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60000,
          });
          if ([400, 409, 412].includes(res.status) && tries < 2) continue;
          if (!res.ok) throw new Error(res.status);
          seen = (await res.json()).updateTime;
        }
        if (read()?.code !== code) return;
        localStorage.setItem(BASE, agreed);
        write({ code, seen, dirty: sending !== version, savedAt: Date.now() });
        break;
      }
    } catch {
      timer = setTimeout(now, 30000); // still marked dirty, so it is also retried next time
    }
    app.changed?.();
  }

  // One exchange at a time.
  const now = () => (running = running.then(exchange).catch(() => {}));

  // Call after every change to the list.
  function changed() {
    const info = read();
    if (!info) return;
    version++;
    write({ ...info, dirty: true });
    clearTimeout(timer);
    timer = setTimeout(now, 1500);
  }

  async function turnOn() {
    localStorage.removeItem(BASE);
    write({ code: newCode(), dirty: true });
    await now();
  }

  // The list saved under a code, or null if there is none.
  async function fetchList(code) {
    if (code.length < 32) return null;
    return (await get(code))?.list ?? null;
  }

  // Share the list with the device that made this code, once its list is loaded here.
  function adopt(code, list) {
    localStorage.setItem(BASE, JSON.stringify(list));
    write({ code, dirty: false, savedAt: Date.now() });
  }

  // Check for changes on opening the app and on coming back to it.
  function start(getList, hooks = {}) {
    source = getList;
    app = hooks;
    const again = () => read() && now();
    root.document?.addEventListener("visibilitychange", again);
    root.addEventListener?.("focus", again);
    root.addEventListener?.("online", again);
    return again();
  }

  const api = { start, now, changed, turnOn, fetchList, adopt, merge, clean, pretty, info: read };
  if (typeof module !== "undefined") module.exports = api;
  else root.Sync = api;
})(this);
