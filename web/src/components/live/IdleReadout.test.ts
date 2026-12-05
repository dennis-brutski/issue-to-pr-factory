import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useSettingsStore } from '../../stores/settings';
import type { Run } from '../../types';
import { makeRun, NOW } from './fixtures';
import IdleReadout from './IdleReadout.vue';

const IDLE_25 = {
  settings: [{ key: 'sessionIdleMin', value: 25, source: 'default' as const, editable: true, applies: 'now' as const, fileValue: 25 }],
  restartNeeded: [],
};

function mountIdle(run: Run, fill = false) {
  return mount(IdleReadout, { props: { run, fill } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setActivePinia(createPinia());
});

afterEach(() => vi.useRealTimers());

test('shows the time since the last step, the idle limit and a gauge of how much of it has passed', () => {
  useSettingsStore().settings = IDLE_25;
  const idle = mountIdle(makeRun({ lastStepAt: NOW - 15 * 60_000 }));
  expect(idle.find('.lbl').text()).toBe('Since last step');
  expect(idle.find('[data-idle]').text()).toBe('15:00');
  expect(idle.find('[data-idle-limit]').text()).toBe('of 25:00 idle limit');
  const gauge = idle.find('.gauge');
  expect(gauge.attributes('role')).toBe('meter');
  expect(gauge.attributes('aria-valuenow')).toBe('60');
  expect(gauge.find('span').attributes('style')).toContain('width: 60%');
  expect(gauge.classes()).not.toContain('warn');
});

test('counts from the start when there is no step yet', () => {
  useSettingsStore().settings = IDLE_25;
  const idle = mountIdle(makeRun({ startedAt: NOW - 5 * 60_000, lastStepAt: null }));
  expect(idle.find('[data-idle]').text()).toBe('5:00');
  expect(idle.find('.gauge').attributes('aria-valuenow')).toBe('20');
});

test('the gauge warns past 80% of the idle limit and stops at 100%', () => {
  useSettingsStore().settings = IDLE_25;
  expect(mountIdle(makeRun({ lastStepAt: NOW - 21 * 60_000 })).find('.gauge').classes()).toContain('warn');
  expect(mountIdle(makeRun({ lastStepAt: NOW - 40 * 60_000 })).find('.gauge').attributes('aria-valuenow')).toBe('100');
});

test('without the settings it shows the time only', () => {
  const idle = mountIdle(makeRun({ lastStepAt: NOW - 60_000 }));
  expect(idle.find('[data-idle]').text()).toBe('1:00');
  expect(idle.find('[data-idle-limit]').exists()).toBe(false);
  expect(idle.find('.gauge').exists()).toBe(false);
});

test('fill makes it as wide as its place, else it is at least 11rem and grows with its text', () => {
  expect(mountIdle(makeRun(), true).classes()).toContain('fill');
  expect(mountIdle(makeRun()).classes()).not.toContain('fill');
});

test('the idle limit says what it does on hover', () => {
  useSettingsStore().settings = IDLE_25;
  const idle = mountIdle(makeRun({ lastStepAt: NOW - 60_000 }));
  expect(idle.find('[data-idle-limit]').attributes('title')).toBe('A session that has been quiet this long is stopped');
});
