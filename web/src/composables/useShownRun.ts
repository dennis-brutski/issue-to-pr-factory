import { computed, type ComputedRef } from 'vue';
import { useRoute } from 'vue-router';
import { useCockpitStore } from '../stores/cockpit';
import type { Run } from '../types';

/**
 * The run Live shows: the one picked with `?run=<n>` or on `/run/<n>`, or the oldest running one, as the rail lists them first.
 * Call it in a component's setup.
 * @returns the shown run, undefined when nothing runs
 */
export function useShownRun(): ComputedRef<Run | undefined> {
  const store = useCockpitStore();
  const route = useRoute();
  return computed(() => {
    const running = [...store.running].sort((a, b) => a.startedAt - b.startedAt);
    const picked = Number(route.name === 'run' ? route.params.issue : route.query.run);
    return running.find((r) => r.issue === picked) ?? running[0];
  });
}
