// A run's sessions and factory steps in rounds, for the pipeline (prototype: pipelineH).
import type { Run, RunStep, StepDetail } from '../types';
import { clock, duration } from './format';

export type ShownStep = {
  name: string;
  kind: 'agent' | 'factory';
  status: 'done' | 'failed' | 'running' | 'next';
  startedAt: number | null;
  seconds: number | null;
  /** What a factory step with commands or test files runs or ran; missing for any other step. */
  detail?: StepDetail;
};

/** A step's time as shown: a clock while it runs, '' while it is still to come. */
export const stepTime = ({ status, seconds }: ShownStep): string =>
  (status === 'next' || seconds == null ? '' : status === 'running' ? clock(seconds) : duration(seconds));

/** Who runs a step, in words. */
export const stepWho = (step: ShownStep): string => (step.kind === 'agent' ? 'agent session' : 'factory step');

/** How a step stands, in words. */
export const stepState = (step: ShownStep): string => (step.status === 'next' ? 'still to come' : step.status);

/** A step's button for a screen reader: its name, kind, state and time. */
export const spokenStep = (step: ShownStep): string => [step.name, stepWho(step), stepState(step), stepTime(step)].filter(Boolean).join(', ');

export type Round = { steps: ShownStep[]; loop: string | null };

const AGENT = 'agent';
const FACTORY = 'factory';

/** Each stage's usual steps. Steps that happen only sometimes (fix, merge on a conflict, auto-merge) are left out. */
const ORDERS: Record<string, [string, ShownStep['kind']][]> = {
  implement: [
    ['setup', FACTORY], ['gate', AGENT], ['implement', AGENT], ['review', AGENT],
    ['brakes', FACTORY], ['checks', FACTORY], ['push', FACTORY], ['pull request', FACTORY],
  ],
  review: [['setup', FACTORY], ['rework', AGENT], ['brakes', FACTORY], ['checks', FACTORY], ['push', FACTORY]],
  merge: [['setup', FACTORY], ['brakes', FACTORY], ['checks', FACTORY], ['push', FACTORY]],
  explore: [['setup', FACTORY], ['explore', AGENT]],
};

/**
 * Factory steps not in the orders, each with the step whose place it takes: the steps after that one are still to
 * come. null for a wait: the step before it keeps its place. Auto-merge is last, after the pull request.
 */
const PLACES: Record<string, string | null> = {
  'checks and held-out checks': 'checks',
  'waiting for a check slot': null,
  'tests on the base': 'checks',
  'auto-merge': 'auto-merge',
};

/**
 * Whether the pipeline can place a factory step.
 *
 * @param {string} name the step's text, as the factory writes it
 * @returns {boolean}
 */
export const knowsStep = (name: string): boolean =>
  name in PLACES || Object.values(ORDERS).some((order) => order.some(([n, kind]) => kind === FACTORY && n === name));

/** Seconds from one `Date.now()` time to another; never negative. */
const secondsBetween = (from: number, to: number): number => Math.max(0, (to - from) / 1000);

/** The steps still to come after the last step with a place (a wait has none), or the whole order when there is none. */
function nextSteps(stage: string, steps: RunStep[]): ShownStep[] {
  const order = ORDERS[stage] ?? [];
  const place = (s: RunStep): string | null => (s.kind === FACTORY && s.name in PLACES ? PLACES[s.name] : s.name);
  const last = steps.findLast((s) => place(s) !== null);
  let from = 0;
  if (last) {
    const at = order.findLastIndex(([name, kind]) => kind === last.kind && name === place(last));
    if (at < 0) return [];
    from = at + 1;
  }
  return order.slice(from).map(([name, kind]) => ({ name, kind, status: 'next', startedAt: null, seconds: null }));
}

/**
 * A run's steps in rounds. A new round starts after a failed step, and when an agent session already in the round
 * starts again. A running run ends with the steps of its stage still to come (`next`); there are none when its last
 * step is not in the stage's usual order.
 *
 * @param {Run} run
 * @param {number} now `Date.now()`, for the time of a running run's last step.
 * @returns {Round[]} empty for an ended run with no steps.
 */
export function rounds(run: Run, now: number): Round[] {
  const running = run.status === 'running';
  const result: Round[] = [];
  let round: Round | null = null;
  run.steps.forEach((step, i) => {
    const isLast = i === run.steps.length - 1;
    const end = isLast ? (running ? now : run.endedAt) : run.steps[i + 1].at;
    const prev = run.steps[i - 1];
    let loop: string | null = null;
    if (prev?.failed) loop = 'checks failed → back to the agent';
    else if (step.kind === AGENT && round?.steps.some((s) => s.kind === AGENT && s.name === step.name)) {
      loop = `another ${step.name} round`;
    }
    if (!round || loop) {
      round = { steps: [], loop };
      result.push(round);
    }
    round.steps.push({
      name: step.name,
      kind: step.kind,
      status: step.failed ? 'failed' : isLast && running ? 'running' : 'done',
      startedAt: step.at,
      seconds: end == null ? null : secondsBetween(step.at, end),
      detail: step.detail,
    });
  });
  if (running) {
    const next = nextSteps(run.stage, run.steps);
    if (result.length) result[result.length - 1].steps.push(...next);
    else if (next.length) result.push({ steps: next, loop: null });
  }
  return result;
}

/**
 * How long a round took: the times of its steps added up. Steps still to come, and steps with no time, count 0.
 *
 * @param {Round} round
 * @returns {number} seconds
 */
export function roundSeconds(round: Round): number {
  return round.steps.reduce((sum, s) => sum + (s.status === 'next' ? 0 : (s.seconds ?? 0)), 0);
}
