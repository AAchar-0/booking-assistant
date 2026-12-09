// A small picture puzzle that people can read and simple scripts find hard: five letters, tilted and crossed with lines.
// Nothing is stored for the puzzle itself. The challenge id is signed by the server and carries a fingerprint of the answer,
// so the server can check an answer later without a database. Each id works once and only for a few minutes.
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ACDEFGHJKLMNPQRTUVWXY34679';          // no letters that look alike (0/O, 1/I/L, 5/S, 2/Z, 8/B)
const TTL_MS = 3 * 60_000;

const mac = (secret, text) => createHmac('sha256', secret).update(text).digest('base64url');

export function createCaptcha({ secret, now = () => Date.now() }) {
  const used = new Map();                              // challenge id -> expiry, so one id cannot be answered twice

  function svgFor(text) {
    const lines = Array.from({ length: 5 }, () =>
      `<path d="M${randomInt(0, 10)} ${randomInt(5, 55)} Q${randomInt(40, 90)} ${randomInt(0, 60)} ${randomInt(130, 160)} ${randomInt(5, 55)}" stroke="#6b7c8c" stroke-width="1.6" fill="none" opacity=".75"/>`).join('');
    const dots = Array.from({ length: 24 }, () => `<circle cx="${randomInt(4, 156)}" cy="${randomInt(4, 56)}" r="1.4" fill="#6b7c8c" opacity=".6"/>`).join('');
    const letters = [...text].map((ch, i) =>
      `<text x="${14 + i * 28}" y="${randomInt(38, 46)}" font-size="${randomInt(28, 34)}" font-family="Verdana, sans-serif" font-weight="700" fill="#12202f" transform="rotate(${randomInt(-22, 23)} ${22 + i * 28} 30)">${ch}</text>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 60" width="160" height="60" role="img" aria-label="Picture with five letters"><rect width="160" height="60" fill="#eef2f6"/>${lines}${letters}${dots}</svg>`;
  }

  return {
    /** A new puzzle: { id, svg }. */
    create() {
      const text = Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      const nonce = randomBytes(9).toString('base64url');
      const exp = now() + TTL_MS;
      const body = `${nonce}.${exp}.${mac(secret, `answer|${nonce}|${text}`)}`;
      return { id: `${body}.${mac(secret, `id|${body}`)}`, svg: svgFor(text), expiresInSeconds: TTL_MS / 1000 };
    },
    /** True only for a genuine, unexpired, unused id with the right letters (capital or small letters both fine). */
    check(id, answer) {
      try {
        const parts = String(id).split('.');
        if (parts.length !== 4) return false;
        const [nonce, exp, fingerprint, signature] = parts;
        const body = `${nonce}.${exp}.${fingerprint}`;
        const a = Buffer.from(signature), b = Buffer.from(mac(secret, `id|${body}`));
        if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
        const t = now();
        if (Number(exp) <= t || used.has(id)) return false;
        for (const [k, e] of used) if (e <= t) used.delete(k);
        used.set(id, Number(exp));                      // burnt, whatever the answer was: a wrong guess needs a new picture
        const guess = String(answer ?? '').trim().toUpperCase();
        if (!/^[A-Z0-9]{5}$/.test(guess)) return false;
        const want = Buffer.from(mac(secret, `answer|${nonce}|${guess}`)), have = Buffer.from(fingerprint);
        return want.length === have.length && timingSafeEqual(want, have);
      } catch {
        return false;
      }
    },
  };
}
