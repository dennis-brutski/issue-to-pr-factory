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
 * One cockpit API route (lib/cockpit-api.mjs). `params` holds the path's `:name` parts as numbers, and `:key` as text; `body` is the
 * parsed JSON body of a write (`{}` when empty, and for reads). Its answer is sent as JSON; a throw is a 500.
 * @typedef {(req: { params: Record<string, any>, body: any, query: URLSearchParams }) =>
 *   { status: number, body: unknown } | Promise<{ status: number, body: unknown }>} CockpitRoute
 */

/**
 * An open item labelled needs-human (lib/inbox.mjs). `stop`, `label`, `at` and `stage` are null for a hand-set label;
 * `confidence` and `needs` are set for a not-clear stop only; `reworks` counts the owner's rework comments on it;
 * `worktree` is null when its folder does not exist.
 * @typedef {{ number: number, kind: string, title: string, url: string, body: string, stop: string | null,
 *   answers: string[], worktree: string | null, label: string | null, at: string | null, stage: string | null,
 *   confidence: number | null, needs: number | null, reworks: number, draft: boolean }} Stopped
 */

/**
 * An open issue ready for the owner to approve; `body` is cut to 600 characters.
 * @typedef {{ number: number, title: string, url: string, priority: string | null, effort: string | null, body: string }} Ready
 */

/**
 * A stop before setup on protected files: the commit to approve (null when the stop names none) and the files it lists.
 * @typedef {Stopped & { sha: string | null, files: string[] }} Setup
 */

/**
 * Everything that waits for the owner, for the page's inbox.
 * @typedef {{ stopped: Stopped[], ready: Ready[], setup: Setup[] }} Inbox
 */

export {};
