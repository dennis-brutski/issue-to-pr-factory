// The cockpit's inbox: what waits for the owner, as one answer for the page. Pure: no I/O.
import { inboxOf, stopOf } from './stops.mjs';
import { readiness, sortReady, BACKLOG } from './ready.mjs';
import { thread, stopLabel, stoppedStage, isRework, scoresOf, shaOf, blockersOf, filesOf, isDraftStop, isBeforeSetupStop } from './thread.mjs';

/** @typedef {import('./cockpit-types.mjs').Inbox} Inbox */
/** @typedef {import('./cockpit-types.mjs').Stopped} Stopped */
/** @import { Config } from './settings.mjs' */

const BODY_MAX = 600;

/**
 * Everything that waits for the owner: stopped items, open issues ready to approve, the backlog, and setup approvals.
 * @param {{ candidates: { number: number, kind: string, title: string, body: string, labels: string[], headRef: string | null,
 *   comments: { author: string, body: string, at: string }[] }[],
 *   openIssues: { number: number, title: string, url: string, body: string, labels: string[], priority: string | null,
 *   effort: string | null, blockedBy: { number: number, repo: string, open: boolean }[], subIssues: { total: number, completed: number },
 *   pullRequests: { number: number, open: boolean }[] }[], cfg: Config, exists?: (path: string) => boolean }} args
 *   what `gh.listCandidates` and `gh.listOpenIssues` give; `exists` tells whether a worktree folder exists (none do when left out)
 * @returns {Inbox} a setup entry stays in `stopped` too
 */
export function inbox({ candidates, openIssues, cfg, exists = () => false }) {
  const byNumber = new Map(candidates.map((c) => [c.number, c]));
  /** @type {Stopped[]} */
  const stopped = inboxOf(candidates, cfg, exists).map((entry) => {
    // inboxOf only gives back candidates, so the entry's item is always there.
    const { comments } = /** @type {(typeof candidates)[number]} */ (byNumber.get(entry.number));
    const label = entry.stop === null ? null : stopLabel(entry.stop);
    return {
      ...entry, label, at: stopOf(comments, cfg.owner).at, stage: entry.stop === null ? null : stoppedStage(entry.stop),
      ...scoresOf(entry.stop ?? ''), blockers: blockersOf(entry.stop ?? ''),
      reworks: thread(comments, cfg.owner).factory.filter((c) => isRework(c.body)).length,
      draft: isDraftStop(entry.stop ?? ''),
    };
  });
  // A labelled entry always has its stop text.
  const setup = stopped.filter((s) => isBeforeSetupStop(s.stop ?? ''))
    .map((s) => ({ ...s, sha: shaOf(/** @type {string} */ (s.stop)), files: filesOf(/** @type {string} */ (s.stop)) }));
  const open = openIssues.map((i) => i.number);
  /** @param {typeof openIssues} issues */
  const card = (issues) => sortReady(issues
    .map((i) => ({ number: i.number, title: i.title, url: i.url, priority: i.priority, effort: i.effort, body: i.body.slice(0, BODY_MAX) })));
  const ready = card(openIssues.filter((i) => readiness(i, /** @type {Config & { repo: string }} */ (cfg), open) === null));
  const backlog = card(openIssues.filter((i) => i.labels.includes(BACKLOG)));
  return { stopped, ready, backlog, setup };
}
