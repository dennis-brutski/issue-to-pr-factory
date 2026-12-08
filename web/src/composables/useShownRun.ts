import { computed, type ComputedRef } from 'vue';
import { useRoute } from 'vue-router';
import { useCockpitStore } from '../stores/cockpit';
import type { Run } from '../types';

/**
 * The run Live shows: the one picked with `?run=<n>` or the oldest running one, as the rail lists them first;
 * on `/run/<n>` only that run, running or ended, while the state holds it.
 * Call it in a component's setup.
 * @returns the shown run, undefined when nothing runs or the state does not hold run n
 */
export function useShownRun(): ComputedRef<Run | undefined> {
  const store = useCockpitStore();
  const route = useRoute();
  return computed(() => {
    // On /run/<n> the page shows that run or nothing, never another run under its URL.
    // An ended run keeps its details there, so the owner sees how it ended.
    if (route.name === 'run') return store.state?.runs.find((r) => r.issue === Number(route.params.issue));
    const running = store.runningOldestFirst;
    const picked = Number(route.query.run);
    return running.find((r) => r.issue === picked) ?? running[0];
  });
}
