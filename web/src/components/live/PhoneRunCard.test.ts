import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createWebHashHistory } from 'vue-router';
import { createAppRouter } from '../../router';
import { useCockpitStore } from '../../stores/cockpit';
import type { Run } from '../../types';
import { makeRun, NOW } from './fixtures';
import PhoneRunCard from './PhoneRunCard.vue';

function mountCard(run: Run) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [run] });
  const router = createAppRouter(createWebHashHistory());
  return mount(PhoneRunCard, { props: { run }, global: { plugins: [pinia, router] } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

test('links to the run page', () => {
  const card = mountCard(makeRun({ issue: 12 }));
  expect(card.find('a').attributes('href')).toBe('#/run/12');
});

test('a 120-character title has the ellipsis style', () => {
  const title = 'x'.repeat(120);
  const card = mountCard(makeRun({ title }));
  const t = card.find('[data-title]');
  expect(t.text()).toBe(title);
  expect(t.classes()).toContain('ell');
});

test('the strip has one bar per step, the running one running and the ones to come as next', () => {
  const card = mountCard(makeRun({
    stage: 'explore',
    steps: [{ name: 'setup', kind: 'factory', at: NOW - 60_000, failed: false }],
  }));
  // explore is setup then explore: setup runs, explore comes next.
  expect(card.findAll('.ministrip span').map((s) => s.classes().join(' '))).toEqual(['r', 'n']);
});

test('the step that runs shows with its command', () => {
  const card = mountCard(makeRun({
    stage: 'explore', step: 'npm ci',
    steps: [{ name: 'setup', kind: 'factory', at: NOW - 60_000, failed: false }],
  }));
  expect(card.text()).toContain('▶ setup');
  expect(card.find('[data-step]').text()).toBe('npm ci');
  expect(card.find('[data-step]').classes()).not.toContain('ell');
});

test('a long command is not cut to one line', () => {
  const long = `node --test ${'test/a-long-name.test.mjs '.repeat(5)}`.trim();
  const card = mountCard(makeRun({
    stage: 'explore', step: long,
    steps: [{ name: 'setup', kind: 'factory', at: NOW - 60_000, failed: false }],
  }));
  const step = card.find('[data-step]');
  expect(step.text()).toBe(long);
  expect(step.classes()).toContain('cmd');
  expect(step.classes()).not.toContain('ell');
});

test('a script shows its description and at most 2 lines, with no button', () => {
  const steps = [{ name: 'setup', kind: 'factory' as const, at: NOW - 60_000, failed: false }];
  const card = mountCard(makeRun({ stage: 'explore', step: '⚙ # Run the tests\ncd web\nnpm ci\nnpm test', steps }));
  expect(card.find('[data-step-title]').text()).toBe('Run the tests');
  expect(card.find('[data-step]').element.textContent).toBe('cd web\nnpm ci');
  expect(card.find('button').exists()).toBe(false);
  const heredoc = mountCard(makeRun({ stage: 'explore', step: '⚙ cat > a <<E\nx\nE', steps }));
  expect(heredoc.find('[data-step-title]').exists()).toBe(false);
  expect(heredoc.find('[data-step]').text()).toBe('cat > a <<E');
});

test('the stage chip explains itself on hover', () => {
  const card = mountCard(makeRun({ stage: 'explore' }));
  expect(card.find('.sub .chip').attributes('title')).toBe('The stage this run is in');
});
