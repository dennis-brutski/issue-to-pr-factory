import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Settings } from '../types';
import { useReadsStore } from './reads';
import { useSettingsStore } from './settings';

function settingsOf(idle: unknown): Settings {
  return {
    settings: [
      { key: 'pollSec', value: 120, source: 'target', editable: true, applies: 'now', fileValue: 120 },
      { key: 'sessionIdleMin', value: idle, source: 'page', editable: true, applies: 'now', fileValue: 25 },
    ],
    restartNeeded: [],
  };
}

/** A fetch that answers each call with the next of `replies`, and keeps the methods it was called with. */
function replies(...answers: [number, unknown][]) {
  const methods: string[] = [];
  vi.stubGlobal('fetch', (_url: string, init: { method: string }) => {
    methods.push(init.method);
    const [status, body] = answers.shift()!;
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  return methods;
}

beforeEach(() => {
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('load() keeps the settings, and the idle limit reads from them', async () => {
  replies([200, settingsOf(30)]);
  const store = useSettingsStore();
  expect(store.idleMin).toBeNull();
  await store.load();
  expect(store.settings?.settings[0].key).toBe('pollSec');
  expect(store.idleMin).toBe(30);
});

test('load() that fails keeps no settings and says why', async () => {
  replies([500, { error: 'broken' }]);
  const store = useSettingsStore();
  await store.load();
  expect(store.settings).toBeNull();
  expect(store.error).toBe('broken');
});

test('change() takes the settings the server answers, and gives no error', async () => {
  const methods = replies([200, settingsOf(30)], [200, settingsOf(40)]);
  const store = useSettingsStore();
  await store.load();
  expect(await store.change('sessionIdleMin', 40)).toBeNull();
  expect(store.idleMin).toBe(40);
  expect(methods).toEqual(['GET', 'PATCH']);
});

test('change() the server refuses gives its error and keeps the settings', async () => {
  replies([200, settingsOf(30)], [400, { error: 'sessionIdleMin must be a number above 0' }]);
  const store = useSettingsStore();
  await store.load();
  expect(await store.change('sessionIdleMin', 'x')).toBe('sessionIdleMin must be a number above 0');
  expect(store.idleMin).toBe(30);
});

test('reset() takes the settings the server answers', async () => {
  const methods = replies([200, settingsOf(40)], [200, settingsOf(25)]);
  const store = useSettingsStore();
  await store.load();
  expect(await store.reset('sessionIdleMin')).toBeNull();
  expect(store.idleMin).toBe(25);
  expect(methods).toEqual(['GET', 'DELETE']);
});

test('an idle limit that is not a number gives none', async () => {
  replies([200, settingsOf('x')]);
  const store = useSettingsStore();
  await store.load();
  expect(store.idleMin).toBeNull();
});

test('a load sent before a change does not overwrite what the change wrote', async () => {
  let answerLoad: (r: Response) => void = () => {};
  vi.stubGlobal('fetch', (_url: string, init: { method: string }) => {
    if (init.method === 'GET') return new Promise<Response>((resolve) => { answerLoad = resolve; });
    return Promise.resolve(new Response(JSON.stringify(settingsOf(40)), { status: 200 }));
  });
  const store = useSettingsStore();
  const load = store.load();
  expect(await store.change('sessionIdleMin', 40)).toBeNull();
  answerLoad(new Response(JSON.stringify(settingsOf(30)), { status: 200 }));
  await load;
  expect(store.idleMin).toBe(40);
});

test('the settings are kept in the reads store, under their route', async () => {
  replies([200, settingsOf(30)]);
  await useSettingsStore().load();
  expect(useReadsStore().entries['/api/settings'].data).toEqual(settingsOf(30));
});
