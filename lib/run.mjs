import { join } from 'node:path';
import { promptInput } from './eligibility.mjs';
import * as say from './comments.mjs';
import { issueOf } from './names.mjs';
import { renderPrompt } from './prompts.mjs';
import { usageOf, usageLine } from './usage.mjs';
import { logPath, readLog } from './sessions.mjs';
import * as prBody from './pr-body.mjs';
import { usageLimitOf } from './limit.mjs';
import { saveImages, withImages } from './images.mjs';
/** @import { Item } from './github.mjs' */
/** @import { Deps, RunningIssue } from './stages.mjs' */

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

// The protected files an issue lets its run change. A pull request gives none: on every later run a branch
// that changes protected files parks before setup, so only the first implement run needs the list.
/** @type {(item: Pick<Item, 'kind' | 'body'> & Partial<Item>) => string[]} */
export const protectedThatChangeOf = (item) => (item.kind === 'issue' ? prBody.listedPaths(item.body, 'Protected files that change') : []);

// Judges (gate, review, explore) look at the change fresh, without earlier attempts.
const CODE_SESSIONS = ['implement', 'fix', 'rework', 'merge'];

/** A stop that needs the owner: the run parks with this message as its reason. */
export class Park extends Error {}
export const park = (reason) => { throw new Park(reason); };
/** A session failed at the Claude plan's usage limit: no park, the loop waits for the reset and runs the item again. */
export class UsageLimit extends Error {
  constructor(limit) { super('usage limit'); this.limit = limit; }
}

/**
 * Opens one run of `stage` for `item`: the facts its stages share, and `session`, which runs one agent session.
 * Writes nothing and registers nothing until a session starts. The caller sets `dir` (the worktree) before the first session,
 * and adds `running` to deps.runs.
 * @param {Item} item
 * @param {string} stage
 * @param {Deps} deps
 * @param {number} port
 * @returns {{ item: Item, deps: Deps, port: number, p: any, issueNumber: number, target: number, lastStop: string,
 *   dir?: string, start?: { sha: string }, running: RunningIssue, parked: () => boolean,
 *   session: (name: string, vars: any, schema: object, opts?: { readOnly?: boolean, model?: string }) => Promise<any> }}
 *   session: returns the agent's answer. Throws Park when it was stopped, failed, or was read-only and changed the tree,
 *   UsageLimit at the plan's usage limit, and an Error when the factory has halted (deps.halted).
 */
export function openRun(item, stage, deps, port) {
  const { ws, cfg, log = () => {} } = deps;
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
  // Recorded so that after a fatal error the factory can park this run itself (parkRunning).
  /** @type {RunningIssue} */
  const running = { target, stage, parked: false };

  /** @type {ReturnType<typeof openRun>} */
  const ctx = {
    item, deps, port, p, issueNumber, target, lastStop: '', running,
    /** Whether the factory parked this run after a fatal error (parkRunning). */
    parked: () => running.parked,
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
  return ctx;
}
