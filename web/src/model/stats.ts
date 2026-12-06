// The Stats page's bars: each value as a share of the period's highest one, or of a whole week.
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

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;

/**
 * Time in a week, short: minutes under an hour, hours under a day, else days and hours.
 * @param ms
 * @returns like `45m`, `13h 5m` or `4d 2h`
 */
export function weekDuration(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m}m`;
  const [big, small, a, b] = m < 24 * 60 ? [Math.floor(m / 60), m % 60, 'h', 'm'] : [Math.floor(m / 1440), Math.floor((m % 1440) / 60), 'd', 'h'];
  return small ? `${big}${a} ${small}${b}` : `${big}${a}`;
}

/**
 * Each week's machine and waiting time as bars on one scale, where a full bar is the whole week.
 * @param weeks the API's timeByWeek
 * @returns per week its label, both widths in percent (at most 100), a short line of both times, and a line that says it all
 */
export function weekRows(weeks: Stats['timeByWeek']) {
  const width = (ms: number) => Math.min(100, (ms / WEEK) * 100);
  return weeks.map((w) => ({
    week: weekLabel(w.week),
    machineWidth: width(w.machineMs),
    waitingWidth: width(w.waitingMs),
    short: `${weekDuration(w.machineMs)} · ${weekDuration(w.waitingMs)}`,
    text: `machine ${weekDuration(w.machineMs)} · waiting ${weekDuration(w.waitingMs)} (${w.waitingItems} ${w.waitingItems === 1 ? 'item' : 'items'})`,
  }));
}
