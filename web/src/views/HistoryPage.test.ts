import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import { createAppRouter } from '../router';
import type { HistoryItem } from '../types';
import HistoryPage from './HistoryPage.vue';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const usage = { turns: 0, durationMs: 0, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0, models: [], denials: 0, reason: undefined };

function item(issue: number, over: Partial<HistoryItem> = {}): HistoryItem {
  return {
    issue, index: 1, title: `Issue ${issue}`, startedAt: NOW - 3_600_000, endedAt: NOW - 3_000_000, nextAt: null, stage: 'implement',
    outcome: { kind: 'pull request', url: `https://github.com/acme/web/pull/${issue + 1}` }, usage, sessionCount: 2, stepCount: 3, ...over,
  };
}

const runs = [
  item(409, { index: 2, title: 'Show the history on the cockpit page', usage: { ...usage, costUsd: 1.25 } }),
  item(410, { title: 'Stats for the owner', stage: 'review', outcome: { kind: 'stopped', label: 'agent could not finish', stage: 'review' }, usage: { ...usage, denials: 2 } }),
  item(409, { title: 'Show the history on the cockpit page', usage: { ...usage, costUsd: 0.5 } }),
  item(12, { title: 'Fix the History link', stage: 'review', outcome: { kind: 'pushed' } }),
];

function answer(status: number, body: unknown) {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

async function mountPage() {
  const router = createAppRouter(createMemoryHistory());
  await router.push('/history');
  const page = mount(HistoryPage, { global: { plugins: [createPinia(), router] } });
  await flushPromises();
  return { page, router };
}

const shown = (page: Awaited<ReturnType<typeof mountPage>>['page']) => page.findAll('tbody tr').map((r) => r.find('.tag').text());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('lists every run, one row per run, newest first, as the server sends them', async () => {
  answer(200, { runs });
  const { page } = await mountPage();
  expect(shown(page)).toEqual(['#409', '#410', '#409', '#12']);
  expect(page.text()).toContain('4 runs');
});

test('a row links to its run of the issue', async () => {
  answer(200, { runs });
  const { page } = await mountPage();
  expect(page.findAll('tbody tr .ti a').map((a) => a.attributes('href'))).toEqual(['/history/409?run=2', '/history/410?run=1', '/history/409?run=1', '/history/12?run=1']);
});

test('the search finds #409 and part of a title', async () => {
  answer(200, { runs });
  const { page } = await mountPage();
  await page.find('input[type=search]').setValue('#409');
  expect(shown(page)).toEqual(['#409', '#409']);
  await page.find('input[type=search]').setValue('history LINK');
  expect(shown(page)).toEqual(['#12']);
});

test('the stage and outcome filters combine with each other and the search', async () => {
  answer(200, { runs });
  const { page } = await mountPage();
  await page.find('select[data-filter=stage]').setValue('review');
  expect(shown(page)).toEqual(['#410', '#12']);
  await page.find('select[data-filter=outcome]').setValue('stopped');
  expect(shown(page)).toEqual(['#410']);
  await page.find('input[type=search]').setValue('fix');
  expect(shown(page)).toEqual([]);
});

test('the outcome filter offers the five outcomes of the API', async () => {
  answer(200, { runs });
  const { page } = await mountPage();
  expect(page.findAll('select[data-filter=outcome] option').map((o) => o.attributes('value'))).toEqual(['all', 'pull request', 'stopped', 'write-up', 'pushed', 'unknown']);
});

test("a stop shows its label as a note, a pull request its number", async () => {
  answer(200, { runs });
  const { page } = await mountPage();
  const oc = page.findAll('tbody tr .oc');
  expect(oc[1].text()).toBe('⏸ stopped agent could not finish');
  expect(oc[0].text()).toBe('✔ pull request #410');
});

test('the totals add up the runs shown', async () => {
  answer(200, { runs });
  const { page } = await mountPage();
  await page.find('input[type=search]').setValue('409');
  expect(page.find('[data-totals]').text()).toBe('total ≈ $1.75 · 20m machine');
});

test('no run that matches shows the empty state', async () => {
  answer(200, { runs });
  const { page } = await mountPage();
  await page.find('input[type=search]').setValue('nothing like this');
  expect(page.find('table').exists()).toBe(false);
  expect(page.find('.empty').text()).toContain('No runs match.');
});

test('a run without a title shows its number', async () => {
  answer(200, { runs: [item(5, { title: null })] });
  const { page } = await mountPage();
  expect(page.find('tbody .ti a').text()).toBe('#5');
});

test('an error of the server is shown', async () => {
  answer(502, { error: 'could not read GitHub: gh: no network' });
  const { page } = await mountPage();
  expect(page.find('[role=alert]').text()).toContain('could not read GitHub: gh: no network');
});

test('a run that ended under a minute ago shows "now", not "now ago"', async () => {
  answer(200, { runs: [item(5, { endedAt: NOW - 10_000 }), item(6)] });
  const { page } = await mountPage();
  const when = page.findAll('tbody tr').map((r) => r.findAll('td').at(-1)?.text());
  expect(when).toEqual(['now', '50m ago']);
});

test('the outcome filter shows each outcome with its mark', async () => {
  answer(200, { runs });
  const { page } = await mountPage();
  expect(page.findAll('select[data-filter=outcome] option').map((o) => o.text())).toEqual(['All outcomes', '✔ pull request', '⏸ stopped', '✔ write-up', '✔ pushed', '? unknown']);
});

test('while the history loads, the page shows the loading card and no totals or run count', async () => {
  let reply: (r: Response) => void = () => {};
  vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { reply = resolve; }));
  const { page } = await mountPage();
  expect(page.find('[role=status]').text()).toBe('Loading…');
  expect(page.find('[data-totals]').exists()).toBe(false);
  expect(page.find('.head .dim').exists()).toBe(false);
  expect(page.text()).not.toContain('No runs match.');
  reply(new Response(JSON.stringify({ runs }), { status: 200 }));
  await flushPromises();
  expect(page.find('[role=status]').exists()).toBe(false);
  expect(page.text()).toContain('4 runs');
  expect(page.find('[data-totals]').exists()).toBe(true);
  expect(shown(page)).toEqual(['#409', '#410', '#409', '#12']);
});

test('while the history loads, the table is a busy skeleton and the filters can be used', async () => {
  vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));
  const { page } = await mountPage();
  const busy = page.find('[aria-busy="true"]');
  expect(busy.find('[role=status]').text()).toBe('Loading…');
  expect(busy.findAll('tbody tr')).toHaveLength(8);
  expect(busy.findAll('.sk').length).toBeGreaterThan(8);
  await page.find('select[data-filter=stage]').setValue('review');
  expect((page.find('select[data-filter=stage]').element as HTMLSelectElement).value).toBe('review');
});
