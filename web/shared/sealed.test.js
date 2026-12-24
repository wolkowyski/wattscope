// What goes between a phone and the PC, against the examples of the standards that it follows.
// Run it with `node --test web/shared/sealed.test.js`: it needs nothing installed.
const { test } = require("node:test");
const assert = require("node:assert");
const { createHash, createHmac, createCipheriv, randomBytes } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const Sealed = new Function(`${readFileSync(join(__dirname, "sealed.js"), "utf8")}; return Sealed;`)();
const hex = (bytes) => Buffer.from(bytes).toString("hex"),
  bytes = (text) => new Uint8Array(Buffer.from(text.replace(/\s/g, ""), "hex"));

test("the seal is the one of the example of RFC 8439", () => {
  const text = Sealed.utf8(
    "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.",
  );
  const key = bytes("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f"),
    nonce = bytes("070000004041424344454647"),
    beside = bytes("50515253c0c1c2c3c4c5c6c7"),
    sealed = Sealed.close(key, text, beside, nonce);
  assert.equal(hex(sealed.slice(12, 28)), "d31a8d34648e60db7b86afbc53ef7ec2");
  assert.equal(hex(sealed.slice(-16)), "1ae10b594f09e26a7e902ecbd0600691");
  assert.deepEqual(Sealed.open(key, sealed, beside), text);
});

test("it does what the ones of Node do, whatever the length", () => {
  for (const size of [0, 1, 15, 16, 55, 56, 63, 64, 65, 119, 120, 1000, 70_001]) {
    const text = new Uint8Array(randomBytes(size)),
      [key, nonce, beside] = [32, 12, size % 40].map((n) => new Uint8Array(randomBytes(n)));
    assert.equal(hex(Sealed.sha256(text)), createHash("sha256").update(text).digest("hex"), `SHA-256 of ${size}`);
    assert.equal(hex(Sealed.hmac(key, text)), createHmac("sha256", key).update(text).digest("hex"));
    const cipher = createCipheriv("chacha20-poly1305", key, nonce, { authTagLength: 16 });
    cipher.setAAD(beside, { plaintextLength: size });
    const own = Buffer.concat([nonce, cipher.update(text), cipher.final(), cipher.getAuthTag()]);
    assert.equal(hex(Sealed.close(key, text, beside, nonce)), hex(own), `sealing ${size}`);
  }
});

test("another key, or a single bit of difference, does not open it", () => {
  const key = Sealed.keyFor("abcdefgh23456789", "up", "x"),
    beside = Sealed.utf8("1"),
    sealed = Sealed.close(key, Sealed.utf8("watts"), beside);
  assert.equal(new TextDecoder().decode(Sealed.open(key, sealed, beside)), "watts");
  assert.equal(Sealed.open(Sealed.keyFor("abcdefgh23456789", "down", "x"), sealed, beside), null);
  assert.equal(Sealed.open(key, sealed, Sealed.utf8("2")), null);
  for (let i = 0; i < sealed.length; i++) {
    const other = sealed.slice();
    other[i] ^= 1;
    assert.equal(Sealed.open(key, other, beside), null, `the byte ${i}`);
  }
  assert.equal(Sealed.open(key, sealed.slice(0, 20), beside), null);
  assert.notDeepEqual(Sealed.close(key, Sealed.utf8("watts"), beside), sealed, "each time it is another one");
});

test("as text it goes in an address and comes back the same", () => {
  const all = Uint8Array.from({ length: 20_000 }, (_, i) => (i * 7) & 255);
  assert.match(Sealed.toText(all), /^[\w-]+$/);
  assert.deepEqual(Sealed.toBytes(Sealed.toText(all)), all);
});

test("the key for each use is the same here and in the program", () => {
  // The same figure is in src/page/sealed.rs.
  assert.equal(
    hex(Sealed.keyFor("abcdefgh23456789", "up", "00ff")),
    "d2f825ebad729b0f2c6f070ab9460fcb5c25d95efa29f694024c04ff41297eb2",
  );
});
