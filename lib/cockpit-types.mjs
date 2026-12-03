// The shapes of the cockpit's state (lib/cockpit.mjs). Typedefs only.

/**
 * One run of the factory on an issue, as the log lines tell it.
 * @typedef {{ issue: number, stage: string, title: string | null, status: 'running' | 'done' | 'parked' | 'failed', startedAt: number, session: string | null, step: string | null, lastStepAt: number | null, endedAt: number | null, end: string | null, costUsd: number, tokensIn: number, cachedIn: number, tokensOut: number, denials: number, sessions: number }} Run
 */

/**
 * The factory's live state for the cockpit page.
 * @typedef {{ repo: string, phase: 'starting' | 'running' | 'stopping' | 'stopped', warnings: string[], poll: string | null, runs: Run[] }} CockpitState
 */

export {};
