// The Claude plan's usage limit: whether a failed session hit it, and when the factory may start runs again. Pure: no I/O.

import { waitStarted } from './log-lines.mjs';

// What the CLI writes for a limit that still lets a session go on. Any other status counts as hit:
// no real sample of a hit limit was at hand ('rejected', going by Claude Code's types).
const NOT_HIT = ['allowed', 'allowed_warning'];
// A hit limit with no reset time anywhere: try again after this long.
export const NO_RESET_WAIT_MS = 60 * 60_000;
// Where lib/agent.mjs ends claude's stream in the session log; stderr follows it.
const STDERR = '\n--- stderr ---\n';

/**
 * The usage limit a session hit, from the last `rate_limit_event` line in its log. Only whole lines of claude's
 * stream count: the CLI writes those, while the agent's text (the result, tool output) sits inside other lines.
 * @param {string | null} log the session log: claude's stream, then its stderr
 * @returns {{ type: string | null, resetsAt: number | null } | null} resetsAt in ms; null when the last event lets
 *   sessions go on, or there is none
 */
export function usageLimitOf(log) {
  const text = String(log ?? ''), end = text.indexOf(STDERR);
  let last = null;
  for (const l of (end === -1 ? text : text.slice(0, end)).split('\n')) {
    if (!l.includes('"rate_limit_event"')) continue;
    let e;
    try { e = JSON.parse(l); } catch { continue; }
    if (e?.type === 'rate_limit_event' && e.rate_limit_info && typeof e.rate_limit_info === 'object') last = e.rate_limit_info;
  }
  if (!last || NOT_HIT.includes(last.status)) return null;
  const at = Number(last.resetsAt);
  return { type: typeof last.rateLimitType === 'string' ? last.rateLimitType : null, resetsAt: typeof last.resetsAt === 'number' && Number.isFinite(at) ? at * 1000 : null };
}

/**
 * When to start runs again after a hit limit: its own reset time, else the plan lookup's reset for its kind
 * (the 5-hour or the weekly one; the sooner of both for another kind), else NO_RESET_WAIT_MS from now.
 * A time not after `now` does not count.
 * @param {{ type: string | null, resetsAt: number | null }} limit
 * @param {{ fiveHourResetsAt?: number, weekResetsAt?: number } | null} plan the plan lookup (lib/plan.mjs); null when it failed
 * @param {number} now ms
 * @returns {number} ms
 */
export function resetTime(limit, plan, now) {
  const later = (t) => typeof t === 'number' && t > now;
  if (later(limit.resetsAt)) return limit.resetsAt;
  const five = plan?.fiveHourResetsAt, week = plan?.weekResetsAt;
  const fromPlan = limit.type === 'five_hour' ? [five] : limit.type?.startsWith('seven_day') ? [week] : [five, week];
  const times = fromPlan.filter(later);
  return times.length ? Math.min(...times) : now + NO_RESET_WAIT_MS;
}

const pad = (x) => String(x).padStart(2, '0');
/**
 * A time as the terminal and comments show it, in local time: 2026-12-03 09:05.
 * @param {number} ms
 * @returns {string}
 */
export const when = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * The terminal's line when a wait starts.
 * @param {number} until ms
 * @returns {string}
 */
export const waitLine = (until) => waitStarted(when(until));
