// The cockpit's JSON routes (ADR 0011): what the page's buttons do. Each action is logged as `#<n> cockpit: <what>`.
import { existsSync } from 'node:fs';
import { inbox } from './inbox.mjs';
import { plan, APPROVE_STAGES } from './cockpit-actions.mjs';
import { BUILT_IN_FILES, BUILT_IN_DIRS } from './brakes.mjs';
import { approveSetup, setupApprovals } from './comments.mjs';

/** @typedef {import('./cockpit-types.mjs').CockpitRoute} CockpitRoute */
/** @typedef {import('./cockpit-types.mjs').Inbox} Inbox */
/** @import { Config } from './settings.mjs' */
/** @import { Gh } from './github.mjs' */
/** @import { Ws } from './workspace.mjs' */

// Several open pages share one read of GitHub for this long.
const INBOX_CACHE_MS = 15_000;
const ERROR_MAX = 300;
const ANSWER_MAX = 20_000;

/** A 502 for a failed `gh` call, its message cut to 300 characters. */
const ghFailed = (e) => ({ status: 502, body: { error: `could not read GitHub: ${e?.message ?? e}`.slice(0, ERROR_MAX) } });
const bad = (error) => ({ status: 400, body: { error } });
/** @param {unknown} body */
const notObject = (body) => body === null || typeof body !== 'object' || Array.isArray(body);

/**
 * Takes the planned steps on GitHub, in order. A failure says what was already posted, so the owner knows a retry
 * without the answer does the rest.
 * @param {Pick<Gh, 'comment' | 'addLabel' | 'removeLabel'>} gh
 * @param {Config} cfg
 * @param {number} n
 * @param {import('./cockpit-actions.mjs').Step[]} steps
 * @returns {Promise<{ status: number, body: { error: string } } | null>} the 502 answer, or null when every step was done
 */
async function take(gh, cfg, n, steps) {
  let posted = false;
  for (const { comment, add = [], remove = [] } of steps) {
    const todo = [
      ...(comment === undefined ? [] : [{ what: 'post your answer', act: () => gh.comment(cfg, n, comment) }]),
      ...add.map((label) => ({ what: `add ${label}`, act: () => gh.addLabel(cfg, n, label) })),
      ...remove.map((label) => ({ what: `remove ${label}`, act: () => gh.removeLabel(cfg, n, label) })),
    ];
    for (const { what, act } of todo) {
      try {
        await act();
      } catch (e) {
        const error = `${posted ? 'posted your answer, but ' : ''}could not ${what}: ${e?.message ?? e}`;
        return { status: 502, body: { error: error.slice(0, ERROR_MAX) } };
      }
      if (comment !== undefined) posted = true;
    }
  }
  return null;
}

/**
 * The routes the cockpit server answers, keyed like `'POST /api/runs/:issue/stop'`.
 * @param {{ cfg: Config, gh: Pick<Gh, 'listCandidates' | 'listOpenIssues' | 'comment' | 'addLabel' | 'removeLabel'>, board: { stop: (issue: number) => boolean }, log: (line: string) => void,
 *   ws: Pick<Ws, 'paths' | 'protectedDiff'>, now?: () => number }} deps
 *   `now` is the clock for the inbox cache, Date.now when left out
 * @returns {Record<string, CockpitRoute>}
 */
export function cockpitRoutes({ cfg, gh, board, log, ws, now = Date.now }) {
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
  // The item's setup entry, read again from GitHub (not the cache): a stale page must not approve an old commit.
  const setupOf = async (n) => {
    const candidates = await gh.listCandidates(cfg);
    return { item: candidates.find((c) => c.number === n), setup: inbox({ candidates, openIssues: [], cfg }).setup.find((s) => s.number === n) };
  };
  const notWaiting = (n) => `#${n} is not waiting for a setup approval`;
  // What the setup brake protects (lib/brakes.mjs): the built-in paths and the target's own.
  const protectedPaths = () => [...BUILT_IN_FILES, ...(cfg.protectedFiles ?? []), ...BUILT_IN_DIRS, ...(cfg.protectedDirs ?? [])];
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
    // Answer and retry, or just retry: what the owner does by hand. The item is read again, so a stale page or a double click is a 409.
    'POST /api/items/:n/retry': async ({ params, body }) => {
      const { n } = params;
      if (notObject(body)) return bad('send the body as a JSON object');
      const { answer } = /** @type {{ answer?: unknown }} */ (body);
      if (answer !== undefined && typeof answer !== 'string') return bad('the answer must be text');
      if (typeof answer === 'string' && answer.length > ANSWER_MAX) return bad('the answer is longer than 20 000 characters');
      let item;
      try {
        item = (await gh.listCandidates(cfg)).find((c) => c.number === n);
      } catch (e) {
        return ghFailed(e);
      }
      const steps = plan({ kind: 'retry', number: n, answer: /** @type {string | undefined} */ (answer) }, item, cfg);
      if (!Array.isArray(steps)) return { status: 409, body: { error: steps.refuse } };
      cached = null;
      const failed = await take(gh, cfg, n, steps);
      if (failed) return failed;
      log(`#${n} cockpit: retried${steps.some((s) => s.comment !== undefined) ? ', with an answer' : ''}`);
      return { status: 200, body: { retried: n } };
    },
    // Approve a ready issue for a stage: adds that stage's trigger label, as the owner does by hand.
    'POST /api/issues/:n/approve': async ({ params, body }) => {
      const { n } = params;
      if (notObject(body)) return bad('send the body as a JSON object');
      const { stage } = /** @type {{ stage?: unknown }} */ (body);
      if (typeof stage !== 'string' || !APPROVE_STAGES.includes(stage)) return bad(`the stage must be ${APPROVE_STAGES.join(' or ')}`);
      let issues;
      try {
        issues = await gh.listOpenIssues(cfg);
      } catch (e) {
        return ghFailed(e);
      }
      const open = issues.map((i) => i.number);
      const steps = plan({ kind: 'approve', number: n, stage, open }, issues.find((i) => i.number === n), cfg);
      if (!Array.isArray(steps)) return { status: 409, body: { error: steps.refuse } };
      cached = null;
      const failed = await take(gh, cfg, n, steps);
      if (failed) return failed;
      log(`#${n} cockpit: approved for ${stage}`);
      return { status: 200, body: { approved: n, stage } };
    },
    // The protected files' diff at the commit the stop before setup names, from the factory's own clone: the branch is not pushed.
    'GET /api/items/:n/setup-diff': async ({ params }) => {
      const { n } = params;
      let setup;
      try {
        ({ setup } = await setupOf(n));
      } catch (e) {
        return ghFailed(e);
      }
      if (!setup?.sha) return { status: 404, body: { error: notWaiting(n) } };
      let diff;
      try {
        diff = await ws.protectedDiff(ws.paths(n).worktree, setup.sha, protectedPaths());
      } catch (e) {
        // The worktree folder is gone, its .git link was changed, or the clone's config was planted: the cause goes to the terminal.
        log(`#${n} cockpit: could not read the setup diff: ${e?.message ?? e}`);
        return { status: 404, body: { error: `the factory's clone has no readable worktree for #${n}; see the terminal` } };
      }
      if (diff === null) return { status: 404, body: { error: `the factory's clone does not have ${setup.sha.slice(0, 7)}` } };
      return { status: 200, body: { sha: setup.sha, files: setup.files, diff } };
    },
    // Approves setup with network for one commit (ADR 0007), with the comment the owner would post by hand.
    // The page enables its button only once the diff was read; the server cannot tell, and does not check it.
    'POST /api/items/:n/approve-setup': async ({ params, body }) => {
      const { n } = params;
      if (notObject(body)) return bad('send the body as a JSON object');
      const { sha } = /** @type {{ sha?: unknown }} */ (body);
      if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) return bad('the sha must be a full commit sha');
      let item, setup;
      try {
        ({ item, setup } = await setupOf(n));
      } catch (e) {
        return ghFailed(e);
      }
      if (!item || !setup) return { status: 409, body: { error: notWaiting(n) } };
      if (setup.sha !== sha) return { status: 409, body: { error: 'the branch moved; read the new diff first' } };
      if (setupApprovals(item.comments, cfg.owner).includes(sha))
        return { status: 409, body: { error: `setup for ${sha.slice(0, 7)} is already approved; retry #${n} to run it` } };
      cached = null;
      try {
        await gh.comment(cfg, n, approveSetup(sha));
      } catch (e) {
        return { status: 502, body: { error: `could not post the approval: ${e?.message ?? e}`.slice(0, ERROR_MAX) } };
      }
      try {
        await gh.removeLabel(cfg, n, cfg.states.needsHuman);
      } catch (e) {
        return { status: 502, body: { error: `posted the approval, but could not remove ${cfg.states.needsHuman}: ${e?.message ?? e}`.slice(0, ERROR_MAX) } };
      }
      log(`#${n} cockpit: approved setup for ${sha.slice(0, 7)}`);
      return { status: 200, body: { approvedSetup: n, sha } };
    },
  };
}
