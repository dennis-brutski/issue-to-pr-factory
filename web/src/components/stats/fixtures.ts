// Stats for the Stats tests, with every field set; pass the fields a test cares about.
import type { Stats } from '../../types';

/**
 * Three days of stats: a busy day, a day with nothing, and today.
 * @param over the fields to change
 * @returns the stats
 */
export function makeStats(over: Partial<Stats> = {}): Stats {
  return {
    days: 7,
    totals: { pullRequests: 5, merged: 3, stops: 4, costUsd: 12.5, medianToPrMs: 41 * 60_000 },
    pullRequestsByDay: [
      { day: '2026-12-01', merged: 2, open: 1, draft: 0, closedUnmerged: 1 },
      { day: '2026-12-02', merged: 0, open: 0, draft: 0, closedUnmerged: 0 },
      { day: '2026-12-03', merged: 1, open: 0, draft: 1, closedUnmerged: 0 },
    ],
    stopsByCause: [{ label: 'a check failed', count: 3 }, { label: 'not clear enough', count: 1 }],
    costByDay: [{ day: '2026-12-01', costUsd: 8 }, { day: '2026-12-02', costUsd: 0 }, { day: '2026-12-03', costUsd: 4.5 }],
    rework: { issues: 4, reworked: 1 },
    timeByWeek: [
      { week: '2026-W48', machineMs: 30 * 60_000, waitingMs: 42 * 3_600_000, waitingItems: 2 },
      { week: '2026-W49', machineMs: 60 * 60_000, waitingMs: 0, waitingItems: 0 },
    ],
    ...over,
  };
}
