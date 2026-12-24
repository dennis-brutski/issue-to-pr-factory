import { describe, expect, it } from 'vitest';
import type { Run } from '../types';
import { FACTORY_STEPS } from '../../../lib/log-lines.mjs';
import { knowsStep, roundSeconds, rounds } from './rounds';

const AGENTS = ['gate', 'implement', 'review', 'fix', 'rework', 'explore', 'merge'];
const S = 1000;

/** A run whose steps start at the given seconds after its start. */
function run(stage: string, steps: [string, number, boolean?][], more: Partial<Run> = {}): Run {
  return {
    issue: 1, stage, title: null, status: 'running', startedAt: 0, session: null, step: null, lastStepAt: null,
    endedAt: null, end: null, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0, denials: 0, sessions: 0,
    steps: steps.map(([name, at, failed]) => ({
      name, kind: AGENTS.includes(name) ? 'agent' : 'factory', at: at * S, failed: failed ?? false,
    })),
    activity: [],
    ...more,
  };
}

const implement: [string, number][] = [
  ['setup', 0], ['gate', 70], ['implement', 108], ['review', 1400], ['brakes', 1428], ['checks', 1430],
];

const names = (r: { steps: { name: string }[] }) => r.steps.map((s) => s.name);
const nexts = (rs: ReturnType<typeof rounds>) => rs.flatMap((r) => r.steps).filter((s) => s.status === 'next');

describe('rounds', () => {
  it('shows a running implement run as one round with the steps still to come', () => {
    const rs = rounds(run('implement', implement), 1472 * S);
    expect(rs).toHaveLength(1);
    expect(rs[0].loop).toBeNull();
    const checks = rs[0].steps.find((s) => s.name === 'checks');
    expect(checks).toMatchObject({ kind: 'factory', status: 'running', seconds: 42, startedAt: 1430 * S });
    expect(rs[0].steps[1]).toMatchObject({ name: 'gate', kind: 'agent', status: 'done', seconds: 38 });
    expect(nexts(rs).map((s) => s.name)).toEqual(['push', 'pull request']);
    expect(nexts(rs)[0]).toMatchObject({ kind: 'factory', startedAt: null, seconds: null });
  });

  it('carries what a factory step ran', () => {
    const detail = { kind: 'setup' as const, items: [{ name: 'npm ci', startedAt: 0, endedAt: 5 * S, ok: true }], output: [], usualMs: null };
    const base = run('implement', implement);
    const [round] = rounds({ ...base, steps: base.steps.map((s, i) => (i ? s : { ...s, detail })) }, 1472 * S);
    expect(round.steps[0].detail).toEqual(detail);
    expect(round.steps.slice(1).every((s) => s.detail === undefined)).toBe(true);
  });

  it('starts a new round after failed checks', () => {
    const steps: [string, number, boolean?][] = [...implement.slice(0, 5), ['checks', 1430, true], ['fix', 1615], ['brakes', 1700]];
    const rs = rounds(run('implement', steps), 1710 * S);
    expect(rs).toHaveLength(2);
    expect(rs[0].steps.at(-1)).toMatchObject({ name: 'checks', status: 'failed', seconds: 185 });
    expect(rs[1].loop).toBe('checks failed → back to the agent');
    expect(names(rs[1])).toEqual(['fix', 'brakes', 'checks', 'push', 'pull request']);
    expect(rs[1].steps[1]).toMatchObject({ status: 'running', seconds: 10 });
  });

  it('starts a new round when a session starts again', () => {
    const steps: [string, number][] = [...implement.slice(0, 4), ['fix', 1500], ['review', 1600]];
    const rs = rounds(run('implement', steps), 1610 * S);
    expect(rs).toHaveLength(2);
    expect(rs[0].steps.map((s) => s.name)).toEqual(['setup', 'gate', 'implement', 'review', 'fix']);
    expect(rs[1].loop).toBe('another review round');
    expect(names(rs[1])).toEqual(['review', 'brakes', 'checks', 'push', 'pull request']);
  });

  it('counts a factory step by its first word', () => {
    const steps: [string, number][] = [...implement.slice(0, 5), ['checks and held-out checks', 1430]];
    const rs = rounds(run('implement', steps), 1472 * S);
    expect(nexts(rs).map((s) => s.name)).toEqual(['push', 'pull request']);
  });

  it('shows no steps to come for an ended run, and ends its last step at endedAt', () => {
    const rs = rounds(run('implement', implement, { status: 'done', endedAt: 1450 * S }), 9999 * S);
    expect(nexts(rs)).toEqual([]);
    expect(rs[0].steps.at(-1)).toMatchObject({ name: 'checks', status: 'done', seconds: 20 });
  });

  it('shows the whole order as still to come for a running run with no steps', () => {
    const rs = rounds(run('implement', []), 5 * S);
    expect(rs).toHaveLength(1);
    expect(rs[0].steps.map((s) => [s.name, s.status, s.startedAt])).toEqual(
      ['setup', 'gate', 'implement', 'review', 'brakes', 'checks', 'push', 'pull request'].map((n) => [n, 'next', null]),
    );
  });

  it('shows no steps to come after an unknown step', () => {
    const rs = rounds(run('implement', [...implement, ['auto-merge', 1500]]), 1510 * S);
    expect(nexts(rs)).toEqual([]);
  });

  it('still shows the steps to come while a run waits for a check slot', () => {
    const steps: [string, number][] = [...implement.slice(0, 5), ['waiting for a check slot', 1429]];
    const rs = rounds(run('implement', steps), 1440 * S);
    expect(rs[0].steps.find((s) => s.status === 'running')?.name).toBe('waiting for a check slot');
    expect(nexts(rs).map((s) => s.name)).toEqual(['checks', 'push', 'pull request']);
  });

  it('still shows the steps to come while a run tests on the base', () => {
    const steps: [string, number][] = [...implement, ['tests on the base', 1500]];
    const rs = rounds(run('implement', steps), 1510 * S);
    expect(rs[0].steps.find((s) => s.status === 'running')?.name).toBe('tests on the base');
    expect(nexts(rs).map((s) => s.name)).toEqual(['push', 'pull request']);
  });

  it.each(FACTORY_STEPS)('knows the factory step "%s"', (name) => {
    expect(knowsStep(name)).toBe(true);
  });

  it.each([
    ['review', 'rework', ['brakes', 'checks', 'push']],
    ['merge', 'setup', ['brakes', 'checks', 'push']],
    ['explore', 'setup', ['explore']],
  ])('follows the %s stage order', (stage, last, next) => {
    const rs = rounds(run(stage, [['setup', 0], [last, 10]].slice(last === 'setup' ? 1 : 0) as [string, number][]), 20 * S);
    expect(nexts(rs).map((s) => s.name)).toEqual(next);
  });

  it('never shows a negative time', () => {
    const rs = rounds(run('implement', [['setup', 10]]), 5 * S);
    expect(rs[0].steps[0].seconds).toBe(0);
  });
});

describe('roundSeconds', () => {
  it('adds the times of the steps that ran, not those still to come', () => {
    const rs = rounds(run('implement', [['setup', 0], ['gate', 70], ['implement', 100]]), 130 * S);
    expect(roundSeconds(rs[0])).toBe(130);
  });
});
