// The cockpit's short forms for times, token counts and costs, as in the prototype.

/** NaN, Infinity and negative numbers read as 0. */
const safe = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * A running time, like `0:42` or `1:02:05`.
 *
 * @param {number} seconds
 * @returns {string}
 */
export function clock(seconds: number): string {
  const s = Math.floor(safe(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = s % 60;
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
}

/**
 * How long something took, like `6m02s` or `1h 12m`. Seconds are left out from 10 minutes on.
 *
 * @param {number} seconds
 * @returns {string}
 */
export function duration(seconds: number): string {
  const s = Math.round(safe(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const x = s % 60;
  if (m < 10) return x ? `${m}m${pad(x)}s` : `${m}m`;
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/**
 * How long something took, with a space between its parts, like `2m 10s`.
 *
 * @param {number} seconds
 * @returns {string}
 */
export const spacedDuration = (seconds: number): string => duration(seconds).replace(/m(?=\d)/, 'm ');

/**
 * A token count, like `812`, `1.5k`, `195k` or `1.3M`.
 *
 * @param {number} n
 * @returns {string}
 */
export function tokens(n: number): string {
  const v = safe(n);
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e5) return `${Math.round(v / 1e3)}k`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(v);
}

/**
 * The share of the input tokens read from the cache, in whole percent; 0 with no input.
 *
 * @param {{ tokensIn: number, cachedIn: number }} usage
 * @returns {number}
 */
export function cachedPercent({ tokensIn, cachedIn }: { tokensIn: number; cachedIn: number }): number {
  return tokensIn > 0 ? Math.round((cachedIn / tokensIn) * 100) : 0;
}

/**
 * An estimated cost, like `≈ $3.52`.
 *
 * @param {number} usd
 * @returns {string}
 */
export function money(usd: number): string {
  return `≈ $${safe(usd).toFixed(2)}`;
}

/**
 * How long ago a time was: `now` (under a minute), `5m`, `3h` or `2d`.
 *
 * @param {number} ms The time, in epoch milliseconds. An unknown or future time reads as `now`.
 * @param {number} now In epoch milliseconds.
 * @returns {string}
 */
export function ago(ms: number, now: number): string {
  const s = safe((now - ms) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/**
 * The local time of day, like `09:05:07`.
 *
 * @param {number} ms In epoch milliseconds.
 * @returns {string}
 */
export function timeOfDay(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * The local date and time, like `2026-11-03 09:05`.
 *
 * @param {number} ms In epoch milliseconds.
 * @returns {string}
 */
export function dateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The hover text of a step's kind chip: who runs the step. */
export function kindTitle(kind: string): string {
  return kind === 'factory' ? 'A step the factory runs itself, no agent' : 'A step an agent session runs';
}

/** The hover text of an activity row's session chip: who logged the row. */
export function sessionTitle(session: string): string {
  return session === 'factory' ? 'Logged by the factory itself' : `Logged by the ${session} agent session`;
}
