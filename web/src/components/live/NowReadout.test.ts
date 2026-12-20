import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { makeRun, NOW } from './fixtures';
import NowReadout from './NowReadout.vue';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.useRealTimers();
});

test('a factory step shows its command with $ and the time since the last step', () => {
  const run = makeRun({ steps: [{ name: 'checks', kind: 'factory', at: NOW - 90_000, failed: false }], step: 'npm test', lastStepAt: NOW - 12_000 });
  const r = mount(NowReadout, { props: { run } });
  expect(r.find('.ro-step').text()).toBe('checks');
  expect(r.find('.chip').classes()).toContain('chip-fac');
  expect(r.find('.ro-cmd').text()).toBe('$ npm test');
  expect(r.find('.ro-time').text()).toBe('0:12');
  expect(r.find('.ro-foot').text()).toBe('factory step');
});

test('an agent step names its session; with no lastStepAt it counts from the step', () => {
  const run = makeRun({ steps: [{ name: 'implement', kind: 'agent', at: NOW - 65_000, failed: false }], session: 'implement', step: 'Edit lib/a.mjs' });
  const r = mount(NowReadout, { props: { run } });
  expect(r.find('.ro-cmd').text()).toBe('Edit lib/a.mjs');
  expect(r.find('.ro-time').text()).toBe('1:05');
  expect(r.find('.ro-foot').text()).toBe('session implement');
});

test('a long command shows in full, not cut with an ellipsis', () => {
  const long = `node --test ${'test/a-long-name.test.mjs '.repeat(5)}`.trim();
  const run = makeRun({ steps: [{ name: 'implement', kind: 'agent', at: NOW, failed: false }], session: 'implement', step: long });
  const cmd = mount(NowReadout, { props: { run } }).find('.ro-cmd');
  expect(cmd.text()).toBe(long);
  expect(cmd.classes()).not.toContain('ell');
});

test('a run with no steps shows nothing', () => {
  expect(mount(NowReadout, { props: { run: makeRun() } }).find('.readout').exists()).toBe(false);
});

test('the running pill and the step kind explain themselves on hover', () => {
  const run = makeRun({ steps: [{ name: 'implement', kind: 'agent', at: NOW - 65_000, failed: false }], session: 'implement' });
  const r = mount(NowReadout, { props: { run } });
  expect(r.find('.pill').attributes('title')).toBe('The run is going');
  expect(r.find('.chip').attributes('title')).toBe('A step an agent session runs');
});
