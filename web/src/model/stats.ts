// The Stats page's bars: each value as a share of the period's highest one.
import type { Stats } from '../types';

export type PrKind = 'merged' | 'open' | 'draft' | 'closedUnmerged';
export type PrBar = { day: string; title: string; parts: { kind: PrKind; height: number }[] };

const KINDS: [PrKind, string][] = [['merged', 'merged'], ['open', 'open'], ['draft', 'draft'], ['closedUnmerged', 'closed unmerged']];

/**
 * Each value in percent of the highest one.
 * @param values counts or amounts, none negative
 * @returns 0 to 100 for each; all 0 when the highest is 0
 */
export function percentOfMost(values: number[]): number[] {
  const most = Math.max(0, ...values);
  return values.map((v) => (most > 0 ? (v / most) * 100 : 0));
}

/**
 * A stacked bar per day, every day kept, so a day without pull requests is an empty bar and not a gap.
 * @param days the API's pullRequestsByDay
 * @returns per day its parts, bottom first, in percent of the busiest day's total, and a title that lists them
 */
export function pullRequestBars(days: Stats['pullRequestsByDay']): PrBar[] {
  const most = Math.max(0, ...days.map((d) => KINDS.reduce((sum, [k]) => sum + d[k], 0)));
  return days.map((d) => {
    const said = KINDS.filter(([k]) => d[k] > 0).map(([k, name]) => `${d[k]} ${name}`);
    return {
      day: d.day,
      title: `${d.day}: ${said.join(', ') || 'none'}`,
      parts: KINDS.map(([kind]) => ({ kind, height: most > 0 ? (d[kind] / most) * 100 : 0 })),
    };
  });
}

/**
 * An ISO week as the page shows it.
 * @param week like `2026-W49`
 * @returns like `w49`
 */
export function weekLabel(week: string): string {
  return `w${week.slice(week.indexOf('W') + 1)}`;
}
