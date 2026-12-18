// What stats.mjs and the cockpit's Stats count from GitHub: factory pull requests by outcome, and stops by label. Pure.
import { issueOfBranch } from './names.mjs';
import { same } from './text.mjs';
import { isBot } from './accounts.mjs';
import { thread, isCountedStop, stopLabel } from './thread.mjs';

/**
 * Whether a time is on or after `since`.
 * @param {string} at ISO
 * @param {string | null} since YYYY-MM-DD; null lets every time through
 * @returns {boolean}
 */
export const after = (at, since) => !since || Date.parse(at) >= Date.parse(since);

/**
 * Whether a pull request is this factory's: from a factory branch of the target repo itself (no fork), opened by its bot.
 * Another factory on the same repo uses the same branch names, so the author tells them apart.
 * @param {{ ref: string, repo: string | null, author?: string }} pr
 * @param {{ repo?: string, owner: string, bot?: string | null }} cfg
 * @returns {boolean} false without an author
 */
export const isFactoryPull = (pr, cfg) => issueOfBranch(pr.ref) !== null && same(pr.repo, cfg.repo) && isBot(pr.author ?? '', cfg);

/**
 * This factory's pull requests (isFactoryPull), by outcome.
 * @param {{ ref: string, repo: string | null, state: string, merged: boolean, at: string, author?: string }[]} prs
 * @param {{ repo?: string, owner: string, bot?: string | null }} cfg
 * @param {string | null} [since] YYYY-MM-DD; only pull requests opened from then count
 * @returns {{ opened: number, merged: number, closedUnmerged: number, open: number }}
 */
export function countPullRequests(prs, cfg, since = null) {
  const ours = prs.filter((p) => isFactoryPull(p, cfg) && after(p.at, since));
  return {
    opened: ours.length,
    merged: ours.filter((p) => p.merged).length,
    closedUnmerged: ours.filter((p) => p.state === 'closed' && !p.merged).length,
    open: ours.filter((p) => p.state === 'open').length,
  };
}

/**
 * The factory's stop comments by label, most first; a park for want of new comments does not count.
 * @param {{ author: string, body: string, at: string }[]} comments
 * @param {{ owner: string, bot?: string | null }} cfg the bot posts the factory's comments; the owner without one
 * @param {string | null} [since] YYYY-MM-DD; only comments from then count
 * @returns {[string, number][]} [label, count] pairs
 */
export function groupStops(comments, cfg, since = null) {
  const counts = new Map();
  for (const c of thread(comments, cfg).factory) {
    if (!isCountedStop(c.body) || !after(c.at, since)) continue;
    const label = stopLabel(c.body);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
