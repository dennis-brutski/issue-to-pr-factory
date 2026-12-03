// The shapes of the cockpit's state (lib/cockpit.mjs). Typedefs only.

/**
 * A session or factory step of a run, in the order they started; `failed` when the checks after it failed.
 * @typedef {{ name: string, kind: 'agent' | 'factory', at: number, failed: boolean }} RunStep
 */

/**
 * One step line of a run: the session ('factory' for the factory's own), its text and its time.
 * @typedef {{ session: string, text: string, at: number }} Activity
 */

/**
 * One run of the factory on an issue, as the log lines tell it.
 * @typedef {{ issue: number, stage: string, title: string | null, status: 'running' | 'done' | 'parked' | 'failed', startedAt: number, session: string | null, step: string | null, lastStepAt: number | null, endedAt: number | null, end: string | null, costUsd: number, tokensIn: number, cachedIn: number, tokensOut: number, denials: number, sessions: number, steps: RunStep[], activity: Activity[] }} Run
 */

/**
 * The factory's live state for the cockpit page.
 * @typedef {{ repo: string, phase: 'starting' | 'running' | 'stopping' | 'stopped', warnings: string[], poll: string | null, runs: Run[] }} CockpitState
 */

/**
 * One cockpit API route (lib/cockpit-api.mjs). `params` holds the path's `:name` parts as numbers; `body` is the
 * parsed JSON body of a write (`{}` when empty, and for reads). Its answer is sent as JSON; a throw is a 500.
 * @typedef {(req: { params: Record<string, number>, body: any, query: URLSearchParams }) =>
 *   { status: number, body: unknown } | Promise<{ status: number, body: unknown }>} CockpitRoute
 */

export {};
