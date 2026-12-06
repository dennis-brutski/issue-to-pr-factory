import { mount } from '@vue/test-utils';
import { createPinia, type Pinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useCockpitStore } from '../../stores/cockpit';
import AppBanner from './AppBanner.vue';

let pinia: Pinia;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 3, 9, 5, 7));
  pinia = createPinia();
  setActivePinia(pinia);
});

afterEach(() => {
  vi.useRealTimers();
});

test('live, there is no banner', () => {
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [] });
  expect(mount(AppBanner, { global: { plugins: [pinia] } }).find('.banner').exists()).toBe(false);
});

test('offline, the banner says so and when the numbers are from', () => {
  useCockpitStore().lost();
  const banner = mount(AppBanner, { global: { plugins: [pinia] } }).find('.banner');
  expect(banner.attributes('role')).toBe('status');
  expect(banner.text()).toContain('Factory offline — reconnecting…');
  expect(banner.text()).toContain('Numbers below are from 09:05:07 and are not live.');
});
