import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { makeRun, NOW } from '../components/live/fixtures';
import RunCard from '../components/live/RunCard.vue';
import { useCockpitStore } from '../stores/cockpit';
import type { Run } from '../types';
import LiveWide from './LiveWide.vue';

function mountWide(runs: Run[]) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, runs });
  return mount(LiveWide, { global: { plugins: [pinia] } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  // The wide page reads the settings for the idle limit; no factory answers here.
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('three running runs show as three cards, oldest first', () => {
  const wide = mountWide([
    makeRun({ issue: 3, startedAt: NOW - 1000 }),
    makeRun({ issue: 1, startedAt: NOW - 9000 }),
    makeRun({ issue: 9, status: 'done', endedAt: NOW, end: 'merged' }),
    makeRun({ issue: 2, startedAt: NOW - 5000 }),
  ]);
  const cards = wide.findAllComponents(RunCard);
  expect(cards).toHaveLength(3);
  expect(cards.map((c) => c.props('run').issue)).toEqual([1, 2, 3]);
  expect(wide.find('.runs').exists()).toBe(true);
  expect(wide.find('.sec-h').text()).toBe('Running3 running');
});

test('nothing running says Nothing to do.', () => {
  const wide = mountWide([]);
  expect(wide.findAllComponents(RunCard)).toHaveLength(0);
  expect(wide.text()).toContain('Nothing to do.');
});

test('the wide page reads the settings for the idle limit on every card', async () => {
  const urls: string[] = [];
  const answer = {
    settings: [{ key: 'sessionIdleMin', value: 25, source: 'default', editable: true, applies: 'now', fileValue: 25 }],
    restartNeeded: [],
  };
  vi.stubGlobal('fetch', (url: string) => {
    urls.push(url);
    return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
  });
  const wide = mountWide([makeRun({ issue: 1 }), makeRun({ issue: 2 })]);
  await flushPromises();
  expect(urls).toEqual(['/api/settings']);
  expect(wide.findAll('[data-idle-limit]').map((x) => x.text())).toEqual(['of 25:00 idle limit', 'of 25:00 idle limit']);
});
