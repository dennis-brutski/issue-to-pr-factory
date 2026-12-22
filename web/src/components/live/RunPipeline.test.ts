import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Run, RunStep } from '../../types';
import RunPipeline from './RunPipeline.vue';

const NOW = 1_000_000_000;

const step = (name: string, at: number, kind: RunStep['kind'] = 'factory', failed = false): RunStep => ({ name, kind, at, failed });

function run(steps: RunStep[], over: Partial<Run> = {}): Run {
  return {
    issue: 7, stage: 'implement', title: 'A run', status: 'running', startedAt: NOW - 600_000, session: null, step: null,
    lastStepAt: null, endedAt: null, end: null, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0, denials: 0, sessions: 0,
    steps, activity: [], ...over,
  };
}

// Four rounds: each of the first three ends in failed checks.
const fourRounds = (): RunStep[] => {
  const t = NOW - 500_000;
  return [
    step('setup', t), step('implement', t + 1000, 'agent'), step('checks', t + 2000, 'factory', true),
    step('implement', t + 3000, 'agent'), step('checks', t + 4000, 'factory', true),
    step('implement', t + 5000, 'agent'), step('checks', t + 6000, 'factory', true),
    step('implement', t + 7000, 'agent'),
  ];
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.useRealTimers();
});

test('four rounds: the three old rounds fold, the last one is open', () => {
  const p = mount(RunPipeline, { props: { run: run(fourRounds()) } });
  expect(p.findAll('.fold')).toHaveLength(3);
  expect(p.findAll('.trk')).toHaveLength(1);
  expect(p.findAll('.rnd-l .lbl').map((l) => l.text())).toEqual(['Round 1', 'Round 2', 'Round 3', 'Round 4']);
});

test('clicking a fold opens its round, and its fold button folds it again', async () => {
  const p = mount(RunPipeline, { props: { run: run(fourRounds()) } });
  await p.findAll('.fold')[1].trigger('click');
  expect(p.findAll('.fold')).toHaveLength(2);
  expect(p.findAll('.trk')).toHaveLength(2);
  expect(p.find('.round-old .nd-name').text()).toBe('implement');
  const again = p.findAll('button').find((b) => b.text() === 'fold round 2');
  expect(again).toBeDefined();
  await again?.trigger('click');
  expect(p.findAll('.fold')).toHaveLength(3);
});

test('another run with the same number from another target starts with its old rounds folded', async () => {
  const p = mount(RunPipeline, { props: { run: run(fourRounds(), { target: 'score-pad' }) } });
  await p.findAll('.fold')[1].trigger('click');
  await p.setProps({ run: run(fourRounds(), { target: 'score-pad' }) });
  expect(p.findAll('.fold')).toHaveLength(2);
  await p.setProps({ run: run(fourRounds(), { target: 'job-search' }) });
  expect(p.findAll('.fold')).toHaveLength(3);
});

test('two rounds do not fold', () => {
  const t = NOW - 500_000;
  const p = mount(RunPipeline, { props: { run: run([step('implement', t, 'agent'), step('checks', t + 1000, 'factory', true), step('implement', t + 2000, 'agent')]) } });
  expect(p.findAll('.fold')).toHaveLength(0);
  expect(p.findAll('.trk')).toHaveLength(2);
  expect(p.find('.loop').text()).toBe('checks failed → back to the agent');
});

test('12 steps in one round go on a second row with no heading, led in by a connector', () => {
  const steps = Array.from({ length: 12 }, (_, i) => step(`step${i}`, NOW - 100_000 + i * 1000));
  const p = mount(RunPipeline, { props: { run: run(steps, { stage: 'other' }) } });
  const rows = p.findAll('.trk');
  expect(rows).toHaveLength(2);
  expect(rows[0].findAll('.nd')).toHaveLength(8);
  expect(rows[1].findAll('.nd')).toHaveLength(4);
  expect(p.findAll('.rnd-l .lbl').map((l) => l.text())).toEqual(['Round 1']);
  expect(p.text()).not.toContain('continued');
  expect(p.findAll('.rnd-l')).toHaveLength(2);
  expect(p.findAll('.nd.lead').map((n) => n.find('.nd-name').text())).toEqual(['step8']);
});

test('compact, a row holds at most eight steps', () => {
  const steps = Array.from({ length: 12 }, (_, i) => step(`step${i}`, NOW - 100_000 + i * 1000));
  const p = mount(RunPipeline, { props: { run: run(steps, { stage: 'other' }), compact: true } });
  expect(p.findAll('.trk').map((r) => r.findAll('.nd').length)).toEqual([8, 4]);
});

test('compact, an implement round is one row ending in push and pull request', () => {
  const names = ['setup', 'gate', 'implement', 'review', 'brakes', 'checks'];
  const steps = names.map((n, i) => step(n, NOW - 100_000 + i * 1000));
  const p = mount(RunPipeline, { props: { run: run(steps, { stage: 'implement' }), compact: true } });
  const rows = p.findAll('.trk');
  expect(rows).toHaveLength(1);
  const nodes = rows[0].findAll('.nd');
  expect(nodes).toHaveLength(8);
  expect(nodes.slice(-2).map((n) => n.find('.nd-name').text())).toEqual(['push', 'pull request']);
});

test('a next step has the dashed class, a running one says so to a screen reader', () => {
  const p = mount(RunPipeline, { props: { run: run([step('setup', NOW - 60_000), step('gate', NOW - 30_000, 'agent')]) } });
  const gate = p.findAll('.nd').find((n) => n.find('.nd-name').text() === 'gate');
  expect(gate?.classes()).toEqual(expect.arrayContaining(['agent', 'st-running']));
  expect(gate?.find('.sr').text()).toBe('agent session, running');
  expect(gate?.find('.nd-dur').text()).toBe('0:30');
  const next = p.findAll('.nd').find((n) => n.find('.nd-name').text() === 'implement');
  expect(next?.classes()).toContain('st-next');
  expect(next?.find('.sr').text()).toBe('agent session, still to come');
});

test('a run with no steps shows only the steps still to come', () => {
  const p = mount(RunPipeline, { props: { run: run([]) } });
  const nodes = p.findAll('.nd');
  expect(nodes).toHaveLength(8);
  expect(nodes.every((n) => n.classes().includes('st-next'))).toBe(true);
  expect(p.text()).not.toContain('NaN');
});

test('the legend shows on a desk, not compact', () => {
  expect(mount(RunPipeline, { props: { run: run([]) } }).find('.legend').text()).toContain('still to come');
  expect(mount(RunPipeline, { props: { run: run([]), compact: true } }).find('.legend').exists()).toBe(false);
});

test('a fold, its fold button and each step say what they do on hover', async () => {
  const p = mount(RunPipeline, { props: { run: run(fourRounds()) } });
  expect(p.find('.fold').attributes('title')).toBe('Show the steps of round 1');
  await p.findAll('.fold')[1].trigger('click');
  expect(p.find('.refold').attributes('title')).toBe('Fold round 2 back into one line');
  expect(p.find('.round-old .nd').attributes('title')).toBe('implement: agent session, done');
});
