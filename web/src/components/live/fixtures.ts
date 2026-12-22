// A run for the Live tests, with every field set; pass the fields a test cares about.
import type { Run, RunSteps } from '../../types';

export const NOW = 1_000_000_000;

/**
 * A running implement run of score-pad with no steps, started ten minutes before `NOW`.
 * @param over the fields to change
 * @returns the run
 */
export function makeRun(over: Partial<Run> = {}): Run {
  return {
    issue: 7, target: 'score-pad', stage: 'implement', title: 'A run', status: 'running', startedAt: NOW - 600_000, session: null, step: null,
    lastStepAt: null, endedAt: null, end: null, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0, denials: 0, sessions: 0,
    steps: [], activity: [], ...over,
  };
}

const OUTPUT = { verdict: 'findings', findings: ['src/a.ts: the sum is wrong.'], test_concerns: [] };
type Session = RunSteps['sessions'][number];

/**
 * A session as the steps route gives it, with a review's result and its usage.
 * @param name the session
 * @param at when it started
 * @param over the fields to change
 * @returns the session
 */
export const makeSession = (name: string, at: number, over: Partial<Session> = {}): Session => ({
  name, seq: 1, at, confidence: null, limited: false, output: OUTPUT,
  usage: { turns: 33, durationMs: 219_000, costUsd: 0.79, tokensIn: 329_000, cachedIn: 217_000, tokensOut: 8800, models: [], denials: 0, reason: undefined }, ...over,
});

/** The usage line of `makeSession`, as History and Live write it. */
export const USAGE_LINE = '33 turns · 3m39s · 329k in (66% cached) · 8.8k out · ≈ $0.79';
