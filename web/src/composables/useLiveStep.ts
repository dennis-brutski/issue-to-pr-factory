import { computed, type MaybeRefOrGetter, reactive, ref, toValue, watch } from 'vue';
import { canShow, sameStep } from '../model/activity';
import { runKey } from '../stores/cockpit';
import type { Activity, Run, RunStep } from '../types';

/** Which step Live shows of one run, and the ways to change it. */
export type LiveStep = {
  /** The pipeline step that runs now: the run's last one, undefined when it has none or has ended. */
  readonly current: RunStep | undefined;
  /** What the running step does now, thinking included: the run's last activity line, null when nothing runs. */
  readonly entry: Activity | null;
  /** Whether the page follows the run, instead of staying on a picked step. */
  readonly following: boolean;
  /** The step on screen, null when there is none to show. */
  readonly shown: Activity | null;
  /** The place of the shown step in the run's activity, -1 when there is none. */
  readonly index: number;
  /** The shown step's number, from 1. Thinking is not counted. */
  readonly number: number;
  /** How many steps came after the shown one. Thinking is not counted. */
  readonly newer: number;
  /** How long the shown step took in ms: until the next line, thinking included. Null while it is the last. */
  readonly took: number | null;
  /** Stays on a step of the activity. */
  pick(step: Activity): void;
  /** Stays on the step that shows now. */
  stay(): void;
  /** Lets go of the picked step. */
  follow(): void;
};

/**
 * Decides which step Live shows: the last one that is not thinking while it follows the run, or the one the reader
 * picked. A picked step is let go when another run shows, the run ends, the step has left the activity, or it is thinking.
 * Call it in a component's setup.
 * @param run the run on screen, undefined when there is none
 * @returns the decision, kept up to date
 */
export function useLiveStep(run: MaybeRefOrGetter<Run | undefined>): LiveStep {
  const picked = ref<{ run: string; step: Activity } | null>(null);
  const activity = computed(() => toValue(run)?.activity ?? []);
  const current = computed(() => {
    const r = toValue(run);
    return r?.status === 'running' ? r.steps.at(-1) : undefined;
  });

  const pickedAt = computed(() => {
    const r = toValue(run);
    const p = picked.value;
    if (!r || !p || !current.value || p.run !== runKey(r)) return -1;
    return activity.value.findIndex((a) => canShow(a) && sameStep(a, p.step));
  });
  // A pick that cannot show is dropped, so it does not come back with its run.
  watch(() => picked.value !== null && pickedAt.value < 0, (lost) => { if (lost) picked.value = null; });

  const following = computed(() => pickedAt.value < 0);
  const index = computed(() => {
    if (!following.value) return pickedAt.value;
    return current.value ? activity.value.findLastIndex(canShow) : -1;
  });
  const shown = computed(() => activity.value[index.value] ?? null);

  function pick(step: Activity) {
    const r = toValue(run);
    if (r) picked.value = { run: runKey(r), step };
  }

  return reactive({
    current,
    entry: computed(() => (current.value ? activity.value.at(-1) ?? null : null)),
    following,
    shown,
    index,
    number: computed(() => activity.value.slice(0, index.value + 1).filter(canShow).length),
    newer: computed(() => (shown.value ? activity.value.slice(index.value + 1).filter(canShow).length : 0)),
    took: computed(() => {
      const next = shown.value && activity.value[index.value + 1];
      return shown.value && next ? next.at - shown.value.at : null;
    }),
    pick,
    stay: () => { if (following.value && shown.value) pick(shown.value); },
    follow: () => { picked.value = null; },
  });
}
