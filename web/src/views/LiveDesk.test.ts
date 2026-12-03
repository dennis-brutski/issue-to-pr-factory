import { mount } from '@vue/test-utils';
import { createPinia, type Pinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import { makeRun, NOW } from '../components/live/fixtures';
import { createAppRouter } from '../router';
import { useCockpitStore } from '../stores/cockpit';
import type { Run } from '../types';
import StopButton from '../components/live/StopButton.vue';
import LiveDesk from './LiveDesk.vue';

let pinia: Pinia;

async function mountDesk(runs: Run[], path = '/live') {
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, runs });
  const router = createAppRouter(createMemoryHistory());
  await router.push(path);
  const desk = mount(LiveDesk, { global: { plugins: [pinia, router] } });
  return { desk, router };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  pinia = createPinia();
  setActivePinia(pinia);
});

afterEach(() => {
  vi.useRealTimers();
});

test('no running runs says Nothing to do. with the label hint', async () => {
  const { desk } = await mountDesk([makeRun({ status: 'done', endedAt: NOW, end: 'merged' })]);
  expect(desk.find('.empty').text()).toContain('Nothing to do.');
  expect(desk.find('.empty').text()).toContain('agent:implement');
  expect(desk.find('[aria-label="Run pipeline"]').exists()).toBe(false);
});

test('shows the oldest running run when none is selected', async () => {
  const { desk } = await mountDesk([makeRun({ issue: 5, startedAt: NOW - 1000 }), makeRun({ issue: 4, startedAt: NOW - 9000 })]);
  expect(desk.find('.head .tag').text()).toBe('#4');
});

test('?run=13 shows run 13', async () => {
  const { desk } = await mountDesk([makeRun({ issue: 12 }), makeRun({ issue: 13, title: 'Thirteen' })], '/live?run=13');
  expect(desk.find('.head .tag').text()).toBe('#13');
  expect(desk.find('h1').text()).toBe('Thirteen');
});

test('selecting another run in the route shows it', async () => {
  const { desk, router } = await mountDesk([makeRun({ issue: 12 }), makeRun({ issue: 13 })], '/live?run=13');
  await router.push('/live?run=12');
  expect(desk.find('.head .tag').text()).toBe('#12');
});

test('a 120-character title and step have the ellipsis classes', async () => {
  const long = 'x'.repeat(120);
  const { desk } = await mountDesk([
    makeRun({ title: long, step: long, steps: [{ name: 'checks', kind: 'factory', at: NOW - 5000, failed: false }] }),
  ]);
  expect(desk.find('h1').text()).toBe(long);
  expect(desk.find('h1').classes()).toContain('ell');
  expect(desk.find('.ro-cmd').classes()).toContain('ell');
});

test('the header shows the stage, the branch and the link to the issue', async () => {
  const { desk } = await mountDesk([makeRun({ issue: 13, stage: 'review' })]);
  expect(desk.find('.meta .chip').text()).toBe('review');
  expect(desk.find('.meta').text()).toContain('factory/issue-13');
  expect(desk.find('.meta a').attributes('href')).toBe('https://github.com/acme/score-pad/issues/13');
});

test('the pipeline card shows Elapsed and Since last step', async () => {
  const { desk } = await mountDesk([makeRun({ startedAt: NOW - 125_000, lastStepAt: NOW - 7000 })]);
  expect(desk.find('[data-elapsed]').text()).toBe('2:05');
  expect(desk.find('[data-idle]').text()).toBe('0:07');
});

test('activity and usage sit side by side', async () => {
  const { desk } = await mountDesk([makeRun({ activity: [{ session: 'implement', text: '📖 a.mjs', at: NOW - 1000 }] })]);
  expect(desk.find('.bottom [aria-label=Activity] .fr-arg').text()).toBe('a.mjs');
  expect(desk.find('.bottom .usage').exists()).toBe(true);
});

test('/run/13 shows run 13', async () => {
  const { desk } = await mountDesk([makeRun({ issue: 12 }), makeRun({ issue: 13, title: 'Thirteen' })], '/run/13');
  expect(desk.find('.head .tag').text()).toBe('#13');
});

test('/run/99 for an issue that is not running shows the empty state', async () => {
  const { desk } = await mountDesk([makeRun({ issue: 12 })], '/run/99');
  expect(desk.find('.empty').text()).toContain('Nothing to do.');
  expect(desk.find('.head .tag').exists()).toBe(false);
});

test('the header has the Stop button for the shown run', async () => {
  const { desk } = await mountDesk([makeRun({ issue: 13 })]);
  expect(desk.findComponent(StopButton).props('issue')).toBe(13);
  expect(desk.find('.top .btn-stop').exists()).toBe(true);
});
