import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import RefreshStatus from './RefreshStatus.vue';

const NOW = Date.parse('2026-12-04T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  setActivePinia(createPinia());
});
afterEach(() => vi.useRealTimers());

const props = (over: Partial<{ at: number | null; reading: boolean; error: string | null }> = {}) => ({ at: NOW - 3 * 60_000, reading: false, error: null, ...over });

test('says how old the data is, with a Reload button', () => {
  const fresh = mount(RefreshStatus, { props: props() });
  expect(fresh.text()).toContain('updated 3 min ago');
  expect(fresh.find('button').attributes('aria-label')).toBe('Reload');
  expect(fresh.find('[role=status]').exists()).toBe(false);
  expect(fresh.find('[role=alert]').exists()).toBe(false);
});

test('says just now under a minute and hours from an hour', () => {
  expect(mount(RefreshStatus, { props: props({ at: NOW - 20_000 }) }).text()).toContain('updated just now');
  expect(mount(RefreshStatus, { props: props({ at: NOW - 2.5 * 3_600_000 }) }).text()).toContain('updated 2 h ago');
});

test('a click on Reload asks for a reload', async () => {
  const fresh = mount(RefreshStatus, { props: props() });
  await fresh.find('button').trigger('click');
  expect(fresh.emitted('reload')).toHaveLength(1);
});

test('while it reads, it says Refreshing… to a screen reader and takes no clicks', async () => {
  const fresh = mount(RefreshStatus, { props: props({ reading: true }) });
  const status = fresh.find('[role=status]');
  expect(status.text()).toBe('Refreshing…');
  expect(status.classes()).toContain('sr');
  expect(fresh.classes()).toContain('busy');
  expect(fresh.find('button').attributes('aria-disabled')).toBe('true');
  await fresh.find('button').trigger('click');
  expect(fresh.emitted('reload')).toBeUndefined();
  expect(fresh.text()).toContain('updated 3 min ago');
});

test('a failed read shows the error as an alert in place of the age', () => {
  const fresh = mount(RefreshStatus, { props: props({ error: 'gh failed' }) });
  expect(fresh.find('[role=alert]').text()).toBe('could not refresh: gh failed');
  expect(fresh.classes()).toContain('fail');
  expect(fresh.text()).not.toContain('updated');
  expect(fresh.find('button').attributes('aria-disabled')).toBeUndefined();
});

test('without a time it shows no age, only the button', () => {
  const fresh = mount(RefreshStatus, { props: props({ at: null }) });
  expect(fresh.text()).not.toContain('updated');
  expect(fresh.find('button').exists()).toBe(true);
});
