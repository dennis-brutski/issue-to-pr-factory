// What the Live page says a run has used.
import type { Run } from '../types';
import { cachedPercent, money, tokens } from './format';

/**
 * A run's cost and tokens as shown. They are only known when a session ends: while one runs, `note` says so (else null),
 * and the figures are dashes until a session has told any.
 *
 * @param {Run} run
 * @returns {{ cost: string, tin: string, cached: string, tout: string, note: string | null }}
 */
export function usageOf(run: Run): { cost: string; tin: string; cached: string; tout: string; note: string | null } {
  const note = run.session === null ? null : 'counted when a session ends';
  if (note && !run.costUsd && !run.tokensIn && !run.tokensOut) return { cost: '–', tin: '–', cached: '–', tout: '–', note };
  return { cost: money(run.costUsd), tin: tokens(run.tokensIn), cached: `${cachedPercent(run)}%`, tout: tokens(run.tokensOut), note };
}
