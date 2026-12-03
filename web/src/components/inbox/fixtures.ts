// Inbox entries for the tests, with every field set; pass the fields a test cares about.
import type { Inbox, Ready, Setup, Stopped } from '../../types';

export const SHA = 'a1b2c3d'.padEnd(40, '0');

/** A stopped issue whose check failed. @param over the fields to change @returns the entry */
export function makeStopped(over: Partial<Stopped> = {}): Stopped {
  return {
    number: 1, kind: 'issue', title: 'An issue', url: 'https://github.com/acme/score-pad/issues/1', body: '',
    stop: '🏭 **Factory stopped (implement).** `npm test` failed when the factory ran the checks:\n\nexpected 1, got 2',
    answers: [], worktree: null, label: 'a check failed', at: '2026-12-03T10:00:00Z', stage: 'implement', confidence: null,
    needs: null, reworks: 0, draft: false, ...over,
  };
}

/** An open issue ready to approve. @param number the issue @param over the fields to change @returns the entry */
export function makeReady(number: number, over: Partial<Ready> = {}): Ready {
  return { number, title: `Issue ${number}`, url: `https://github.com/acme/score-pad/issues/${number}`, priority: null, effort: null, body: '', ...over };
}

/** A stop before setup on package.json at SHA. @param over the fields to change @returns the entry */
export function makeSetup(over: Partial<Setup> = {}): Setup {
  return { ...makeStopped({ label: 'protected files (before setup)', ...over }), sha: SHA, files: ['package.json'], ...over };
}

/** An inbox. @param over the lists to set @returns the inbox */
export function makeInbox(over: Partial<Inbox> = {}): Inbox {
  return { stopped: [], ready: [], setup: [], ...over };
}
