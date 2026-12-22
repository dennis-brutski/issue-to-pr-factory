// What Live shows of a pipeline step the reader opened: what a session decided, what a factory step ran, or what a step still to come will do.
import type { Activity, RunSteps } from '../types';
import { loggedChecks, sentenceOf, type StepView, stepView } from './factoryStep';
import { sessionSentence, timelineOf, type TimelineRow } from './history';
import type { ShownStep } from './rounds';

/** The factory's steps with commands or test files, by their name in the pipeline: their name in steps.jsonl. */
const LOGGED: Record<string, string> = {
  setup: 'setup', checks: 'checks', 'checks and held-out checks': 'checks', 'tests on the base': 'testFiles',
};
const loggedName = (step: ShownStep) => (Object.hasOwn(LOGGED, step.name) ? LOGGED[step.name] : null);

/** Whether something logged at `at` belongs to a step: from its start until the next step's. */
const within = (step: ShownStep, at: number): boolean =>
  step.startedAt !== null && at >= step.startedAt && at <= Math.round(step.startedAt + (step.seconds ?? 0) * 1000);

/**
 * Whether the step area needs the run's logs for a step: for a finished session, and for a finished factory step with
 * commands or test files whose activity line is gone.
 * @param step the step
 * @param entry its line in the activity, null when it has none
 * @returns false for a step still to come
 */
export const needsLogs = (step: ShownStep, entry: Activity | null): boolean =>
  step.status !== 'next' && (step.kind === 'agent' || (entry === null && loggedName(step) !== null));

/**
 * What a finished session did, with the words of the History page.
 * @param logs what the run's logs say
 * @param step the session's step in the pipeline; its name can come several times, so its time decides
 * @returns its row of the timeline, `ended` false for one without a result; null when the logs do not have it
 */
export function sessionOf(logs: RunSteps, step: ShownStep): (TimelineRow & { ended: boolean }) | null {
  const session = logs.sessions.find((s) => s.name === step.name && within(step, s.at));
  return session ? { ...timelineOf({ sessions: [session], steps: [], waits: [] })[0], ended: session.output !== null } : null;
}

/** The factory step's line in steps.jsonl, or undefined. */
const loggedStep = (logs: RunSteps | null, step: ShownStep) =>
  logs?.steps.find((s) => s.step === loggedName(step) && within(step, Date.parse(s.start)));

/**
 * Whether the logs have what a step needs of them.
 * @param logs what the run's logs say, null before they are read
 * @param step the step
 * @returns {boolean}
 */
export const inLogs = (logs: RunSteps | null, step: ShownStep): boolean =>
  logs !== null && (step.kind === 'agent' ? sessionOf(logs, step) !== null : loggedStep(logs, step) !== undefined);

/**
 * What the step area shows of a finished factory step: its commands or test files, as its activity line has them, else
 * as the logs do, else its sentence.
 * @param step the step
 * @param entry its line in the activity, null when it has none
 * @param logs what the run's logs say, null when they are not read
 * @returns `view` lists what it ran, null when nothing says it; `detail` is what the logs count, '' for nothing
 */
export function factoryText(step: ShownStep, entry: Activity | null, logs: RunSteps | null): { view: StepView | null; sentence: string; detail: string } {
  const sentence = sentenceOf(step.name) ?? step.name;
  if (entry) return { view: entry.detail ? stepView(step.name, entry.detail, 0, false) : null, sentence, detail: '' };
  const logged = loggedStep(logs, step);
  if (!logged) return { view: null, sentence, detail: '' };
  const view = loggedChecks(step.name, logged);
  return { view, sentence, detail: view ? '' : timelineOf({ sessions: [], steps: [logged], waits: [] })[0].detail };
}

/**
 * What a step still to come will do, in a sentence.
 * @param step the step
 * @returns its name when no sentence is known
 */
export const stillToCome = (step: ShownStep): string =>
  (step.kind === 'agent' ? sessionSentence(step.name) : sentenceOf(step.name)) || step.name;
