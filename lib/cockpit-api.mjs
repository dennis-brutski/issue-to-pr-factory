// The cockpit's JSON routes (ADR 0011): what the page's buttons do. Each action is logged as `#<n> cockpit: <what>`.
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EDITABLE, LOCAL_KEYS, PAGE_FILE, checkSettings, sourcesOf } from './settings.mjs';
import { inbox } from './inbox.mjs';
import { plan, APPROVE_STAGES } from './cockpit-actions.mjs';
import { BUILT_IN_FILES, BUILT_IN_DIRS } from './brakes.mjs';
import { approveSetup, MERGED_BY_AUTO_MERGE } from './comments.mjs';
import { thread, reasonOf } from './thread.mjs';
import { historyList, runsOf, outcomeOf, toldOf, stageOf, waitsOf, issueComments, STAGES, OUTCOMES } from './history.mjs';
import { issueLog, issueLogs, logCache, readLog } from './sessions.mjs';
import { statsOf, lastDays } from './stats-data.mjs';
import { worktreeFor } from './names.mjs';
import { notFound } from './github.mjs';

/** @typedef {import('./cockpit-types.mjs').CockpitRoutes} CockpitRoutes */
/** @typedef {import('./cockpit-types.mjs').Settings} Settings */
/** @typedef {import('./cockpit-types.mjs').Inbox} Inbox */
/** @import { Config, Layers } from './settings.mjs' */
/** @import { Gh } from './github.mjs' */
/** @import { Ws } from './workspace.mjs' */

// Several open pages share one read of GitHub for this long.
const INBOX_CACHE_MS = 15_000;
// The history's gh reads (every comment and title; one issue's comments, label events and title) change slowly.
const HISTORY_CACHE_MS = 60_000;
// The stats read every pull request, comment and label event, and change slowly.
const STATS_CACHE_MS = 5 * 60_000;
const ERROR_MAX = 300;
const ANSWER_MAX = 20_000;

/** A 502 for a failed `gh` call, its message cut to 300 characters. */
const ghFailed = (e) => ({ status: 502, body: { error: `could not read GitHub: ${e?.message ?? e}`.slice(0, ERROR_MAX) } });
const bad = (error) => ({ status: 400, body: { error } });
/** @param {unknown} body */
const notObject = (body) => body === null || typeof body !== 'object' || Array.isArray(body);
/** `a, b or c` */
const oneOf = (xs) => `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}`;

/**
 * A gh read that several calls share for `ms`. A failure is never kept. `drop()` forgets the kept answer,
 * so the next call reads again.
 * @template T
 * @param {() => Promise<T>} read
 * @param {number} ms
 * @param {() => number} now
 * @returns {(() => Promise<T>) & { drop: () => void }}
 */
function shared(read, ms, now) {
  /** @type {{ at: number, answer: Promise<T> } | null} */
  let cached = null;
  const get = () => {
    if (cached && now() - cached.at < ms) return cached.answer;
    const entry = { at: now(), answer: read() };
    cached = entry;
    entry.answer.catch(() => { if (cached === entry) cached = null; });
    return entry.answer;
  };
  return Object.assign(get, { drop: () => { cached = null; } });
}

/**
 * Whether `?fresh=1` asks to skip the kept gh reads: true, false when left out, or the 400 answer for another value.
 * @param {URLSearchParams} query
 */
function freshOf(query) {
  const fresh = query.get('fresh');
  if (fresh === null) return false;
  return fresh === '1' ? true : bad('fresh must be 1');
}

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

const fileOnly = (key) => bad(`${key} can only be changed in the file`);
const localOnly = (key) => bad(`${key} is set by the local block in local.mjs while the factory runs with --local`);
/** The same JSON text: settings values are plain data. */
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Writes `text` to `file` whole or not at all: first a temp file next to it, then a rename over it.
 * @param {string} file @param {string} text
 * @param {(path: string, text: string) => void} writeFile
 */
function writeWhole(file, text, writeFile) {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    writeFile(temp, text);
    renameSync(temp, file);
  } catch (e) {
    rmSync(temp, { force: true });
    throw e;
  }
}

/**
 * The routes the cockpit server answers, keyed like `'POST /api/runs/:issue/stop'`.
 * @param {{ cfg: Config, gh: Pick<Gh, 'listCandidates' | 'listOpenIssues' | 'comment' | 'addLabel' | 'removeLabel' | 'listAllIssueComments' | 'listLabelEvents' | 'listAllPullRequests' | 'listIssueTitles'
 *   | 'listIssueComments' | 'listIssueLabelEvents' | 'issueTitle' | 'repoName' | 'pullRequestMerge'>, board: { stop: (issue: number) => boolean }, log: (line: string) => void,
 *   ws: Pick<Ws, 'paths' | 'protectedDiff'>, now?: () => number,
 *   settings?: { dir: string, file: Config, layers: Layers }, writeFile?: (path: string, text: string) => void,
 *   access?: () => { url: string, lanUrl: string | null, lanLink: string | null, fingerprint: string | null },
 *   stopFactory?: () => 'finish' | 'kill', readLogFile?: (file: string) => string | null }} deps
 *   `now` is the clock for the caches and the stats' period, Date.now when left out.
 *   `settings` is what readSettings gave: `dir` is the factory folder, where local.web.json is written;
 *   a change from the page goes on `cfg` itself unless its key applies only after a restart. `writeFile` writes a file, writeFileSync when left out.
 *   `access` gives the server's addresses (startWeb's answer) and the home network certificate's fingerprint.
 *   `stopFactory` does what Ctrl-C does and says which step it took: `finish` (no new runs, the running ones end)
 *   the first time, `kill` (every agent killed, the factory exits) once the factory is already stopping.
 *   `readLogFile` reads one log file's text, readLog when left out.
 * @returns {CockpitRoutes}
 */
export function cockpitRoutes({ cfg, gh, board, log, ws, now = Date.now, settings, writeFile = writeFileSync, access, stopFactory,
  readLogFile = readLog }) {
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
  // The history: runs from the log folder, their outcomes from the comments, the owner's waits from the label events.
  const logsDir = () => join(cfg.runDir, 'logs');
  // Each log file's parse, kept while the file's size and modification time stay the same: a request reads only what changed.
  const logs = logCache(readLogFile);
  const readComments = shared(() => gh.listAllIssueComments(cfg), HISTORY_CACHE_MS, now);
  // Every issue's title, by number; an issue gh does not list has none.
  const readTitles = shared(async () => new Map((await gh.listIssueTitles(cfg)).map((i) => [i.number, i.title])), HISTORY_CACHE_MS, now);
  // One run's page asks GitHub about that issue only, and its factory pull request once the issue's comments name it.
  // An issue GitHub no longer has (deleted) has logs but no title, comments or events, as when the repo-wide lists left it out.
  // Only its title read decides that: 410 is a deleted issue; 404 is one only when the repo itself can be read, as a
  // missing repo or one the token cannot see answers 404 for every read too.
  const gone = async (e) => notFound(e) && (/\(HTTP 410\)/.test(String(e?.message ?? e)) || Boolean(await gh.repoName(cfg)));
  const readOne = async (issue) => {
    const [titleRead, mineRead, eventsRead] = await Promise.allSettled([gh.issueTitle(cfg, issue), gh.listIssueComments(cfg, issue), gh.listIssueLabelEvents(cfg, issue)]);
    if (titleRead.status === 'rejected') {
      if (await gone(titleRead.reason)) return { title: null, pullRequest: null, comments: [], events: [] };
      throw titleRead.reason;
    }
    if (mineRead.status === 'rejected') throw mineRead.reason;
    if (eventsRead.status === 'rejected') throw eventsRead.reason;
    const [title, mine, myEvents] = [titleRead.value, mineRead.value, eventsRead.value];
    const { pullRequest: named } = issueComments(mine, issue, cfg.owner);
    const [itsComments, itsEvents, merge] = named
      ? await Promise.all([gh.listIssueComments(cfg, named.number), gh.listIssueLabelEvents(cfg, named.number), gh.pullRequestMerge(cfg, named.number)])
      : [[], [], null];
    // Who merged it cannot tell auto-merge from a merge by hand: the factory's own comment on the pull request does.
    const autoMerged = itsComments.some((c) => c.author === cfg.owner && String(c.body).startsWith(MERGED_BY_AUTO_MERGE));
    const pullRequest = named && { ...named, ...merge, autoMerged };
    return { title, pullRequest, comments: [...mine, ...itsComments], events: [...myEvents, ...itsEvents] };
  };
  /** @type {Map<number, (() => ReturnType<typeof readOne>) & { drop: () => void }>} */
  const issueReads = new Map();
  const readIssue = (issue, fresh) => {
    if (fresh) issueReads.get(issue)?.drop();
    if (!issueReads.has(issue)) issueReads.set(issue, shared(() => readOne(issue), HISTORY_CACHE_MS, now));
    return issueReads.get(issue)();
  };
  // The stats of the last `days` days: their own read of each gh list and of the logs, shared for 5 minutes per `days`.
  /** @type {Map<number, (() => Promise<ReturnType<typeof statsOf> & { days: number }>) & { drop: () => void }>} */
  const statsReads = new Map();
  const readStats = (days, fresh = false) => {
    if (fresh) statsReads.get(days)?.drop();
    if (!statsReads.has(days)) statsReads.set(days, shared(async () => {
      const [prs, comments, events] = await Promise.all([gh.listAllPullRequests(cfg), gh.listAllIssueComments(cfg), gh.listLabelEvents(cfg)]);
      const runs = (issueLogs(logsDir(), logs) ?? []).flatMap(({ issue, log }) => runsOf(issue, log));
      const waits = [...new Set(events.map((e) => e.issue))].flatMap((n) => waitsOf(events, n).map((w) => ({ issue: n, ...w })));
      return { days, ...statsOf({ prs, comments, runs, waits, cfg, ...lastDays(days, now()), now: now() }) };
    }, STATS_CACHE_MS, now));
    return statsReads.get(days)();
  };
  const notWaiting = (n) => `#${n} is not waiting for a setup approval`;
  // What the setup brake protects (lib/brakes.mjs): the built-in paths and the target's own.
  const protectedPaths = () => [...BUILT_IN_FILES, ...(cfg.protectedFiles ?? []), ...BUILT_IN_DIRS, ...(cfg.protectedDirs ?? [])];
  // The page's changes as local.web.json holds them; the running cfg has all but the `restart` ones on top of the file settings.
  /** @type {Record<string, unknown>} */
  let page = { ...(settings?.layers.page ?? {}) };
  // With --local the local block sets these: the page's values for them stay in the file for a Claude run but do not apply.
  const localOwned = (key) => Boolean(cfg.localRun) && LOCAL_KEYS.includes(key);
  const fileValue = (key) => /** @type {Record<string, unknown> | undefined} */ (settings?.file)?.[key];
  // Which layer sets each key once the page holds `held`.
  const sourcesWith = (/** @type {Record<string, unknown>} */ held) => sourcesOf({ ...(settings?.layers ?? { default: {}, config: {}, local: {}, target: {} }), page: held });
  // Every setting but the local block and functions; env values may hold secrets, so only its keys are shown.
  /** @returns {{ status: 200, body: Settings }} */
  const settingsList = () => {
    const sources = sourcesWith(page);
    const list = Object.entries(cfg).filter(([key, value]) => key !== 'local' && typeof value !== 'function').map(([key, value]) => ({
      key, value: key === 'env' ? Object.fromEntries(Object.keys(value ?? {}).map((k) => [k, '…'])) : Object.hasOwn(page, key) && !localOwned(key) ? page[key] : value,
      source: localOwned(key) ? 'local' : sources[key] ?? 'default', editable: Object.hasOwn(EDITABLE, key) && !localOwned(key), applies: EDITABLE[key]?.applies ?? 'restart',
      ...(Object.hasOwn(EDITABLE, key) ? { fileValue: fileValue(key) } : {}),
    }));
    // A change of a `restart` key is saved, and runs only after a restart.
    const restartNeeded = Object.keys(EDITABLE).filter((key) => EDITABLE[key].applies === 'restart'
      && !sameValue(Object.hasOwn(page, key) ? page[key] : fileValue(key), cfg[key]));
    return { status: 200, body: { settings: list, restartNeeded } };
  };
  // Saves the page's changes whole, then puts all but the `restart` ones on cfg. Null when it worked, else the 500 answer.
  const save = (/** @type {Record<string, unknown>} */ next, /** @type {Record<string, unknown>} */ running) => {
    try {
      writeWhole(join(settings?.dir ?? '.', PAGE_FILE), `${JSON.stringify(next, null, 2)}\n`, writeFile);
    } catch (e) {
      return { status: 500, body: { error: `could not save ${PAGE_FILE}: ${e?.message ?? e}`.slice(0, ERROR_MAX) } };
    }
    page = next;
    for (const [key, value] of Object.entries(running)) if (EDITABLE[key].applies !== 'restart') cfg[key] = value;
    return null;
  };
  return {
    // What `k` does in the terminal: stops the run's session, and the run parks with "stopped by you".
    'POST /api/runs/:issue/stop': ({ params }) => {
      const { issue } = params;
      if (!board.stop(issue)) return { status: 409, body: { error: `#${issue} has no session running` } };
      log(`#${issue} cockpit: stopped`);
      return { status: 200, body: { stopped: issue } };
    },
    // What Ctrl-C does in the terminal, and shares its state: the first stop lets the running agents finish, the next kills them.
    'POST /api/factory/stop': () => {
      if (!stopFactory) return { status: 404, body: { error: 'not found' } };
      log('cockpit: stop the factory');
      return { status: 200, body: { step: stopFactory() } };
    },
    // Everything that waits for the owner: two gh lists, read in parallel and shared for 15 s.
    'GET /api/inbox': async () => {
      try {
        return { status: 200, body: await readInbox() };
      } catch (e) {
        return ghFailed(e);
      }
    },
    // Every past run, newest first, with its stage and outcome; `?stage=` and `?outcome=` keep only those.
    // `?fresh=1` here and on the next two routes reads gh again instead of using the kept reads.
    'GET /api/history': async ({ query }) => {
      const fresh = freshOf(query);
      if (typeof fresh === 'object') return fresh;
      const stage = query.get('stage'), outcome = query.get('outcome');
      if (stage !== null && !STAGES.includes(stage)) return bad(`the stage must be ${oneOf(STAGES)}`);
      if (outcome !== null && !OUTCOMES.includes(outcome)) return bad(`the outcome must be ${oneOf(OUTCOMES)}`);
      if (fresh) for (const read of [readComments, readTitles]) read.drop();
      let all, titles;
      try {
        [all, titles] = await Promise.all([readComments(), readTitles()]);
      } catch (e) {
        return ghFailed(e);
      }
      const byIssue = new Map();
      const runs = historyList(logsDir(), logs).map((run) => {
        if (!byIssue.has(run.issue)) byIssue.set(run.issue, issueComments(all, run.issue, cfg.owner).comments);
        const told = outcomeOf(run, byIssue.get(run.issue), cfg.owner);
        return { ...run, title: titles.get(run.issue) ?? null, stage: stageOf(run, told), outcome: told };
      }).filter((run) => (stage === null || run.stage === stage) && (outcome === null || run.outcome.kind === outcome));
      return { status: 200, body: { runs } };
    },
    // One issue's runs in full: sessions with their output, steps, outcome with the text of the comment that told it, and the spans the owner was waited for after each run started.
    'GET /api/history/:issue': async ({ params, query }) => {
      const fresh = freshOf(query);
      if (typeof fresh === 'object') return fresh;
      const { issue } = params;
      const log = issueLog(join(logsDir(), worktreeFor(issue)), logs);
      const runs = log ? runsOf(issue, log) : [];
      if (!runs.length) return { status: 404, body: { error: `#${issue} has no run logs` } };
      let title, pullRequest, comments, events;
      try {
        ({ title, pullRequest, comments, events } = await readIssue(issue, fresh));
      } catch (e) {
        return ghFailed(e);
      }
      const waits = [...waitsOf(events, issue), ...(pullRequest ? waitsOf(events, pullRequest.number) : [])];
      return { status: 200, body: { issue, title, pullRequest, runs: runs.map((run) => {
        const { outcome, text } = toldOf(run, comments, cfg.owner);
        const mine = waits.filter((w) => w.from >= run.startedAt && w.from < (run.nextAt ?? Infinity)).sort((a, b) => a.from - b.from);
        const { detail, more } = outcome.kind === 'stopped' && text !== null ? reasonOf(text) : { detail: null, more: null };
        return { ...run, stage: stageOf(run, outcome), outcome, text, detail, more, waits: mine };
      }) } };
    },
    // The Stats page: pull requests, stops, cost, rework and the owner's waits over the last `?days=` days (30 when left out).
    'GET /api/stats': async ({ query }) => {
      const text = query.get('days') ?? '30';
      const days = /^\d+$/.test(text) ? Number(text) : 0;
      if (days < 1 || days > 365) return bad('days must be a whole number from 1 to 365');
      const fresh = freshOf(query);
      if (typeof fresh === 'object') return fresh;
      try {
        return { status: 200, body: await readStats(days, fresh) };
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
      return { status: 200, body: { approved: n, stage: /** @type {'implement' | 'explore'} */ (stage) } };
    },
    // Put a ready issue in the backlog, or take it back out: adds or removes the backlog label, as the owner does by hand.
    'POST /api/issues/:n/backlog': async ({ params, body }) => {
      const { n } = params;
      if (notObject(body)) return bad('send the body as a JSON object');
      const { backlog } = /** @type {{ backlog?: unknown }} */ (body);
      if (typeof backlog !== 'boolean') return bad('backlog must be true or false');
      let issues;
      try {
        issues = await gh.listOpenIssues(cfg);
      } catch (e) {
        return ghFailed(e);
      }
      const open = issues.map((i) => i.number);
      const steps = plan({ kind: 'backlog', number: n, backlog, open }, issues.find((i) => i.number === n), cfg);
      if (!Array.isArray(steps)) return { status: 409, body: { error: steps.refuse } };
      cached = null;
      const failed = await take(gh, cfg, n, steps);
      if (failed) return failed;
      log(`#${n} cockpit: ${backlog ? 'put in the backlog' : 'back to ready'}`);
      return { status: 200, body: { number: n, backlog } };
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
      if (thread(item.comments, cfg.owner).setupApprovals().includes(sha))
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
    // Every setting, with its value, the layer that set it, and whether the page may change it (ADR 0011).
    'GET /api/settings': () => settingsList(),
    // Changes operating settings only: the server refuses the others, whatever the page sends. The startup checks
    // run on the result, and nothing is saved or changed unless every key passes.
    'PATCH /api/settings': ({ body }) => {
      if (notObject(body) || !Object.keys(body).length) return bad('send the settings to change as a JSON object');
      for (const key of Object.keys(body)) if (!Object.hasOwn(EDITABLE, key)) return fileOnly(key);
      for (const key of Object.keys(body)) if (localOwned(key)) return localOnly(key);
      for (const [key, value] of Object.entries(body)) {
        const wrong = EDITABLE[key].check(value);
        if (wrong) return bad(wrong);
      }
      try {
        checkSettings(/** @type {Config} */ ({ ...cfg, ...page, ...body }), sourcesWith({ ...page, ...body }));
      } catch (e) {
        return bad(e.message);
      }
      const failed = save({ ...page, ...body }, body);
      if (failed) return failed;
      for (const [key, value] of Object.entries(body)) log(`cockpit: set ${key} to ${JSON.stringify(value)}`);
      return settingsList();
    },
    // Takes a page change back: the key leaves local.web.json, and the file settings' value is used again.
    'DELETE /api/settings/:key': ({ params }) => {
      const { key } = params;
      if (!Object.hasOwn(EDITABLE, key)) return fileOnly(key);
      if (localOwned(key)) return localOnly(key);
      if (!Object.hasOwn(page, key)) return { status: 404, body: { error: `${key} is not changed on the page` } };
      const { [key]: _, ...rest } = page;
      try {
        checkSettings(/** @type {Config} */ ({ ...cfg, ...rest, [key]: fileValue(key) }), sourcesWith(rest));
      } catch (e) {
        return bad(e.message);
      }
      const failed = save(rest, { [key]: fileValue(key) });
      if (failed) return failed;
      log(`cockpit: reset ${key} to ${JSON.stringify(fileValue(key))}`);
      return settingsList();
    },
    // What "Open on phone" needs. homeLink holds the token for the QR code: the caller's cookie already proves they hold it.
    'GET /api/access': () => {
      const a = access?.();
      if (!a) return { status: 404, body: { error: 'the cockpit has no address yet' } };
      const home = a.lanUrl ?? null;
      return { status: 200, body: { local: a.url, home, homeLink: home === null ? null : a.lanLink, fingerprint: home === null ? null : a.fingerprint } };
    },
  };
}
