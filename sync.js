// Keeps a copy of your list in Firebase under a long secret code, so it can be
// brought back without an account. The database rules allow reading or writing
// one list only if you know its code, and nobody can browse the lists.
(function (root) {
  const DOCS = "https://firestore.googleapis.com/v1/projects/liner-f0b19/databases/(default)/documents/liners/";
  const KEY = "liner.sync"; // { code, dirty, savedAt }
  const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789x"; // 32, without look-alikes

  const read = () => JSON.parse(localStorage.getItem(KEY) || "null");
  const write = (info) => localStorage.setItem(KEY, JSON.stringify(info));

  const newCode = () => [...crypto.getRandomValues(new Uint8Array(32))].map((n) => ALPHABET[n % 32]).join("");
  // Accept the code however it was pasted: spaces, dashes or capitals.
  const clean = (text) => String(text).toLowerCase().replace(/[^a-z0-9]/g, "");
  const pretty = (code) => code.match(/.{1,4}/g).join("-");

  let source = () => null; // gives the current list
  let changedUi = () => {};
  let timer;
  let version = 0;

  async function push() {
    clearTimeout(timer);
    const info = read();
    if (!info) return;
    const sending = version;
    const body = JSON.stringify({ fields: { data: { stringValue: JSON.stringify(source()) } } });
    try {
      // keepalive lets a save finish while the app is closing; browsers cap it at 64 KB.
      const res = await fetch(DOCS + info.code, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60000,
      });
      if (!res.ok) throw new Error(res.status);
      if (sending === version) write({ code: info.code, dirty: false, savedAt: Date.now() });
    } catch {
      timer = setTimeout(push, 30000); // still marked dirty, so it is also retried next time
    }
    changedUi();
  }

  // Call after every change to the list.
  function changed() {
    const info = read();
    if (!info) return;
    version++;
    write({ ...info, dirty: true });
    clearTimeout(timer);
    timer = setTimeout(push, 1500);
  }

  async function turnOn() {
    write({ code: newCode(), dirty: true });
    await push();
  }

  // The list saved under a code, or null if there is none.
  async function fetchList(code) {
    if (code.length < 32) return null;
    const res = await fetch(DOCS + code);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(res.status);
    return JSON.parse((await res.json()).fields.data.stringValue);
  }

  // Use a code from another phone or an earlier install, once its list is loaded.
  const adopt = (code) => write({ code, dirty: false, savedAt: Date.now() });

  function start(getList, onChange) {
    source = getList;
    changedUi = onChange || changedUi;
    if (read()?.dirty) push();
    root.document?.addEventListener("visibilitychange", () => read()?.dirty && push());
    root.addEventListener?.("online", () => read()?.dirty && push());
  }

  const api = { start, changed, turnOn, fetchList, adopt, clean, pretty, info: read };
  if (typeof module !== "undefined") module.exports = api;
  else root.Sync = api;
})(this);
