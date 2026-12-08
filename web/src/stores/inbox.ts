import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { inbox as readInbox, type Result } from '../api';
import { useToasts } from '../composables/useToasts';
import { backlogOf, itemsOf } from '../model/inbox';
import type { Inbox } from '../types';
import { useCockpitStore } from './cockpit';

/** The least time between two loads that follow the live state, in milliseconds. */
const EVERY = 10_000;

/**
 * What waits for the owner (`/api/inbox`), and the actions on it. The inbox page loads it, and so does every change of
 * the live state, at most every 10 s; an action loads it again.
 */
export const useInboxStore = defineStore('inbox', () => {
  const inbox = ref<Inbox | null>(null);
  const error = ref<string | null>(null);
  /** The items with an action under way. */
  const busy = ref<number[]>([]);
  /** The items whose answer form is open, so a compact card on Live can open it on the inbox page. */
  const answering = ref<number[]>([]);
  const items = computed(() => itemsOf(inbox.value));
  /** The issues kept for later: not in `items` or `count`, since they do not wait for the owner. */
  const backlog = computed(() => backlogOf(inbox.value));
  const count = computed(() => items.value.length);
  const cockpit = useCockpitStore();
  /**
   * What the factory takes next, in its order: not in `count`, since it does not wait for the owner. The inbox can be up
   * to 15 s old, so an item whose slot runs now is left out: a pull request waits while its issue runs.
   */
  const queued = computed(() => {
    const running = new Set(cockpit.runningOldestFirst.map((r) => r.issue));
    return (inbox.value?.queued ?? []).filter((q) => !running.has(q.slot));
  });
  /**
   * The queued item an issue runs as, when the issue is queued again: after the owner answered its stop, say.
   * @param issue the issue
   * @returns undefined when it is not queued, or the inbox is not read
   */
  const queuedAs = (issue: number) => queued.value.find((q) => q.slot === issue);
  /** The inbox could not be read and none was read before, so nobody knows what waits. */
  const unread = computed(() => error.value !== null && inbox.value === null);
  /** The first read has not answered yet, so nobody knows yet what waits. */
  const loading = computed(() => error.value === null && inbox.value === null);
  const { toast } = useToasts();
  let lastAt = -Infinity;
  let later: ReturnType<typeof setTimeout> | undefined;
  /** The number of the last read started: only its answer counts. */
  let last = 0;

  /** Reads the inbox now. A failure keeps the last inbox and sets `error`. Only the last started read's answer counts. */
  async function load() {
    clearTimeout(later);
    later = undefined;
    lastAt = Date.now();
    const n = ++last;
    const r = await readInbox();
    if (n !== last) return; // a later read answers instead
    if (r.ok) {
      inbox.value = r.inbox;
      error.value = null;
    } else error.value = r.error;
  }

  /** Reads the inbox at most every 10 s: asked sooner, it reads once when the 10 s are up. */
  function refresh() {
    if (later) return;
    const wait = lastAt + EVERY - Date.now();
    if (wait <= 0) void load();
    else later = setTimeout(() => void load(), wait);
  }

  /**
   * Runs one action on an item, unless one is under way on it, then shows its outcome as a toast and loads the inbox again.
   * @param n the item
   * @param action the API call
   * @param done the toast's text when it worked
   * @returns whether the action ran and worked
   */
  async function act(n: number, action: () => Promise<Result<unknown>>, done: string): Promise<boolean> {
    if (busy.value.includes(n)) return false;
    busy.value = [...busy.value, n];
    const r = await action();
    busy.value = busy.value.filter((b) => b !== n);
    if (r.ok) toast({ text: done, icon: 'check', tone: 'done' });
    else toast({ text: r.error, icon: 'warn', tone: 'fail' });
    await load();
    return r.ok;
  }

  return { inbox, error, unread, loading, busy, answering, items, backlog, queued, queuedAs, count, load, refresh, act };
});
