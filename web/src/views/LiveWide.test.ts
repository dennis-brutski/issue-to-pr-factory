import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { makeRun, NOW } from '../components/live/fixtures';
import RunCard from '../components/live/RunCard.vue';
import { makeStats } from '../components/stats/fixtures';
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

let asked: string[];

// The settings the wide page reads for the idle limit, answered apart from the stats.
const SETTINGS = {
  settings: [{ key: 'sessionIdleMin', value: 25, source: 'default', editable: true, applies: 'now', fileValue: 25 }],
  restartNeeded: [],
};

/** A window this many pixels wide, whose stats read answers 30 days of stats. */
function widthWithStats(px: number) {
  vi.useRealTimers();
  asked = [];
  vi.stubGlobal('matchMedia', (media: string) => {
    const min = /min-width:\s*([\d.]+)px/.exec(media);
    return { media, matches: !min || px >= Number(min[1]), addEventListener() {}, removeEventListener() {} };
  });
  vi.stubGlobal('fetch', (url: string) => {
    if (url === '/api/settings') return Promise.resolve(new Response(JSON.stringify(SETTINGS), { status: 200 }));
    asked.push(url);
    return Promise.resolve(new Response(JSON.stringify(makeStats({ days: 30 })), { status: 200 }));
  });
}

function mountBig() {
  const pinia = createPinia();
  setActivePinia(pinia);
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, runs: [] });
  return mount(LiveWide, { global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } } });
}

test('at 3200 pixels and up, Live shows the last 30 days: tiles and two charts', async () => {
  widthWithStats(3840);
  const wide = mountBig();
  await flushPromises();
  expect(asked).toEqual(['/api/stats?days=30']);
  const last = wide.find('[aria-label="Last 30 days"]');
  expect(last.find('h2').text()).toBe('Last 30 days');
  expect(last.findComponent(RouterLinkStub).props('to')).toBe('/stats');
  expect(last.findAll('.tile')).toHaveLength(5);
  expect(last.findAll('[role="img"]').map((c) => c.attributes('aria-label'))).toEqual([
    'Pull requests per day over 30 days: 3 merged, 1 open, 1 draft, 1 closed unmerged',
    'Cost per day over 30 days, up to ≈ $8.00 a day',
  ]);
});

test('under 3200 pixels, Live reads no stats', async () => {
  widthWithStats(2560);
  const wide = mountBig();
  await flushPromises();
  expect(asked).toEqual([]);
  expect(wide.find('[aria-label="Last 30 days"]').exists()).toBe(false);
});

test('at 3200 pixels and up, the stats are read again every 5 minutes until Live closes', async () => {
  widthWithStats(3840);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const wide = mountBig();
  await flushPromises();
  expect(asked).toEqual(['/api/stats?days=30']);
  vi.advanceTimersByTime(5 * 60_000);
  await flushPromises();
  expect(asked).toHaveLength(2);
  wide.unmount();
  vi.advanceTimersByTime(15 * 60_000);
  expect(asked).toHaveLength(2);
});

test('a failed stats read is tried again on the next tick', async () => {
  widthWithStats(3840);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  let fail = true;
  vi.stubGlobal('fetch', (url: string) => {
    if (url === '/api/settings') return Promise.resolve(new Response(JSON.stringify(SETTINGS), { status: 200 }));
    asked.push(url);
    return Promise.resolve(fail
      ? new Response('{"error":"gh failed"}', { status: 502 })
      : new Response(JSON.stringify(makeStats({ days: 30 })), { status: 200 }));
  });
  const wide = mountBig();
  await flushPromises();
  expect(wide.find('[aria-label="Last 30 days"]').exists()).toBe(false);
  fail = false;
  vi.advanceTimersByTime(5 * 60_000);
  await flushPromises();
  expect(wide.find('[aria-label="Last 30 days"]').exists()).toBe(true);
  wide.unmount();
});
