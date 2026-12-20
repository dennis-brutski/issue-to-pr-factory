import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Activity } from '../../types';
import ActivityFeed from './ActivityFeed.vue';
import { NOW } from './fixtures';

const line = (text: string, at: number, session = 'implement'): Activity => ({ session, text, at });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.useRealTimers();
});

test('no activity says No steps yet.', () => {
  expect(mount(ActivityFeed, { props: { activity: [] } }).text()).toBe('No steps yet.');
});

test('a row shows the session, the tool and its argument', () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('📖 lib/a.mjs', NOW - 5000), line('$ npm test', NOW - 2000, 'factory')] } });
  const rows = feed.findAll('.fr');
  expect(rows[0].find('.chip').text()).toBe('implement');
  expect(rows[0].find('.fr-name').text()).toBe('Read');
  expect(rows[0].find('.fr-arg').text()).toBe('lib/a.mjs');
  expect(rows[0].find('.fr-dur').text()).toBe('3s');
  expect(rows[1].find('.chip').classes()).toContain('chip-fac');
  expect(rows[1].find('.fr-arg').text()).toBe('$ npm test');
});

test('the last row of a running run is running, with its live time', () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('📖 a', NOW - 9000), line('⚙ npm test', NOW - 42_000 + 33_000)], running: true } });
  const last = feed.findAll('.fr').at(-1);
  expect(last?.classes()).toContain('fr-run');
  expect(last?.find('.fr-dur').text()).toBe('0:09');
  expect(feed.findAll('.fr-run')).toHaveLength(1);
});

test('limit keeps only the last rows', () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('📖 a', 1), line('📖 b', 2), line('📖 c', 3)], limit: 2 } });
  expect(feed.findAll('.fr-arg').map((a) => a.text())).toEqual(['b', 'c']);
});

test('a new row scrolls the list to the bottom, unless the pointer is on it', async () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('📖 a', 1)] } });
  const el = feed.element as HTMLElement;
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 500 });
  await feed.setProps({ activity: [line('📖 a', 1), line('📖 b', 2)] });
  expect(el.scrollTop).toBe(500);
  el.scrollTop = 100;
  await feed.trigger('mouseenter');
  await feed.setProps({ activity: [line('📖 a', 1), line('📖 b', 2), line('📖 c', 3)] });
  expect(el.scrollTop).toBe(100);
});

test('the session chip says who logged the row on hover', () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('📖 a', NOW - 5000), line('$ npm test', NOW - 2000, 'factory')] } });
  expect(feed.findAll('.fr .chip').map((c) => c.attributes('title'))).toEqual([
    'Logged by the implement agent session', 'Logged by the factory itself',
  ]);
});

test('a thinking row says thinking once', () => {
  const row = mount(ActivityFeed, { props: { activity: [line('🧠 thinking', NOW - 5000), line('📖 a', NOW - 2000)] } }).find('.fr');
  expect(row.find('.fr-name').text()).toBe('thinking');
  expect(row.find('.fr-arg').text()).toBe('');
  expect(row.find('.fr-arg').attributes('title')).toBeUndefined();
});
