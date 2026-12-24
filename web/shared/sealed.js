/**
 * What closes and opens what goes between a phone and the PC, so that nobody else in the same wifi can read it or
 * change it: ChaCha20-Poly1305 (RFC 8439), with keys that come out of HMAC-SHA256 (RFC 2104). The ones that a browser
 * has for this only work with HTTPS, and a PC in a house has no certificate. src/page/sealed.rs does the same with the
 * ones of Windows, and both are tested against the examples of the RFC.
 */
const Sealed = (() => {
  const utf8 = (text) => new TextEncoder().encode(text);
  const join = (...parts) => {
    const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }
    return all;
  };

  /* ---------- SHA-256 ---------- */
  const right = (v, n) => (v >>> n) | (v << (32 - n));
  /** The first bits of the roots of the first primes, which is where its constants come from. */
  const [ROOTS, START] = (() => {
    const primes = [];
    for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
    const bits = (v) => ((v - Math.floor(v)) * 2 ** 32) | 0;
    return [primes.map((p) => bits(Math.cbrt(p))), primes.slice(0, 8).map((p) => bits(Math.sqrt(p)))];
  })();
  function sha256(bytes) {
    const size = ((bytes.length + 72) >> 6) << 6,
      all = new Uint8Array(size),
      view = new DataView(all.buffer),
      state = Int32Array.from(START),
      w = new Int32Array(64);
    all.set(bytes);
    all[bytes.length] = 0x80;
    view.setUint32(size - 8, Math.floor(bytes.length / 2 ** 29));
    view.setUint32(size - 4, bytes.length << 3);
    for (let block = 0; block < size; block += 64) {
      for (let i = 0; i < 64; i++) {
        if (i < 16) w[i] = view.getInt32(block + i * 4);
        else {
          const [a, b] = [w[i - 15], w[i - 2]];
          w[i] =
            (right(a, 7) ^ right(a, 18) ^ (a >>> 3)) +
            (right(b, 17) ^ right(b, 19) ^ (b >>> 10)) +
            w[i - 16] +
            w[i - 7];
        }
      }
      let [a, b, c, d, e, f, g, h] = state;
      for (let i = 0; i < 64; i++) {
        const one = (h + (right(e, 6) ^ right(e, 11) ^ right(e, 25)) + ((e & f) ^ (~e & g)) + ROOTS[i] + w[i]) | 0,
          two = ((right(a, 2) ^ right(a, 13) ^ right(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        [h, g, f, e, d, c, b, a] = [g, f, e, (d + one) | 0, c, b, a, (one + two) | 0];
      }
      [a, b, c, d, e, f, g, h].forEach((v, i) => {
        state[i] += v;
      });
    }
    const out = new DataView(new ArrayBuffer(32));
    state.forEach((v, i) => out.setInt32(i * 4, v));
    return new Uint8Array(out.buffer);
  }
  function hmac(key, data) {
    const block = new Uint8Array(64);
    block.set(key.length > 64 ? sha256(key) : key);
    const [inner, outer] = [0x36, 0x5c].map((pad) => block.map((v) => v ^ pad));
    return sha256(join(outer, sha256(join(inner, data))));
  }

  /* ---------- ChaCha20-Poly1305 ---------- */
  const left = (v, n) => (v << n) | (v >>> (32 - n));
  /** Changes the bytes for others that only the same key brings back, from the block number `count` on. */
  function chacha(key, nonce, count, bytes) {
    const words = (from) => {
      const view = new DataView(from.buffer, from.byteOffset, from.length);
      return Array.from({ length: from.length / 4 }, (_, i) => view.getInt32(i * 4, true));
    };
    const start = Int32Array.from([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574, ...words(key), 0, ...words(nonce)]),
      out = new Uint8Array(bytes.length),
      x = new Int32Array(16),
      stream = new Uint8Array(64),
      view = new DataView(stream.buffer);
    const mix = (a, b, c, d) => {
      x[a] += x[b];
      x[d] = left(x[d] ^ x[a], 16);
      x[c] += x[d];
      x[b] = left(x[b] ^ x[c], 12);
      x[a] += x[b];
      x[d] = left(x[d] ^ x[a], 8);
      x[c] += x[d];
      x[b] = left(x[b] ^ x[c], 7);
    };
    for (let at = 0; at < bytes.length; at += 64) {
      start[12] = count++;
      x.set(start);
      for (let i = 0; i < 10; i++) {
        mix(0, 4, 8, 12);
        mix(1, 5, 9, 13);
        mix(2, 6, 10, 14);
        mix(3, 7, 11, 15);
        mix(0, 5, 10, 15);
        mix(1, 6, 11, 12);
        mix(2, 7, 8, 13);
        mix(3, 4, 9, 14);
      }
      for (let i = 0; i < 16; i++) view.setInt32(i * 4, x[i] + start[i], true);
      for (let i = 0; i < 64 && at + i < bytes.length; i++) out[at + i] = bytes[at + i] ^ stream[i];
    }
    return out;
  }
  const PRIME = 2n ** 130n - 5n,
    HALF = 64n;
  /** The seal of some bytes: with another key, or with one bit changed, it is another one. */
  function poly1305(key, bytes) {
    const number = (view, at) => view.getBigUint64(at, true) | (view.getBigUint64(at + 8, true) << HALF),
      own = new DataView(key.buffer, key.byteOffset, 32),
      r = number(own, 0) & 0x0ffffffc0ffffffc0ffffffc0fffffffn,
      padded = new Uint8Array(Math.ceil(bytes.length / 16) * 16),
      view = new DataView(padded.buffer);
    padded.set(bytes);
    let sum = 0n;
    for (let at = 0; at < bytes.length; at += 16) {
      const size = Math.min(bytes.length - at, 16);
      sum = ((sum + number(view, at) + (1n << BigInt(size * 8))) * r) % PRIME;
    }
    sum = (sum + number(own, 16)) & (2n ** 128n - 1n);
    const out = new DataView(new ArrayBuffer(16));
    out.setBigUint64(0, sum & (2n ** 64n - 1n), true);
    out.setBigUint64(8, sum >> HALF, true);
    return new Uint8Array(out.buffer);
  }
  /** What is sealed: `beside`, which is not hidden but cannot be changed either, and the hidden bytes. */
  function sealOf(key, nonce, hidden, beside) {
    const fill = (part) => new Uint8Array((16 - (part.length % 16)) % 16),
      sizes = new DataView(new ArrayBuffer(16));
    sizes.setBigUint64(0, BigInt(beside.length), true);
    sizes.setBigUint64(8, BigInt(hidden.length), true);
    return poly1305(
      chacha(key, nonce, 0, new Uint8Array(32)),
      join(beside, fill(beside), hidden, fill(hidden), new Uint8Array(sizes.buffer)),
    );
  }

  /** The key for one use, out of the one that both know. */
  const keyFor = (key, use, salt) => hmac(utf8(key), utf8(`wattscope 1 ${use} ${salt}`));
  /** The number that it was closed with, the hidden bytes and their seal, all together. */
  function close(key, bytes, beside, nonce = crypto.getRandomValues(new Uint8Array(12))) {
    const hidden = chacha(key, nonce, 1, bytes);
    return join(nonce, hidden, sealOf(key, nonce, hidden, beside));
  }
  /** Null if it was not closed with that key, or if something in it is not as it was. */
  function open(key, sealed, beside) {
    if (sealed.length < 28) return null;
    const [nonce, hidden, seal] = [sealed.subarray(0, 12), sealed.subarray(12, -16), sealed.subarray(-16)],
      own = sealOf(key, nonce, hidden, beside);
    return own.reduce((all, v, i) => all | (v ^ seal[i]), 0) ? null : chacha(key, nonce, 1, hidden);
  }

  /* ---------- as text ---------- */
  function toText(bytes) {
    let text = "";
    for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
    return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  }
  const toBytes = (text) =>
    Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));

  return { utf8, sha256, hmac, chacha, poly1305, keyFor, close, open, toText, toBytes };
})();
