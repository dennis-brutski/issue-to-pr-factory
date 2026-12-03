// The cockpit's JSON routes (ADR 0011): what the page's buttons do. Each action is logged as `#<n> cockpit: <what>`.
import { existsSync } from 'node:fs';
import { inbox } from './inbox.mjs';

/** @typedef {import('./cockpit-types.mjs').CockpitRoute} CockpitRoute */
/** @typedef {import('./cockpit-types.mjs').Inbox} Inbox */
/** @import { Config } from './settings.mjs' */
/** @import { Gh } from './github.mjs' */

// Several open pages share one read of GitHub for this long.
const INBOX_CACHE_MS = 15_000;
const ERROR_MAX = 300;

/** A 502 for a failed `gh` call, its message cut to 300 characters. */
const ghFailed = (e) => ({ status: 502, body: { error: `could not read GitHub: ${e?.message ?? e}`.slice(0, ERROR_MAX) } });

/**
 * The routes the cockpit server answers, keyed like `'POST /api/runs/:issue/stop'`.
 * @param {{ cfg: Config, gh: Pick<Gh, 'listCandidates' | 'listOpenIssues'>, board: { stop: (issue: number) => boolean }, log: (line: string) => void, ws: object,
 *   now?: () => number }} deps
 *   `ws` is for later routes; `now` is the clock for the inbox cache, Date.now when left out
 * @returns {Record<string, CockpitRoute>}
 */
export function cockpitRoutes({ cfg, gh, board, log, now = Date.now }) {
  /** @type {{ at: number, answer: Promise<Inbox> } | null} */
  let cached = null;
  const readInbox = () => {
    if (cached && now() - cached.at < INBOX_CACHE_MS) return cached.answer;
    const answer = Promise.all([gh.listCandidates(cfg), gh.listOpenIssues(cfg)])
      .then(([candidates, openIssues]) => inbox({ candidates, openIssues, cfg, exists: existsSync }));
    const entry = { at: now(), answer };
    cached = entry;
    answer.catch(() => { if (cached === entry) cached = null; }); // a failure is never kept
    return answer;
  };
  return {
    // What `k` does in the terminal: stops the run's session, and the run parks with "stopped by you".
    'POST /api/runs/:issue/stop': ({ params }) => {
      const { issue } = params;
      if (!board.stop(issue)) return { status: 409, body: { error: `#${issue} has no session running` } };
      log(`#${issue} cockpit: stopped`);
      return { status: 200, body: { stopped: issue } };
    },
    // Everything that waits for the owner: two gh lists, read in parallel and shared for 15 s.
    'GET /api/inbox': async () => {
      try {
        return { status: 200, body: await readInbox() };
      } catch (e) {
        return ghFailed(e);
      }
    },
  };
}
