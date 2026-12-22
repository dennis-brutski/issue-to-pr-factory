import { type MaybeRefOrGetter, ref, toValue, watch } from 'vue';
import { runKey } from '../stores/cockpit';
import type { Run } from '../types';

/** The old rounds the reader unfolded, by index. */
export type OpenRounds = {
  /** Whether a round was unfolded. */
  has(i: number): boolean;
  /** Folds or unfolds a round. */
  toggle(i: number): void;
  /** Unfolds a round, or keeps the last one unfolded once it is old. */
  keep(i: number): void;
};

/**
 * Which old rounds of a run show their steps. Another run starts with all of them folded.
 * Call it in a component's setup.
 * @param run the run on screen, undefined when there is none
 * @returns the unfolded rounds, and the ways to change them
 */
export function useOpenRounds(run: MaybeRefOrGetter<Run | undefined>): OpenRounds {
  const open = ref(new Set<number>());
  watch(() => { const r = toValue(run); return r && runKey(r); }, () => { open.value = new Set(); });
  return {
    has: (i) => open.value.has(i),
    toggle: (i) => { if (!open.value.delete(i)) open.value.add(i); },
    keep: (i) => { open.value.add(i); },
  };
}
