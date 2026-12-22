import { enableAutoUnmount, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useLiveStep } from '../../composables/useLiveStep';
import type { Run } from '../../types';
import { makeRun, NOW } from './fixtures';
import NowReadout from './NowReadout.vue';

/** The readout of a run, with what decides its step. */
function show(run: Run) {
  const step = useLiveStep(run);
  return { r: mount(NowReadout, { props: { run, step } }), step };
}
const line = (text: string, at: number, session = 'implement') => ({ session, text, at });

enableAutoUnmount(afterEach);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.useRealTimers();
});

test('a factory step shows what it does and the time since the last step', () => {
  const run = makeRun({ steps: [{ name: 'checks', kind: 'factory', at: NOW - 90_000, failed: false }], step: 'npm test', lastStepAt: NOW - 12_000,
    activity: [line('npm test', NOW - 12_000, 'factory')] });
  const { r } = show(run);
  expect(r.find('.now b').text()).toBe('checks');
  expect(r.find('.chip').classes()).toContain('chip-fac');
  expect(r.find('.sa [data-sentence]').text()).toBe('npm test');
  expect(r.find('[data-step-time]').text()).toBe('0:12');
  expect(r.find('.ro-foot').text()).toBe('factory step');
});

test('an agent step names its session; with no lastStepAt it counts from the step', () => {
  const run = makeRun({ steps: [{ name: 'implement', kind: 'agent', at: NOW - 65_000, failed: false }], session: 'implement', step: 'Edit lib/a.mjs',
    activity: [line('Edit lib/a.mjs', NOW - 65_000)] });
  const { r } = show(run);
  expect(r.findAll('.sa .code li').map((l) => l.text())).toEqual(['Edit lib/a.mjs']);
  expect(r.find('[data-step-time]').text()).toBe('1:05');
  expect(r.find('.ro-foot').text()).toBe('session implement');
});

test('a long command is not cut: the step area has all of it', () => {
  const long = `node --test ${'test/a-long-name.test.mjs '.repeat(5)}`.trim();
  const run = makeRun({ steps: [{ name: 'implement', kind: 'agent', at: NOW, failed: false }], session: 'implement', step: long, activity: [line(long, NOW)] });
  expect(show(run).r.find('.sa .code li').text()).toBe(long);
});

test('the description of a command is the headline, and the step area has every line', () => {
  const text = '⚙ # Write it\ncat > a <<E\nx\nE';
  const run = makeRun({ steps: [{ name: 'implement', kind: 'agent', at: NOW, failed: false }], step: text, activity: [line(text, NOW)] });
  const { r } = show(run);
  expect(r.find('[data-now-title]').text()).toBe('Write it');
  expect(r.find('.sa [data-title]').text()).toBe('Write it');
  expect(r.findAll('.sa .code li')).toHaveLength(3);
});

test('the step area shows the picked step, and lets go of it when the reader goes back to now', async () => {
  const old = { session: 'implement', text: '📖 old.ts', at: NOW - 9000 };
  const run = makeRun({
    steps: [{ name: 'implement', kind: 'agent', at: NOW - 9000, failed: false }], session: 'implement', step: '📖 a.ts', lastStepAt: NOW,
    activity: [old, { session: 'implement', text: '📖 a.ts', at: NOW }],
  });
  const { r, step } = show(run);
  step.pick(old);
  await r.vm.$nextTick();
  expect(r.find('.sa .code li').text()).toBe('old.ts');
  await r.find('.sa button').trigger('click');
  expect(step.following).toBe(true);
  expect(r.find('.sa .code li').text()).toBe('a.ts');
});

test('a run with no steps shows nothing', () => {
  expect(show(makeRun()).r.find('.readout').exists()).toBe(false);
});

test('the running pill and the step kind explain themselves on hover', () => {
  const run = makeRun({ steps: [{ name: 'implement', kind: 'agent', at: NOW - 65_000, failed: false }], session: 'implement' });
  const { r } = show(run);
  expect(r.find('.pill').attributes('title')).toBe('The run is going');
  expect(r.find('.chip').attributes('title')).toBe('A step an agent session runs');
});

/** A run in its checks for `seconds`, which usually take `usualMs`. */
const checking = (seconds: number, usualMs: number | null) => makeRun({
  steps: [{ name: 'checks and held-out checks', kind: 'factory', at: NOW - seconds * 1000, failed: false }], step: 'checks and held-out checks', lastStepAt: NOW - seconds * 1000,
  activity: [{ ...line('checks and held-out checks', NOW - seconds * 1000, 'factory'), detail: { kind: 'checks', items: [], output: [], usualMs } }],
});

test('the bar says checks for checks with held-out ones, how long they usually take, and has a line that grows', async () => {
  const { r } = show(checking(65, 130_000));
  expect(r.find('.now b').text()).toBe('checks');
  expect(r.find('[data-now-title]').text()).toBe('');
  expect(r.find('[data-usual]').text()).toBe('usually 2m 10s');
  expect(r.find('[data-usual]').classes()).not.toContain('over');
  expect(r.find('[data-progress]').attributes('style')).toContain('width: 50%');
  vi.advanceTimersByTime(13_000);
  await r.vm.$nextTick();
  expect(r.find('[data-progress]').attributes('style')).toContain('width: 60%');
});

test('past the usual time the bar says so in the waiting colour, with a full line', () => {
  const { r } = show(checking(140, 130_000));
  expect(r.find('[data-usual]').text()).toBe('longer than usual (2m 10s)');
  expect(r.find('[data-usual]').classes()).toContain('over');
  expect(r.find('[data-progress]').attributes('style')).toContain('width: 100%');
  expect(r.find('[data-progress]').classes()).toContain('over');
});

test('without past runs the bar has no usual time and no line', () => {
  const { r } = show(checking(18, null));
  expect(r.find('[data-usual]').exists()).toBe(false);
  expect(r.find('[data-progress]').exists()).toBe(false);
  expect(r.find('[data-step-time]').text()).toBe('0:18');
});

/** Room for the panel in a card 1,000 pixels wide: 21rem is 336 pixels here, 70% is 700, and the normal width is 336. */
function layOut() {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    // As the stylesheet does it: the saved width within its limits, or the normal one.
    const saved = parseFloat(this.style.getPropertyValue('--now-width'));
    return new DOMRect(0, 0, Number.isNaN(saved) ? 336 : Math.min(700, Math.max(336, saved)), 400);
  });
}
/** A shown readout with its line, and what the line says its width is. */
function showLine() {
  layOut();
  const run = makeRun({ steps: [{ name: 'implement', kind: 'agent', at: NOW, failed: false }], step: '📖 a.ts', activity: [line('📖 a.ts', NOW)] });
  const { r } = show(run);
  const divider = r.find('[role=separator]');
  return { r, divider, width: () => Number(divider.attributes('aria-valuenow')) };
}
const at = (clientX: number) => ({ clientX, button: 0, pointerId: 1 });

describe('the line beside the panel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  test('is a focusable separator with a name, its orientation and its values', async () => {
    const { r, divider, width } = showLine();
    await r.vm.$nextTick();
    expect(divider.attributes()).toMatchObject({
      tabindex: '0', 'aria-label': 'Width of the Now panel', 'aria-orientation': 'vertical', 'aria-valuemin': '336', 'aria-valuemax': '700',
    });
    expect(width()).toBe(336);
    expect(r.find('.readout').attributes('style')).toBeUndefined();
  });

  test('dragged left makes the panel wider by the distance, dragged right narrower, and stores it', async () => {
    const { r, divider, width } = showLine();
    await divider.trigger('pointerdown', at(600));
    await divider.trigger('pointermove', at(500));
    expect(width()).toBe(436);
    expect(divider.classes()).toContain('dragging');
    await divider.trigger('pointermove', at(540));
    expect(width()).toBe(396);
    await divider.trigger('pointerup', at(540));
    expect(divider.classes()).not.toContain('dragging');
    await divider.trigger('pointermove', at(300));
    expect(width()).toBe(396);
    expect(r.find('.readout').attributes('style')).toContain('--now-width: 396px');
    expect(localStorage.getItem('cockpit-now-width')).toBe('396');
  });

  test('dragged past a limit stops there', async () => {
    const { divider, width } = showLine();
    await divider.trigger('pointerdown', at(600));
    await divider.trigger('pointermove', at(0));
    expect(width()).toBe(700);
    expect(localStorage.getItem('cockpit-now-width')).toBe('700');
    await divider.trigger('pointermove', at(900));
    expect(width()).toBe(336);
    expect(localStorage.getItem('cockpit-now-width')).toBe('336');
  });

  test('pressed without a move, or with another button, changes nothing', async () => {
    const { divider } = showLine();
    await divider.trigger('pointerdown', at(600));
    await divider.trigger('pointermove', at(600));
    await divider.trigger('pointerup', at(600));
    await divider.trigger('pointerdown', { ...at(600), button: 2 });
    await divider.trigger('pointermove', at(500));
    expect(localStorage.getItem('cockpit-now-width')).toBe(null);
  });

  test('moves with the left and right arrow keys, up to the limits', async () => {
    const { divider, width } = showLine();
    await divider.trigger('keydown', { key: 'ArrowRight' });
    expect(localStorage.getItem('cockpit-now-width')).toBe(null);
    await divider.trigger('keydown', { key: 'ArrowLeft' });
    await divider.trigger('keydown', { key: 'ArrowLeft' });
    expect(width()).toBe(368);
    await divider.trigger('keydown', { key: 'ArrowRight' });
    expect(width()).toBe(352);
    for (let i = 0; i < 40; i++) await divider.trigger('keydown', { key: 'ArrowLeft' });
    expect(width()).toBe(700);
  });

  test('leaves Alt+← to the browser, which goes back a page', async () => {
    const { divider } = showLine();
    await divider.trigger('keydown', { key: 'ArrowLeft', altKey: true });
    expect(localStorage.getItem('cockpit-now-width')).toBe(null);
  });

  test('a double-click goes back to the normal width and forgets the saved one', async () => {
    localStorage.setItem('cockpit-now-width', '500');
    const { r, divider, width } = showLine();
    await r.vm.$nextTick();
    expect(width()).toBe(500);
    await divider.trigger('dblclick');
    expect(width()).toBe(336);
    expect(r.find('.readout').attributes('style') ?? '').not.toContain('--now-width');
    expect(localStorage.getItem('cockpit-now-width')).toBe(null);
  });

  test('a saved width too large for the card counts as the largest one, and narrows from there', async () => {
    localStorage.setItem('cockpit-now-width', '5000');
    const { r, divider, width } = showLine();
    await r.vm.$nextTick();
    expect(width()).toBe(700);
    await divider.trigger('keydown', { key: 'ArrowRight' });
    expect(width()).toBe(684);
  });
});

test('with a pipeline step open, the Now bar goes on showing the running step', async () => {
  const run = makeRun({
    steps: [{ name: 'brakes', kind: 'factory', at: NOW - 60_000, failed: false }, { name: 'push', kind: 'factory', at: NOW - 12_000, failed: false }],
    step: 'push', lastStepAt: NOW - 12_000, activity: [line('push', NOW - 12_000, 'factory')],
  });
  const { r, step } = show(run);
  step.open({ name: 'brakes', kind: 'factory', status: 'done', startedAt: NOW - 60_000, seconds: 48 });
  await r.vm.$nextTick();
  expect(r.find('.sa [data-title]').text()).toBe('brakes');
  expect(r.find('.now b').text()).toBe('push');
  vi.advanceTimersByTime(3000);
  await r.vm.$nextTick();
  expect(r.find('[data-step-time]').text()).toBe('0:15');
});
