// The factory's own steps (setup, the checks, the push …): the one list that names them, and the one way to run one.
// A step tells the footer and the cockpit what it does in log lines (ADR 0002), and its time goes to steps.jsonl in the
// issue's log folder, so runs can be compared. Not a session log: its name does not end in .json.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { step as stepLine, stepPlan, itemStarted, itemEnded, itemOutput } from './log-lines.mjs';
import { usualMs } from './sessions.mjs';
/** @import { StepReport } from './checks.mjs' */

/**
 * Each step by its name, which is its text in the log (`#12 factory step: push`). record: its name in steps.jsonl, when
 * it is timed. withHeldOut: its text when it runs held-out checks too.
 * The cockpit's table of steps (web/src/model/factoryStep.ts) takes its type from here: a step it lacks fails the typecheck.
 */
export const STEPS = /** @type {const} */ ({
  setup: { record: 'setup' },
  'waiting for a check slot': { record: 'check slot' },
  brakes: {},
  checks: { record: 'checks', withHeldOut: 'checks and held-out checks' },
  'tests on the base': { record: 'testFiles' },
  push: {},
  'pull request': {},
  'auto-merge': { record: 'auto-merge' },
});
/** @typedef {keyof typeof STEPS} StepName */
/** @typedef {{ [K in StepName]: (typeof STEPS)[K] extends { record: string } ? K : never }[StepName]} TimedStepName */

/**
 * What a timed step runs and logs.
 * @template T
 * @typedef {object} TimedStep
 * @property {{ kind: import('./log-lines.mjs').StepKind, items: string[], heldOut?: number }} [runs] the commands or test files, in
 *   order, and how many held-out checks come after them, never what they are; with none of either, no plan is logged
 * @property {true | { commands: string[], heldOut: number }} [usual] tells how long the step usually takes on this target,
 *   from the logs of all its issues: true for all its runs, or only those that ran the same
 * @property {(r: T) => unknown} [ok] whether its result passed; unset, the result's `ok`
 * @property {Record<string, unknown> | ((r: T) => Record<string, unknown>)} [fields] more fields for its record, or made from
 *   its result (not called when the work throws)
 * @property {{ take: <R>(fn: () => Promise<R>, onWait?: () => void) => Promise<R>, waits: () => void, goOn: () => void }} [slot]
 *   runs the step in a slot of `take` (lib/slots.mjs). waits: called when none is free, before the wait's own line.
 *   goOn: called once the step has its slot; when it throws, the slot is free again and the step does not start
 */

/**
 * The factory's steps for one issue.
 * @param {{ log: (msg: string) => void, issueNumber: number, logs: string }} o logs: the issue's log folder
 * @returns `step` logs only a step's line; `timedStep` logs the line and the plan, runs the work and records it; `recordStep`
 *   writes only the record. The last two append to steps.jsonl in `logs`; a write that fails is ignored. No type here: the
 *   inferred one keeps `timedStep` generic.
 */
export function factorySteps({ log, issueNumber, logs }) {
  /** @param {TimedStepName} name @param {number} start @param {boolean} ok @param {Record<string, unknown>} [fields] */
  const write = (name, start, ok, fields = {}) => {
    try {
      mkdirSync(logs, { recursive: true });
      appendFileSync(join(logs, 'steps.jsonl'),
        `${JSON.stringify({ step: STEPS[name].record, start: new Date(start).toISOString(), ms: Date.now() - start, ok, ...fields })}\n`);
    } catch { /* the times are only for comparing runs */ }
  };
  const line = (text) => log(stepLine(issueNumber, 'factory', text));

  /**
   * A step that is only its line, for the footer's row and the cockpit. Never printed.
   * @param {StepName} name
   */
  const step = (name) => line(name);

  /**
   * A step that is only its record in steps.jsonl: it passed, and took no time.
   * @param {TimedStepName} name
   * @param {Record<string, unknown>} fields
   */
  const recordStep = (name, fields) => write(name, Date.now(), true, fields);

  /**
   * Runs a step: its line, the plan of what it runs, the work, then its record. A throw is recorded as not ok.
   * @template T
   * @param {TimedStepName} name
   * @param {TimedStep<T>} what
   * @param {(report: StepReport) => Promise<T>} work calls the report as it runs what the plan says
   * @returns {Promise<T>} what the work gives; throws what it throws
   */
  async function timedStep(name, { runs, usual, ok: okOf = (r) => /** @type {any} */ (r).ok, fields = {}, slot }, work) {
    const run = async () => {
      const it = STEPS[name];
      line(runs?.heldOut && 'withHeldOut' in it ? it.withHeldOut : name);
      // Right after the step's own line: the cockpit puts the plan on the step that is running.
      if (runs?.items.length || runs?.heldOut) {
        log(stepPlan(issueNumber, { ...runs, usualMs: usual ? usualMs(dirname(logs), it.record, usual === true ? undefined : usual) : null }));
      }
      const start = Date.now();
      let ok = false, more = typeof fields === 'function' ? {} : fields;
      try {
        const r = await work({
          started: (item) => log(itemStarted(issueNumber, item)),
          ended: (item, passed) => log(itemEnded(issueNumber, item, passed)),
          line: (text) => log(itemOutput(issueNumber, text)),
        });
        ok = Boolean(okOf(r));
        if (typeof fields === 'function') more = fields(r);
        return r;
      } finally { write(name, start, ok, more); }
    };
    if (!slot) return run();
    const asked = Date.now();
    let waited = false;
    return slot.take(() => {
      slot.goOn();
      if (waited) write('waiting for a check slot', asked, true);
      return run();
    }, () => {
      waited = true;
      slot.waits();
      step('waiting for a check slot');
    });
  }

  return { step, timedStep, recordStep };
}
