// Past runs for the cockpit's History (ADR 0011): one issue's sessions and steps split into runs, what each run
// ended in on GitHub, and how long the owner was waited for. Pure, apart from historyList, which reads the log folder.
import { addUp } from './usage.mjs';
import { issueLogs } from './sessions.mjs';
import { thread, isStop, isUsageLimitWait, stopLabel, stoppedStage, pullRequestOf, isPushed, isWriteup, blockersOf } from './thread.mjs';

/** @typedef {NonNullable<ReturnType<typeof import('./sessions.mjs').issueLog>>} IssueLog */
/** @typedef {IssueLog['sessions'][number]} Session */
/** @typedef {IssueLog['steps'][number]} Step */

/**
 * One run of the factory on an issue, from its logs. Times are in ms. `nextAt` is when the issue's next run started,
 * null for its last. `stage` is null when the logs cannot tell (no setup step with a stage, no session): stageOf decides.
 * `limited` tells whether its last session stopped at the usage limit.
 * @typedef {{ issue: number, index: number, startedAt: number, endedAt: number, nextAt: number | null, stage: string | null,
 *   sessions: Session[], steps: Step[], usage: ReturnType<typeof addUp>, limited: boolean }} HistoryRun
 */

/**
 * What a run ended in on GitHub. `stage` on a stop is the one its heading names, null for a stop that did not start;
 * `questions` the texts of a not-clear stop's questions (blockersOf), empty for any other stop.
 * @typedef {{ kind: 'pull request', url: string } | { kind: 'stopped', label: string, stage: string | null, questions: string[] }
 *   | { kind: 'write-up' } | { kind: 'pushed' } | { kind: 'usage limit' } | { kind: 'unknown' }} Outcome
 */

/** The stages a run can have, and the outcome kinds: what the page may filter by. */
export const STAGES = ['implement', 'explore', 'review', 'merge'];
export const OUTCOMES = ['pull request', 'stopped', 'write-up', 'pushed', 'usage limit', 'unknown'];

// The stage a session's name tells. merge and fix run in other stages too, so they tell nothing.
const STAGE_OF = { gate: 'implement', implement: 'implement', explore: 'explore', rework: 'review' };

// Older logs have no stage on the setup step: the first session that tells; only merge or fix sessions → merge.
const stageFrom = (setup, sessions) => {
  if (typeof setup?.stage === 'string') return setup.stage;
  const telling = sessions.find((s) => STAGE_OF[s.name]);
  if (telling) return STAGE_OF[telling.name];
  return sessions.length ? 'merge' : null;
};

/**
 * Splits one issue's sessions and steps into runs, oldest first. Every run times its setup step before its first
 * session, so a run starts at each setup step, and the steps and sessions after it belong to it. A session with
 * seq 1 starts a run too when the run so far already had one (older logs, without setup steps).
 * @param {number} issue
 * @param {IssueLog} log
 * @returns {HistoryRun[]} empty when the log has nothing
 */
export function runsOf(issue, log) {
  // Steps first, so a setup step and a session in the same ms keep their order: the setup comes before.
  /** @type {{ step?: Step, session?: Session, at: number, end: number }[]} */
  const events = [
    ...log.steps.map((s) => ({ step: s, at: Date.parse(s.start), end: Date.parse(s.start) + (Number(s.ms) || 0) })),
    ...log.sessions.map((s) => ({ session: s, at: s.at, end: s.at + (s.usage?.durationMs ?? 0) })),
  ];
  const timed = events.filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at);
  /** @type {{ startedAt: number, endedAt: number, sessions: Session[], steps: Step[], hadFirst: boolean }[]} */
  const parts = [];
  for (const e of timed) {
    const cur = parts.at(-1);
    const starts = !cur || e.step?.step === 'setup' || (e.session?.seq === 1 && cur.hadFirst);
    const run = starts ? { startedAt: e.at, endedAt: e.end, sessions: [], steps: [], hadFirst: false } : cur;
    if (starts) parts.push(run);
    if (e.step) run.steps.push(e.step);
    else {
      run.sessions.push(e.session);
      if (e.session.seq === 1) run.hadFirst = true;
    }
    run.endedAt = Math.max(run.endedAt, e.end);
  }
  return parts.map(({ startedAt, endedAt, sessions, steps }, i) => ({
    issue, index: i + 1, startedAt, endedAt, nextAt: parts[i + 1]?.startedAt ?? null,
    stage: stageFrom(steps.find((s) => s.step === 'setup'), sessions),
    sessions, steps, usage: addUp(sessions.map((s) => s.usage)), limited: sessions.at(-1)?.limited === true,
  }));
}

// A factory comment → the outcome it tells; null for one that tells none (auto-merge). A usage-limit wait tells
// `usage limit`, which outcomeOf takes only when no other comment of the run tells more.
/** @returns {Outcome | null} */
const outcomeIn = (body) => {
  const url = pullRequestOf(body);
  if (url) return { kind: 'pull request', url };
  if (isStop(body)) return { kind: 'stopped', label: stopLabel(body), stage: stoppedStage(body), questions: blockersOf(body)?.questions ?? [] };
  if (isWriteup(body)) return { kind: 'write-up' };
  if (isPushed(body)) return { kind: 'pushed' };
  if (isUsageLimitWait(body)) return { kind: 'usage limit' };
  return null;
};

/**
 * What a run ended in, and the text of the comment that told it: the owner's first factory comment that tells an
 * outcome, posted from the run's start until the next run's start. A usage-limit wait counts only when no other comment
 * tells; without any, a run whose last session stopped at the usage limit (older runs, a wait that failed to post) ended
 * in `usage limit` too. A pull request's draft reasons are not read here.
 * @param {Pick<HistoryRun, 'startedAt' | 'nextAt'> & { limited?: boolean }} run
 * @param {{ author: string, body: string, at: string }[]} comments on the issue and its factory pull request, any order
 * @param {string} owner
 * @returns {{ outcome: Outcome, text: string | null }} `unknown` when no such comment was posted then and the run did not
 *   stop at the limit; `text` is null when no comment told the outcome
 */
export function toldOf(run, comments, owner) {
  const until = run.nextAt ?? Infinity;
  const told = thread(comments, owner).factory.map((c) => ({ t: Date.parse(c.at), text: String(c.body) }))
    .filter((c) => c.t >= run.startedAt && c.t < until)
    .sort((a, b) => a.t - b.t)
    .map((c) => ({ outcome: outcomeIn(c.text), text: c.text }))
    .filter((c) => c.outcome);
  const wait = told.find((c) => c.outcome.kind === 'usage limit');
  return told.find((c) => c.outcome.kind !== 'usage limit') ?? wait
    ?? { outcome: run.limited ? { kind: 'usage limit' } : { kind: 'unknown' }, text: null };
}

/**
 * What a run ended in (toldOf, without the text).
 * @param {Pick<HistoryRun, 'startedAt' | 'nextAt'> & { limited?: boolean }} run
 * @param {{ author: string, body: string, at: string }[]} comments
 * @param {string} owner
 * @returns {Outcome}
 */
export const outcomeOf = (run, comments, owner) => toldOf(run, comments, owner).outcome;

/**
 * A run's stage: what its logs tell, else the stage its stop comment names when that is one of STAGES (the CI stop
 * is headed `(CI)`), else merge (a merge run that needed no session).
 * @param {Pick<HistoryRun, 'stage'>} run
 * @param {Outcome} outcome
 * @returns {string}
 */
export const stageOf = (run, outcome) => {
  if (run.stage) return run.stage;
  if (outcome.kind === 'stopped' && outcome.stage && STAGES.includes(outcome.stage)) return outcome.stage;
  return 'merge';
};

/**
 * The spans in which an open item carried the needs-human label, oldest first, from its label events. A second label
 * while one is on starts no new span; a removal while none is on is left out. Closing the item ends its wait even
 * when the label stays on (a merged pull request, a closed issue); reopening it with the label on waits again.
 * @param {{ issue: number, event: string, at: string }[]} events the needs-human events of the repo, with the
 *   items' `closed` and `reopened` events, any order
 * @param {number} issue the issue or pull request
 * @returns {{ from: number, to: number | null }[]} times in ms; `to` is null while the item still waits
 */
export function waitsOf(events, issue) {
  /** @type {{ from: number, to: number | null }[]} */
  const waits = [];
  const mine = events.filter((e) => e.issue === issue).map((e) => ({ event: e.event, t: Date.parse(e.at) })).sort((a, b) => a.t - b.t);
  let labelled = false, closed = false;
  for (const { event, t } of mine) {
    if (event === 'labeled') labelled = true;
    if (event === 'unlabeled') labelled = false;
    if (event === 'closed') closed = true;
    if (event === 'reopened') closed = false;
    const open = waits.at(-1)?.to === null, waiting = labelled && !closed;
    if (waiting && !open) waits.push({ from: t, to: null });
    if (!waiting && open) waits[waits.length - 1].to = t;
  }
  return waits;
}

/**
 * Every issue's runs under a target's logs folder, newest first, each without its sessions and steps but with
 * how many it had. Reads the folder.
 * @param {string} logsDir the target's logs folder
 * @param {ReturnType<typeof import('./sessions.mjs').logCache>} [cache] keeps each log's parse between calls (issueLogs)
 * @returns {(Omit<HistoryRun, 'sessions' | 'steps'> & { sessionCount: number, stepCount: number })[]} empty when there are no logs
 */
export function historyList(logsDir, cache) {
  return (issueLogs(logsDir, cache) ?? []).flatMap(({ issue, log }) => runsOf(issue, log))
    .sort((a, b) => b.startedAt - a.startedAt)
    .map(({ sessions, steps, ...run }) => ({ ...run, sessionCount: sessions.length, stepCount: steps.length }));
}

/**
 * The comments that tell an issue's runs: those on the issue, and on its factory pull request, which review and merge
 * runs post on. The pull request is the one the owner's newest "Pull request:" comment on the issue names.
 * @template {{ author: string, body: string, at: string, on: number }} C
 * @param {C[]} all every comment of the repo, as listAllIssueComments gives them
 * @param {number} issue
 * @param {string} owner
 * @returns {{ pullRequest: { number: number, url: string } | null, comments: C[] }} pullRequest is null when there is none
 */
export function issueComments(all, issue, owner) {
  const url = thread(all.filter((c) => c.on === issue), owner).pullRequest();
  const number = Number(/\/pull\/(\d+)$/.exec(url ?? '')?.[1] ?? Number.NaN);
  const pullRequest = Number.isInteger(number) ? { number, url } : null;
  return { pullRequest, comments: all.filter((c) => c.on === issue || c.on === pullRequest?.number) };
}
