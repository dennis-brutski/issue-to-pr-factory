import { appendFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promptInput } from './eligibility.mjs';
import * as say from './comments.mjs';
import { issueOf, worktreeFor } from './names.mjs';
import { verifyBranch } from './verify.mjs';
import { protectedPathViolations } from './brakes.mjs';
import { autoMergeRefusal } from './auto-merge.mjs';
import { renderPrompt, schemas } from './prompts.mjs';
import { usageOf, usageLine } from './usage.mjs';
import { logPath, issueTotals, readLog } from './sessions.mjs';
import * as prBody from './pr-body.mjs';
import { fence, list, agentText } from './text.mjs';
import { usageLimitOf } from './limit.mjs';
import { saveImages, withImages } from './images.mjs';
/** @import { Config } from './settings.mjs' */
/** @import { Gh, Item } from './github.mjs' */
/** @import { Ws } from './workspace.mjs' */

/**
 * What a run needs from the factory. Tests pass fakes with only the gh and ws methods they use.
 * @typedef {{ cfg: Config, gh: Partial<Gh>, ws: Partial<Ws>, runAgent: Function, runSetup: Function, runChecks: Function,
 *   runTestFiles?: Function, log?: (msg: string) => void, factoryCommit?: string, root?: string, planUsage?: () => Promise<unknown>,
 *   stoppers?: Map<number, (reason?: string) => void>, checkSlots?: <T>(fn: () => Promise<T>, onWait?: () => void) => Promise<T>,
 *   halted?: () => string | null, runs?: Map<number, RunningIssue>, downloadImage?: (link: string) => Promise<Uint8Array> }} Deps
 *   runs: each run from its start until it ends, under its issue number, so parkRunning can park it after a fatal error
 *   stoppers: while an issue's session runs, a function under its number that stops the session (the footer's `k`);
 *     given a reason (a fatal factory error), the run parks with that reason instead of "stopped by you"
 *   halted: after a fatal factory error, its message; a run then starts no more sessions and parks with it
 *   downloadImage: fetches one image attached to an issue (lib/images.mjs); unset, the prompt keeps the links as they are
 *   checkSlots: lets only cfg.maxParallelChecks check runs go at once across the factory's runs (lib/slots.mjs); unset, they never wait
 */

/**
 * A run in deps.runs. target: the item that was labelled. parked: parkRunning has parked it (or is doing so: `parking`).
 * keepInProgress: its needs-human label failed, so in-progress stays on in its place.
 * @typedef {{ target: number, stage: string, parked: boolean, parking?: Promise<void>, keepInProgress?: boolean }} RunningIssue
 */

// A step that runs this long gets a line in the log, then one again every LONG_STEP_AGAIN_MS while it runs.
// cfg.longStepMs ([first, again]) overrides both, for tests.
const LONG_STEP_MS = 2 * 60_000, LONG_STEP_AGAIN_MS = 5 * 60_000;
// 45s, 2m, 7m: how long a step has run, for its long-step line.
const ran = (ms) => (ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60_000)}m`);

// Logs each step of a session, and a long-step line while one step runs long. stop() ends the timer.
function stepLog(log, tag, name, cfg) {
  const [first, again] = cfg.longStepMs ?? [LONG_STEP_MS, LONG_STEP_AGAIN_MS];
  let timer;
  const later = (step, waited, wait) => {
    timer = setTimeout(() => {
      log(`${tag} ${name} · ⏳ ${ran(waited + wait)} on: ${step}`);
      later(step, waited + wait, again);
    }, wait);
  };
  return {
    step: (step) => { clearTimeout(timer); log(`${tag} ${name} step: ${step}`); later(step, 0, first); },
    stop: () => clearTimeout(timer),
  };
}

// What the factory does between sessions, for the footer's row (lib/screen.mjs). Never printed.
const factoryStep = (log, issueNumber, text) => log(`#${issueNumber} factory step: ${text}`);

// A test file's name: a.test.js, a.spec.ts, a_test.py, test_a.py.
const TEST_NAME = /^test_|[._-](test|spec)s?\./i;

// The test files an issue lists under "## Tests that change".
export const testsThatChange = (body) => prBody.listedPaths(body, 'Tests that change');

// The protected files an issue lets its run change. A pull request gives none: on every later run a branch
// that changes protected files parks before setup, so only the first implement run needs the list.
/** @type {(item: Pick<Item, 'kind' | 'body'> & Partial<Item>) => string[]} */
export const protectedThatChangeOf = (item) => (item.kind === 'issue' ? prBody.listedPaths(item.body, 'Protected files that change') : []);

// The test files that may change for this item: from the issue's body, or from the factory's part of the pull request's.
/** @type {(item: Item) => string[]} */
const testsThatChangeOf = (item) => (item.kind === 'pr' ? prBody.parse(item.body).testsThatChange : testsThatChange(item.body));

// The model for the first implement session. A cheaper one only drafts simple issues away from
// protected files, and never after a stop. Review and every fix stay on cfg.model.
/** @param {Pick<Config, 'model' | 'simpleModel'> & Partial<Config>} cfg */
export function implementModel(gate, cfg, { lastStop = '' } = {}) {
  const simple = cfg.simpleModel && gate.difficulty === 'simple' && !lastStop
    && !protectedPathViolations((gate.files ?? []).map((path) => ({ status: 'M', path })), cfg).length;
  return simple ? cfg.simpleModel : cfg.model;
}

// Whether the gate's answer lets a run go on: { go: true, model } for the first draft, or { go: false, reason }.
// Any contradiction, a claim the code shows is wrong or a score of 1 means something would be guessed,
// whatever the confidence. Unclear claims do not stop it. An older gate's answer has no lists and no scores.
/** @param {Pick<Config, 'model' | 'simpleModel' | 'confidenceThreshold'> & Partial<Config>} cfg */
export function gateDecision(gate, cfg, { lastStop = '' } = {}) {
  const contradictions = safe(gate.contradictions), missing = safe(gate.missing);
  const wrongClaims = (gate.claims ?? []).filter((c) => c.verdict === 'wrong')
    .map((c) => `${agentText(c.claim)}: ${agentText(c.evidence)}`);
  const lowScore = gate.scores && [gate.scores.clarity, gate.scores.size, gate.scores.checkable].includes(1);
  if (gate.confidence < cfg.confidenceThreshold || contradictions.length || wrongClaims.length || lowScore) {
    const questions = say.gateQuestions(gate.questions); // an older gate's plain strings keep their bulleted list
    return { go: false, reason: say.reasons.notClear(gate.confidence, cfg.confidenceThreshold, questions.text,
      list(contradictions), list(missing), gate.scores, questions.coded, list(wrongClaims)) };
  }
  return { go: true, model: implementModel(gate, cfg, { lastStop }) };
}

// Judges (gate, review, explore) look at the change fresh, without earlier attempts.
const CODE_SESSIONS = ['implement', 'fix', 'rework', 'merge'];

// Why the last run stopped: the newest factory park comment that is not older than the last push,
// which is the newest factory comment that is not a stop (lib/comments.mjs).
/** @type {(item: Pick<Item, 'comments'> & Partial<Item>, cfg: Pick<Config, 'owner'> & Partial<Config>) => string} */
export const lastStopReason = (item, cfg) => say.lastStop(item.comments, cfg.owner);

// For the code-changing sessions, after a run kept what a stopped run left (keepLeftovers).
// Named by sha, not as the newest commit: the base merge, or a resolved conflict, may come after it.
const keptNote = (sha) => `Commit ${sha.slice(0, 7)} is unfinished work from a stopped run that the factory committed as it was. Check it and finish it; do not trust it.`;

class Park extends Error {}
const park = (reason) => { throw new Park(reason); };
// A pull request left a draft: a stop on GitHub as any park, but the run is done; the terminal shows the link and why.
class Draft extends Park {
  constructor(reason, url, flags) { super(reason); this.url = url; this.flags = flags; }
}
const parkDraft = (reason, url, flags) => { throw new Draft(reason, url, flags); };
// A run the factory parked after a fatal error (parkRunning) that still got as far as its result (a push, a pull request):
// it records no success on GitHub (no done label, no auto-merge, the trigger stays except implement's), since the park stands.
class Pushed extends Park {
  constructor(detail) { super('the factory parked it after a fatal error'); this.detail = detail; }
}
/** Throws Pushed with the run's result when the factory parked the run (parkRunning); call it before a stage records success. */
const stopIfParked = (ctx, detail) => { if (ctx.parked()) throw new Pushed(detail); };
// A session failed at the Claude plan's usage limit: no park, the loop waits for the reset and runs the item again.
class UsageLimit extends Error {
  constructor(limit) { super('usage limit'); this.limit = limit; }
}
// Command output folded away on GitHub, still in full for the agents that read the park comment.
const folded = (text) => {
  const n = String(text).replace(/\n+$/, '').split('\n').length;
  return `<details><summary>Output (${n} ${n === 1 ? 'line' : 'lines'})</summary>\n\n${fence(text)}\n\n</details>`;
};
// Appends one of the factory's own steps (setup, a check run, testFiles, the wait for a check slot) to steps.jsonl
// in the issue's log folder, so runs can be compared. Not a session log: its name does not end in .json.
// A write that fails is ignored.
function stepTime(logs, step, start, ok) {
  try {
    mkdirSync(logs, { recursive: true });
    appendFileSync(join(logs, 'steps.jsonl'), `${JSON.stringify({ step, start: new Date(start).toISOString(), ms: Date.now() - start, ok })}\n`);
  } catch { /* the times are only for comparing runs */ }
}
// Runs fn and times it as `step`; okOf says whether its result passed. A throw counts as not ok.
async function timed(logs, step, fn, okOf = (r) => r.ok) {
  const start = Date.now();
  let ok = false;
  try { const r = await fn(); ok = Boolean(okOf(r)); return r; } finally { stepTime(logs, step, start, ok); }
}
// What every session of this issue used so far, over all runs, from its log folder (lib/sessions.mjs). Null when there are no logs.
// A local run has no cost: the footer shows the token counts instead.
/** @param {string} dir @param {Config} cfg */
function agentUse(dir, cfg) {
  const t = issueTotals(dir);
  return t && { ...t, local: Boolean(cfg.localRun) };
}
// The facts the pull request's footer is built from (lib/pr-body.mjs).
/** @param {Deps} deps */
const footerFacts = ({ cfg, factoryCommit }, issueNumber, confidence, logs, { model, difficulty }) => ({
  factory: factoryCommit, model: cfg.model, gateModel: cfg.gateModel, implementModel: model, difficulty, confidence,
  use: agentUse(logs, cfg), logs: `runs/${cfg.target}/logs/${worktreeFor(issueNumber)}/`,
});

/**
 * Runs one stage for one item: sessions, checks, push, labels and comments on GitHub.
 * A session that hit the Claude plan's usage limit ends the run with `limit` set (lib/limit.mjs) and no park:
 * no comment, no needs-human label, the trigger label stays.
 * @param {Item} item
 * @param {string} stage
 * @param {Deps} deps
 * @param {number} port
 * @returns {Promise<{ outcome: string, detail?: string, limit?: { type: string | null, resetsAt: number | null } }>}
 */
export async function runItem(item, stage, deps, port) {
  const { gh, ws, cfg, log = () => {} } = deps;
  const target = item.number; // labels and comments go on the item that was labelled
  const issueNumber = issueOf(item);
  const p = ws.paths(issueNumber);
  let seq = 0;
  // The issue's attached images, saved once per run before its first session: only from the trusted text
  // the prompt gets (the body and the owner's comments). Never stops the run: saveImages never throws.
  let images = null;
  const imagesOf = () => (images ??= item.kind !== 'issue' || !deps.downloadImage ? Promise.resolve(new Map())
    : (async () => {
      const trusted = promptInput(item, cfg);
      const saved = await saveImages([trusted.body, ...trusted.comments], join(p.logs, 'images'), deps.downloadImage);
      const files = [...saved.values()].filter((r) => r.file).length;
      if (saved.size) log(`#${issueNumber} saved ${files} of ${saved.size} attached images for the agents`);
      return saved;
    })());

  const ctx = {
    item, deps, port, p, issueNumber, target, lastStop: '',
    /** Whether the factory parked this run after a fatal error (parkRunning). */
    parked: () => running.parked,
    /**
     * @param {string} name
     * @param {any} vars
     * @param {object} schema
     * @param {{ readOnly?: boolean, model?: string }} [opts]
     */
    session: async (name, vars, schema, { readOnly = false, model } = {}) => {
      const halted = deps.halted?.();
      if (halted) throw new Error(halted); // the factory is wrapping up after a fatal error: the run parks with it
      const before = readOnly ? await ws.headInfo(ctx.dir) : null;
      // A reply like `1a` reaches every session, the gate too, as the question and the chosen option,
      // read against the newest not-clear stop before that reply.
      const all = item.comments ?? [];
      const expanded = all.map((c) => (c.body.startsWith('🏭') ? c : { ...c, body: say.expandAnswers(c.body, say.lastNotClear(all, cfg.owner, c.at)) }));
      const input = promptInput({ ...item, comments: expanded }, cfg, vars.since ?? null);
      const saved = await imagesOf(); // the agent Reads the saved file named in place of its link
      const body = withImages(input.body, saved), comments = input.comments.map((c) => withImages(c, saved));
      const prompt = renderPrompt(name, {
        number: issueNumber, branch: p.branch, base: cfg.baseBranch, title: input.title, body: body || '(empty)',
        comments: comments.length ? comments.map((c) => `- ${c}`).join('\n') : '(none)',
        lastStop: CODE_SESSIONS.includes(name) ? ctx.lastStop : '', writeup: say.lastWriteup(item.comments ?? [], cfg.owner), protectedThatChange: protectedThatChangeOf(item), ...vars,
      }, cfg);
      log(`#${issueNumber} ${name} session started`);
      const logFile = logPath(p.logs, ++seq, name);
      const steps = stepLog(log, `#${issueNumber}`, name, cfg), stop = new AbortController();
      // Called with a reason, the factory stops the session (a fatal error) and the park says that reason.
      let why = null;
      const stopper = (reason) => { why = reason ?? null; stop.abort(); };
      deps.stoppers?.set(issueNumber, stopper);
      let r;
      try {
        r = await deps.runAgent({ cwd: ctx.dir, prompt, schema, readOnly, session: name, cfg: model ? { ...cfg, model } : cfg, port, logFile, onStep: steps.step, signal: stop.signal });
      } finally {
        steps.stop();
        if (deps.stoppers?.get(issueNumber) === stopper) deps.stoppers.delete(issueNumber);
      }
      const text = readLog(logFile); // what the session used; never a reason to park
      const used = text === null ? null : usageLine(usageOf(text), { local: cfg.localRun });
      if (used !== null) log(`#${issueNumber} ${name} session ended${used ? ` · ${used}` : ''}`);
      if (r.stopped) park(why ? say.reasons.factoryError(why) : say.reasons.stoppedByYou(name));
      const changed = async () => readOnly && (!(await ws.isClean(ctx.dir)) || (await ws.headInfo(ctx.dir)).sha !== before.sha);
      // Only claude's own stream says a limit was hit, never the agent's text; a local model has no plan limit.
      const limit = !r.ok && !cfg.localRun ? usageLimitOf(text) : null;
      if (limit) {
        if (await changed()) park(say.reasons.readOnlyChanged(name)); // a read-only session leaves a clean tree for the retry
        throw new UsageLimit(limit);
      }
      if (!r.ok) park(say.reasons.stepFailed(name, r.reason));
      if (await changed()) park(say.reasons.readOnlyChanged(name));
      return r.output;
    },
  };

  await gh.addLabel(cfg, target, cfg.states.inProgress);
  let keepInProgress = false; // a stop whose needs-human label failed: in-progress keeps the item from running again
  // Recorded so that after a fatal error the factory can park this run itself (parkRunning).
  /** @type {RunningIssue} */
  const running = { target, stage, parked: false };
  deps.runs?.set(issueNumber, running);
  try {
    // The workspace checks the clone's config and .git link before each git command.
    ctx.dir = (await ws.ensureWorktree(issueNumber)).dir;
    // These stages start read-only, which a tree that is already dirty would fail, blaming the session.
    // implement, rework and merge keep what a stopped run left (a usage limit, Ctrl-C twice) as a commit,
    // which review, brakes and checks then judge with the rest. A rework judges from the last push, or else from before it (ctx.start).
    // explore only writes up and must not change the branch: it parks on any other uncommitted change.
    if (stage === 'review') ctx.start = await ws.headInfo(ctx.dir);
    const kept = stage !== 'explore' ? await ws.keepLeftovers(ctx.dir) : null;
    if (kept) log(`#${issueNumber} kept uncommitted work from a stopped run as ${kept.slice(0, 7)}`);
    if ((stage === 'explore' || stage === 'implement') && !(await ws.isClean(ctx.dir))) {
      // A base merge left half done (a merge session stopped at the usage limit) is undone; the conflict path below merges again.
      // Without a merge in progress git refuses the abort, and the tree is still dirty: it parks.
      await ws.abortMerge(ctx.dir).catch(() => {});
      if (!(await ws.isClean(ctx.dir))) park(say.reasons.worktreeDirty(p.worktree));
    }
    // A reused worktree may sit on an old base. Merge, never rebase: the branch may already be pushed.
    // review keeps the branch Dennis reviewed; merge does this itself.
    // A conflict is undone for now, so setup never runs on a half-merged tree, and resolved after setup.
    const conflict = (stage === 'explore' || stage === 'implement') && (await ws.mergeBase(ctx.dir)) === 'conflict';
    if (conflict) await ws.abortMerge(ctx.dir);
    // Setup has network. A branch an agent changed earlier could make it install packages of the agent's choosing.
    // Unless the owner approved setup for a commit with exactly these protected files (ADR 0007).
    const before = await verifyBranch(ws, cfg, ctx.dir, { before: 'setup', approvals: say.setupApprovals(item.comments ?? [], cfg.owner) });
    // The park quotes protected paths the agent chose on an earlier run: made safe before it reaches GitHub.
    if (before.park) park(agentText(before.park));
    // The agents' sandbox has no network, so the factory installs dependencies first.
    factoryStep(log, issueNumber, 'setup');
    const setup = await timed(p.logs, 'setup', () => deps.runSetup(ctx.dir, cfg, port, join(p.clone, '.git')));
    if (!setup.ok) park(say.reasons.setupFailed(setup.failed, folded(setup.output), setup));
    if (stage !== 'explore') ctx.lastStop = [lastStopReason(item, cfg), kept && keptNote(kept)].filter(Boolean).join('\n\n');
    // As the merge stage does.
    if (conflict && (await ws.mergeBase(ctx.dir)) === 'conflict') await resolveConflict(ctx);
    return await STAGES[stage](ctx);
  } catch (e) {
    // The trigger label stays and nothing is said here: the loop says it once per wait.
    if (e instanceof UsageLimit) return { outcome: 'stopped at the usage limit', limit: e.limit };
    const reason = e instanceof Park ? e.message : say.reasons.factoryError(e.message);
    // The factory already parked this run after a fatal error, and said why: nothing more on GitHub.
    // A result it still got to (a draft, a push) is kept as it would be after a park of its own:
    // an implement pull request is the result, so its trigger goes; the terminal shows the link.
    if (running.parked) {
      await running.parking;
      keepInProgress = Boolean(running.keepInProgress);
      if ((e instanceof Draft || e instanceof Pushed) && stage === 'implement' && !keepInProgress) await dropTrigger(deps, target, cfg.triggers.implement);
      if (e instanceof Draft) return { outcome: 'done', detail: draftDetail(e) };
      if (e instanceof Pushed) return { outcome: 'done', detail: `${e.detail}\n${e.message}: not marked done` };
      return { outcome: 'parked', detail: reason };
    }
    keepInProgress = await parkOnGitHub({ cfg, gh, log }, issueNumber, target, async (label) => {
      const hasWork = ctx.dir && (await ws.againstBase(ctx.dir, { local: true }).then((b) => b.messages()).catch(() => [])).length > 0;
      return say.stopped(stage, reason, label, hasWork ? p.branch : null, cfg.triggers.review, cfg.triggers.implement);
    });
    // An implement draft is a pull request: the trigger has done its job. Any other stop keeps it, so removing needs-human tries again.
    if (e instanceof Draft && stage === 'implement' && !keepInProgress) await dropTrigger(deps, target, cfg.triggers.implement);
    if (e instanceof Draft) return { outcome: 'done', detail: draftDetail(e) };
    return { outcome: 'parked', detail: reason };
  } finally {
    if (deps.runs?.get(issueNumber) === running) deps.runs.delete(issueNumber);
    if (!keepInProgress) try { await gh.removeLabel(cfg, target, cfg.states.inProgress); } catch (e) { log(`#${issueNumber} could not remove in-progress: ${e.message}`); }
  }
}

/**
 * Parks every run in deps.runs not yet parked, after a fatal factory error: agent:needs-human, then a comment
 * that says the factory hit `message`. The run then records no stop and no success of its own when it ends
 * (a pull request it still opens is linked as usual: see Pushed).
 * Runs between sessions (setup, checks, push) are parked as well as those in a session.
 * A failed gh call is logged; if the label failed, in-progress stays on in its place. Never throws.
 * @param {Pick<Deps, 'cfg' | 'gh' | 'log' | 'runs'>} deps
 * @param {string} message the fatal error's message
 * @returns {Promise<void>}
 */
export async function parkRunning({ cfg, gh, log = () => {}, runs }, message) {
  const reason = say.reasons.factoryError(message);
  const parkOne = async (issueNumber, run) => {
    const keep = await parkOnGitHub({ cfg, gh, log }, issueNumber, run.target,
      async (label) => say.stopped(run.stage, reason, label, null, cfg.triggers.review, cfg.triggers.implement));
    if (keep) run.keepInProgress = true;
  };
  // Marked at once, so a second call or the run's own stop never parks it again; the run waits for `parking` before it ends.
  const todo = [...(runs?.entries() ?? [])].filter(([, run]) => !run.parked);
  for (const [issueNumber, run] of todo) { run.parked = true; run.parking = parkOne(issueNumber, run); }
  await Promise.all(todo.map(([, run]) => run.parking));
}

// Parks a running item on GitHub: needs-human, then a comment saying why. Label first, so a failed comment never
// leaves the item queued again. If the label fails, in-progress stays on in its place (no poll starts an item with
// a state label; recover() re-queues it after a restart), and the comment names in-progress as the label to remove.
// `body(label)` makes the comment. Failures are logged; never throws. Returns whether in-progress must stay.
/** @param {Pick<Deps, 'cfg' | 'gh'> & { log: (msg: string) => void }} deps @param {number} issueNumber @param {number} target @param {(label: string) => Promise<string>} body @returns {Promise<boolean>} */
async function parkOnGitHub({ cfg, gh, log }, issueNumber, target, body) {
  let label = cfg.states.needsHuman, keepInProgress = false;
  try { await gh.addLabel(cfg, target, label); } catch (e) {
    log(`#${issueNumber} could not record the park on GitHub: ${e.message}`);
    label = cfg.states.inProgress; keepInProgress = true;
  }
  try { await gh.comment(cfg, target, await body(label)); } catch (e) { log(`#${issueNumber} could not record the park on GitHub: ${e.message}`); }
  return keepInProgress;
}

// What the terminal shows for a pull request left a draft.
const draftDetail = (e) => `${e.url}\ndraft: it changes files you should check:\n${list(e.flags)}`;

// Removes the trigger once its run is over and the status label is on. A failure is only logged: the run is still done.
/** @param {Deps} deps */
async function dropTrigger({ gh, cfg, log = () => {} }, target, trigger) {
  try { await gh.removeLabel(cfg, target, trigger); } catch (e) { log(`#${target} could not remove ${trigger}: ${e.message}`); }
}

// The pull request a rework or merge runs on.
const prUrl = ({ item, target, deps: { cfg } }) => item.url ?? `https://github.com/${cfg.repo}/pull/${target}`;

// A base merge stopped on a conflict: the merge session resolves it, git's own state decides, never the session's word.
async function resolveConflict(ctx) {
  const w = await ctx.session('merge', {}, schemas.work);
  if (!(await ctx.deps.ws.mergeResolved(ctx.dir))) park(say.reasons.mergeUnresolved(w.detail || w.summary));
}

// Steps shared by every stage that produces commits: nothing left uncommitted,
// the branch passes lib/verify.mjs, the factory's own check run is green, then push.
// A failed check gets one fix session and a read-only review, then all of this again on the new commit;
// a second failure stops. Held-out checks and checks that timed out stop at once.
// Returns { flags, notes, passWithout, fixed }: why the pull request should be a draft, and what it should mention;
// with `since`, only for what changed after it. fixed: what the fix after a failed check did, or null.
// With `base` (a pinned view) and cfg.testFiles set, it also gives passWithout: the branch's new and changed tests that pass on the base's code.
// With `noAutoMerge`, a pull request on auto-merge gets it turned off before the push, so GitHub never merges it unread.
/**
 * @param {{ deps: Deps, dir: string, p: any, port: number, issueNumber: number, item: Item, session: Function }} run
 * @param {{ since?: string | null, base?: { sha: string } | null, noAutoMerge?: boolean }} [opts]
 */
async function verifyAndPush(run, { since = null, base = null, noAutoMerge = false } = {}) {
  const { deps: { gh, ws, cfg, runChecks, runTestFiles, log = () => {}, checkSlots = (fn) => fn() }, dir, p, port, issueNumber, item } = run;
  const step = (text) => factoryStep(log, issueNumber, text);
  // Times the wait for a free check slot, when there is one, and then the step itself (`name` in steps.jsonl).
  const inTurn = (text, name, fn, okOf) => {
    const asked = Date.now();
    let waited = false;
    return checkSlots(() => {
      if (waited) stepTime(p.logs, 'check slot', asked, true);
      step(text);
      return timed(p.logs, name, fn, okOf);
    }, () => {
      waited = true;
      log(`#${issueNumber} waits for a free check slot (${cfg.maxParallelChecks} at a time)`);
      step('waiting for a check slot');
    });
  };
  let head, verdict, checks, fixed = null;
  for (;;) {
    step('brakes');
    const ready = await ws.preparePush(dir, p.branch);
    if (ready.refused === 'not-on-branch') park(say.reasons.notOnBranch(p.branch, ready.branch));
    if (ready.refused === 'uncommitted') park(say.reasons.uncommitted());
    head = ready.sha; // what the brakes and checks look at is what gets pushed
    if (ready.reattached) log(`#${issueNumber} HEAD was detached; moved ${p.branch} to ${head.slice(0, 7)}`);
    /** @type {{ park: string | null, flags: string[], notes?: string[] }} */
    verdict = await verifyBranch(ws, cfg, dir, { since, testsThatChange: testsThatChangeOf(item) });
    // Findings quote paths and added lines the agent chose: made safe before they reach GitHub.
    if (verdict.park) park(agentText(verdict.park));
    checks = await inTurn(cfg.heldOutChecks?.length ? 'checks and held-out checks' : 'checks', 'checks', () => runChecks(dir, cfg, port, join(p.clone, '.git'), { inCopy: ws.inCopy })); // held-out checks run in a throwaway copy
    if (!checks.ok && checks.heldOut) { // agents read park comments: keep what the held-out tests check from them
      log(`#${issueNumber} held-out check output:\n${checks.output}`);
      park(say.reasons.heldOutFailed(checks.failed));
    }
    // Refused held-out checks are a factory config error: no fix session can repair it, nor may it see it.
    if (checks.ok || checks.timedOut || checks.failed === 'held-out checks' || fixed) break;
    log(`#${issueNumber} checks failed, starting a fix session`);
    fixed = await fixFailedCheck(run, checks, base);
  }
  if (!checks.ok) park(say.reasons.checkFailed(checks.failed, folded(checks.output)));
  let passWithout = [];
  if (base && cfg.testFiles) {
    // Fakes and contract helpers in testSupport are not tests of their own, nor are helper modules
    // (steps.mjs, helpers.mjs): a file with no tests passes, so only files named as tests run.
    const isSupport = (f) => (cfg.testSupport ?? []).some((d) => f.startsWith(d));
    const isTest = (f) => !isSupport(f) && TEST_NAME.test(basename(f));
    const onBase = await ws.testsOnBase(dir, base.sha, cfg.testDirs ?? [], (files) =>
      inTurn('tests on the base', 'testFiles', () => runTestFiles(dir, cfg, port, join(p.clone, '.git'), files.filter(isTest)), (r) => !r?.timedOut));
    if (onBase?.timedOut) park(say.reasons.checkFailed(onBase.timedOut.failed, folded(onBase.timedOut.output)));
    passWithout = onBase?.passed ?? [];
  }
  step('push');
  if (noAutoMerge && item.kind === 'pr' && item.autoMerge) await gh.disableAutoMerge(cfg, item.number); // throws: no push
  await ws.push(dir, p.branch, head);
  return { flags: safe(verdict.flags), notes: safe(verdict.notes), passWithout, fixed };
}

// The finding a fix session gets for a failed check: the command and the end of its output.
const checkFinding = (checks) => `- The factory's check \`${checks.failed}\` failed on this branch. The end of its output:\n\n${fence(checks.output)}`;

// One fix session for a failed check, then a read-only review of the branch, unless the fix committed nothing
// (a flaky test, say): then the checks just run once more. Parks when the fix cannot finish.
// Returns { failed, fix, review }: the check that failed, the fix's answer, the review's answer or null.
async function fixFailedCheck(run, checks, base) {
  const { deps: { ws }, dir } = run;
  const before = (await ws.headInfo(dir)).sha;
  const fix = await run.session('fix', { findings: checkFinding(checks) }, schemas.work);
  if (fix.status !== 'complete') park(say.reasons.couldNotFixCheck(checks.failed, fix.detail || fix.summary));
  if ((await ws.headInfo(dir)).sha === before) return { failed: checks.failed, fix, review: null };
  const baseSha = (base ?? (await ws.againstBase(dir))).sha;
  const review = await run.session('review', { baseSha }, schemas.review, { readOnly: true });
  return { failed: checks.failed, fix, review };
}

// What the review after a check fix found, made safe: { findings, concerns }. Empty when it was clean or did not run.
const fixedReview = (fixed) => ({
  findings: fixed?.review?.verdict === 'findings' ? safe(fixed.review.findings) : [],
  concerns: safe(fixed?.review?.test_concerns),
});
/**
 * Folds the review answers of one implement run into one outcome.
 * A review after a check fix counts as a review after a fix; its findings start no further fix.
 * @param {{ first: any, afterFix?: any, afterCheckFix?: any }} answers the first review, the review after
 *   the fix (none when the first review started no fix) and the review after a check fix (none when none ran).
 * @returns {{ reviewed: 'clean' | 'clean after fix' | 'findings after fix' | null, findingsAfterFix: string[], concerns: string[] }}
 *   `reviewed` is what auto-merge judges; null when the first review had findings but started no fix.
 *   `concerns` are the test concerns, each listed once; each one makes the pull request a draft.
 *   All text is made safe for GitHub.
 */
export function reviewOutcome({ first, afterFix, afterCheckFix }) {
  const findingsAfterFix = [], concerns = [];
  const add = (list, items) => list.push(...items.filter((x) => !list.includes(x)));
  /** @type {'clean' | 'clean after fix' | 'findings after fix' | null} */
  let reviewed = first.verdict === 'clean' ? 'clean' : null;
  add(concerns, safe(first.test_concerns));
  if (afterFix) {
    reviewed = afterFix.verdict === 'clean' ? 'clean after fix' : 'findings after fix';
    if (afterFix.verdict === 'findings') add(findingsAfterFix, safe(afterFix.findings));
    add(concerns, safe(afterFix.test_concerns));
  }
  if (afterCheckFix) {
    const after = fixedReview({ review: afterCheckFix });
    if (after.findings.length) reviewed = 'findings after fix';
    else if (reviewed === 'clean') reviewed = 'clean after fix';
    add(findingsAfterFix, after.findings);
    add(concerns, after.concerns);
  }
  return { reviewed, findingsAfterFix, concerns };
}
// After a rework or merge whose checks passed only after a fix: says so on the pull request. Returns the review's
// test concerns as reasons for a draft.
async function postCheckFix({ deps: { gh, cfg }, target }, fixed) {
  if (!fixed) return [];
  const { findings, concerns } = fixedReview(fixed);
  await gh.comment(cfg, target, say.checksFixed(fixed.failed, findings));
  return concerns.map((c) => `test concern from the review: ${c}`);
}

// Hands a non-draft implement pull request to GitHub's auto-merge when autoMergeRefusal
// (lib/auto-merge.mjs) finds no reason against it. Never parks. Returns what to add to the log line.
/** @param {{ deps: Deps, target: number }} ctx */
async function autoMerge({ deps: { gh, cfg }, target }, pr, difficulty, reviewed, passWithout = []) {
  const no = (why) => `not auto-merged: ${why}`;
  const facts = { heldOutChecks: cfg.heldOutChecks, testFiles: cfg.testFiles, isDraft: pr.isDraft, passWithout, difficulty, reviewed };
  const before = autoMergeRefusal(facts);
  if (before) return no(before);
  let lines;
  try {
    const size = await gh.pullRequestSize(cfg, pr.number);
    lines = size.additions + size.deletions;
  } catch (e) { return no(`could not read its size: ${e.message}`); }
  const refusal = autoMergeRefusal({ ...facts, lines });
  if (refusal) return no(refusal);
  try {
    await gh.autoMerge(cfg, pr.number);
  } catch (e) {
    await gh.comment(cfg, target, say.autoMergeFailed(pr.url, e.message));
    return no('the merge call failed');
  }
  await gh.comment(cfg, target, say.autoMerged(pr.url, { reviewed, lines }));
  await gh.comment(cfg, pr.number, say.autoMergedOnPull({ reviewed, lines }));
  return 'handed to auto-merge';
}

// The existing tests the sessions changed or deleted, as they reported them. An answer without the field has none.
const testChanges = (...answers) => answers.flatMap((a) => a?.test_changes ?? [])
  .map((c) => ({ file: agentText(c.file), test: agentText(c.test), reason: agentText(c.reason) }));
// Agent text in a list, made safe for GitHub.
const safe = (items) => (items ?? []).map(agentText);
const STAGES = {
  async explore(ctx) {
    const { deps: { gh, cfg }, target } = ctx;
    const out = await ctx.session('explore', {}, schemas.explore, { readOnly: true });
    await gh.comment(cfg, target, say.explore(out.writeup, out.easy_to_undo, out.small_reach));
    if (!(out.easy_to_undo && out.small_reach))
      park(say.reasons.needsDecision(cfg.triggers.explore, cfg.triggers.implement));
    stopIfParked(ctx, 'explore found it safe; not queued for implement');
    await gh.removeLabel(cfg, target, cfg.triggers.explore);
    await gh.addLabel(cfg, target, cfg.triggers.implement);
    return { outcome: 'promoted', detail: 'explore found it safe; queued for implement' };
  },

  async implement(ctx) {
    const { deps: { gh, ws, cfg }, dir, p, target, issueNumber, item } = ctx;
    // The gate judges the issue's claims at this pinned commit, since the branch may hold an earlier run's work;
    // the review diffs against the same commit, not the clone's origin ref.
    const base = await ws.againstBase(dir);
    const g = await ctx.session('gate', { baseSha: base.sha }, schemas.gate, { readOnly: true, model: cfg.gateModel }); // unset: cfg.model
    const decision = gateDecision(g, cfg, { lastStop: ctx.lastStop });
    if (!decision.go) park(decision.reason);
    const { model } = decision; // only the first draft; review and fix stay on cfg.model
    const w = await ctx.session('implement', {}, schemas.work, { model });
    if (w.status !== 'complete') park(say.reasons.couldNotFinish(w.detail || w.summary));
    if (!(await base.changes()).length) park(say.reasons.noChanges());

    const r = await ctx.session('review', { baseSha: base.sha }, schemas.review, { readOnly: true });
    let f = null, r2 = null;
    if (r.verdict === 'findings' && r.findings.length) {
      f = await ctx.session('fix', { findings: r.findings.map((x) => `- ${x}`).join('\n') }, schemas.work);
      if (f.status !== 'complete') park(say.reasons.couldNotFix(f.detail || f.summary));
      // The fix is always reviewed again. Findings again are a note in the body for you: no second fix, no draft, never a park.
      r2 = await ctx.session('review', { baseSha: base.sha }, schemas.review, { readOnly: true });
    }

    const { flags, notes, passWithout, fixed } = await verifyAndPush(ctx, { base });
    // Test concerns are for you, not the fix session; each one makes the pull request a draft.
    const { reviewed, findingsAfterFix, concerns } = reviewOutcome({ first: r, afterFix: r2, afterCheckFix: fixed?.review });
    const violations = [...flags, ...concerns.map((c) => `test concern from the review: ${c}`)];
    const body = prBody.render({
      issueNumber, warnings: violations, testsThatChange: testsThatChange(item.body), summary: agentText(w.summary), notes, testChanges: testChanges(w, f, fixed?.fix), reviewFindingsAfterFix: findingsAfterFix, testsPassWithout: passWithout,
      checks: cfg.checks, checksNote: fixed ? say.checksAfterFix(fixed.failed) : '', footer: footerFacts(ctx.deps, issueNumber, g.confidence, p.logs, { model, difficulty: g.difficulty }),
    });
    factoryStep(ctx.deps.log ?? (() => {}), issueNumber, 'pull request');
    let pr = await gh.findPullRequest(cfg, p.branch);
    if (!pr) pr = await gh.openPullRequest(cfg, { branch: p.branch, title: item.title, body, draft: violations.length > 0 });
    else { // always: the issue may have changed since the body was written
      await gh.updatePullRequestBody(cfg, pr.number, body);
      if (violations.length && !pr.isDraft) await gh.setDraft(cfg, pr.number, true);
    }
    await gh.comment(cfg, target, say.pullRequest(pr.url));
    if (violations.length) parkDraft(say.reasons.draft(pr.url, list(violations)), pr.url, violations);
    stopIfParked(ctx, pr.url);
    if (cfg.autoMerge) factoryStep(ctx.deps.log ?? (() => {}), issueNumber, 'auto-merge');
    const merged = cfg.autoMerge ? await autoMerge(ctx, pr, g.difficulty, reviewed, passWithout) : null;
    await gh.addLabel(cfg, target, cfg.states.done);
    await dropTrigger(ctx.deps, target, cfg.triggers.implement);
    return { outcome: 'done', detail: merged ? `${pr.url} (${merged})` : pr.url };
  },

  async review(ctx) {
    const { deps: { gh, ws, cfg }, dir, target, item } = ctx;
    // What the rework changed is judged from the last push (the pull request's head on GitHub), not the local HEAD:
    // a rework stopped at the usage limit may have left commits that were never pushed, and the retry must judge and push them.
    const before = item.headSha ? { sha: item.headSha } : ctx.start ?? await ws.headInfo(dir), since = say.lastPush(item.comments, cfg.owner);
    // Only your comments are requests; a stop reason alone is not one.
    if (!promptInput(item, cfg, since).comments.length) park(say.NO_NEW_COMMENTS);
    const w = await ctx.session('rework', { since }, schemas.work);
    if (w.status !== 'complete') park(say.reasons.couldNotRework(w.detail || w.summary));
    // The answer is posted only once its commits are pushed: it marks the last push (say.lastPush),
    // so posted before a push that then stopped, every retry would find no new comments.
    if ((await ws.headInfo(dir)).sha === before.sha) { // answered without changing anything
      await gh.comment(cfg, target, say.rework(w.summary));
      stopIfParked(ctx, w.summary);
      await gh.removeLabel(cfg, target, cfg.triggers.review);
      return { outcome: 'done', detail: w.summary };
    }
    // Only what the rework changed: earlier flags are already on the pull request.
    const { flags, fixed } = await verifyAndPush(ctx, { since: before.sha, noAutoMerge: true });
    await gh.comment(cfg, target, say.rework(w.summary));
    const violations = [...flags, ...(await postCheckFix(ctx, fixed))];
    const changes = testChanges(w, fixed?.fix);
    // The body as it is now: it may have been edited since the poll read it.
    if (changes.length) await gh.updatePullRequestBody(cfg, target, prBody.addTestChanges(await gh.pullRequestBody(cfg, target), changes));
    if (violations.length) {
      await gh.setDraft(cfg, target, true);
      parkDraft(say.reasons.reworkDraft(list(violations)), prUrl(ctx), violations);
    }
    stopIfParked(ctx, w.summary);
    await gh.removeLabel(cfg, target, cfg.triggers.review);
    return { outcome: 'done', detail: w.summary };
  },

  async merge(ctx) {
    const { deps: { gh, ws, cfg }, dir, target } = ctx;
    if ((await ws.mergeBase(dir)) === 'conflict') await resolveConflict(ctx);
    const { flags, fixed } = await verifyAndPush(ctx, { noAutoMerge: true });
    await gh.comment(cfg, target, say.merged); // marks the last push: older stops no longer count
    const violations = [...flags, ...(await postCheckFix(ctx, fixed))];
    const changes = testChanges(fixed?.fix);
    if (changes.length) await gh.updatePullRequestBody(cfg, target, prBody.addTestChanges(await gh.pullRequestBody(cfg, target), changes));
    if (violations.length) {
      await gh.setDraft(cfg, target, true);
      parkDraft(say.reasons.mergeDraft(list(violations)), prUrl(ctx), violations);
    }
    stopIfParked(ctx, 'merged the base branch');
    await gh.removeLabel(cfg, target, cfg.triggers.merge);
    return { outcome: 'done', detail: 'merged the base branch' };
  },
};
