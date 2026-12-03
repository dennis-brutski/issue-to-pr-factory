// Decides which request may use the cockpit page (ADR 0011). Pure: no I/O.
import { randomBytes, timingSafeEqual } from 'node:crypto';

/** The name of the cookie that holds the token. */
export const COOKIE = 'cockpit';

const WRITES = ['POST', 'PATCH', 'DELETE'];

/**
 * A fresh secret for the cockpit link and cookie.
 * @returns {string} 64 hex characters
 */
export function newToken() {
  return randomBytes(32).toString('hex');
}

/**
 * Whether a request may use the cockpit page, and what to answer when it may not.
 * The token is checked first; writes (POST, PATCH, DELETE) then also need the page's own origin.
 * @param {{ method: string, url: string, cookie?: string, origin?: string }} req the raw request line and headers
 * @param {{ token: string, self: string }} keys `self` is `http://127.0.0.1:<port>`
 * @returns {{ status: 200 } | { status: 302, location: string, setCookie: string } | { status: 401 | 403, error: string }}
 *   302 when the link's `?t=` holds the token: set the cookie and go to the same address without `t`
 */
export function gate(req, { token, self }) {
  const url = URL.parse(req.url, self);
  if (url === null) return { status: 401, error: 'bad address: open the link the terminal printed' };
  const t = url.searchParams.get('t');
  if (t !== null) {
    if (!same(t, token)) return { status: 401, error: 'wrong link: open the link the terminal printed' };
    url.searchParams.delete('t');
    return {
      status: 302,
      location: url.pathname + url.search,
      setCookie: `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`,
    };
  }
  if (!same(cookieValue(req.cookie), token)) {
    return { status: 401, error: 'not logged in: open the link the terminal printed' };
  }
  if (WRITES.includes(req.method.toUpperCase()) && req.origin !== self) {
    return { status: 403, error: 'changes are only taken from the cockpit page itself' };
  }
  return { status: 200 };
}

/** The value of the cockpit cookie in a raw `Cookie` header, or null. */
function cookieValue(header = '') {
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at >= 0 && part.slice(0, at).trim() === COOKIE) return part.slice(at + 1).trim();
  }
  return null;
}

/** Compares in constant time; a different length is no match. */
function same(given, token) {
  if (given === null) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
