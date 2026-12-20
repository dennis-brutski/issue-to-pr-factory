import { writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { classify } from './eligibility.mjs';
import { conflictToResolve, ciFailed } from './conflicts.mjs';
import { issueOf, issueOfBranch } from './names.mjs';
import { unavailable } from './github.mjs';
import { pollText } from './startup.mjs';
import { didNotStart, ciFailed as ciFailedComment, usageLimitWait, mergedByAutoMerge } from './comments.mjs';
import { thread } from './thread.mjs';
import { planLine } from './usage.mjs';
import { resetTime, waitLine, when } from './limit.mjs';
import { priorityRank, sortReady } from './ready.mjs';
import { check, githubBack, githubDown, indented, runEnded, runStarted, worktreeRemoved } from './log-lines.mjs';
import { itemLabels } from './labels.mjs';
import { same } from './text.mjs';
import { botOf } from './accounts.mjs';
import { isOwn, notOwn } from './routing.mjs';
/** @import { Config } from './settings.mjs' */
/** @import { Gh, Item, Snapshot } from './github.mjs' */
/** @import { Ws } from './workspace.mjs' */


// After a kill or crash, items are still marked in-progress with nobody behind them. The lock guarantees this
// factory runs once, so all of its own are orphans; another factory's on the same repo may still be running.
/** @param {{ gh: Partial<Gh>, cfg: Config, log?: (msg: string) => void }} deps */
export async function recover({ gh, cfg, log = () => {} }) {
  const orphans = (await gh.listCandidates(cfg)).filter((i) => i.labels.includes(cfg.states.inProgress) && isOwn(i, cfg));
  await itemLabels({ cfg, gh, log }).requeue(orphans);
  return orphans.map((i) => i.number);
}

// Ask the operating system for a port nobody uses, then let it go for the run to take.
export const freePort = () => new Promise((resolve, reject) => {
  const s = createServer();
  s.once('error', reject);
  s.listen(0, () => { const { port } = /** @type {import('node:net').AddressInfo} */ (s.address()); s.close(() => resolve(port)); });
});

/**
 * The loop's own state, kept between polls: the usage-limit wait (see waitForReset), the issues that waited on
 * the last poll, and the labelled items that are not this factory's (lib/routing.mjs), so each is said once.
 * factory.mjs owns one and passes it to tick, pollLine and waitForReset. With several targets the issue keys name
 * the target (see tickTargets). turns: the order in which each target last started a run, made on the first start.
 * outage: while GitHub is unavailable, how many tries failed in a row and how many polls to skip before the next;
 * answered once the next try's read worked, until the rest of that poll did too (see housekeepTargets) or failed.
 * snapshots: each target's last read of GitHub (gh.readRepo) and when it was asked for, by target name.
 * seen: what housekeeping keeps of each target between polls (see housekeeping).
 * ended: when each target's last run ended, by target name (see housekeeping).
 * touched: when the factory's last other gh call for each target ended (see noteCalls).
 * @typedef {{ pause: { until: number, told: Set<number | string> } | null, waiting: Set<number | string>, others: Set<number | string>,
 *   turns?: { count: number, last: Map<string, number> }, outage?: { tries: number, skip: number, answered?: boolean } | null,
 *   snapshots?: Map<string | undefined, { at: number, snapshot: Snapshot }>, seen?: Map<string | undefined, Seen>,
 *   ended?: Map<string, number>, touched?: Map<string, number> }} LoopState
 * @returns {LoopState}
 */
export const loopState = () => ({ pause: null, waiting: new Set(), others: new Set() });

// The line after a poll: how many run, or "0 eligible" when nothing runs and nothing started; then, during a
// usage-limit wait (state.pause), "usage limit until HH:MM" (with the date when not today); then the account's plan usage.
// null when the poll only started runs that are already over. A failed lookup leaves the plan out.
/**
 * @param {{ cfg: Config, planUsage?: () => Promise<unknown>, now?: () => number }} deps
 * @param {number} running how many run now
 * @param {number} started how many this poll started
 * @param {LoopState} [state]
 * @returns {Promise<string | null>}
 */
export async function pollLine({ cfg, planUsage, now = Date.now }, running, started, state = loopState()) {
  const { pause } = state;
  if (!running && started) return null;
  const plan = cfg.localRun ? '' : planLine(await Promise.resolve().then(() => planUsage?.()).catch(() => null));
  // Only the time when the reset is today; a weekly limit, or one past midnight, needs the date too.
  const reset = pause && now() < pause.until ? when(pause.until) : '';
  const until = reset && (reset.slice(0, 10) === when(now()).slice(0, 10) ? reset.slice(-5) : reset);
  return check({ running, until, plan });
}

// An issue title is text from GitHub: no control characters (escape codes included), one line, at most 80 characters.
export function shortTitle(title) {
  // Tabs and line breaks become spaces; other control characters go.
  const t = String(title ?? '').replace(/[\t\n\v\f\r]/g, ' ').replace(/[\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim();
  // Count and cut by code points so an emoji is never split in half.
  const cs = [...t];
  return cs.length > 80 ? `${cs.slice(0, 79).join('')}…` : t;
}

/**
 * After a run stopped at the usage limit: starts a wait until the reset (lib/limit.mjs), or makes the current one
 * longer, and says so once: a line in the terminal per wait, a comment on each item that waits.
 * Sets state.pause ({ until, told }), which tick reads; asks the plan lookup when the limit has no reset time of its own.
 * @param {{ gh: Partial<Gh>, cfg: Config, log?: (msg: string) => void, factoryLog?: (msg: string) => void, now?: () => number, planUsage?: () => Promise<unknown> }} deps
 *   factoryLog: for the wait's line, which is the factory's, not one target's; log when left out
 * @param {Item} item
 * @param {number | string} key the item's key in pause.told (see tickTargets)
 * @param {{ type: string | null, resetsAt: number | null }} limit
 * @param {LoopState} state
 */
async function waitForReset(deps, item, key, limit, state) {
  const { log = () => {}, factoryLog = log, now = Date.now } = deps;
  const own = typeof limit.resetsAt === 'number' && limit.resetsAt > now();
  const plan = own ? null : await Promise.resolve().then(() => deps.planUsage?.()).catch(() => null);
  const until = resetTime(limit, /** @type {any} */ (plan), now());
  const current = state.pause && now() < state.pause.until ? state.pause : null;
  // A new wait, or a later reset than the one already said: either way, news. Items already told are not told again.
  if (!current || until > current.until) {
    state.pause = { until, told: current?.told ?? new Set() };
    factoryLog(waitLine(until));
  }
  await tell(deps, state.pause, item, key);
}

// The comment on one waiting item, once per wait.
/** @param {{ gh: Partial<Gh>, cfg: Config, log?: (msg: string) => void }} deps @param {{ until: number, told: Set<number | string> }} pause @param {Item} item @param {number | string} key */
async function tell({ gh, cfg, log = () => {} }, pause, item, key) {
  if (pause.told.has(key)) return;
  pause.told.add(key);
  try { await gh.comment(cfg, item.number, usageLimitWait(pause.until)); } catch (e) { log(`#${issueOf(item)} could not say it waits: ${e.message}`); }
}

/**
 * @typedef {{ item?: number }} RunTag the issue or pull request that runs, on the run's promise
 * @typedef {(item: Item, stage: string, port: number) => Promise<{ outcome: string, detail?: string, limit?: { type: string | null, resetsAt: number | null } }>} RunItem
 * One target's part of the loop, built once: its settings, its bot's gh, its workspace, its runs keyed by issue.
 * classify stands in for the real one in tests. halted: true once a fatal error halted this target, which then starts nothing more.
 * @typedef {{ gh: Partial<Gh>, cfg: Config, ws?: Partial<Ws>, log?: (msg: string) => void, classify?: Function, runItem: RunItem, halted?: () => boolean,
 *   running: Map<number, Promise<unknown> & RunTag> }} Bundle
 * What every target shares: maxParallel (read on each poll, as the cockpit may change it), the factory's own log,
 * the clock, the plan lookup and the stop. onError gets an error out of one target's poll; left out, tickTargets throws it.
 * @typedef {{ maxParallel: () => number, factoryLog?: (msg: string) => void, stopping?: () => boolean, now?: () => number,
 *   planUsage?: () => Promise<unknown>, onError?: (bundle: any, error: Error) => void }} Shared
 */

/**
 * One poll for one target, from its read of GitHub: leaves the items of other factories alone (lib/routing.mjs),
 * parks what may not run, and turns auto-merge off on its pull requests whose CI failed, and parks them.
 * Calls gh to park. Notes in state which issues wait and which are another factory's, under key(n).
 * @param {Shared & Bundle} deps
 * @param {Snapshot} snapshot this poll's read: the labelled items, the pull requests that may conflict, the open issues
 *   an issue may wait for
 * @param {(n: number) => number | string} key
 * @param {LoopState} state
 * @param {{ waited: Set<number | string>, others: Set<number | string> }} before what state held after the last poll
 * @returns {Promise<{ item: Item, stage: string, slot: number }[]>} what may start, best first: highest priority,
 *   then lowest effort, then oldest
 */
async function readyToRun(deps, { items, pulls, openIssues }, key, state, before) {
  const { gh, cfg, running, log = () => {} } = deps;
  // The factory's own pull requests that conflict get a merge without a label; labelled ones go by their label.
  const labels = itemLabels({ cfg, gh, log });
  // The factory's own pull requests on auto-merge whose CI failed: labelled, auto-merge off, so nothing merges unread,
  // then a comment (labels.parkCiFailed says in which order, and why). A failed label or auto-merge off is tried again
  // on the next poll; adding a label that is already on changes nothing. A running issue is left for a later poll.
  const parked = new Set(); // tried this poll, whether or not it worked: none of them runs on this poll
  for (const pr of pulls.filter((i) => ciFailed(i, cfg) && !running.has(issueOf(i)))) {
    parked.add(pr.number);
    const comment = ciFailedComment(pr.url, pr.ci.failedUrl, cfg.states.needsHuman, cfg.triggers.review);
    if (await labels.parkCiFailed(pr, comment)) log(runEnded(issueOf(pr), null, 'parked', `CI failed on ${pr.url}; auto-merge is off`));
  }
  const labelled = new Set(items.map((i) => i.number));
  const labelledDecide = deps.classify ?? classify; // tests may stand in for it
  // A pull request parked above, or tried, is a human's now: no run on it this poll, labelled or not.
  const work = [...items.filter((i) => !parked.has(i.number)).map((item) => ({ item, decide: labelledDecide, fromLabel: true })),
    ...pulls.filter((i) => !labelled.has(i.number) && !parked.has(i.number)).map((item) => ({ item, decide: conflictToResolve, fromLabel: false }))];
  const ready = [];
  // Highest priority first, then lowest effort, then oldest, as ready.mjs lists them.
  const ordered = sortReady(work.map((w) => ({ ...w, number: w.item.number, priority: w.item.priority ?? null, effort: w.item.effort ?? null })));
  for (const { item, decide, fromLabel } of ordered) {
    const slot = issueOf(item); // a pull request shares its issue's worktree
    const tag = `#${slot}`; // and its issue's log tag; labels and comments still go to the item
    if (running.has(slot)) continue;
    // Only issues assigned to the bot, and pull requests it opened; conflictToResolve checks that itself.
    const other = fromLabel ? notOwn(item, cfg) : null;
    if (other) {
      state.others.add(key(item.number));
      if (!before.others.has(key(item.number))) log(`${tag} ${other.reason}`);
      continue;
    }
    const c = decide(item, cfg, openIssues);
    if (c.waitsFor) {
      state.waiting.add(key(item.number));
      if (!before.waited.has(key(item.number))) log(`${tag} ${c.reason}`);
    } else if (c.action === 'park') {
      // Label first: if it fails, the next poll tries again without a second comment, and it is not parked yet.
      if (await labels.parkPoll(item, didNotStart(c.reason, cfg.states.needsHuman))) log(runEnded(slot, null, 'parked', c.reason));
    } else if (c.action === 'run') ready.push({ item, stage: c.stage, slot });
  }
  return ready;
}

/**
 * gh with each call but the poll's read noted in state.touched under its target (the cfg it gets first), when the call
 * ended, worked or not: a read asked for before then may not show what the call changed (see freshRead).
 * @template {Record<string, any>} G
 * @param {G} gh
 * @param {LoopState} state
 * @param {() => number} [now]
 * @returns {G}
 */
export function noteCalls(gh, state, now = Date.now) {
  const wrap = (fn) => (...args) => {
    const target = args[0]?.target;
    const note = () => {
      if (typeof target !== 'string') return;
      state.touched ??= new Map();
      state.touched.set(target, now());
    };
    let r;
    try { r = fn(...args); } catch (e) { note(); throw e; }
    if (r instanceof Promise) return r.finally(note);
    note();
    return r;
  };
  return /** @type {G} */ (Object.fromEntries(Object.entries(gh).map(([name, v]) => [name, typeof v === 'function' && name !== 'readRepo' ? wrap(v) : v])));
}

/**
 * The poll's last read of a target, while no other gh call of the factory for that target ended after it was asked for.
 * @param {LoopState} state
 * @param {string} target
 * @param {{ halted?: boolean, pollSec?: number, now?: number }} [opts] halted: no poll reads this target again;
 *   pollSec: the time between polls, no age limit when left out
 * @returns {{ at: number, snapshot: Snapshot } | null} null before the first read, or once it may be out of date: also
 *   when the target halted, during an outage, and when the read is older than one and a half polls
 */
export function freshRead(state, target, { halted = false, pollSec = Infinity, now = Date.now() } = {}) {
  const read = state.snapshots?.get(target);
  if (!read || halted || state.outage || now - read.at > pollSec * 1500) return null;
  return (state.touched?.get(target) ?? -Infinity) < read.at ? read : null;
}

// After this many failed tries in a row, the wait between tries grows no more: 1, 2, 4, 8, then 16 polls.
const OUTAGE_MAX_TRIES = 5;

// Whether GitHub is unavailable as far as this poll knows: its read or a later call failed, or the poll is skipped.
/** @param {LoopState} state */
const isDown = (state) => !!state.outage && !state.outage.answered;

/**
 * Starts the outage pause, or makes it longer, with one factory line. A second failure in the same poll changes nothing.
 * @param {LoopState} state
 * @param {Error} error what the gh call threw
 * @param {number} pollSec
 * @param {(msg: string) => void} factoryLog
 */
function goDown(state, error, pollSec, factoryLog) {
  if (isDown(state)) return;
  const tries = Math.min((state.outage?.tries ?? 0) + 1, OUTAGE_MAX_TRIES);
  state.outage = { tries, skip: 2 ** (tries - 1) - 1 };
  factoryLog(githubDown(pollText((state.outage.skip + 1) * pollSec), error.message));
}

/**
 * Reads every target's repo at the same time (gh.readRepo), once, and keeps each read in state.snapshots.
 * While GitHub is unavailable (lib/github.mjs unavailable: a 5xx or a rate limit) it reads nothing: one failed read
 * stops the poll for every target with one factory line, and the next try waits 1, 2, 4… polls (state.outage).
 * A read that works does not end the outage yet: the other calls may still fail (see housekeepTargets).
 * Another failure is the target's own line, and only that target sits the poll out.
 * @param {Shared} shared
 * @param {Bundle[]} bundles the targets to read
 * @param {LoopState} state
 * @returns {Promise<{ b: Bundle, snapshot: Snapshot }[] | null>} the reads that worked; null when the poll is skipped
 */
async function readTargets(shared, bundles, state) {
  const { factoryLog = () => {}, now = Date.now } = shared;
  if (state.outage?.skip) { state.outage.skip--; return null; }
  if (state.outage) state.outage.answered = true; // until a call of this poll fails
  const at = now();
  const reads = await Promise.all(bundles.map(async (b) => {
    try { return { b, snapshot: await /** @type {Gh} */ (b.gh).readRepo(b.cfg) }; } catch (error) { return { b, error }; }
  }));
  const down = reads.find((r) => r.error && unavailable(r.error));
  if (down) {
    goDown(state, down.error, bundles[0].cfg.pollSec, factoryLog);
    return null;
  }
  state.snapshots ??= new Map();
  const ok = [];
  for (const { b, snapshot, error } of reads) {
    if (error) { b.log?.(`could not list issues: ${error.message}`); continue; }
    state.snapshots.set(b.cfg.target, { at, snapshot: /** @type {Snapshot} */ (snapshot) });
    ok.push({ b, snapshot: /** @type {Snapshot} */ (snapshot) });
  }
  return ok;
}

/**
 * One poll over every target: one read of each (readTargets), then readyToRun for each at the same time, then starts what may run, up to shared.maxParallel runs
 * of all targets together. Free slots go in turns: among the targets whose best waiting item has the highest priority,
 * the one that started a run longest ago (never counts as longest ago); each target's own order stays priority,
 * effort, age. The last starts are kept in state.turns.
 * The runs go on in the background, in their bundle's `running`, under their issue's number. While a usage-limit wait
 * lasts (state.pause, from any target, see waitForReset) it starts no runs; runs already going keep going. Nor once
 * shared.stopping() is true (Ctrl-C, SIGTERM). A target whose read fails is logged and left for the next poll; while
 * GitHub is unavailable nothing is read and nothing starts (see readTargets).
 * Limit: the turns need every target's queue, so nothing starts until every list has answered or failed. A slow list
 * delays the starts of all targets by its time, and a `gh` call that hangs stops every target from starting runs
 * until it ends; the lists themselves are asked at the same time, so a slow one does not slow the others' lists.
 * Before an issue starts, a worktree left from its finished work is removed (clearLeftover). When GitHub cannot say
 * whether it is finished, the issue waits for a later poll; when GitHub is unavailable, nothing more starts.
 * A halted target (bundle.halted) is not asked and starts nothing; its bundle stays in the list, so the keys stay the same.
 * @param {Shared} shared
 * @param {Bundle[]} bundles
 * @param {LoopState} [state] kept between polls; with several bundles, its issue keys name the target ("a #12")
 * @returns {Promise<{ target: string, item: number }[]>} the items started, in the order they started
 */
export async function tickTargets(shared, bundles, state = loopState()) {
  // With one target the keys stay plain issue numbers, as they always were.
  const keyOf = (/** @type {Bundle} */ b) => (bundles.length > 1 ? (n) => `${b.cfg.target} #${n}` : (n) => n);
  const live = bundles.filter((b) => !b.halted?.());
  if (!live.length) return [];
  // During an outage the waits and others said stay as they were: nothing is said again when GitHub answers.
  const reads = await readTargets(shared, live, state);
  if (!reads) return [];
  // Which issues were waiting on the last poll, so "waits for" is said once while they wait; and the labelled items
  // of another factory on the repo, or of none: said once while they stay labelled.
  const before = { waited: state.waiting, others: state.others ?? new Set() };
  state.waiting = new Set();
  state.others = new Set();
  const queues = await Promise.all(reads.map(async ({ b, snapshot }) => {
    try { return { b, snapshot, list: await readyToRun({ ...shared, ...b }, snapshot, keyOf(b), state, before) }; } catch (e) {
      if (!shared.onError) throw e;
      shared.onError(b, e);
      return { b, snapshot, list: [] };
    }
  }));
  // A usage-limit wait: nothing starts until its reset; after it, the items that waited run as any other.
  if (state.pause && (shared.now ?? Date.now)() >= state.pause.until) state.pause = null;
  state.turns ??= { count: 0, last: new Map() };
  const { turns } = state;
  const runningCount = () => bundles.reduce((n, b) => n + b.running.size, 0);
  const mayStart = () => !state.pause && !isDown(state) && !shared.stopping?.() && runningCount() < shared.maxParallel();
  const started = [];
  while (mayStart()) {
    // An issue and its pull request share a slot: the second waits for a later poll.
    for (const q of queues) while (q.list.length && q.b.running.has(q.list[0].slot)) q.list.shift();
    const waiting = queues.filter((q) => q.list.length && !q.b.halted?.()); // one may have halted while the lists were read
    if (!waiting.length) break;
    const best = Math.min(...waiting.map((q) => priorityRank(q.list[0].item.priority ?? null)));
    const lastStart = (q) => turns.last.get(q.b.cfg.target) ?? -1;
    // The sort keeps the bundles' order between targets that never started.
    const [next] = waiting.filter((q) => priorityRank(q.list[0].item.priority ?? null) === best).sort((x, y) => lastStart(x) - lastStart(y));
    const { item, stage, slot } = /** @type {{ item: Item, stage: string, slot: number }} */ (next.list.shift());
    if (item.kind === 'issue') {
      try { await clearLeftover(next.b, slot, next.snapshot); } catch (e) {
        if (unavailable(e)) goDown(state, e, next.b.cfg.pollSec, shared.factoryLog ?? (() => {}));
        else next.b.log?.(`#${slot} cleanup failed: ${e.message}`);
        continue;
      }
      // It asked GitHub: a stop, a usage limit or a halt may have come meanwhile. The issue then waits for a later poll.
      if (!mayStart() || next.b.halted?.()) continue;
    }
    startRun({ ...shared, ...next.b }, item, stage, slot, keyOf(next.b)(item.number), state);
    turns.last.set(next.b.cfg.target, ++turns.count);
    started.push({ target: next.b.cfg.target, item: item.number });
  }
  return started;
}

// Starts one run in the background, under its issue's slot in deps.running; it frees the slot when it ends.
/** @param {Shared & Bundle} deps @param {Item} item @param {string} stage @param {number} slot @param {number | string} key @param {LoopState} state */
function startRun(deps, item, stage, slot, key, state) {
  const { running, log = () => {}, now = Date.now } = deps;
  log(runStarted(slot, stage, { pr: item.kind === 'pr' ? item.number : null, title: shortTitle(item.title) }));
  const p = Promise.resolve()
    .then(() => freePort())
    .then((port) => deps.runItem(item, stage, port))
    .then((r) => {
      log(runEnded(slot, stage, r.outcome, r.detail ? indented(String(r.detail)) : undefined));
      return r.limit ? waitForReset(deps, item, key, r.limit, state) : undefined;
    })
    .catch((e) => log(runEnded(slot, stage, 'crashed', e.message)))
    .finally(() => {
      running.delete(slot);
      state.ended ??= new Map();
      state.ended.set(deps.cfg.target, now());
    });
  running.set(slot, Object.assign(p, { item: item.number })); // the item too: a pull request runs under its issue's slot
}

/**
 * Stops the session of one running run (the footer's `k`).
 * @param {{ cfg: Config, running: Map<number, unknown>, board: { stop: (issue: number) => boolean } }[]} bundles
 * @param {number} issue
 * @param {string} [target] left out: the one target that runs this issue
 * @returns {boolean | string[]} false when there is no such session; when no target was named and several run the issue,
 *   their names, and nothing is stopped
 */
export function stopRun(bundles, issue, target) {
  const having = bundles.filter((b) => b.running.has(issue) && (target === undefined || b.cfg.target === target));
  if (having.length > 1) return having.map((b) => b.cfg.target);
  return having.length === 1 && having[0].board.stop(issue);
}

/**
 * One poll for one target (tickTargets with a single bundle): parks what may not run and starts what may,
 * up to cfg.maxParallel: highest priority first, then lowest effort, then oldest.
 * @param {Omit<Shared, 'maxParallel'> & Omit<Bundle, 'running'>} deps
 * @param {Map<number, Promise<unknown> & RunTag>} running keyed by issue; `item` is the issue or pull request that runs
 * @param {LoopState} [state] state.waiting is the issues that waited on the last poll, kept between polls
 * @returns {Promise<number[]>} the items started
 */
export async function tick(deps, running, state = loopState()) {
  const started = await tickTargets({ ...deps, maxParallel: () => deps.cfg.maxParallel }, [{ ...deps, running }], state);
  return started.map((s) => s.item);
}

/**
 * Whether worktree n is finished, as far as a read of the repo tells: yes when n is neither an open issue nor an open
 * pull request; no when it is an open pull request, or an open issue with one on its factory branch.
 * @param {number} n @param {Snapshot} snapshot @param {Config} cfg
 * @returns {boolean | null} null when the read cannot tell: an open issue without an open pull request
 */
function finishedByRead(n, { pulls, openIssues }, cfg) {
  if (pulls.some((p) => p.number === n)) return false;
  if (!openIssues.includes(n)) return true;
  return pulls.some((p) => issueOfBranch(p.headRef ?? '') === n && same(p.headRepo, cfg.repo)) ? false : null;
}

/**
 * Removes the worktree an issue about to run still has from finished work, so the run starts on a new one.
 * Calls gh.isFinished when the read cannot tell; throws when that or the removal fails.
 * @param {Bundle} b @param {number} n @param {Snapshot} snapshot this poll's read
 * @returns {Promise<void>}
 */
async function clearLeftover({ gh, ws, cfg, log = () => {} }, n, snapshot) {
  if (!(await ws?.listWorktrees?.())?.includes(n)) return;
  if (!(finishedByRead(n, snapshot, cfg) ?? await gh.isFinished(cfg, n))) return;
  await ws.removeWorktree(n);
  log(worktreeRemoved(n));
}

/**
 * Removes the worktrees of finished issues; a running one stays. This poll's read tells most of them (finishedByRead);
 * only the rest is asked about, and only when ask is true.
 * Calls gh.isFinished for those; a failure is logged, and thrown only when GitHub is unavailable.
 * @param {{ gh: Partial<Gh>, ws: Partial<Ws>, cfg: Config, log?: (msg: string) => void }} deps
 * @param {Map<number, unknown>} running
 * @param {Snapshot | null} [snapshot] this poll's read; null asks GitHub about every worktree
 * @param {boolean} [ask] whether to ask GitHub about the worktrees the read cannot tell
 * @returns {Promise<boolean>} false when a step failed, so it is to be tried again
 */
export async function cleanup({ gh, ws, cfg, log = () => {} }, running, snapshot = null, ask = true) {
  let ok = true;
  for (const n of await ws.listWorktrees()) {
    if (running.has(n)) continue;
    try {
      const finished = (snapshot && finishedByRead(n, snapshot, cfg)) ?? (ask && await gh.isFinished(cfg, n));
      if (finished) { await ws.removeWorktree(n); log(worktreeRemoved(n)); }
    } catch (e) {
      if (unavailable(e)) throw e;
      log(`#${n} cleanup failed: ${e.message}`);
      ok = false;
    }
  }
  return ok;
}

// Housekeeping asks GitHub about the worktrees it cannot tell from the read on its first poll and every this many.
const ASK_EVERY = 10;

/**
 * What housekeeping keeps of one target between polls: the read it last worked from (null before the first) and when that was asked for, whether the
 * merged comments and the closed stops are still to be looked for and the worktrees still to be asked about (all at the
 * start, and after a failure), and how many reads it saw.
 * @typedef {{ snapshot: Snapshot | null, at: number, merged: boolean, stops: boolean, ask: boolean, polls: number }} Seen
 */

/**
 * After a poll: one target's housekeeping, from what changed since the last read it saw (state.snapshots, state.seen).
 * reportMerged when an open pull request is gone; clearClosedStops when a labelled item or a pull request is gone, whatever
 * its labels were (the stop may be newer than the read), or the last look found some (the next page may hold more).
 * Both also when a run ended since the read before this one: its pull request may have come and gone between two reads.
 * cleanup asks GitHub when a pull request is gone, and every ASK_EVERY reads. Each also runs on the first read, and
 * again after it failed. A poll that read nothing does nothing.
 * Calls gh; a failed call is logged and tried again on the next poll. When GitHub is unavailable, the pause starts
 * (goDown) and the steps left wait for the next read, also when another target's housekeeping found out.
 * @param {{ gh: Partial<Gh>, ws: Partial<Ws>, cfg: Config, log?: (msg: string) => void, factoryLog?: (msg: string) => void }} deps
 *   factoryLog: for the outage line, which is the factory's, not one target's; log when left out
 * @param {Map<number, unknown>} running as tick keeps it
 * @param {LoopState} state
 * @returns {Promise<void>}
 */
export async function housekeeping(deps, running, state) {
  const { cfg, log = () => {}, factoryLog = log } = deps;
  const read = state.snapshots?.get(cfg.target);
  state.seen ??= new Map();
  const seen = state.seen.get(cfg.target) ?? { snapshot: null, at: -Infinity, merged: true, stops: true, ask: true, polls: 0 };
  state.seen.set(cfg.target, seen);
  if (!read || read.snapshot === seen.snapshot) return;
  const before = seen.snapshot, now = read.snapshot;
  /** @param {'items' | 'pulls'} list */
  const gone = (list) => !!before && before[list].some((i) => !now[list].some((j) => j.number === i.number));
  const pullGone = gone('pulls');
  const ranSince = (state.ended?.get(cfg.target) ?? -Infinity) >= seen.at;
  // What is to be done is kept first, so a step that fails or is not reached is done on a later read.
  seen.merged ||= pullGone || ranSince;
  seen.stops ||= pullGone || ranSince || gone('items');
  seen.ask ||= pullGone || seen.polls % ASK_EVERY === 0;
  seen.snapshot = now;
  seen.at = read.at;
  seen.polls++;
  try {
    if (seen.merged && !isDown(state)) seen.merged = !(await reportMerged(deps));
    if (seen.stops && !isDown(state)) seen.stops = await clearClosedStops(deps, running);
    if (!isDown(state) && await cleanup(deps, running, now, seen.ask)) seen.ask = false;
  } catch (e) {
    if (!unavailable(e)) throw e;
    goDown(state, e, cfg.pollSec, factoryLog);
  }
}

/**
 * The housekeeping of every target that is not halted, at the same time, after tickTargets. Nothing on a poll that found
 * GitHub unavailable or was skipped. An outage ends here, with one factory line, once a poll's read and housekeeping
 * both worked: GitHub may answer the read and still refuse the rest, and the waits must then keep growing.
 * @param {Shared} shared onError gets an error out of one target's housekeeping; left out, it is thrown
 * @param {Bundle[]} bundles
 * @param {LoopState} state
 * @returns {Promise<void>}
 */
export async function housekeepTargets(shared, bundles, state) {
  if (isDown(state)) return;
  const { factoryLog = () => {} } = shared;
  await Promise.all(bundles.filter((b) => !b.halted?.()).map(async (b) => {
    try { await housekeeping({ ...b, ws: b.ws ?? {}, factoryLog }, b.running, state); } catch (e) {
      if (!shared.onError) throw e;
      shared.onError(b, e);
    }
  }));
  if (state.outage && !isDown(state)) { state.outage = null; factoryLog(githubBack()); }
}

/**
 * Says on each recently merged factory pull request the factory handed to auto-merge that GitHub merged it:
 * one comment each. The pull request's comments are the only record, so a restart posts nothing twice.
 * Calls gh; a failed call is logged, and thrown only when GitHub is unavailable.
 * @param {{ gh: Partial<Gh>, cfg: Config, log?: (msg: string) => void }} deps
 * @returns {Promise<boolean>} false when a call failed, so it is to be tried again
 */
export async function reportMerged({ gh, cfg, log = () => {} }) {
  let prs;
  try { prs = await gh.listMergedPullRequests(cfg); } catch (e) {
    if (unavailable(e)) throw e;
    log(`could not list merged pull requests: ${e.message}`);
    return false;
  }
  let ok = true;
  for (const pr of prs) {
    const n = issueOfBranch(pr.headRef);
    if (pr.cross || n === null || !thread(pr.comments, cfg).awaitsMergedComment()) continue;
    const body = mergedByAutoMerge(pr.mergeCommit ?? '', pr.mergedAt);
    try { await gh.comment(cfg, pr.number, body); } catch (e) {
      if (unavailable(e)) throw e;
      log(`#${n} could not say it merged: ${e.message}`);
      ok = false;
      continue;
    }
    log(`#${n} merged by auto-merge as ${String(pr.mergeCommit ?? '').slice(0, 7)}`);
  }
  return ok;
}

/**
 * Takes agent:needs-human off closed issues and pull requests: once closed, however, they need nothing from the owner.
 * Items the factory is running are left alone, a pull request too, though `running` keeps it under its issue's number.
 * Calls gh; a failed call is logged, and thrown only when GitHub is unavailable.
 * @param {{ gh: Partial<Gh>, cfg: Config, log?: (msg: string) => void }} deps
 * @param {Map<number, unknown>} running as tick keeps it
 * @returns {Promise<boolean>} true when it is to be tried again: the list failed, or it found some (only the first page
 *   is read, so more may follow)
 */
export async function clearClosedStops({ gh, cfg, log = () => {} }, running) {
  const label = cfg.states.needsHuman;
  let numbers;
  try { numbers = await gh.closedWithLabel(cfg, label); } catch (e) {
    if (unavailable(e)) throw e;
    log(`could not list closed items with ${label}: ${e.message}`);
    return true;
  }
  const labels = itemLabels({ cfg, gh, log });
  const busy = new Set([...running.keys(), ...[...running.values()].map((r) => /** @type {{ item?: number }} */ (r)?.item)]);
  for (const n of numbers) {
    if (busy.has(n)) continue;
    await labels.clearStop(n);
  }
  return numbers.length > 0;
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// The pid in a lock file, when that process is still running; otherwise null.
export function lockHolder(file) {
  let pid;
  try { pid = Number(readFileSync(file, 'utf8').trim()); } catch { return null; }
  return pid && alive(pid) ? pid : null;
}

/**
 * Throws when a running process holds the lock file. A missing lock, or a stale one, is fine.
 * @param {string} file
 */
export function checkLock(file) {
  const pid = lockHolder(file);
  if (pid) throw new Error(`already running (pid ${pid}). If that process is not the factory, delete ${file} and start again.`);
}

export function acquireLock(file) {
  try { writeFileSync(file, String(process.pid), { flag: 'wx' }); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    checkLock(file);
    writeFileSync(file, String(process.pid)); // stale lock from a dead process
  }
  return () => rmSync(file, { force: true });
}

// Refuses to start unless agents can be contained and GitHub writes go out as the right accounts.
/**
 * @param {{ run: Function, gh: Partial<Gh>, ownerGh?: Partial<Gh>, cfg: Config }} deps `gh` is the factory's (the bot's,
 *   when one is set); `ownerGh` the person's own login, checked only when the settings name a bot folder
 * @returns {Promise<void>} throws when bwrap or claude cannot start, the person's gh is not the owner,
 *   or the bot folder's gh is not the bot
 */
export async function preflight({ run, gh, ownerGh, cfg }) {
  if ((await run('bwrap', ['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-net', 'true'])).code !== 0)
    throw new Error('the sandbox cannot start (`bwrap --ro-bind / / --dev /dev --unshare-net true` failed), so agents would run uncontained. See "Getting started" in the README.');
  if ((await run('claude', ['--version'])).code !== 0) throw new Error('the claude CLI is not available.');
  const wrongOwner = (login) => new Error(`gh is logged in as ${login}, not ${cfg.owner}. Set your GitHub login as owner in local.mjs (see "Getting started" in the README).`);
  if (!cfg.botGhDir) {
    const login = await gh.authenticatedLogin();
    if (!same(login, cfg.owner)) throw wrongOwner(login);
    return;
  }
  const bot = botOf(cfg);
  const logIn = `Log in as the bot with \`GH_CONFIG_DIR=${cfg.botGhDir} gh auth login\`, or set bot in local.mjs (see "Getting started" in the README).`;
  // gh fails when the bot folder is not logged in yet, but also when the network or gh itself fails: keep its reason.
  let login;
  try { login = await gh.authenticatedLogin(); } catch (e) {
    throw new Error(`the factory's gh could not tell which login it has, so it may not be logged in as ${bot}: ${e.message}. ${logIn}`);
  }
  if (!same(login, bot)) throw new Error(`the factory's gh is logged in as ${login || 'nobody'}, not ${bot}. ${logIn}`);
  const person = await (ownerGh ?? gh).authenticatedLogin();
  if (!same(person, cfg.owner)) throw wrongOwner(person);
}
