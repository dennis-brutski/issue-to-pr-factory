import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, test } from 'vitest';
import type { Component } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { createAppRouter } from '../../router';
import HistoryRunSkeleton from '../history/HistoryRunSkeleton.vue';
import HistorySkeleton from '../history/HistorySkeleton.vue';
import InboxSkeleton from '../inbox/InboxSkeleton.vue';
import LiveConnecting from '../live/LiveConnecting.vue';
import StatsSkeleton from '../stats/StatsSkeleton.vue';

beforeEach(() => setActivePinia(createPinia()));

const global = () => ({ plugins: [createAppRouter(createMemoryHistory())] });

test.each([
  ['History', HistorySkeleton, {}],
  ['a run of History', HistoryRunSkeleton, {}],
  ['Stats', StatsSkeleton, { days: 30 }],
  ['Inbox', InboxSkeleton, {}],
] as const)('the %s skeleton is busy, says Loading… to a screen reader and shows placeholder blocks', (_, part, props) => {
  const sk = mount(part as Component, { props, global: global() });
  const busy = sk.find('[aria-busy="true"]');
  expect(busy.exists()).toBe(true);
  expect(busy.find('[role=status]').text()).toBe('Loading…');
  expect(busy.find('[role=status]').classes()).toContain('sr');
  expect(sk.findAll('.sk').length).toBeGreaterThan(3);
});

test('the History skeleton keeps the table head and draws eight rows', () => {
  const sk = mount(HistorySkeleton);
  expect(sk.findAll('th').map((t) => t.text())).toEqual(['Issue', 'Stage', 'Outcome', 'Sessions', 'Duration', 'Cost', 'Denied', 'When']);
  expect(sk.findAll('tbody tr')).toHaveLength(8);
  expect(sk.find('table').attributes('aria-hidden')).toBe('true');
});

test('the run skeleton links back to History and names the summary cards', () => {
  const sk = mount(HistoryRunSkeleton, { global: global() });
  expect(sk.find('a').attributes('href')).toBe('/history');
  expect(sk.findAll('.sum .lbl').map((l) => l.text())).toEqual(['machine time', 'waited for you', 'cost', 'sessions', 'denied']);
});

test('the Stats skeleton names the tiles and draws a bar per day, at most 30', () => {
  const week = mount(StatsSkeleton, { props: { days: 7 } });
  expect(week.findAll('.lbl').map((l) => l.text())).toEqual(['pull requests', 'merged', 'stops', 'cost', 'median time to PR']);
  expect(week.findAll('[data-bars] .sk')).toHaveLength(7 * 2);
  expect(mount(StatsSkeleton, { props: { days: 90 } }).findAll('[data-bars] .sk')).toHaveLength(30 * 2);
});

test('the Inbox skeleton draws three cards, or as many as asked', () => {
  expect(mount(InboxSkeleton).findAll('.ic')).toHaveLength(3);
  expect(mount(InboxSkeleton, { props: { cards: 1 } }).findAll('.ic')).toHaveLength(1);
});

test('Live while connecting says so, since when, and draws still ghost columns', () => {
  const since = new Date(2026, 11, 4, 9, 5).getTime();
  const live = mount(LiveConnecting, { props: { since } });
  expect(live.find('section').attributes('aria-busy')).toBe('true');
  const status = live.find('[role=status]');
  expect(status.find('b').text()).toBe('Connecting to the factory…');
  expect(status.text()).toContain('Live state shows here as soon as the factory answers.');
  expect(status.text()).toContain('since 09:05 · retrying');
  expect(live.find('.beacon').attributes('aria-hidden')).toBe('true');
  expect(live.find('.beacon svg').exists()).toBe(true);
  expect(live.find('.ghosts').attributes('aria-hidden')).toBe('true');
  expect(live.findAll('.ghost')).toHaveLength(4);
  expect(mount(LiveConnecting, { props: { since, phone: true } }).findAll('.ghost')).toHaveLength(2);
});
