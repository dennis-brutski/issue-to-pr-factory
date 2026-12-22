// The grammar of each log line the terminal and the cockpit read (ADR 0002, ADR 0011): the log text is the interface.
// For each kind, the function writers call to make the line, and the one way readers recognise it and get its parts.
// A line about one target starts with its name (targetLog adds it); readers take a line without it too.
// Readers take the line's first line (a step's text may run on) and return null for a line of any other kind. No I/O.

/**
 * The words that end a run, each with the kind of end it is: the terminal and the cockpit both read them from here.
 * @type {Record<string, 'done' | 'parked' | 'failed'>}
 */
export const RUN_ENDS = {
  done: 'done',
  promoted: 'done',
  parked: 'parked',
  'stopped at the usage limit': 'parked',
  failed: 'failed',
  crashed: 'failed',
};

/**
 * The texts of the factory's own steps (`#12 factory step: push`): the factory writes only these, and the cockpit's
 * pipeline places each of them.
 */
export const FACTORY_STEPS = ['setup', 'waiting for a check slot', 'brakes', 'checks', 'checks and held-out checks',
  'tests on the base', 'push', 'pull request', 'auto-merge'];

/**
 * The names the factory times its steps under in steps.jsonl (`timed`, `stepTime` in lib/run.mjs, lib/stages.mjs):
 * the factory writes only these, and the cockpit's History page knows each of them.
 */
export const TIMED_STEPS = ['setup', 'checks', 'testFiles', 'check slot', 'auto-merge'];

/** The results of the auto-merge step that the History page words differently from the rest. */
export const AUTO_MERGE_RESULTS = { handed: 'handed to auto-merge', off: 'off in the settings' };

const escaped = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The optional target in front of a line ("job-search #12 …", "job-search warning: …"), as a regular expression's source
 * with the group "target". Never a word with a colon, so "warning: #12 …" stays a warning, nor one that starts with "#",
 * so "#12 …" is an issue.
 */
const TARGET = '(?:(?<target>[^\\s:#][^\\s:]*) )?';
// A line about an issue: the optional target, "#<n>", then what `rest` matches. The group "issue" holds the number.
const onIssue = (rest) => new RegExp(`^${TARGET}#(?<issue>\\d+)${rest.source}`, rest.flags);
// Which issue a matched line is about, and its target when the line names one.
/** @param {RegExpMatchArray} m @returns {{ issue: number, target?: string }} */
const about = ({ groups = {} }) => ({ issue: Number(groups.issue), ...(groups.target !== undefined ? { target: groups.target } : {}) });

const PHASE = /^(?:(factory started)\b|(stopping$|finishing \d+ running\b)|(stopped)$)/;
const WARNING = new RegExp(`^${TARGET}warning: (?<text>.*)$`);
const CHECK = /^(?:(\d+) running|0 eligible)(?: · usage limit until ((?:\d{4}-\d\d-\d\d )?\d\d:\d\d))?(?: · (plan .*))?$/;
const WAIT = /^usage limit reached; waiting until (\d{4}-\d\d-\d\d) (\d\d:\d\d)$/;
const STARTED = onIssue(/ (\S+) started(?: on PR #(\d+))?(?: \((.*)\))?$/);
const SESSION = onIssue(/ (\S+) session (started|ended)\b(?: · (.*))?/);
const STEP = onIssue(/ (\S+) step: (.*)$/s);
const LONG_STEP = onIssue(/ (\S+) · (⏳ (\S+) on: (.*))$/);
const CHECKS_FAILED = onIssue(/ checks failed, starting a fix session$/);
const STEP_DETAIL = onIssue(/ factory detail: (.*)$/);
const RUN_END = onIssue(new RegExp(` (?:(\\S+) )?(${Object.keys(RUN_ENDS).map(escaped).join('|')})(?:: (.*))?$`));
const REQUEUED = onIssue(/ re-queued\b/);
const WORKTREE_REMOVED = onIssue(/ finished; worktree removed$/);
const ISSUE_LINE = onIssue(/ (.*)$/s);
const COULD_NOT = new RegExp(`^${TARGET}(?:#(?<issue>\\d+) )?could not (?<text>.*)$`);

/**
 * A log for lines about one target: each message gets the target in front. The factory's own lines go to the plain log.
 * @param {string} target
 * @param {(msg: string) => void} log
 * @returns {(msg: string) => void}
 */
export const targetLog = (target, log) => (msg) => log(`${target} ${msg}`);

const first = (line) => String(line).split('\n')[0];

/**
 * The line when the factory starts.
 * @param {string} text what follows "factory started": the repo, the target, the poll
 * @returns {string}
 */
export const factoryStarted = (text) => `factory started ${text}`;
/** @returns {string} the line when the factory stops starting runs */
export const stopping = () => 'stopping';
/**
 * The line when the factory stops starting runs while some still run: also the stopping phase.
 * @param {number} n how many run
 * @returns {string}
 */
export const finishing = (n) => `finishing ${n} running — Ctrl-C again to kill`;
/** @returns {string} the line when the factory has stopped */
export const stopped = () => 'stopped';
/**
 * Which phase of the factory a line says.
 * @param {string} line
 * @returns {'started' | 'stopping' | 'stopped' | null}
 */
export function readPhase(line) {
  const m = first(line).match(PHASE);
  return m ? (m[1] ? 'started' : m[2] ? 'stopping' : 'stopped') : null;
}

/**
 * @param {string} text
 * @returns {string} the warning line
 */
export const warning = (text) => `warning: ${text}`;
// "warning: GitHub is unavailable; next try in 10 min: <gh's error>": once per failed try during an outage (lib/last-read.mjs),
// with the first line of the error only.
export const githubDown = (after, reason) => warning(`GitHub is unavailable; next try in ${after}: ${String(reason).split('\n')[0].slice(0, 300)}`);
// After an outage, the first poll that read GitHub again.
export const githubBack = () => 'GitHub answers again';
// "target web halted until the next start, api and cli go on: <error>". The others come before the error, which may run
// over more lines: readers take the first.
const targetOut = (target, what, others, error) =>
  warning(`target ${target} ${what} until the next start${others.length ? `, ${others.join(' and ')} ${others.length > 1 ? 'go' : 'goes'} on` : ''}: ${indented(error)}`);
/**
 * The factory's warning when a fatal error halted one target.
 * @param {string} target
 * @param {string} error why
 * @param {string[]} others the targets that go on
 * @returns {string}
 */
export const targetHalted = (target, error, others) => targetOut(target, 'halted', others, error);
/**
 * The factory's warning when a target could not start.
 * @param {string} target
 * @param {string} error why
 * @param {string[]} others the targets that go on
 * @returns {string}
 */
export const targetLeftOut = (target, error, others) => targetOut(target, 'left out', others, error);
/**
 * @param {string} line
 * @returns {string | null} the warning's text
 */
export const readWarning = (line) => first(line).match(WARNING)?.groups?.text ?? null;
/**
 * @param {string} line a warning line
 * @returns {string | null} the target it names, null for the factory's own and for a line that is no warning
 */
export const readWarningTarget = (line) => first(line).match(WARNING)?.groups?.target ?? null;

/**
 * The line after a poll: how many run, or "0 eligible"; then a usage-limit wait and the plan usage, when there are.
 * @param {{ running: number, until?: string, plan?: string }} parts until: "HH:MM", or with the date first; plan: planLine's text
 * @returns {string}
 */
export const check = ({ running, until = '', plan = '' }) =>
  `${running ? `${running} running` : '0 eligible'}${until ? ` · usage limit until ${until}` : ''}${plan ? ` · ${plan}` : ''}`;
/**
 * @param {string} line
 * @returns {{ running: number, until: string | null, plan: string | null } | null}
 */
export function readCheck(line) {
  const m = first(line).match(CHECK);
  return m ? { running: m[1] ? Number(m[1]) : 0, until: m[2] ?? null, plan: m[3] ?? null } : null;
}

/**
 * The line when a usage-limit wait starts.
 * @param {string} until the reset as lib/limit.mjs's when gives it: 2026-12-03 09:05
 * @returns {string}
 */
export const waitStarted = (until) => `usage limit reached; waiting until ${until}`;
/**
 * @param {string} line
 * @returns {{ date: string, time: string } | null} the reset's day (2026-12-03) and time (09:05)
 */
export function readWait(line) {
  const m = first(line).match(WAIT);
  return m ? { date: m[1], time: m[2] } : null;
}

/**
 * The line when a run starts; a pull request's number and the title come after, when there are.
 * @param {number | string} issue
 * @param {string} stage
 * @param {{ pr?: number | null, title?: string | null }} [more]
 * @returns {string}
 */
export const runStarted = (issue, stage, { pr = null, title = null } = {}) =>
  `#${issue} ${stage} started${pr ? ` on PR #${pr}` : ''}${title ? ` (${title})` : ''}`;
/**
 * @param {string} line
 * @returns {{ issue: number, target?: string, stage: string, pr: number | null, title: string | null } | null}
 */
export function readRunStarted(line) {
  const m = first(line).match(STARTED);
  return m ? { ...about(m), stage: m[3], pr: m[4] ? Number(m[4]) : null, title: m[5] ?? null } : null;
}

/**
 * @param {number | string} issue
 * @param {string} name the session
 * @returns {string}
 */
export const sessionStarted = (issue, name) => `#${issue} ${name} session started`;
/**
 * @param {number | string} issue
 * @param {string} name the session
 * @param {string} used usageLine's text; '' leaves it out
 * @returns {string}
 */
export const sessionEnded = (issue, name, used) => `#${issue} ${name} session ended${used ? ` · ${used}` : ''}`;
/**
 * @param {string} line
 * @returns {{ issue: number, target?: string, name: string, event: 'started' | 'ended', usage: string | null } | null} usage: null when the line has none
 */
export function readSession(line) {
  const m = first(line).match(SESSION);
  return m ? { ...about(m), name: m[3], event: /** @type {'started' | 'ended'} */ (m[4]), usage: m[5] ?? null } : null;
}

/**
 * A step of a session, or of the factory between sessions (name "factory"). Shown in the footer, never printed.
 * @param {number | string} issue
 * @param {string} name
 * @param {string} text
 * @returns {string}
 */
export const step = (issue, name, text) => `#${issue} ${name} step: ${text}`;
/**
 * @param {string} line the whole message: a step's text may run over more lines
 * @returns {{ issue: number, target?: string, name: string, text: string } | null}
 */
export function readStep(line) {
  const m = String(line).match(STEP);
  return m ? { ...about(m), name: m[3], text: m[4] } : null;
}

// Escape sequences (cursor moves, window titles, screen clears, colours), and every other control character but the line
// break, with the marks that turn text around.
const ESCAPES = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[@-_]?/g;
const CONTROLS = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/**
 * Text from runs (results, stop reasons, check output, agent steps) without escape sequences and control characters.
 * Line breaks stay; a tab becomes a space.
 * @param {unknown} text
 * @returns {string}
 */
export const plain = (text) => String(text).replace(ESCAPES, '').replaceAll('\t', ' ').replace(CONTROLS, '');

const DETAIL_CHARS = 200; // a command or an output line on the page
// One line of plain text, cut. Only the start of a huge line is read: the rest would be cut anyway.
const detailText = (text) => {
  const cs = [...plain(text.slice(0, 50 * DETAIL_CHARS)).replaceAll('\n', ' ').trimEnd()];
  return cs.length > DETAIL_CHARS ? `${cs.slice(0, DETAIL_CHARS - 1).join('')}…` : cs.join('');
};

// What a factory step runs now, for the cockpit only: the terminal never prints these lines. What they say is JSON after
// "factory detail: ", so a command or a check's output (text from the branch) never reads as a line of another kind.
/** @typedef {'setup' | 'checks' | 'files'} StepKind */
/**
 * @typedef {{ event: 'plan', kind: StepKind, items: string[], heldOut: number, usualMs: number | null } | { event: 'started', item: number }
 *   | { event: 'ended', item: number, ok: boolean } | { event: 'output', text: string }} StepDetailEvent
 */
/** @type {(issue: number | string, detail: StepDetailEvent) => string} */
const stepDetail = (issue, detail) => `#${issue} factory detail: ${JSON.stringify(detail)}`;
/**
 * The line with everything the running factory step will run, right after its step line.
 * @param {number | string} issue
 * @param {{ kind: StepKind, items: string[], heldOut?: number, usualMs?: number | null }} plan items: the commands or test files, in order;
 *   heldOut: how many held-out checks come after them, never what they are; usualMs: how long the step usually takes, null when unknown
 * @returns {string}
 */
export const stepPlan = (issue, { kind, items, heldOut = 0, usualMs = null }) =>
  stepDetail(issue, { event: 'plan', kind, items: items.map((i) => detailText(i.replace(/\s*\n\s*/g, ' '))), heldOut, usualMs });
/**
 * @param {number | string} issue
 * @param {number} item its place in the plan, from 0; the held-out checks are one item, after the others
 * @returns {string}
 */
export const itemStarted = (issue, item) => stepDetail(issue, { event: 'started', item });
/**
 * @param {number | string} issue
 * @param {number} item as for itemStarted
 * @param {boolean} ok whether it passed
 * @returns {string}
 */
export const itemEnded = (issue, item, ok) => stepDetail(issue, { event: 'ended', item, ok });
/**
 * One line the running command printed, without colours and control characters, cut at 200 characters.
 * @param {number | string} issue
 * @param {string} text of a line rewritten with carriage returns (a progress bar), what stands there last is kept
 * @returns {string}
 */
export const itemOutput = (issue, text) => {
  const line = text.replace(/[\r\n]+$/, '');
  return stepDetail(issue, { event: 'output', text: detailText(line.slice(line.lastIndexOf('\r') + 1)) });
};
/**
 * @param {string} line
 * @returns {({ issue: number, target?: string } & StepDetailEvent) | null}
 */
export function readStepDetail(line) {
  const m = first(line).match(STEP_DETAIL);
  if (!m) return null;
  try {
    const detail = JSON.parse(m[3]);
    return typeof detail?.event === 'string' ? { ...about(m), ...detail } : null;
  } catch { return null; }
}

// What the terminal shows of a step: its icon and a space, then at most 100 characters.
const SHORT_STEP = 2 + 100;
/**
 * A session's step as the terminal and the stop reasons show it; the cockpit shows it in full.
 * @param {string} text the step, starting with its icon; a command may have a "# <description>" line first (stepOf in lib/agent.mjs)
 * @returns {string} one line, without the description when a command follows it; a cut ends in "…"
 */
export function shortStep(text) {
  const line = text.replace(/^(\S+ )# .*\n/, '$1').replace(/\s*\n\s*/g, ' ');
  const cs = [...line];
  return cs.length > SHORT_STEP ? `${cs.slice(0, SHORT_STEP - 1).join('')}…` : line;
}

/**
 * The line while one step runs long.
 * @param {number | string} issue
 * @param {string} name the session
 * @param {string} waited how long it has run: 45s, 2m
 * @param {string} text the step
 * @returns {string}
 */
export const longStep = (issue, name, waited, text) => `#${issue} ${name} · ⏳ ${waited} on: ${text}`;
/**
 * @param {string} line
 * @returns {{ issue: number, target?: string, name: string, waited: string, step: string, text: string } | null} text: the part from ⏳ on
 */
export function readLongStep(line) {
  const m = first(line).match(LONG_STEP);
  return m ? { ...about(m), name: m[3], waited: m[5], step: m[6], text: m[4] } : null;
}

/**
 * @param {number | string} issue
 * @returns {string} the line when the checks failed and a fix session starts
 */
export const checksFailed = (issue) => `#${issue} checks failed, starting a fix session`;
/**
 * @param {string} line
 * @returns {{ issue: number, target?: string } | null}
 */
export function readChecksFailed(line) {
  const m = first(line).match(CHECKS_FAILED);
  return m ? about(m) : null;
}

/**
 * The line when a run ends.
 * @param {number | string} issue
 * @param {string | null} stage null for a park before any stage ran
 * @param {string} word one of RUN_ENDS
 * @param {string} [detail] after ": "; undefined leaves it out. More lines need indented().
 * @returns {string}
 */
export const runEnded = (issue, stage, word, detail) =>
  `#${issue} ${stage ? `${stage} ` : ''}${word}${detail !== undefined ? `: ${detail}` : ''}`;
/**
 * @param {string} line
 * @returns {{ issue: number, target?: string, stage: string | null, word: string, end: 'done' | 'parked' | 'failed', detail: string | null } | null}
 *   detail: the first line's, null when there is none
 */
export function readRunEnd(line) {
  const m = first(line).match(RUN_END);
  return m ? { ...about(m), stage: m[3] ?? null, word: m[4], end: RUN_ENDS[m[4]], detail: m[5] ?? null } : null;
}

const INDENT = ' '.repeat(10); // under "HH:MM:SS  "
/**
 * A detail on more lines, each line after the first indented to sit under the text.
 * @param {string} detail
 * @returns {string}
 */
export const indented = (detail) => detail.replaceAll('\n', `\n${INDENT}`);
/**
 * @param {string} line a detail line after the first
 * @returns {string} the line without the indent indented() gave it
 */
export const unindented = (line) => (line.startsWith(INDENT) ? line.slice(INDENT.length) : line);

/**
 * @param {number | string} issue
 * @returns {string} the line for an item put back in the queue after an interrupted run
 */
export const requeued = (issue) => `#${issue} re-queued after an interrupted run`;
/**
 * @param {string} line
 * @returns {{ issue: number, target?: string } | null}
 */
export function readRequeued(line) {
  const m = first(line).match(REQUEUED);
  return m ? about(m) : null;
}

/**
 * @param {number | string} issue
 * @returns {string} the line when a finished item's worktree is removed
 */
export const worktreeRemoved = (issue) => `#${issue} finished; worktree removed`;
/**
 * @param {string} line
 * @returns {{ issue: number, target?: string } | null}
 */
export function readWorktreeRemoved(line) {
  const m = first(line).match(WORKTREE_REMOVED);
  return m ? about(m) : null;
}

/**
 * Any line about an issue: its target when the line names one, its number, and what follows "#<n> ".
 * @param {string} line the whole message: rest keeps the lines after the first
 * @returns {{ issue: number, target?: string, rest: string } | null}
 */
export function readIssueLine(line) {
  const m = String(line).match(ISSUE_LINE);
  return m ? { ...about(m), rest: m[3] } : null;
}

/**
 * A line saying the factory could not do something, about the repo or an issue: "could not list issues: …",
 * "job-search #12 could not be parked: …". Each part is there only when the line has it.
 * @param {string} line
 * @returns {{ target?: string, issue?: number, text: string } | null} text: what follows "could not "
 */
export function readCouldNot(line) {
  const g = first(line).match(COULD_NOT)?.groups;
  if (!g) return null;
  return { ...(g.target !== undefined ? { target: g.target } : {}), ...(g.issue !== undefined ? { issue: Number(g.issue) } : {}), text: g.text };
}

/**
 * A number of tokens, short: 812, 1.5k, 18k, 1.3M.
 * @param {number} n
 * @returns {string}
 */
export function count(n) {
  const short = (x, unit) => `${x < 10 ? Math.round(x * 10) / 10 : Math.round(x)}${unit}`;
  if (n < 1000) return String(Math.round(n));
  if (Math.round(n / 1e3) < 1000) return short(n / 1e3, 'k');
  return short(n / 1e6, 'M');
}

/**
 * A duration, short: 45s, 4m12s, 1h03m.
 * @param {number} ms
 * @returns {string}
 */
export function duration(ms) {
  const s = Math.round(ms / 1000), pad = (x) => String(x).padStart(2, '0');
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m${pad(s % 60)}s`;
  return `${Math.floor(s / 3600)}h${pad(Math.floor((s % 3600) / 60))}m`;
}

/**
 * Whether the server gave no token counts: a local server may send 0 for every count (lemonade does while streaming).
 * @param {Record<string, any>} u
 * @returns {boolean} true when the server gave no token counts
 */
export const noCounts = (u) => !u.tokensIn && !u.tokensOut;

/**
 * What one session used, for its "session ended" line, leaving out what is missing. The cost is Claude Code's estimate
 * at list price, not a bill. On a local run it means nothing, so the line says "local" instead.
 * @param {Record<string, any> | null | undefined} u lib/usage.mjs usageOf's result
 * @param {{ local?: boolean }} [opts]
 * @returns {string} '' when there is no usage
 */
export function usageLine(u, { local = false } = {}) {
  if (!u) return '';
  const parts = [];
  if (u.turns !== undefined) parts.push(`${u.turns} ${u.turns === 1 ? 'turn' : 'turns'}`);
  if (u.durationMs !== undefined) parts.push(duration(u.durationMs));
  if (local && noCounts(u)) parts.push('local, no token counts');
  else {
    if (u.tokensIn !== undefined) parts.push(`${count(u.tokensIn)} in${u.tokensIn > 0 && u.cachedIn !== undefined ? ` (${Math.round((100 * u.cachedIn) / u.tokensIn)}% cached)` : ''}`);
    if (u.tokensOut !== undefined) parts.push(`${count(u.tokensOut)} out`);
    if (local) parts.push('local');
    else if (u.costUsd !== undefined) parts.push(`≈ $${u.costUsd.toFixed(2)}`);
  }
  if (u.denials > 0) parts.push(`${u.denials} denied`);
  return parts.join(' · ');
}

// 812, 1.5k, 1.3M → a number of tokens.
const tokens = (n, unit) => Math.round(Number(n) * (unit === 'M' ? 1e6 : unit === 'k' ? 1e3 : 1));

// Each kind of part in a usageLine, and what a reader gets from it.
/** @type {[RegExp, (m: RegExpMatchArray) => Record<string, any>][]} */
const USAGE_PARTS = [
  [/^(\d+) (turns?)$/, (m) => ({ kind: 'turns', n: Number(m[1]), word: m[2] })],
  [/^\d+[hms](?:\d+[ms])?$/, () => ({ kind: 'time' })],
  [/^(([\d.]+)([kM]?)) in(?: \((\d+)% cached\))?$/, (m) => ({ kind: 'in', count: m[1], tokens: tokens(m[2], m[3]), cached: m[4] ? Number(m[4]) : null })],
  [/^(([\d.]+)([kM]?)) out$/, (m) => ({ kind: 'out', count: m[1], tokens: tokens(m[2], m[3]) })],
  [/^≈ \$([\d.]+)$/, (m) => ({ kind: 'cost', usd: Number(m[1]) })],
  [/^(\d+) denied$/, (m) => ({ kind: 'denied', n: Number(m[1]) })],
  [/^local(?:,.*)?$/, () => ({ kind: 'local' })],
];

/**
 * The parts of a usageLine, in order, each with its kind ("turns", "time", "in", "out", "cost", "denied", "local",
 * or "other" for one of no known kind) and its text.
 * @param {string | null | undefined} text
 * @returns {({ kind: string, text: string } & Record<string, any>)[]}
 */
export function readUsage(text) {
  return (text ? text.split(' · ') : []).map((part) => {
    for (const [re, read] of USAGE_PARTS) {
      const m = part.match(re);
      if (m) {
        const { kind, ...rest } = read(m);
        return { kind, text: part, ...rest };
      }
    }
    return { kind: 'other', text: part };
  });
}
