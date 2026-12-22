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

test('a row shows the session, the tool as the label of its icon, and its argument', () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('📖 lib/a.mjs', NOW - 5000), line('$ npm test', NOW - 2000, 'factory')] } });
  const rows = feed.findAll('.fr');
  expect(rows[0].find('.chip').text()).toBe('implement');
  expect(rows[0].find('.fr-tool').attributes()).toMatchObject({ role: 'img', 'aria-label': 'Read', title: 'Read' });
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
  expect(row.find('.fr-tool').attributes('aria-label')).toBe('thinking');
  expect(row.find('.fr-arg').text()).toBe('thinking');
});

test('a command row shows its description, then its first line, dimmed; the full text on hover', () => {
  const arg = mount(ActivityFeed, { props: { activity: [line('⚙ # Run the tests\ncd web\nnpm test', NOW)] } }).find('.fr-arg');
  expect(arg.find('.fr-title').text()).toBe('Run the tests');
  expect(arg.find('.fr-cmd').text()).toBe('cd web');
  expect(arg.attributes('title')).toBe('Run the tests\ncd web\nnpm test');
});

test('a command without a description shows its first line only', () => {
  const arg = mount(ActivityFeed, { props: { activity: [line('⚙ cd web\nnpm test', NOW)] } }).find('.fr-arg');
  expect(arg.text()).toBe('cd web');
  expect(arg.attributes('title')).toBe('cd web\nnpm test');
});

test('the running row has the live dot in place of the icon, with the same label', () => {
  const tool = mount(ActivityFeed, { props: { activity: [line('⚙ npm test', NOW)], running: true } }).find('.fr-tool');
  expect(tool.find('.live').exists()).toBe(true);
  expect(tool.find('.ico').exists()).toBe(false);
  expect(tool.attributes('aria-label')).toBe('Bash');
});

test('without chips a row has no session', () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('📖 a', NOW)], chips: false } });
  expect(feed.find('.chip').exists()).toBe(false);
});

test('every row is a button that picks its step', async () => {
  const a = line('📖 a', NOW - 5000);
  const feed = mount(ActivityFeed, { props: { activity: [a, line('📖 b', NOW - 2000)] } });
  const rows = feed.findAll('.fr');
  expect(rows.map((r) => r.element.tagName)).toEqual(['BUTTON', 'BUTTON']);
  await rows[0].trigger('click');
  expect(feed.emitted('pick')).toEqual([[a]]);
});

test('the marked row is pressed and marked, the running one too when it is the one', async () => {
  const a = line('📖 a', NOW - 5000);
  const feed = mount(ActivityFeed, { props: { activity: [a, line('📖 b', NOW - 2000)], running: true, marked: 1 } });
  expect(feed.findAll('.fr').map((r) => r.attributes('aria-pressed'))).toEqual(['false', 'true']);
  expect(feed.findAll('.fr-on')).toHaveLength(1);
  await feed.setProps({ marked: 0 });
  expect(feed.findAll('.fr').map((r) => r.attributes('aria-pressed'))).toEqual(['true', 'false']);
  expect(feed.findAll('.fr')[0].classes()).toContain('fr-on');
  expect(feed.findAll('.fr')[1].classes()).toEqual(expect.arrayContaining(['fr-run']));
  expect(feed.findAll('.fr')[1].classes()).not.toContain('fr-on');
});

test('with no step area to pick into, rows are plain: no button, none pressed or marked', () => {
  const a = line('📖 a', NOW - 5000);
  const feed = mount(ActivityFeed, { props: { activity: [a, line('📖 b', NOW - 2000)], marked: 0, pickable: false } });
  const rows = feed.findAll('.fr');
  expect(rows.map((r) => r.element.tagName)).toEqual(['DIV', 'DIV']);
  expect(rows.map((r) => r.attributes('aria-pressed'))).toEqual([undefined, undefined]);
  expect(feed.findAll('.fr-on')).toHaveLength(0);
});

test('while the agent thinks, the step before the thinking can be the marked row', () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('📖 a', NOW - 5000), line('🧠 thinking', NOW - 2000)], running: true, marked: 0 } });
  expect(feed.findAll('.fr').map((r) => r.attributes('aria-pressed'))).toEqual(['true', undefined]);
  expect(feed.findAll('.fr-on')).toHaveLength(1);
  expect(feed.findAll('.fr')[0].classes()).toContain('fr-on');
});

test('a thinking row cannot be picked: it is no button and sends no pick', async () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('🧠 thinking', NOW - 5000), line('📖 a', NOW - 2000)] } });
  const rows = feed.findAll('.fr');
  expect(rows.map((r) => r.element.tagName)).toEqual(['DIV', 'BUTTON']);
  await rows[0].trigger('click');
  expect(feed.emitted('pick')).toBeUndefined();
});

test('with a limit, the marked row is still the one at that place in the whole activity', () => {
  const feed = mount(ActivityFeed, { props: { activity: [line('📖 a', 1), line('📖 b', 2), line('📖 c', 3)], limit: 2, marked: 1 } });
  expect(feed.findAll('.fr').map((r) => r.attributes('aria-pressed'))).toEqual(['true', 'false']);
});
