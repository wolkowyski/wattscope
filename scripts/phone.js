"use strict";
// The door of the phones in front of the demo, for the tests: what the page asks for as a phone comes closed, and what
// it gets goes closed too, as in src/page/http.rs. So the tests of a phone also try web/shared/door.js.
(() => {
  const [, key] = localStorage.getItem("wattscope.key").split("."),
    EPOCH = "0123456789abcdef0123456789abcdef",
    inner = globalThis.fetch,
    Inner = globalThis.EventSource;
  const refused = () => new Response("key needed", { status: 401 });
  /** What was asked, `{ method, path, body, close }`, or null if it was not closed with the key of this phone. */
  function open(whole) {
    const [id, text] = whole.split("."),
      bytes = Sealed.open(Sealed.keyFor(key, "up", EPOCH), Sealed.toBytes(text), Sealed.utf8(id));
    if (!bytes) return null;
    const [, method, path, ...body] = new TextDecoder().decode(bytes).split("\n");
    const close = (answer, beside = text) =>
      Sealed.toText(Sealed.close(Sealed.keyFor(key, "down", EPOCH), answer, Sealed.utf8(beside)));
    return { method, path, body: body.join("\n"), text, close };
  }
  globalThis.fetch = async (path, options) => {
    if (path === "/hello") return new Response(EPOCH);
    const asked = path === "/x" && open(options.body);
    if (!asked) return refused();
    const res = await inner(asked.path, asked),
      head = Sealed.utf8(`${res.status}\ntext/plain\n`),
      body = new Uint8Array(await res.arrayBuffer()),
      all = new Uint8Array(head.length + body.length);
    all.set(head);
    all.set(body, head.length);
    return new Response(asked.close(all));
  };
  globalThis.EventSource = class {
    readyState = 0;
    constructor(path) {
      const asked = open(path.slice("/x?".length));
      this.inner = globalThis.demoEvents = new Inner(); // a test can change what it says
      let place = 0;
      const send = (text) => this.onmessage?.({ data: asked.close(Sealed.utf8(text), `${asked.text}.${place++}`) });
      this.inner.onopen = () => {
        this.readyState = 1;
        this.onopen?.();
      };
      this.inner.onmessage = ({ data }) => send(`data: ${data}\n\n`);
      this.inner.dispatchEvent = ({ type, data }) => send(`event: ${type}\ndata: ${data}\n\n`);
    }
    close() {
      this.readyState = 2;
      this.inner.close();
    }
  };
})();
