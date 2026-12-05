// The cockpit's live state, built from the log lines the terminal reads (ADR 0002). No I/O.
// The line shapes come from lib/look.mjs, lib/run.mjs, lib/loop.mjs (pollLine), lib/limit.mjs (waitLine) and lib/usage.mjs (usageLine).

/** @typedef {import('./cockpit-types.mjs').Run} Run */
/** @typedef {import('./cockpit-types.mjs').CockpitState} CockpitState */

const KEEP_ENDED = 20;
const KEEP_ACTIVITY = 50;

const PHASE = /^(?:(factory started)\b|(stopping)$|(stopped)$)/;
const WARNING = /^warning: (.*)$/;
const POLL = /^(?:\d+ running|0 eligible)(?: · .*)?$/;
const WAIT = /^usage limit reached; waiting until (\d{4}-\d\d-\d\d) (\d\d:\d\d)$/;
const STARTED = /^#(\d+) (\S+) started(?: on PR #\d+)?(?: \((.*)\))?$/;
const SESSION = /^#(\d+) (\S+) session (started|ended)(?: · (.*))?$/;
const STEP = /^#(\d+) (\S+) step: (.*)$/;
const CHECKS_FAILED = /^#(\d+) checks failed, starting a fix session$/;
const DONE = /^#(\d+) \S+ (?:done|promoted)(?:: (.*))?$/;
const LIMIT = /^#(\d+) \S+ (stopped at the usage limit)$/;
const PARKED = /^#(\d+) (?:\S+ )?parked: (.*)$/;
const FAILED = /^#(\d+) \S+ (?:failed|crashed): (.*)$/;

const pad = (n) => String(n).padStart(2, '0');
const day = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// The poll line as the next pollLine (lib/loop.mjs) will say it during a wait: its count, then "usage limit until"
// the reset (the time alone when it is the day of `at`), then the rest of the old line. An older wait is replaced.
function withWait(poll, date, time, at) {
  const [count, ...rest] = (poll ?? '0 eligible').split(' · ');
  const others = rest.filter((p) => !p.startsWith('usage limit until '));
  return [count, `usage limit until ${date === day(at) ? time : `${date} ${time}`}`, ...others].join(' · ');
}

// 812, 1.5k, 1.3M → a number of tokens.
const tokens = (n, unit) => Math.round(Number(n) * (unit === 'M' ? 1e6 : unit === 'k' ? 1e3 : 1));

// The parts of a usageLine, each with what it adds to a session's usage.
/** @type {[RegExp, (u: Record<string, number>, m: RegExpMatchArray) => void][]} */
const PARTS = [
  [/^([\d.]+)([kM]?) in(?: \((\d+)% cached\))?$/, (u, m) => {
    u.tokensIn = tokens(m[1], m[2]);
    u.cachedIn = m[3] ? Math.round((u.tokensIn * Number(m[3])) / 100) : 0;
  }],
  [/^([\d.]+)([kM]?) out$/, (u, m) => { u.tokensOut = tokens(m[1], m[2]); }],
  [/^≈ \$([\d.]+)$/, (u, m) => { u.costUsd = Number(m[1]); }],
  [/^(\d+) denied$/, (u, m) => { u.denials = Number(m[1]); }],
];

// What one session used, read from its usageLine. A local run's numbers mean nothing, so it gives none.
function usageOf(text) {
  const u = { tokensIn: 0, cachedIn: 0, tokensOut: 0, costUsd: 0, denials: 0 };
  const parts = text ? text.split(' · ') : [];
  if (parts.some((p) => p === 'local' || p.startsWith('local,'))) return u;
  for (const p of parts) {
    for (const [re, add] of PARTS) {
      const m = p.match(re);
      if (m) add(u, m);
    }
  }
  return u;
}

/** @returns {Run} */
const newRun = (issue, stage, title, at) => ({
  issue, stage, title, status: 'running', startedAt: at, session: null, step: null, lastStepAt: null, endedAt: null, end: null,
  costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0, denials: 0, sessions: 0, steps: [], activity: [],
});

const order = (a, b) => (a.status === 'running') !== (b.status === 'running')
  ? (a.status === 'running' ? -1 : 1)
  : a.status === 'running' ? a.startedAt - b.startedAt : /** @type {number} */ (b.endedAt) - /** @type {number} */ (a.endedAt);

/**
 * The cockpit's state, fed one log line at a time.
 * `feed(msg, at)` reads the first line of a log message logged at `at` (ms) and returns whether the state changed;
 * lines for an issue with no running run, and lines that match nothing, change nothing.
 * `state()` returns a fresh copy: running runs first (oldest first), then at most 20 ended runs, newest first.
 * @param {{ repo: string }} opts
 * @returns {{ feed: (msg: string, at: number) => boolean, state: () => CockpitState }}
 */
export function cockpit({ repo }) {
  /** @type {CockpitState['phase']} */
  let phase = 'starting';
  /** @type {string[]} */
  const warnings = [];
  /** @type {string | null} */
  let poll = null;
  /** @type {Map<number, Run>} */
  const runs = new Map();

  const running = (n) => {
    const r = runs.get(Number(n));
    return r?.status === 'running' ? r : null;
  };

  const end = (n, status, text, at) => {
    const r = running(n);
    if (!r) return false;
    Object.assign(r, { status, end: text ?? null, endedAt: at, session: null });
    const ended = [...runs.values()].filter((x) => x.status !== 'running').sort(order);
    for (const old of ended.slice(KEEP_ENDED)) runs.delete(old.issue);
    return true;
  };

  const setPhase = (next) => {
    if (next === phase) return false;
    phase = next;
    return true;
  };

  // A run's line: the run must be running, or the line changes nothing.
  const onRun = (fn) => (m, at) => {
    const r = running(m[1]);
    return r ? fn(r, m, at) : false;
  };

  // First match wins; the order matters ("session started" before "started", "factory step" is a step).
  /** @type {[RegExp, (m: RegExpMatchArray, at: number) => boolean][]} */
  const rules = [
    [PHASE, (m) => setPhase(m[1] ? 'running' : m[2] ? 'stopping' : 'stopped')],
    [WARNING, (m) => {
      warnings.push(m[1]);
      return true;
    }],
    [POLL, (m) => {
      if (m[0] === poll) return false;
      poll = m[0];
      return true;
    }],
    [WAIT, (m, at) => {
      const next = withWait(poll, m[1], m[2], at);
      if (next === poll) return false;
      poll = next;
      return true;
    }],
    [STARTED, (m, at) => {
      if (running(m[1])) return false;
      const issue = Number(m[1]);
      runs.delete(issue);
      runs.set(issue, newRun(issue, m[2], m[3] ?? null, at));
      return true;
    }],
    [SESSION, onRun((r, m, at) => {
      if (m[3] === 'started') {
        r.session = m[2];
        r.steps.push({ name: m[2], kind: 'agent', at, failed: false });
        return true;
      }
      const u = usageOf(m[4]);
      r.sessions += 1;
      r.tokensIn += u.tokensIn;
      r.cachedIn += u.cachedIn;
      r.tokensOut += u.tokensOut;
      r.costUsd = Math.round((r.costUsd + u.costUsd) * 100) / 100;
      r.denials += u.denials;
      r.session = null;
      return true;
    })],
    [STEP, onRun((r, m, at) => {
      r.step = m[3];
      r.lastStepAt = at;
      if (m[2] === 'factory') r.steps.push({ name: m[3], kind: 'factory', at, failed: false });
      else r.session = m[2];
      r.activity.push({ session: m[2], text: m[3], at });
      if (r.activity.length > KEEP_ACTIVITY) r.activity.splice(0, r.activity.length - KEEP_ACTIVITY);
      return true;
    })],
    [CHECKS_FAILED, onRun((r) => {
      const last = r.steps.at(-1);
      if (!last) return false;
      last.failed = true;
      return true;
    })],
    [DONE, (m, at) => end(m[1], 'done', m[2], at)],
    [PARKED, (m, at) => end(m[1], 'parked', m[2], at)],
    [LIMIT, (m, at) => end(m[1], 'parked', m[2], at)],
    [FAILED, (m, at) => end(m[1], 'failed', m[2], at)],
  ];

  /** @param {string} line @param {number} at */
  const read = (line, at) => {
    for (const [re, apply] of rules) {
      const m = line.match(re);
      if (m) return apply(m, at);
    }
    return false;
  };

  return {
    feed: (msg, at) => read(String(msg).split('\n')[0], at),
    state: () => ({ repo, phase, warnings: [...warnings], poll, runs: [...runs.values()].sort(order).map((r) => ({
      ...r, steps: r.steps.map((x) => ({ ...x })), activity: r.activity.map((x) => ({ ...x })),
    })) }),
  };
}
