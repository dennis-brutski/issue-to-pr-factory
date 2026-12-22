// The cockpit's JSON routes (ADR 0011): what the page's buttons do. Each action is logged as `#<n> cockpit: <what>`.
// targetCockpit answers for one target with plain values. cockpitTargets is the one route table over every target: its
// routes name an item's target, and its lists give every target's items together.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { settingsRoutes, targetSettings, notObject, ERROR_MAX } from './cockpit-settings.mjs';
import { inbox } from './inbox.mjs';
import { plan, setupOf, notWaitingForSetup, APPROVE_STAGES } from './cockpit-actions.mjs';
import { BUILT_IN_FILES, BUILT_IN_DIRS } from './brakes.mjs';
import { historyList, historyRuns, issueHistory, pullRequestWithMerge, runsOf, refusalsIn, stepsIn, waitsOf, issueComments } from './history.mjs';
import { issueLog, issueLogs, logCache, readLog } from './sessions.mjs';
import { statsOf, statsOfAll, lastDays } from './stats-data.mjs';
import { worktreeFor } from './names.mjs';
import { notFound } from './github.mjs';

/** @typedef {import('./cockpit-types.mjs').CockpitRoutes} CockpitRoutes */
/** @typedef {import('./cockpit-types.mjs').CockpitRoute} CockpitRoute */
/**
 * @template A
 * @typedef {import('./cockpit-types.mjs').CockpitRouteOf<A>} CockpitRouteOf
 */
/**
 * @template T
 * @typedef {import('./cockpit-types.mjs').Tagged<T>} Tagged
 */
/** @typedef {import('./cockpit-types.mjs').TargetInbox} TargetInbox */
/** @typedef {import('./cockpit-types.mjs').HistoryItem} HistoryItem */
/** @typedef {import('./cockpit-types.mjs').HistoryIssue} HistoryIssue */
/** @typedef {import('./cockpit-types.mjs').Refusal} Refusal */
/** @typedef {import('./cockpit-types.mjs').RunSteps} RunSteps */
/** @typedef {import('./cockpit-types.mjs').Failed} Failed */
/** @typedef {import('./cockpit-types.mjs').Stats} Stats */
/** @typedef {import('./cockpit-types.mjs').TargetInfo} TargetInfo */
/** @typedef {Parameters<typeof statsOfAll>[0][number]} StatsInput */
/** @typedef {ReturnType<typeof targetCockpit>} TargetCockpit */
/** @typedef {import('./cockpit-actions.mjs').Action} Action */
/** @typedef {import('./cockpit-actions.mjs').Step} Step */
/** @import { Config, Layers } from './settings.mjs' */
/** @import { Gh } from './github.mjs' */
/** @import { Ws } from './workspace.mjs' */

// Several open pages share one read of GitHub for this long.
const INBOX_CACHE_MS = 15_000;
// The history's gh reads (every comment and title; one issue's comments, label events and title) change slowly.
const HISTORY_CACHE_MS = 60_000;
// The stats read every pull request, comment and label event, and change slowly.
const STATS_CACHE_MS = 5 * 60_000;
const ANSWER_MAX = 20_000;

/** A request that is refused or failed: the status and the message (cut to 300 characters) to answer. Any other error is a 500. */
class Refused extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message.slice(0, ERROR_MAX));
    this.status = status;
  }
}

/** A 502 for a failed `gh` read. */
const ghFailed = (e) => new Refused(502, `could not read GitHub: ${e?.message ?? e}`);
/**
 * What reading GitHub gives; a failure is thrown as the 502.
 * @template T
 * @param {Promise<T>} read
 * @returns {Promise<T>}
 */
const fromGitHub = (read) => read.catch((e) => { throw ghFailed(e); });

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
 * The `?days=` of the stats, 30 when left out. Throws the 400 for a value that is not a whole number from 1 to 365.
 * @param {URLSearchParams} query
 */
function daysOf(query) {
  const text = query.get('days') ?? '30';
  const days = /^\d+$/.test(text) ? Number(text) : 0;
  if (days < 1 || days > 365) throw new Refused(400, 'days must be a whole number from 1 to 365');
  return days;
}

/**
 * Whether `?fresh=1` asks to skip the kept gh reads: true, or false when left out. Throws the 400 for another value.
 * @param {URLSearchParams} query
 */
function freshOf(query) {
  const fresh = query.get('fresh');
  if (fresh === null) return false;
  if (fresh !== '1') throw new Refused(400, 'fresh must be 1');
  return true;
}

/**
 * A write's body. Throws the 400 when it is not a JSON object.
 * @param {unknown} body
 * @returns {Record<string, unknown>}
 */
function objectOf(body) {
  if (notObject(body)) throw new Refused(400, 'send the body as a JSON object');
  return /** @type {Record<string, unknown>} */ (body);
}

/**
 * Takes the planned steps on GitHub, in order. A failure is thrown as the 502 and says what was already posted, so the
 * owner knows a retry without the answer does the rest.
 * @param {Pick<Gh, 'comment' | 'addLabel' | 'removeLabel'>} gh
 * @param {Config} cfg
 * @param {number} n
 * @param {Step[]} steps
 * @param {string} said what a comment of the steps is, like `your answer`
 */
async function take(gh, cfg, n, steps, said) {
  let posted = false;
  for (const { comment, add = [], remove = [] } of steps) {
    const todo = [
      ...(comment === undefined ? [] : [{ what: `post ${said}`, act: () => gh.comment(cfg, n, comment) }]),
      ...add.map((label) => ({ what: `add ${label}`, act: () => gh.addLabel(cfg, n, label) })),
      ...remove.map((label) => ({ what: `remove ${label}`, act: () => gh.removeLabel(cfg, n, label) })),
    ];
    for (const { what, act } of todo) {
      try {
        await act();
      } catch (e) {
        throw new Refused(502, `${posted ? `posted ${said}, but ` : ''}could not ${what}: ${e?.message ?? e}`);
      }
      if (comment !== undefined) posted = true;
    }
  }
}

/**
 * What an owner's action did, for its log line.
 * @param {Action} action
 * @param {Step[]} steps the steps it took
 * @returns {string}
 */
function doneBy(action, steps) {
  if (action.kind === 'retry') return `retried${steps.some((s) => s.comment !== undefined) ? ', with an answer' : ''}`;
  if (action.kind === 'approve') return `approved for ${action.stage}`;
  if (action.kind === 'backlog') return action.backlog ? 'put in the backlog' : 'back to ready';
  return `approved setup for ${action.sha.slice(0, 7)}`;
}

/**
 * What the cockpit shows and does for one target, as plain values. Each function throws Refused for a request that is
 * refused or failed: a 502 when GitHub cannot be read. Any other error it throws is unexpected.
 * @param {{ cfg: Config, gh: Pick<Gh, 'listCandidates' | 'listOpenIssues' | 'comment' | 'addLabel' | 'removeLabel' | 'listAllIssueComments' | 'listLabelEvents' | 'listAllPullRequests' | 'listIssueTitles'
 *   | 'listIssueComments' | 'listIssueLabelEvents' | 'issueTitle' | 'repoName' | 'pullRequestMerge'>, board: { stop: (issue: number) => boolean }, log: (line: string) => void,
 *   ws: Pick<Ws, 'paths' | 'protectedDiff'>, now?: () => number, readLogFile?: (file: string) => string | null,
 *   poll?: { fresh: () => { snapshot: { items: any[] } } | null, changed: () => void } }} deps
 *   `now` is the clock for the caches and the stats' period, Date.now when left out.
 *   `readLogFile` reads one log file's text, readLog when left out.
 *   `poll` is this target's part of lib/last-read.mjs. `fresh` gives the poll's last read of GitHub while it still holds: the
 *   inbox takes the labelled items from it, and asks gh on null or when `poll` is left out. `changed` is told when a write
 *   from here starts and again when it ended.
 */
export function targetCockpit({ cfg, gh, board, log, ws, now = Date.now, readLogFile = readLog, poll }) {
  // The labelled items: the poll's read while it still holds, otherwise gh's.
  const candidatesNow = async () => poll?.fresh()?.snapshot.items ?? gh.listCandidates(cfg);
  /** @type {(() => Promise<TargetInbox>) & { drop: () => void }} */
  const readInbox = shared(() => fromGitHub(Promise.all([candidatesNow(), gh.listOpenIssues(cfg)]))
    .then(([candidates, openIssues]) => inbox({ candidates, openIssues, cfg, exists: existsSync })), INBOX_CACHE_MS, now);
  // The history: runs from the log folder, their outcomes from the comments, the owner's waits from the label events.
  const logsDir = () => join(cfg.runDir, 'logs');
  // Each log file's parse, kept while the file's size and modification time stay the same: a request reads only what changed.
  const logs = logCache(readLogFile);
  // One issue's runs, oldest first; none without logs.
  const runsIn = (issue) => {
    const log = issueLog(join(logsDir(), worktreeFor(issue)), logs);
    return log ? runsOf(issue, log) : [];
  };
  const noRuns = (issue) => new Refused(404, `#${issue} has no run logs`);
  const readComments = shared(() => fromGitHub(gh.listAllIssueComments(cfg)), HISTORY_CACHE_MS, now);
  // Every issue's title, by number; an issue gh does not list has none.
  const readTitles = shared(async () => new Map((await fromGitHub(gh.listIssueTitles(cfg))).map((i) => [i.number, i.title])), HISTORY_CACHE_MS, now);
  // One run's page asks GitHub about that issue only, and its factory pull request once the issue's comments name it.
  // An issue GitHub no longer has (deleted) has logs but no title, comments or events, as when the repo-wide lists left it out.
  // Only its title read decides that: 410 is a deleted issue; 404 is one only when the repo itself can be read, as a
  // missing repo or one the token cannot see answers 404 for every read too.
  const gone = async (e) => notFound(e) && (/\(HTTP 410\)/.test(String(e?.message ?? e)) || Boolean(await fromGitHub(gh.repoName(cfg))));
  const readOne = async (issue) => {
    const [titleRead, mineRead, eventsRead] = await Promise.allSettled([gh.issueTitle(cfg, issue), gh.listIssueComments(cfg, issue), gh.listIssueLabelEvents(cfg, issue)]);
    if (titleRead.status === 'rejected') {
      if (await gone(titleRead.reason)) return { title: null, pullRequest: null, comments: [], events: [] };
      throw ghFailed(titleRead.reason);
    }
    if (mineRead.status === 'rejected') throw ghFailed(mineRead.reason);
    if (eventsRead.status === 'rejected') throw ghFailed(eventsRead.reason);
    const [title, mine, myEvents] = [titleRead.value, mineRead.value, eventsRead.value];
    const { pullRequest: named } = issueComments(mine, issue, cfg);
    const [itsComments, itsEvents, merge] = named
      ? await fromGitHub(Promise.all([gh.listIssueComments(cfg, named.number), gh.listIssueLabelEvents(cfg, named.number), gh.pullRequestMerge(cfg, named.number)]))
      : [[], [], null];
    const pullRequest = pullRequestWithMerge(named, itsComments, merge, cfg);
    return { title, pullRequest, comments: [...mine, ...itsComments], events: [...myEvents, ...itsEvents] };
  };
  /** @type {Map<number, (() => ReturnType<typeof readOne>) & { drop: () => void }>} */
  const issueReads = new Map();
  const readIssue = (issue, fresh) => {
    if (fresh) issueReads.get(issue)?.drop();
    if (!issueReads.has(issue)) issueReads.set(issue, shared(() => readOne(issue), HISTORY_CACHE_MS, now));
    return issueReads.get(issue)();
  };
  // The stats of the last `days` days: their own read of each gh list and of the logs, shared for 5 minutes per `days`,
  // with the lists they were worked out from.
  /** @type {Map<number, (() => Promise<{ input: StatsInput, stats: Stats }>) & { drop: () => void }>} */
  const statsReads = new Map();
  const readStats = (days, fresh = false) => {
    if (fresh) statsReads.get(days)?.drop();
    if (!statsReads.has(days)) statsReads.set(days, shared(async () => {
      const [prs, comments, events] = await fromGitHub(Promise.all([gh.listAllPullRequests(cfg, { author: true }), gh.listAllIssueComments(cfg), gh.listLabelEvents(cfg)]));
      const runs = (issueLogs(logsDir(), logs) ?? []).flatMap(({ issue, log }) => runsOf(issue, log));
      const waits = [...new Set(events.map((e) => e.issue))].flatMap((n) => waitsOf(events, n).map((w) => ({ issue: n, ...w })));
      return { input: { target: cfg.target, prs, comments, runs, waits, cfg },
        stats: { days, ...statsOf({ prs, comments, runs, waits, cfg, ...lastDays(days, now()), now: now() }) } };
    }, STATS_CACHE_MS, now));
    return statsReads.get(days)();
  };
  // A write changes what every read shows: the inbox, and the history and stats too (a retry on a pull request ends a wait
  // on its issue's history), so it forgets every kept read, not only the item's.
  const dropReads = () => {
    for (const read of [readInbox, readComments, readTitles]) read.drop();
    issueReads.clear();
    statsReads.clear();
  };
  // Runs a GitHub write with the kept reads dropped before it and again once it ended, worked or not: a read that
  // started while the write ran may hold what GitHub had before it. The poll's read is told of both for the same reason.
  /** @template T @param {() => Promise<T>} write @returns {Promise<T>} */
  const writing = async (write) => {
    dropReads();
    poll?.changed();
    try {
      return await write();
    } finally {
      dropReads();
      poll?.changed();
    }
  };
  // What the setup brake protects (lib/brakes.mjs): the built-in paths and the target's own.
  const protectedPaths = () => [...BUILT_IN_FILES, ...(cfg.protectedFiles ?? []), ...BUILT_IN_DIRS, ...(cfg.protectedDirs ?? [])];
  return {
    /**
     * What `k` does in the terminal: stops the run's session, and the run parks with "stopped by you".
     * @param {number} issue
     */
    stop(issue) {
      if (!board.stop(issue)) throw new Refused(409, `#${issue} has no session running`);
      log(`#${issue} cockpit: stopped`);
    },
    /**
     * The tool calls the issue's newest run was refused, for Live: from the logs only, no gh. A session's log is written
     * when it ends, just before Live counts its refusals.
     * @param {number} issue
     * @returns {Refusal[]}
     */
    refusals(issue) {
      const run = runsIn(issue).at(-1);
      if (!run) throw noRuns(issue);
      return refusalsIn(run);
    },
    /**
     * What the sessions and factory steps of the issue's newest run left, for Live: from the logs only, no gh.
     * @param {number} issue
     * @returns {RunSteps}
     */
    steps(issue) {
      const run = runsIn(issue).at(-1);
      if (!run) throw noRuns(issue);
      return stepsIn(run);
    },
    /** Everything that waits for the owner: two gh lists, read in parallel and shared for 15 s. */
    inbox: () => readInbox(),
    /**
     * Every past run, newest first, with its stage and outcome.
     * @param {boolean} fresh here and below: reads gh again instead of using the kept reads
     * @returns {Promise<HistoryItem[]>}
     */
    async history(fresh) {
      if (fresh) for (const read of [readComments, readTitles]) read.drop();
      const [all, titles] = await Promise.all([readComments(), readTitles()]);
      return historyRuns(historyList(logsDir(), logs), all, titles, cfg);
    },
    /**
     * One issue's runs in full: sessions with their output, steps, outcome with the text of the comment that told it, and
     * the spans the owner was waited for after each run started.
     * @param {number} issue
     * @param {boolean} fresh
     * @returns {Promise<HistoryIssue>}
     */
    async issueHistory(issue, fresh) {
      const runs = runsIn(issue);
      if (!runs.length) throw noRuns(issue);
      return issueHistory(issue, runs, await readIssue(issue, fresh), cfg);
    },
    /**
     * The Stats page: pull requests, stops, cost, rework and the owner's waits over the last `days` days.
     * @param {number} days
     * @param {boolean} fresh
     */
    stats: async (days, fresh) => (await readStats(days, fresh)).stats,
    /**
     * The lists the stats are worked out from, for the stats of every target together. Shares the read of `stats`.
     * @param {number} days
     * @param {boolean} fresh
     */
    statsInput: async (days, fresh) => (await readStats(days, fresh)).input,
    /**
     * The protected files' diff at the commit the stop before setup names, from the factory's own clone: the branch is not pushed.
     * @param {number} n
     * @returns {Promise<{ sha: string, files: string[], diff: string }>}
     */
    async setupDiff(n) {
      const setup = setupOf((await fromGitHub(gh.listCandidates(cfg))).find((c) => c.number === n), cfg);
      if (!setup?.sha) throw new Refused(404, notWaitingForSetup(n));
      let diff;
      try {
        diff = await ws.protectedDiff(ws.paths(n).worktree, setup.sha, protectedPaths());
      } catch (e) {
        // The worktree folder is gone, its .git link was changed, or the clone's config was planted: the cause goes to the terminal.
        log(`#${n} cockpit: could not read the setup diff: ${e?.message ?? e}`);
        throw new Refused(404, `the factory's clone has no readable worktree for #${n}; see the terminal`);
      }
      if (diff === null) throw new Refused(404, `the factory's clone does not have ${setup.sha.slice(0, 7)}`);
      return { sha: setup.sha, files: setup.files, diff };
    },
    /**
     * Does on GitHub what the owner does by hand (plan), and logs it. The item is read again, not taken from the kept
     * reads: a stale page or a double click is a 409, and never approves an old commit.
     * @param {Action} action
     */
    async act(action) {
      const n = action.number;
      /** @param {{ number: number }[]} items */
      const mine = (items) => items.find((i) => i.number === n);
      let steps;
      if (action.kind === 'approve' || action.kind === 'backlog') {
        const issues = await fromGitHub(gh.listOpenIssues(cfg));
        steps = plan({ ...action, open: issues.map((i) => i.number) }, mine(issues), cfg);
      } else steps = plan(action, mine(await fromGitHub(gh.listCandidates(cfg))), cfg);
      if (!Array.isArray(steps)) throw new Refused(409, steps.refuse);
      await writing(() => take(gh, cfg, n, steps, action.kind === 'approve setup' ? 'the approval' : 'your answer'));
      log(`#${n} cockpit: ${doneBy(action, steps)}`);
    },
  };
}

/**
 * One target as the Repos page shows it.
 * @param {{ cfg: Config, layers: Layers } | null} settings null when they cannot be read
 * @param {string | undefined} target
 * @param {Pick<TargetInfo, 'state' | 'error'>} now
 * @param {string[]} [warnings]
 * @returns {TargetInfo}
 */
const targetInfo = (settings, target, now, warnings = []) => ({ target: target ?? '', repo: settings?.cfg.repo ?? null, baseBranch: settings?.cfg.baseBranch ?? null,
  ...now, warnings: [...warnings], settings: settings ? targetSettings(settings.cfg, settings.layers) : [] });

/**
 * A route that answers 200 with what `value` gives, or with the status and message of the Refused it throws. Any other
 * error is thrown on: the server answers 500.
 * @template A
 * @param {(req: Parameters<CockpitRoute>[0]) => A | Promise<A>} value
 * @returns {CockpitRouteOf<A>}
 */
const answering = (value) => async (req) => {
  try {
    return { status: 200, body: await value(req) };
  } catch (e) {
    if (e instanceof Refused) return { status: e.status, body: { error: e.message } };
    throw e;
  }
};

/**
 * Every route the cockpit server answers. A route that acts on an item names its target, like
 * `'POST /api/runs/:target/:issue/stop'`, and asks that target (targetCockpit); an unknown target is a 404.
 * The inbox and history give every target's items together, each with `target` and `repo`; the stats of every target are
 * worked out together, and `?target=` gives one target's. A target whose GitHub reads fail is left out of these lists and
 * named in `failed`; when every target fails, the first one's error is the answer. Stopping the factory, the settings and
 * the access are the factory's own.
 * @param {{ targets: (TargetCockpit & { cfg: Config, file: Config, layers: Layers, warnings?: () => string[], state?: () => Pick<TargetInfo, 'state' | 'error'> })[],
 *   others?: Awaited<ReturnType<typeof import('./settings.mjs').readOthers>>, log: (line: string) => void, now?: () => number,
 *   dir?: string, writeFile?: (path: string, text: string) => void,
 *   access?: () => { url: string, lanUrl: string | null, lanLink: string | null, fingerprint: string | null },
 *   stopFactory?: () => 'finish' | 'kill' }} opts `targets` in the order their items are listed, each with what targetCockpit
 *   and readSettings gave: `file` and `layers` are its settings. The settings page shows the first one's, and a change goes on
 *   every target's `cfg` itself unless its key applies only after a restart. For `GET /api/targets`: `warnings` are the
 *   target's startup warnings so far, `state` how it does now (running when left out), and `others` the targets that are
 *   not served (readOthers).
 *   `log` gets the lines about the factory (stop, settings). `now` is the clock for the stats' period, Date.now when left out.
 *   `dir` is the factory folder, where local.web.json is written; `writeFile` writes a file, writeFileSync when left out.
 *   `access` gives the server's addresses (startWeb's answer) and the home network certificate's fingerprint.
 *   `stopFactory` does what Ctrl-C does and says which step it took: `finish` (no new runs, the running ones end)
 *   the first time, `kill` (every agent killed, the factory exits) once the factory is already stopping.
 * @returns {CockpitRoutes}
 */
export function cockpitTargets({ targets, others = [], log, now = Date.now, dir, writeFile = writeFileSync, access, stopFactory }) {
  const [first, ...rest] = targets;
  // The target of that name, or the 404.
  const find = (name) => {
    const t = targets.find((x) => x.cfg.target === name);
    if (!t) throw new Refused(404, `the factory has no target named ${name}`);
    return t;
  };
  /**
   * What every target answers to `ask`: the answers that worked, and the targets that refused or failed.
   * Throws the first one's error when none worked, and any error that is not Refused.
   * @template A
   * @param {(t: typeof first) => Promise<A>} ask
   * @returns {Promise<{ worked: { t: typeof first, answer: A }[], failed: Failed[] }>}
   */
  const everyTarget = async (ask) => {
    const reads = await Promise.allSettled(targets.map(ask));
    /** @type {{ t: typeof first, answer: A }[]} */
    const worked = [];
    /** @type {Failed[]} */
    const failed = [];
    /** @type {Refused[]} */
    const refused = [];
    reads.forEach((r, i) => {
      if (r.status === 'fulfilled') worked.push({ t: targets[i], answer: r.value });
      else if (r.reason instanceof Refused) {
        refused.push(r.reason);
        failed.push({ target: targets[i].cfg.target, error: r.reason.message });
      } else throw r.reason;
    });
    if (!worked.length) throw refused[0];
    return { worked, failed };
  };
  /**
   * The items of target `t`, each with its name and repo.
   * @template {object} T
   * @param {typeof first} t
   * @param {T[]} items
   * @returns {Tagged<T>[]}
   */
  const tagged = (t, items) => items.map((item) => ({ ...item, target: t.cfg.target, repo: t.cfg.repo }));
  return {
    'POST /api/runs/:target/:issue/stop': answering(({ params: { target, issue } }) => {
      find(target).stop(issue);
      return { stopped: issue };
    }),
    'GET /api/runs/:target/:issue/refusals': answering(({ params: { target, issue } }) => ({ refusals: find(target).refusals(issue) })),
    'GET /api/runs/:target/:issue/steps': answering(({ params: { target, issue } }) => find(target).steps(issue)),
    // What Ctrl-C does in the terminal, and shares its state: the first stop lets the running agents finish, the next kills them.
    // Not async, unlike the others: with no run going the stop closes the server at once, and a later answer would be lost.
    'POST /api/factory/stop': () => {
      if (!stopFactory) return { status: 404, body: { error: 'not found' } };
      log('cockpit: stop the factory');
      return { status: 200, body: { step: stopFactory() } };
    },
    'GET /api/inbox': answering(async () => {
      const { worked, failed } = await everyTarget((t) => t.inbox());
      /** @template {object} T @param {(inbox: TargetInbox) => T[]} list @returns {Tagged<T>[]} */
      const all = (list) => worked.flatMap(({ t, answer }) => tagged(t, list(answer)));
      return { stopped: all((i) => i.stopped), ready: all((i) => i.ready), backlog: all((i) => i.backlog), setup: all((i) => i.setup), queued: all((i) => i.queued),
        open: Object.fromEntries(worked.map(({ t, answer }) => [t.cfg.target, answer.open])), failed };
    }),
    // `?fresh=1` here and on the next two routes reads gh again instead of using the kept reads.
    'GET /api/history': answering(async ({ query }) => {
      const fresh = freshOf(query);
      const { worked, failed } = await everyTarget((t) => t.history(fresh));
      return { runs: worked.flatMap(({ t, answer }) => tagged(t, answer)).sort((a, b) => b.startedAt - a.startedAt), failed };
    }),
    'GET /api/history/:target/:issue': answering(({ params: { target, issue }, query }) => find(target).issueHistory(issue, freshOf(query))),
    'GET /api/stats': answering(async ({ query }) => {
      const name = query.get('target');
      const one = name === null ? null : find(name);
      const days = daysOf(query), fresh = freshOf(query);
      if (one) return one.stats(days, fresh);
      const { worked, failed } = await everyTarget((t) => t.statsInput(days, fresh));
      return { days, ...statsOfAll(worked.map(({ answer }) => answer), { ...lastDays(days, now()), now: now() }), failed };
    }),
    // Answer and retry, or just retry.
    'POST /api/items/:target/:n/retry': answering(async ({ params: { target, n }, body }) => {
      const t = find(target);
      const { answer } = objectOf(body);
      if (answer !== undefined && typeof answer !== 'string') throw new Refused(400, 'the answer must be text');
      if (typeof answer === 'string' && answer.length > ANSWER_MAX) throw new Refused(400, 'the answer is longer than 20 000 characters');
      await t.act({ kind: 'retry', number: n, answer: /** @type {string | undefined} */ (answer) });
      return { retried: n };
    }),
    // Approve a ready issue for a stage: adds that stage's trigger label.
    'POST /api/issues/:target/:n/approve': answering(async ({ params: { target, n }, body }) => {
      const t = find(target);
      const { stage } = objectOf(body);
      if (typeof stage !== 'string' || !APPROVE_STAGES.includes(stage)) throw new Refused(400, `the stage must be ${APPROVE_STAGES.join(' or ')}`);
      await t.act({ kind: 'approve', number: n, stage });
      return { approved: n, stage: /** @type {'implement' | 'explore'} */ (stage) };
    }),
    // Put a ready issue in the backlog, or take it back out: adds or removes the backlog label.
    'POST /api/issues/:target/:n/backlog': answering(async ({ params: { target, n }, body }) => {
      const t = find(target);
      const { backlog } = objectOf(body);
      if (typeof backlog !== 'boolean') throw new Refused(400, 'backlog must be true or false');
      await t.act({ kind: 'backlog', number: n, backlog });
      return { number: n, backlog };
    }),
    'GET /api/items/:target/:n/setup-diff': answering(({ params: { target, n } }) => find(target).setupDiff(n)),
    // Approves setup with network for one commit (ADR 0007), with the comment the owner would post by hand.
    // The page enables its button only once the diff was read; the server cannot tell, and does not check it.
    'POST /api/items/:target/:n/approve-setup': answering(async ({ params: { target, n }, body }) => {
      const t = find(target);
      const { sha } = objectOf(body);
      if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) throw new Refused(400, 'the sha must be a full commit sha');
      await t.act({ kind: 'approve setup', number: n, sha });
      return { approvedSetup: n, sha };
    }),
    // Every target in targets/: the served ones as they do now, then the others.
    'GET /api/targets': answering(() => ({ targets: [
      ...targets.map(({ cfg, layers, warnings, state }) => targetInfo({ cfg, layers }, cfg.target, state?.() ?? { state: 'running', error: null }, warnings?.())),
      ...others.map(({ target, paused, settings, error }) => targetInfo(settings, target, { state: paused ? 'paused' : 'left out', error }, settings?.warnings)),
    ] })),
    ...settingsRoutes({ cfg: first.cfg, settings: { dir, file: first.file, layers: first.layers, others: rest }, writeFile, log }),
    // What "Open on phone" needs. homeLink holds the token for the QR code: the caller's cookie already proves they hold it.
    'GET /api/access': answering(() => {
      const a = access?.();
      if (!a) throw new Refused(404, 'the cockpit has no address yet');
      const home = a.lanUrl ?? null;
      return { local: a.url, home, homeLink: home === null ? null : a.lanLink, fingerprint: home === null ? null : a.fingerprint };
    }),
  };
}
