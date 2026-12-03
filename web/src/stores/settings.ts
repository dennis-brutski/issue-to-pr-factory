import { defineStore } from 'pinia';
import { changeSetting, resetSetting, settings as readSettings } from '../api';
import type { Settings } from '../types';

/** The factory's settings as the server last gave them (`null` before the first read), and why a read failed. */
export const useSettingsStore = defineStore('settings', {
  state: () => ({
    settings: null as Settings | null,
    error: null as string | null,
  }),
  getters: {
    /** The idle limit in minutes, for "Since last step"; null when the settings are not read yet. */
    idleMin: (s): number | null => {
      const value = s.settings?.settings.find((x) => x.key === 'sessionIdleMin')?.value;
      return typeof value === 'number' ? value : null;
    },
  },
  actions: {
    /** Reads every setting from the server. */
    async load() {
      const r = await readSettings();
      if (r.ok) {
        this.settings = r.answer;
        this.error = null;
      } else this.error = r.error;
    },
    /**
     * Changes one setting on the server.
     * @returns null when it worked, else the server's reason; the settings stay as they were then
     */
    async change(key: string, value: unknown): Promise<string | null> {
      const r = await changeSetting(key, value);
      if (!r.ok) return r.error;
      this.settings = r.answer;
      return null;
    },
    /**
     * Takes the page's change of a setting back.
     * @returns null when it worked, else the server's error
     */
    async reset(key: string): Promise<string | null> {
      const r = await resetSetting(key);
      if (!r.ok) return r.error;
      this.settings = r.answer;
      return null;
    },
  },
});
