// What Live shows of a pipeline step the reader opened: what a session decided, what a factory step ran, or what a step still to come will do.
import type { RunSteps } from '../types';
import { sentenceOf, type StepView, stepView } from './factoryStep';
import { sessionSentence, timelineOf, type TimelineRow } from './history';
import type { ShownStep } from './rounds';

/** Whether something logged at `at` belongs to a step: from its start until the next step's. */
const within = (step: ShownStep, at: number): boolean =>
  step.startedAt !== null && at >= step.startedAt && at <= Math.round(step.startedAt + (step.seconds ?? 0) * 1000);

/**
 * Whether the step area needs the run's logs for a step: for a finished session only.
 * @param step the step
 * @returns false for a step still to come, and for a factory step: it has what it ran itself
 */
export const needsLogs = (step: ShownStep): boolean => step.status !== 'next' && step.kind === 'agent';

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

/**
 * What the step area shows of a finished factory step: its commands or test files, else its sentence.
 * @param step the step
 * @returns `view` lists what it ran, null for a step that runs none
 */
export const factoryText = (step: ShownStep): { view: StepView | null; sentence: string } =>
  ({ view: step.detail ? stepView(step.name, step.detail, 0, false) : null, sentence: sentenceOf(step.name) ?? step.name });

/**
 * What a step still to come will do, in a sentence.
 * @param step the step
 * @returns its name when no sentence is known
 */
export const stillToCome = (step: ShownStep): string =>
  (step.kind === 'agent' ? sessionSentence(step.name) : sentenceOf(step.name)) || step.name;
