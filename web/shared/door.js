"use strict";
/* ---------- the door of a phone ---------- */
// On a phone, all that the page asks for and all that it gets goes closed with the key of that phone, which never
// travels: sealed.js does it. The rest of the page does not know: it goes on with `fetch` and `EventSource`.
if (remote) {
  const [id, key] = (localStorage.getItem("wattscope.key") ?? "0.").split("."), // whoever has none is on their way to /pair
    plain = globalThis.fetch.bind(globalThis),
    PlainEvents = globalThis.EventSource;
  let epoch = null,
    count = 0;
  /** What changes each time that wattscope starts. `again`: it may have started since the last time. */
  function hello(again) {
    if (again || !epoch)
      epoch = plain("/hello").then((res) => (res.ok ? res.text() : Promise.reject(new TypeError("No door"))));
    epoch.catch(() => {
      epoch = null;
    });
    return epoch;
  }
  /** A question, as text. Its number is always higher than the one before, also in another tab. */
  function question(salt, method, path, body = "") {
    count = Math.max(count + 1, Date.now() * 1000);
    const text = Sealed.utf8(`${count}\n${method}\n${path}\n${body}`);
    return Sealed.toText(Sealed.close(Sealed.keyFor(key, "up", salt), text, Sealed.utf8(id)));
  }
  async function ask(path, { method = "GET", body = "", signal } = {}, again = false) {
    const salt = await hello(again),
      text = question(salt, method, path, body),
      res = await plain("/x", { method: "POST", body: `${id}.${text}`, signal });
    if (res.status === 401) {
      if (!again) return ask(path, { method, body, signal }, true);
      localStorage.removeItem("wattscope.key"); // the PC no longer lets it in
    }
    if (!res.ok) return res;
    const whole = Sealed.open(
      Sealed.keyFor(key, "down", salt),
      Sealed.toBytes((await res.text()).trim()),
      Sealed.utf8(text),
    );
    if (!whole) throw new TypeError("The answer is not from the PC");
    const first = whole.indexOf(10),
      second = whole.indexOf(10, first + 1),
      [status, kind] = new TextDecoder().decode(whole.subarray(0, second)).split("\n");
    return new Response(whole.subarray(second + 1), { status: Number(status), headers: { "Content-Type": kind } });
  }
  globalThis.fetch = (path, options) =>
    typeof path === "string" && path.startsWith("/") ? ask(path, options) : plain(path, options);

  globalThis.EventSource = class extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    readyState = 0;
    #own = null;
    constructor(path) {
      super();
      this.#listen(path).catch(() => this.#fail(0));
    }
    async #listen(path) {
      const salt = await hello(true),
        text = question(salt, "GET", path),
        secret = Sealed.keyFor(key, "down", salt);
      if (this.readyState === 2) return; // it was closed meanwhile
      let place = 0;
      this.#own = new PlainEvents(`/x?${id}.${text}`);
      this.#own.onopen = () => {
        this.readyState = 1;
        this.onopen?.();
      };
      this.#own.onmessage = ({ data }) => {
        // Each message is opened with its place, so none can be missing or come twice.
        const bytes = Sealed.open(secret, Sealed.toBytes(data), Sealed.utf8(`${text}.${place++}`));
        if (!bytes) return this.#fail(0);
        for (const block of new TextDecoder().decode(bytes).split("\n\n").filter(Boolean)) this.#tell(block);
      };
      this.#own.onerror = () => this.#fail(this.#own.readyState);
    }
    #tell(block) {
      const said = (name) =>
          block
            .split("\n")
            .filter((line) => line.startsWith(`${name}: `))
            .map((line) => line.slice(name.length + 2))
            .join("\n"),
        event = new MessageEvent(said("event") || "message", { data: said("data") });
      if (event.type === "message") this.onmessage?.(event);
      else this.dispatchEvent(event);
    }
    #fail(state) {
      if (this.readyState === 2) return;
      this.readyState = state;
      this.#own?.close();
      this.onerror?.();
    }
    close() {
      this.readyState = 2;
      this.#own?.close();
    }
  };
}
