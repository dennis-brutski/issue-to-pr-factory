import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createMemoryHistory, type Router } from 'vue-router';
import { approveIssue, approveSetup, inbox, retry, setupDiff } from '../../api';
import { useToasts } from '../../composables/useToasts';
import type { Item } from '../../model/inbox';
import { createAppRouter } from '../../router';
import { useInboxStore } from '../../stores/inbox';
import AnswerForm from './AnswerForm.vue';
import ConfidenceBar from './ConfidenceBar.vue';
import { DIFF, makeInbox, makeReady, makeSetup, makeStopped, SHA, scrollDiff } from './fixtures';
import InboxCard from './InboxCard.vue';

vi.mock('../../api', () => ({ inbox: vi.fn(), retry: vi.fn(), approveIssue: vi.fn(), setupDiff: vi.fn(), approveSetup: vi.fn() }));

const NOW = Date.parse('2026-12-03T13:00:00Z');
let router: Router;

beforeEach(async () => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.mocked(inbox).mockReset().mockResolvedValue({ ok: true, inbox: makeInbox() });
  vi.mocked(retry).mockReset().mockResolvedValue({ ok: true, retried: 1 });
  vi.mocked(approveIssue).mockReset().mockResolvedValue({ ok: true, approved: 5, stage: 'implement' });
  vi.mocked(setupDiff).mockReset().mockResolvedValue({ ok: true, sha: SHA, files: ['package.json', '.npmrc'], diff: DIFF });
  vi.mocked(approveSetup).mockReset().mockResolvedValue({ ok: true, approvedSetup: 7, sha: SHA });
  router = createAppRouter(createMemoryHistory());
  await router.push('/inbox');
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

async function mountCard(entry: Item, compact = false) {
  const card = mount(InboxCard, { props: { entry, compact }, global: { plugins: [router] } });
  await flushPromises();
  return card;
}

// The card's head, one space between its parts.
const head = (card: { find(s: string): { text(): string } }) => card.find('.ic-h').text().replace(/\s+/g, ' ');
const lastToast = () => useToasts().toasts.value.at(-1)?.text;
const stopped = (over = {}): Item => ({ kind: 'stopped', item: makeStopped({ number: 1, title: 'Keep scores after reload', reworks: 2, ...over }) });

test('a stopped card shows the issue, its stage, the reason, when, the detail and the whole stop under Details', async () => {
  const card = await mountCard(stopped());
  expect(card.attributes('aria-label')).toBe('#1 stopped');
  expect(head(card)).toBe('#1Keep scores after reloadimplement ⏸ stopped 3h ago');
  expect(card.find('.ic-reason').text()).toBe('a check failed ×2');
  expect(card.find('.detail').text()).toBe('expected 1, got 2');
  expect(card.find('details.more .log').exists()).toBe(false);
  expect(card.find('a[target=_blank]').attributes('href')).toBe('https://github.com/acme/score-pad/issues/1');
  expect(card.find('.ic-a .btn-primary').text()).toBe('Retry');
  expect(card.findComponent(ConfidenceBar).exists()).toBe(false);
});

test('a stop that says more shows it under Details', async () => {
  const card = await mountCard(stopped({ stop: '🏭 **Factory stopped (implement).**\n\n`npm test` failed:\n\nexpected 1, got 2' }));
  expect(card.find('.detail').text()).toBe('`npm test` failed:');
  expect(card.find('details.more .log').text()).toBe('`npm test` failed:\n\nexpected 1, got 2');
});

test('a stop that was not clear shows the confidence and puts Answer and retry first', async () => {
  const card = await mountCard(stopped({ label: 'not clear enough', confidence: 55, needs: 70 }));
  expect(card.findComponent(ConfidenceBar).props()).toEqual({ confidence: 55, needs: 70 });
  expect(card.find('.ic-a .btn-primary').text()).toBe('Answer and retry');
});

// A not-clear stop whose confidence passed, blocked by two contradictions, a wrong claim and a checkable score of 1.
const NOT_CLEAR = '🏭 **Factory stopped (gate).**\n\nThis issue is not clear enough to build without guessing (confidence 85 of 100, needs 70; clarity 2 · size 3 · checkable 1).'
  + '\n\nContradictions:\n\n- Title says rows, body says columns\n- B\n\nClaims the code does not support:\n\n- C: d\n\nQuestions:\n\n- Which page?\n\nAnswer in a comment, then remove the label.';
const blocked = (over = {}): Item => stopped({
  label: 'not clear enough', stage: 'gate', confidence: 85, needs: 70, stop: NOT_CLEAR,
  blockers: { contradictions: ['Title says rows, body says columns', 'B'], wrongClaims: ['C: d'], low: ['checkable'], questions: 1 }, ...over,
});

test('a not-clear stop names what blocked it, the reworks chip stays', async () => {
  const card = await mountCard(blocked());
  expect(card.find('.ic-reason').text().replace(/\s+/g, ' ')).toBe('Blocked by: 2 contradictions · 1 wrong claim · checkable 1/3 ×2');
});

test('a not-clear stop whose confidence passed says so instead of the bar', async () => {
  const card = await mountCard(blocked());
  expect(card.findComponent(ConfidenceBar).exists()).toBe(false);
  expect(card.find('.passed').text()).toBe('✓ confidence 85 (needs 70)');
});

test('a not-clear stop with low confidence keeps the bar and names it first', async () => {
  const card = await mountCard(blocked({ confidence: 55, blockers: { contradictions: [], wrongClaims: ['C: d', 'E: f'], low: ['clarity', 'size'], questions: 0 } }));
  expect(card.find('.ic-reason').text().replace(/\s+/g, ' ')).toBe('Blocked by: confidence 55 · 2 wrong claims · clarity 1/3 · size 1/3 ×2');
  expect(card.findComponent(ConfidenceBar).props()).toEqual({ confidence: 55, needs: 70 });
  expect(card.find('.passed').exists()).toBe(false);
});

test('a not-clear stop blocked by confidence alone says so', async () => {
  const card = await mountCard(blocked({ confidence: 55, blockers: { contradictions: [], wrongClaims: [], low: [], questions: 1 } }));
  expect(card.find('.ic-reason').text().replace(/\s+/g, ' ')).toBe('Blocked by: confidence 55 ×2');
  expect(card.findComponent(ConfidenceBar).exists()).toBe(true);
  expect(card.find('.detail').exists()).toBe(false);
});

test('a blocked card shows the first contradiction as its detail', async () => {
  const card = await mountCard(blocked());
  expect(card.find('.detail').text()).toBe('Title says rows, body says columns');
});

test('a blocked card without contradictions shows the first wrong claim', async () => {
  const card = await mountCard(blocked({ blockers: { contradictions: [], wrongClaims: ['C: d', 'E: f'], low: [], questions: 1 } }));
  expect(card.find('.detail').text()).toBe('C: d');
});

test('a blocked card counts its questions', async () => {
  expect((await mountCard(blocked())).find('.questions').text()).toBe('1 question');
  const many = await mountCard(blocked({ blockers: { contradictions: ['A'], wrongClaims: [], low: [], questions: 3 } }));
  expect(many.find('.questions').text()).toBe('3 questions');
  const none = await mountCard(blocked({ blockers: { contradictions: ['A'], wrongClaims: [], low: [], questions: 0 } }));
  expect(none.find('.questions').exists()).toBe(false);
});

test('a blocked card holds the whole stop text after its heading under Details', async () => {
  const card = await mountCard(blocked());
  expect(card.find('details.more .log').text()).toBe(NOT_CLEAR.split('\n\n').slice(1).join('\n\n'));
});

test('a compact blocked card shows the same, without Details', async () => {
  const card = await mountCard(blocked(), true);
  expect(card.find('.ic-reason').text().replace(/\s+/g, ' ')).toBe('Blocked by: 2 contradictions · 1 wrong claim · checkable 1/3 ×2');
  expect(card.find('.passed').text()).toBe('✓ confidence 85 (needs 70)');
  expect(card.find('.detail').text()).toBe('Title says rows, body says columns');
  expect(card.find('.questions').text()).toBe('1 question');
  expect(card.find('details.more').exists()).toBe(false);
});

test('a not-clear stop with nothing to name, or without blockers, looks as before', async () => {
  for (const blockers of [null, { contradictions: [], wrongClaims: [], low: [], questions: 1 }]) {
    const stop = '🏭 **Factory stopped (gate).**\n\nThis issue is not clear enough (confidence 85 of 100, needs 70).\n\nQuestions:\n\n- Which page?';
    const card = await mountCard(blocked({ stop, blockers }));
    expect(card.find('.ic-reason').text().replace(/\s+/g, ' ')).toBe('not clear enough ×2');
    expect(card.findComponent(ConfidenceBar).props()).toEqual({ confidence: 85, needs: 70 });
    expect(card.find('.passed').exists()).toBe(false);
    expect(card.find('.detail').text()).toBe('This issue is not clear enough (confidence 85 of 100, needs 70).');
    expect(card.find('.questions').exists()).toBe(false);
  }
});

test('a double click on Retry sends one request, then the inbox loads again', async () => {
  let answer: (r: { ok: true; retried: number }) => void = () => {};
  vi.mocked(retry).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  const card = await mountCard(stopped());
  const button = card.find('[data-retry]');
  await button.trigger('click');
  expect(button.attributes('disabled')).toBeDefined();
  (button.element as HTMLButtonElement).disabled = false;
  await button.trigger('click');
  answer({ ok: true, retried: 1 });
  await flushPromises();
  expect(retry).toHaveBeenCalledTimes(1);
  expect(retry).toHaveBeenCalledWith(1);
  expect(lastToast()).toBe('#1 retry queued');
  expect(inbox).toHaveBeenCalledTimes(1);
});

test('a 409 shows its message as a toast and the inbox loads again', async () => {
  vi.mocked(retry).mockResolvedValue({ ok: false, error: '#1 is not waiting for you' });
  const card = await mountCard(stopped());
  await card.find('[data-retry]').trigger('click');
  await flushPromises();
  expect(lastToast()).toBe('#1 is not waiting for you');
  expect(inbox).toHaveBeenCalledTimes(1);
});

test('Answer and retry opens the form; Post and retry sends the answer and closes it', async () => {
  const card = await mountCard(stopped());
  await card.find('[data-answer]').trigger('click');
  expect(card.findComponent(AnswerForm).props('issue')).toBe(1);
  await card.find('textarea').setValue('Use three columns.');
  await card.find('[data-post]').trigger('click');
  await flushPromises();
  expect(retry).toHaveBeenCalledWith(1, 'Use three columns.');
  expect(lastToast()).toBe('Answer posted on #1 · retry queued');
  expect(card.findComponent(AnswerForm).exists()).toBe(false);
});

test('Post and retry with an empty answer refuses and marks the field', async () => {
  const card = await mountCard(stopped());
  await card.find('[data-answer]').trigger('click');
  await card.find('[data-post]').trigger('click');
  await flushPromises();
  expect(retry).not.toHaveBeenCalled();
  expect(card.find('textarea').attributes('aria-invalid')).toBe('true');
});

test('a ready card approves for implement or explore', async () => {
  const card = await mountCard({ kind: 'ready', item: makeReady(5, { title: 'Dark mode', body: 'Follow the system setting.', priority: 'high', effort: 'small' }) });
  expect(card.attributes('aria-label')).toBe('#5 ready');
  expect(head(card)).toBe('#5Dark mode ○ ready to approve');
  expect(card.find('.detail').text()).toBe('Follow the system setting.');
  expect(card.findAll('.ic-b .chip').map((c) => c.text())).toEqual(['high', 'small']);
  await card.find('[data-implement]').trigger('click');
  await flushPromises();
  expect(approveIssue).toHaveBeenCalledWith(5, 'implement');
  expect(lastToast()).toBe('#5 labelled agent:implement');
  await card.find('[data-explore]').trigger('click');
  await flushPromises();
  expect(approveIssue).toHaveBeenLastCalledWith(5, 'explore');
});

test('approve setup stays disabled until every file was scrolled to the end', async () => {
  const card = await mountCard({ kind: 'setup', item: makeSetup({ number: 7 }) });
  expect(card.attributes('aria-label')).toBe('#7 setup approval');
  const approve = () => card.find('[data-approve]');
  expect(approve().text()).toBe('Approve setup for a1b2c3d');
  expect(approve().attributes('disabled')).toBeDefined();
  expect(card.find('[data-approvehint]').text()).toBe('Read every file to the end first (0 of 2).');
  await scrollDiff(card.find('.df-b'), 200);
  expect(approve().attributes('disabled')).toBeDefined();
  expect(card.find('[data-approvehint]').text()).toBe('Read every file to the end first (1 of 2).');
  await card.findAll('.df-h')[1].trigger('click');
  await scrollDiff(card.findAll('.df-b')[1], 200);
  expect(approve().attributes('disabled')).toBeUndefined();
  expect(card.find('[data-approvehint]').text()).toBe('Setup runs on the next poll.');
  await approve().trigger('click');
  await flushPromises();
  expect(approveSetup).toHaveBeenCalledWith(7, SHA);
  expect(lastToast()).toBe('Setup approved for a1b2c3d · runs on the next poll');
});

test('a compact stopped card leaves out Details and GitHub; Answer and retry opens the form on the inbox page', async () => {
  await router.push('/live');
  const card = await mountCard(stopped({ stop: '🏭 **Factory stopped (implement).**\n\na\n\nb' }), true);
  expect(card.find('details').exists()).toBe(false);
  expect(card.find('a[target=_blank]').exists()).toBe(false);
  expect(card.findComponent(AnswerForm).exists()).toBe(false);
  await card.find('[data-answer]').trigger('click');
  await flushPromises();
  expect(router.currentRoute.value.path).toBe('/inbox');
  expect(useInboxStore().answering).toEqual([1]);
});

test('a compact setup card is a link to the inbox with its files and commit', async () => {
  const card = await mountCard({ kind: 'setup', item: makeSetup({ number: 7, files: ['package.json', '.npmrc'] }) }, true);
  expect(card.element.tagName).toBe('A');
  expect(card.attributes('href')).toBe('/inbox');
  expect(card.find('.files').text()).toBe('package.json · .npmrc · a1b2c3d');
  expect(setupDiff).not.toHaveBeenCalled();
});
