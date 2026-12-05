import { defineStore } from 'pinia';
import { ref, watch as follow } from 'vue';
import { useCockpitStore } from './cockpit';

/** What a read answered: its answer, or the status and the error (status 0 when the factory could not be reached). */
export type Told<T> = { ok: true; answer: T } | { ok: false; status: number; error: string };

/** A read of one key; `fresh` asks the server to read gh again (`?fresh=1`). */
export type Reader<T> = (fresh: boolean) => Promise<Told<T>>;

/** What is kept for one key. */
export type Entry = {
  /** The last good answer, or null before one came. */
  data: unknown;
  /** When that answer came, in milliseconds, or null. */
  at: number | null;
  /** Why the last read failed, or null when it did not. */
  error: string | null;
  /** The status of the last failed read, or null. */
  status: number | null;
  /** A read is under way. */
  loading: boolean;
  /** The live state showed a change the data does not have yet. */
  stale: boolean;
};

const empty = (): Entry => ({ data: null, at: null, error: null, status: null, loading: false, stale: false });

/**
 * The answers of the cockpit's reads, by key (the route and its params, like `/api/history/409`), with when each came.
 * Kept in memory only: a full page reload starts empty.
 * When the live state shows a run that has ended, the history list and that issue's history are out of date, and
 * the ones on screen are read again.
 */
export const useReadsStore = defineStore('reads', () => {
  const entries = ref<Record<string, Entry>>({});
  /** The keys on screen, with how to read each and how many components show it. */
  const shown = new Map<string, { read: Reader<unknown>; users: number }>();
  /** The number of the last read started for each key: only its answer counts. */
  const last = new Map<string, number>();
  /** How many times each key was marked out of date: a read sent before the last mark cannot clear it. */
  const marks = new Map<string, number>();

  const entry = (key: string): Entry => (entries.value[key] ??= empty());

  /**
   * Reads a key and keeps the answer. A failure keeps the last data and sets `error` and `status`.
   * @param key the key
   * @param read how to read it
   * @param fresh whether the server reads gh again; always so for a key that is out of date
   */
  async function read<T>(key: string, read: Reader<T>, fresh = false) {
    const n = (last.get(key) ?? 0) + 1;
    last.set(key, n);
    entry(key).loading = true;
    const marked = marks.get(key) ?? 0;
    const told = await read(fresh || entry(key).stale);
    if (last.get(key) !== n) return; // a later read of this key answers instead
    const e = entry(key);
    e.loading = false;
    // An answer to a read sent before the key was last marked out of date is still out of date.
    const stale = e.stale && (marks.get(key) ?? 0) !== marked;
    if (told.ok) Object.assign(e, { data: told.answer, at: Date.now(), error: null, status: null, stale });
    else Object.assign(e, { error: told.error, status: told.status });
  }

  /**
   * Notes that a component shows a key, so a change in the live state reads it again.
   * @param key the key
   * @param read how to read it
   */
  function watch<T>(key: string, read: Reader<T>) {
    const on = shown.get(key);
    shown.set(key, { read: read as Reader<unknown>, users: (on?.users ?? 0) + 1 });
  }

  /**
   * Notes that a component no longer shows a key.
   * @param key the key
   */
  function unwatch(key: string) {
    const on = shown.get(key);
    if (!on) return;
    if (on.users > 1) on.users--;
    else shown.delete(key);
  }

  /**
   * Marks keys out of date, and reads again the ones on screen.
   * @param keys the keys
   */
  function invalidate(keys: string[]) {
    for (const key of keys) {
      entry(key).stale = true;
      marks.set(key, (marks.get(key) ?? 0) + 1);
      const on = shown.get(key);
      if (on) void read(key, on.read);
    }
  }

  // A run that was running and no longer is has ended: its history has a new run.
  const live = useCockpitStore();
  follow(() => live.running.map((r) => r.issue), (now, before) => {
    const ended = before.filter((issue) => !now.includes(issue));
    if (ended.length) invalidate(['/api/history', ...ended.map((issue) => `/api/history/${issue}`)]);
  }, { flush: 'sync' }); // every state counts, even two in one tick

  return { entries, read, watch, unwatch, invalidate };
});
