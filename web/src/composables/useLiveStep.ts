import { computed, type MaybeRefOrGetter, reactive, shallowRef, toValue, watch } from 'vue';
import { canShow, sameStep } from '../model/activity';
import { stepLabel } from '../model/factoryStep';
import type { ShownStep } from '../model/rounds';
import { runKey } from '../stores/cockpit';
import type { Activity, Run, RunStep } from '../types';

/**
 * A step of the pipeline the reader opened, as it was then: what comes later in the run does not change it.
 * `entry` is a factory step's line in the activity, null when it had none any more.
 */
export type OpenedStep = { target: string; issue: number; step: ShownStep; entry: Activity | null };

/** Which step Live shows of one run, and the ways to change it. */
export type LiveStep = {
  /** The pipeline step that runs now: the run's last one, undefined when it has none or has ended. */
  readonly current: RunStep | undefined;
  /** What the running step does now, thinking included: the run's last activity line, null when nothing runs. */
  readonly entry: Activity | null;
  /** Whether the page follows the run, instead of staying on a picked step. */
  readonly following: boolean;
  /** The pipeline step the reader opened, null when none is. */
  readonly opened: OpenedStep | null;
  /** The step of the activity on screen, null when there is none to show, or a pipeline step is open. */
  readonly shown: Activity | null;
  /** The place of the shown step in the run's activity, -1 when there is none. */
  readonly index: number;
  /** The shown step's number, from 1. Thinking is not counted. */
  readonly number: number;
  /** How many steps came after the shown one. Thinking is not counted. */
  readonly newer: number;
  /** How long the shown step took in ms: until the next line, thinking included. Null while it is the last. */
  readonly took: number | null;
  /** Opens a step of the pipeline; the running one follows the run. */
  open(step: ShownStep): void;
  /** Whether a step of the pipeline is the opened one. */
  isOpen(step: ShownStep): boolean;
  /** Stays on a step of the activity. */
  pick(step: Activity): void;
  /** Stays on the step that shows now. */
  stay(): void;
  /** Lets go of the picked step. */
  follow(): void;
};

/**
 * Decides which step Live shows: the last one that is not thinking while it follows the run, or the one the reader
 * picked, in the activity or in the pipeline: one at a time. A pick is let go when another run shows or the run ends, and
 * one of the activity also when the step has left the activity, or it is thinking.
 * Call it in a component's setup.
 * @param run the run on screen, undefined when there is none
 * @returns the decision, kept up to date
 */
export function useLiveStep(run: MaybeRefOrGetter<Run | undefined>): LiveStep {
  /** The one pick: a line of the activity, or an opened step of the pipeline with how many steps the run had then. */
  type Pick = { run: string; startedAt: number } & ({ step: Activity } | { opened: OpenedStep; had: number });
  const picked = shallowRef<Pick | null>(null);
  const activity = computed(() => toValue(run)?.activity ?? []);
  const current = computed(() => {
    const r = toValue(run);
    return r?.status === 'running' ? r.steps.at(-1) : undefined;
  });

  /** The pick while its run is on screen and goes on. */
  const held = computed(() => {
    const r = toValue(run);
    const p = picked.value;
    return r && p && current.value && p.run === runKey(r) && p.startedAt === r.startedAt ? p : null;
  });
  const opened = computed(() => (held.value && 'opened' in held.value ? held.value.opened : null));
  const pickedAt = computed(() => {
    const p = held.value;
    if (!p || !('step' in p)) return -1;
    return activity.value.findIndex((a) => canShow(a) && sameStep(a, p.step));
  });
  // A pick that cannot show is dropped, so it does not come back with its run.
  watch(() => picked.value !== null && !opened.value && pickedAt.value < 0, (lost) => { if (lost) picked.value = null; });

  const following = computed(() => !opened.value && pickedAt.value < 0);
  const index = computed(() => {
    if (!following.value) return pickedAt.value; // -1 with an opened step
    return current.value ? activity.value.findLastIndex(canShow) : -1;
  });
  const shown = computed(() => activity.value[index.value] ?? null);

  function pick(step: Activity) {
    const r = toValue(run);
    if (r) picked.value = { run: runKey(r), startedAt: r.startedAt, step };
  }
  const follow = () => { picked.value = null; };
  function open(step: ShownStep) {
    const r = toValue(run);
    if (!r || step.status === 'running') return follow();
    const entry = activity.value.find((a) => a.session === 'factory' && step.kind === 'factory' && a.text === step.name && a.at === step.startedAt) ?? null;
    picked.value = { run: runKey(r), startedAt: r.startedAt, had: r.steps.length, opened: { target: r.target ?? '', issue: r.issue, step, entry } };
  }
  function isOpen(step: ShownStep): boolean {
    const p = held.value;
    if (!p || !('opened' in p)) return false;
    const { step: mine } = p.opened;
    if (mine.status !== 'next') return step.startedAt === mine.startedAt && step.name === mine.name;
    // One opened before it started is marked where it is now: `checks` may start with held-out ones.
    const same = (s: { name: string; kind: string }) => s.kind === mine.kind && stepLabel(s.name) === mine.name;
    const started = toValue(run)?.steps.slice(p.had).find(same);
    return same(step) && step.startedAt === (started?.at ?? null);
  }

  return reactive({
    current,
    entry: computed(() => (current.value ? activity.value.at(-1) ?? null : null)),
    following,
    opened,
    shown,
    index,
    number: computed(() => activity.value.slice(0, index.value + 1).filter(canShow).length),
    newer: computed(() => (shown.value ? activity.value.slice(index.value + 1).filter(canShow).length : 0)),
    took: computed(() => {
      const next = shown.value && activity.value[index.value + 1];
      return shown.value && next ? next.at - shown.value.at : null;
    }),
    open,
    isOpen,
    pick,
    stay: () => { if (following.value && shown.value) pick(shown.value); },
    follow,
  });
}
