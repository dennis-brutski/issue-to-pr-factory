import { defineStore } from 'pinia';
import { computed } from 'vue';
import { changeSetting, pathOf, resetSetting, settings as readSettings } from '../api';
import type { Settings } from '../types';
import { useReadsStore } from './reads';

/** The settings' key in the reads store. */
const KEY = pathOf('GET /api/settings', {});

/**
 * The factory's settings as the server last gave them (`null` before the first read), and why a read failed. Kept in
 * the reads store, so only the last read or write counts.
 */
export const useSettingsStore = defineStore('settings', () => {
  const reads = useReadsStore();
  const entry = computed(() => reads.entries[KEY]);
  /** The settings, or null before the first read; setting them keeps them as if read. */
  const settings = computed({
    get: () => (entry.value?.data ?? null) as Settings | null,
    set: (data: Settings | null) => reads.put(KEY, data),
  });
  const error = computed(() => entry.value?.error ?? null);
  /** The idle limit in minutes, for "Since last step"; null when the settings are not read yet. */
  const idleMin = computed((): number | null => {
    const value = settings.value?.settings.find((x) => x.key === 'sessionIdleMin')?.value;
    return typeof value === 'number' ? value : null;
  });

  /** Reads every setting from the server. A failure keeps the last settings and sets `error`. */
  function load() {
    return reads.read(KEY, readSettings);
  }

  /**
   * Changes one setting on the server.
   * @returns null when it worked, else the server's reason; the settings stay as they were then
   */
  async function change(key: string, value: unknown): Promise<string | null> {
    const r = await changeSetting(key, value);
    if (!r.ok) return r.error;
    reads.put(KEY, r.answer);
    return null;
  }

  /**
   * Takes the page's change of a setting back.
   * @returns null when it worked, else the server's error
   */
  async function reset(key: string): Promise<string | null> {
    const r = await resetSetting(key);
    if (!r.ok) return r.error;
    reads.put(KEY, r.answer);
    return null;
  }

  return { settings, error, idleMin, load, change, reset };
});
