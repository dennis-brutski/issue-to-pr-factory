import { computed, type ComputedRef } from 'vue';
import { access } from '../api';
import { useReadsStore } from '../stores/reads';
import type { Access } from '../types';

const KEY = '/api/access';

/**
 * The cockpit's addresses from `GET /api/access`, read once and shared by the header and the Access card.
 * They do not change while the factory runs: a read starts only when none answered yet and none is under way.
 * Kept in memory only, like every read. Call it in a component's setup.
 * @returns the addresses, or null before they came; why the last read failed, or null
 */
export function useAccess(): { data: ComputedRef<Access | null>; error: ComputedRef<string | null> } {
  const store = useReadsStore();
  const entry = computed(() => store.entries[KEY]);
  const now = store.entries[KEY];
  if (!now || (now.data === null && !now.loading)) void store.read<Access>(KEY, () => access());
  return {
    data: computed(() => (entry.value?.data ?? null) as Access | null),
    error: computed(() => entry.value?.error ?? null),
  };
}
