import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Activity, Run } from '../../types';
import { makeRun, NOW } from './fixtures';
import StepArea from './StepArea.vue';

const SCRIPT = "⚙ # Write the usage model\ncat > usage.ts <<'E'\nimport a;\n\n  indented\nE";
const line = (text: string, at: number): Activity => ({ session: 'implement', text, at });
const steps = [{ name: 'implement', kind: 'agent' as const, at: NOW - 60_000, failed: false }];

/** A running run whose last activity line is its step. */
function runOf(activity: Activity[], over: Partial<Run> = {}): Run {
  const last = activity.at(-1);
  return makeRun({ steps, session: 'implement', step: last?.text ?? null, lastStepAt: last?.at ?? null, activity, ...over });
}

/** The step area with its picked step kept as a parent keeps it, through v-model. */
function show(run: Run, phone = false) {
  const area = mount(StepArea, {
    props: { run, picked: null, phone, 'onUpdate:picked': (p: Activity | null) => area.setProps({ picked: p }) },
    attachTo: document.body,
  });
  return area;
}

const lines = (area: ReturnType<typeof show>) => area.findAll('.code li').map((l) => l.element.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

test('follows the running step: its description, every line as it is, and Following now', () => {
  const area = show(runOf([line('📖 a.ts', NOW - 9000), line(SCRIPT, NOW - 5000)]));
  expect(area.find('[data-title]').text()).toBe('Write the usage model');
  expect(lines(area)).toEqual(["cat > usage.ts <<'E'", 'import a;', '', '  indented', 'E']);
  expect(area.find('[data-meta]').text()).toBe('Bash · 5 lines · step 2');
  expect(area.find('[data-follow]').text()).toBe('Following now');
  expect(area.classes()).toContain('following');
  expect(area.find('button').exists()).toBe(false);
});

test('a command with no description has its first line as the title', () => {
  const area = show(runOf([line('⚙ cd web\nnpm test', NOW)]));
  expect(area.find('[data-title]').text()).toBe('cd web');
  expect(lines(area)).toEqual(['cd web', 'npm test']);
});

test('a factory step gets a $; Read shows its path', () => {
  const factory = makeRun({ steps: [{ name: 'checks', kind: 'factory', at: NOW, failed: false }], step: 'npm test' });
  expect(lines(show(factory))).toEqual(['$ npm test']);
  expect(lines(show(runOf([line('📖 lib/a.mjs', NOW)])))).toEqual(['lib/a.mjs']);
});

test('while the agent thinks, the area keeps the step before, with the time that step took', () => {
  const area = show(runOf([line('⚙ npm test', NOW - 9000), line('🧠 thinking', NOW - 2000)]));
  expect(lines(area)).toEqual(['npm test']);
  expect(area.find('[data-meta]').text()).toBe('Bash · 1 line · 7s · step 1');
  expect(area.find('[data-follow]').exists()).toBe(true);
});

test('a running step the activity has not got yet shows no time', () => {
  const area = show(runOf([line('📖 a.ts', NOW - 9000)], { step: '⚙ npm test', lastStepAt: NOW }));
  expect(area.find('[data-meta]').text()).toBe('Bash · 1 line · step 2');
});

test('a picked step lasts until the running step the activity has not got yet', async () => {
  const a = line('📖 a.ts', NOW - 9000);
  const area = show(runOf([a], { step: '⚙ npm test', lastStepAt: NOW }));
  await area.setProps({ picked: a });
  expect(area.find('[data-meta]').text()).toBe('Read · 1 line · 9s · step 1');
});

test('a run that has only thought so far has no area', () => {
  expect(show(runOf([line('🧠 thinking', NOW)])).find('.sa').exists()).toBe(false);
});

test('thinking steps are not counted as steps, or as newer ones', async () => {
  const old = line('📖 old.ts', NOW - 9000);
  const area = show(runOf([line('🧠 thinking', NOW - 10_000), old, line('🧠 thinking', NOW - 8000), line('📖 a.ts', NOW - 2000), line('🧠 thinking', NOW)]));
  await area.setProps({ picked: old });
  expect(area.find('[data-meta]').text()).toBe('Read · 1 line · 1s · step 1');
  expect(area.find('[data-newer]').text()).toBe('1 newer step');
});

test('picking a thinking step lets it go and follows', async () => {
  const thought = line('🧠 thinking', NOW - 2000);
  const area = show(runOf([line('📖 a.ts', NOW - 9000), thought, line('📖 b.ts', NOW)]));
  await area.setProps({ picked: thought });
  expect(area.emitted('update:picked')?.at(-1)).toEqual([null]);
  expect(lines(area)).toEqual(['b.ts']);
});

test('the area changes with the run while it follows', async () => {
  const area = show(runOf([line('📖 a.ts', NOW)]));
  await area.setProps({ run: runOf([line('📖 a.ts', NOW), line('⚙ npm test', NOW + 1000)]) });
  expect(lines(area)).toEqual(['npm test']);
});

test('a picked step stays while the run moves on, says how many steps are newer, and Back to now follows again', async () => {
  const old = line('⚙ # Run it\nnpm test\nnpm run lint', NOW - 9000);
  const area = show(runOf([old, line('📖 a.ts', NOW - 2000)]));
  await area.setProps({ picked: { ...old } });
  expect(lines(area)).toEqual(['npm test', 'npm run lint']);
  expect(area.find('[data-meta]').text()).toBe('Bash · 2 lines · 7s · step 1');
  expect(area.find('[data-newer]').text()).toBe('1 newer step');
  await area.setProps({ run: runOf([old, line('📖 a.ts', NOW - 2000), line('📖 b.ts', NOW)]) });
  expect(lines(area)).toEqual(['npm test', 'npm run lint']);
  expect(area.find('[data-newer]').text()).toBe('2 newer steps');
  expect(area.classes()).not.toContain('following');
  await area.find('button').trigger('click');
  expect(area.emitted('update:picked')?.at(-1)).toEqual([null]);
  expect(lines(area)).toEqual(['b.ts']);
  expect(area.find('[data-follow]').exists()).toBe(true);
});

test('Esc inside the area follows again', async () => {
  const old = line('📖 old.ts', NOW - 9000);
  const area = show(runOf([old, line('📖 a.ts', NOW)]));
  await area.setProps({ picked: old });
  await area.find('.code').trigger('keydown', { key: 'Escape' });
  expect(lines(area)).toEqual(['a.ts']);
});

test('a click, a wheel or a touch inside the area keeps it on the step it shows', async () => {
  for (const event of ['pointerdown', 'wheel', 'touchstart']) {
    const area = show(runOf([line('📖 a.ts', NOW)]));
    await area.find('.sa-b').trigger(event);
    await area.setProps({ run: runOf([line('📖 a.ts', NOW), line('📖 b.ts', NOW + 1000)]) });
    expect(lines(area), event).toEqual(['a.ts']);
    expect(area.find('[data-newer]').text()).toBe('1 newer step');
  }
});

test('a picked step that drops out of the activity goes back to following', async () => {
  const old = line('📖 old.ts', NOW - 9000);
  const area = show(runOf([old, line('📖 a.ts', NOW)]));
  await area.setProps({ picked: old });
  await area.setProps({ run: runOf([line('📖 a.ts', NOW), line('📖 b.ts', NOW + 1000)]) });
  expect(lines(area)).toEqual(['b.ts']);
  expect(area.emitted('update:picked')?.at(-1)).toEqual([null]);
});

test('on a phone the newer count goes into the meta line', async () => {
  const old = line('📖 old.ts', NOW - 9000);
  const area = show(runOf([old, line('📖 a.ts', NOW)]), true);
  await area.setProps({ picked: old });
  expect(area.find('[data-meta]').text()).toBe('Read · 1 line · 9s · step 1 · 1 newer');
  expect(area.find('[data-newer]').exists()).toBe(false);
  expect(area.find('button').text()).toBe('Back to now');
});

test('no running step and nothing picked: no area', () => {
  expect(show(makeRun()).find('.sa').exists()).toBe(false);
});
