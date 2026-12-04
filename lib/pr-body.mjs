// The pull request body: the factory writes it, and the review and merge stages read parts of it back.
// Only this module builds or reads it. No I/O.
import { list } from './text.mjs';
import { localUse } from './usage.mjs';

// The paths a body lists under a "## <heading>" section: each bullet's first backticked text.
// The section ends at the next "## " heading. Issue bodies are read with it too.
export function listedPaths(body, heading) {
  const lines = (body ?? '').split(/\r\n|\r|\n/);
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${heading}\\s*$`, 'i').test(l.trim()));
  if (start < 0) return [];
  const paths = [];
  for (const l of lines.slice(start + 1)) {
    if (/^##\s/.test(l)) break;
    const m = /^\s*[-*]\s.*?`([^`]+)`/.exec(l);
    if (m) paths.push(m[1]);
  }
  return paths;
}

// Every line quoted: a warning may hold agent text, which must not start a line above "Closes #n".
const warning = (warnings) => `> ⚠ This pull request changes files you should check:\n${warnings.map((v) => `> - ${String(v).replace(/\r\n|\r|\n/g, '\n>   ')}`).join('\n')}\n\n`;
// Between "Closes #n" and "## What changed", where parse reads it.
const testsSection = (paths) => paths.length ? `## Tests that change\n\n${paths.map((t) => `- \`${t}\``).join('\n')}\n\n` : '';
const testChangeLine = (c) => `- \`${c.file}\` · ${c.test} — ${c.reason}`;
const testChangeLines = (changes) => changes.map(testChangeLine).join('\n');
const testsChangedSection = (changes) => changes.length ? `## Tests changed\n\n${testChangeLines(changes)}\n\n` : '';
// Agent text: a later line is indented so it stays inside its bullet and cannot start a heading.
const findingsSection = (findings) => findings.length
  ? `## Review findings after the fix\n\n${findings.map((v) => `- ${String(v).replace(/\r\n|\r|\n/g, '\n  ')}`).join('\n')}\n\n` : '';
// Test files that passed on the base's code: a test that passes without the change says nothing about it. A note, not a draft.
const passWithoutSection = (files) => files.length
  ? `## Tests that pass without the change\n\nThese new or changed tests also pass with every other file as on the base. A refactor's tests may; a new feature's should not.\n\n${files.map((f) => `- \`${f}\``).join('\n')}\n\n` : '';

// A check command ([cmd, args]) as code.
const command = ([cmd, args]) => `\`${[cmd, ...args].join(' ')}\``;
const checkList = (checks) => checks.map(command).join(', ') || '(none)';
const checksText = (checks) => `${checks.map((c) => `✅ ${command(c)}`).join('\n')}\n\n`
  + `Checks run by the factory before pushing (confined, no network): ${checkList(checks)} — all passed.`;

// The footer's first words. parse reads its wording back (and stats with it): pull requests already open keep it,
// and older ones still have a " · checks: …" part after the gate confidence.
const BUILT_BY = '🏭 Built by issue-to-pr-factory ';
const GATE_CONFIDENCE = / · gate confidence (\d+) · /;
/**
 * @typedef {{ factory?: string, model: string, gateModel?: string, implementModel?: string, difficulty?: string, confidence: number,
 *   use?: { sessions: number, usage: any, local?: boolean } | null, logs: string }} Facts
 */
// Each session's model in run order: the gate, then implement (with the difficulty when a cheaper model drafted it), then the review.
// Fixes run on model like the review. Older facts have no gateModel or implementModel: those parts name model.
/** @type {(facts: Facts) => string} */
const models = ({ model, gateModel, implementModel, difficulty }) => {
  const implement = implementModel || model;
  return `gate ${gateModel || model} · implement ${implement}${implement !== model && difficulty ? ` (${difficulty})` : ''} · review ${model}`;
};
const agentUse = (use) => {
  if (!use) return '';
  const u = use.usage;
  return ` · agent use so far: ${use.sessions} ${use.sessions === 1 ? 'session' : 'sessions'}`
    + (u.turns !== undefined ? ` · ${u.turns} turns` : '')
    + (use.local ? ` · ${localUse(u)}` : u.costUsd !== undefined ? ` · ≈ $${u.costUsd.toFixed(2)}` : '');
};

/**
 * The footer: how the pull request was built, so it can be told weeks later without the factory's logs.
 * factory '' shows as unknown; then each session's model in run order — gate, implement, review — even when it is model:
 * gate on gateModel, implement on implementModel (with the difficulty when it differs from model), review on model;
 * without gateModel or implementModel (older facts) those parts name model;
 * use is what the issue's sessions used so far over all runs, null or missing when there are no logs; logs is the issue's log folder.
 * @param {Facts} facts
 * @returns {string}
 */
export function footer(facts) {
  return `---\n${BUILT_BY}${facts.factory || 'unknown'} · ${models(facts)} · gate confidence ${facts.confidence}`
    + `${agentUse(facts.use)} · session logs: ${facts.logs}`;
}

// The gate confidence in the last footer line; null without one. The text above it may mention a confidence too.
const gateConfidenceOf = (lines) => {
  const m = GATE_CONFIDENCE.exec(lines.filter((l) => l.startsWith(BUILT_BY)).at(-1) ?? '');
  return m ? Number(m[1]) : null;
};

/**
 * The pull request body, from its parts.
 * @param {object} parts
 * @param {number} parts.issueNumber
 * @param {string[]} [parts.warnings] why it is a draft; agent text, quoted above "Closes #n"
 * @param {string[]} [parts.testsThatChange] the issue's list
 * @param {string} parts.summary the agent's
 * @param {string[]} [parts.notes]
 * @param {{ file: string, test: string, reason: string }[]} [parts.testChanges] as the sessions reported them
 * @param {string[]} [parts.reviewFindingsAfterFix] a note, not a draft
 * @param {string[]} [parts.testsPassWithout] test files that pass on the base's code, a note
 * @param {any[][]} parts.checks the commands that passed, each [cmd, args]
 * @param {string} [parts.checksNote] said after the checks, such as that they passed only after a fix
 * @param {Facts} parts.footer the footer's facts
 * @returns {string}
 */
export function render({ issueNumber, warnings = [], testsThatChange = [], summary, notes = [], testChanges = [], reviewFindingsAfterFix = [], testsPassWithout = [], checks, checksNote = '', footer: facts }) {
  return `${warnings.length ? warning(warnings) : ''}Closes #${issueNumber}\n\n${testsSection(testsThatChange)}## What changed\n\n${summary}\n\n`
    + `${notes.length ? `${list(notes)}\n\n` : ''}${testsChangedSection(testChanges)}${findingsSection(reviewFindingsAfterFix)}${passWithoutSection(testsPassWithout)}`
    + `## Checks\n\n${checksText(checks)}${checksNote ? ` ${checksNote}` : ''}\n\n${footer(facts)}`;
}

/**
 * What the factory reads back from a pull request body.
 * testsThatChange comes only from its own part, from the "Closes #n" line to "## What changed":
 * the warning above it and the summary below it hold agent text, which must not add to it.
 * @param {string | null | undefined} body
 * @returns {{ issueNumber: number|null, testsThatChange: string[], gateConfidence: number|null }}
 *   issueNumber is null when there is no "Closes #n" line; gateConfidence is the last footer's, null when there is no footer.
 */
export function parse(body) {
  const lines = (body ?? '').split(/\r\n|\r|\n/);
  const gateConfidence = gateConfidenceOf(lines);
  const start = lines.findIndex((l) => /^Closes #\d+$/.test(l));
  if (start < 0) return { issueNumber: null, testsThatChange: [], gateConfidence };
  const issueNumber = Number(lines[start].slice('Closes #'.length));
  const end = lines.findIndex((l, i) => i > start && /^## What changed$/.test(l));
  if (end < 0) return { issueNumber, testsThatChange: [], gateConfidence };
  return { issueNumber, testsThatChange: listedPaths(lines.slice(start + 1, end).join('\n'), 'Tests that change'), gateConfidence };
}

// The body with more test changes: added to its section, or a new section before the checks.
// Read by lines, like parse: a body edited in GitHub's web editor comes back with CRLF line endings, which it keeps.
export function addTestChanges(body, changes) {
  if (!changes.length) return body;
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = body.split(/\r\n|\r|\n/);
  const added = changes.map(testChangeLine);
  const at = lines.findIndex((l) => l === '## Tests changed');
  if (at >= 0) {
    const end = lines.findIndex((l, i) => i > at + 1 && l === '');
    lines.splice(end < 0 ? lines.length : end, 0, ...added);
  } else {
    const checks = lines.findIndex((l) => l.startsWith('## Checks'));
    if (checks < 0) lines.push('', '## Tests changed', '', ...added);
    else lines.splice(checks, 0, '## Tests changed', '', ...added, '');
  }
  return lines.join(eol);
}

const CUT = '\n\n_(Cut here: the text was too long for a GitHub pull request.)_\n\n';
const QUOTED_CUT = '\n> _(Cut here: too long.)_\n\n';
// The first n characters, without leaving half of a character that takes two.
const first = (s, n) => (/[\uD800-\uDBFF]$/.test(s.slice(0, n)) ? s.slice(0, n - 1) : s.slice(0, n));
// Agent text cut inside a code block would hide the rest of the body in it: close the block.
const cutText = (s, n) => {
  const kept = first(s, Math.max(0, n - CUT.length - 4));
  return `${kept}${(kept.match(/```/g) ?? []).length % 2 ? '\n```' : ''}${CUT}`;
};

// Markers are found by line, like parse: with the m flag, ^ and $ also match beside "\r", so a CRLF body is read too.
// The first match at or after from, and the last match; null when there is none. re has the g and m flags.
const lineFrom = (s, re, from) => {
  re.lastIndex = from;
  return re.exec(s);
};
const lastLine = (s, re) => [...s.matchAll(re)].at(-1) ?? null;

/**
 * The body cut to fit GitHub's limit of 65,536 characters (max leaves some room). What the factory
 * reads back is kept whole: from "Closes #n" to "## What changed", and from "## Checks" (with the
 * footer) to the end. The summary and notes between them are cut first, then the warnings above "Closes".
 * No I/O.
 * @param {string} body
 * @param {number} [max]
 * @returns {string} the body itself when it fits
 */
export function fit(body, max = 60_000) {
  if (body.length <= max) return body;
  const closes = body.search(/^Closes #\d+$/m);
  const what = closes < 0 ? null : lineFrom(body, /^## What changed(?:\r\n|\r|\n)/gm, closes);
  const tailLine = lastLine(body, /^## Checks$/gm) ?? lastLine(body, /^---$/gm);
  const tailStart = tailLine ? tailLine.index : body.length;
  const headStart = closes < 0 || closes > tailStart ? 0 : closes;
  const headEnd = !what || what.index > tailStart ? headStart : what.index + what[0].length;
  const pre = body.slice(0, headStart), head = body.slice(headStart, headEnd), middle = body.slice(headEnd, tailStart), tail = body.slice(tailStart);
  const room = max - head.length - tail.length;
  if (room - pre.length >= CUT.length + 4) return `${pre}${head}${cutText(middle, room - pre.length)}${tail}`;
  const shortMiddle = middle ? CUT.trimStart() : '';
  const preRoom = room - shortMiddle.length;
  if (preRoom >= QUOTED_CUT.length) return `${first(pre, preRoom - QUOTED_CUT.length)}${QUOTED_CUT}${head}${shortMiddle}${tail}`;
  if (tail.length + CUT.length + 4 <= max) return `${cutText(body.slice(0, tailStart), max - tail.length)}${tail}`;
  return first(body, max);
}
