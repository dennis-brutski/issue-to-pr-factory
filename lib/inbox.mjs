// The cockpit's inbox: what waits for the owner, as one answer for the page. Pure: no I/O.
import { inboxOf, stopOf } from './stops.mjs';
import { readiness, sortReady } from './ready.mjs';
import { stopLabel, isRework, approveSetup, reasons } from './comments.mjs';
import { same } from './text.mjs';

/** @typedef {import('./cockpit-types.mjs').Inbox} Inbox */
/** @typedef {import('./cockpit-types.mjs').Stopped} Stopped */
/** @import { Config } from './settings.mjs' */

const BEFORE_SETUP = 'protected files (before setup)';
const DRAFT = 'protected files (draft)';
const BODY_MAX = 600;

/** The stage a stop comment names, such as `implement`; null when it names none. @param {string} stop @returns {string | null} */
export const stageOf = (stop) => /^🏭 \*\*Factory stopped \(([^)\n]+)\)\.\*\*/.exec(stop)?.[1] ?? null;
// Only a "not clear enough" stop has scores; another stop may quote the same words in its output.
const scoresOf = (stop, label) => {
  const m = label === reasons.notClear.label ? /\(confidence (\d+) of 100, needs (\d+)/.exec(stop) : null;
  return m ? { confidence: Number(m[1]), needs: Number(m[2]) } : { confidence: null, needs: null };
};
// The text under a section heading such as `Questions:`, or '' when the stop has no such section.
// It ends at the next heading the stop writes, not at a blank line: an item may hold blank lines.
const NEXT_HEADING = /\n\n(?:(?:Claims the code does not support:|Questions:|Missing:)\n\n|Answer in a comment)/;
const sectionOf = (stop, heading) => {
  const at = stop.indexOf(`\n\n${heading}\n\n`);
  if (at < 0) return '';
  const rest = stop.slice(at + heading.length + 4);
  const end = rest.search(NEXT_HEADING);
  return end < 0 ? rest : rest.slice(0, end);
};
// One entry per `- ` line; a later line of the same item (indented) is not shown.
const itemsOf = (section) => [...section.matchAll(/^- (.+)$/gm)].map((m) => m[1].trim());
const SCORES = /\(confidence \d+ of 100, needs \d+; clarity (\d+) · size (\d+) · checkable (\d+)\)/;
// What else stopped a "not clear enough" stop besides its confidence: null for any other stop.
const blockersOf = (stop, label) => {
  if (label !== reasons.notClear.label) return null;
  const s = SCORES.exec(stop);
  const low = s ? ['clarity', 'size', 'checkable'].filter((_, i) => Number(s[i + 1]) === 1) : [];
  // Coded options are indented, so only the questions themselves start a line with `N. ` or `- `.
  const questions = [...sectionOf(stop, 'Questions:').matchAll(/^(\d+\. |- )(.*)$/gm)].filter((m) => m[0] !== '- (none given)').length;
  return {
    contradictions: itemsOf(sectionOf(stop, 'Contradictions:')),
    wrongClaims: itemsOf(sectionOf(stop, 'Claims the code does not support:')),
    low, questions,
  };
};
// Built from approveSetup, as lib/comments.mjs's APPROVAL is, so the line has one definition.
const SETUP_SHA = new RegExp(`^${approveSetup('([0-9a-f]{40})')}[ \\t]*\\r?$`, 'm');
const shaOf = (stop) => SETUP_SHA.exec(stop)?.[1] ?? null;
// The stop's list lines: the protected files it names.
const filesOf = (stop) => [...stop.matchAll(/^- (.+)$/gm)].map((m) => m[1]);

/**
 * Everything that waits for the owner: stopped items, open issues ready to approve, and setup approvals.
 * @param {{ candidates: { number: number, kind: string, title: string, body: string, labels: string[], headRef: string | null,
 *   comments: { author: string, body: string, at: string }[] }[],
 *   openIssues: { number: number, title: string, url: string, body: string, labels: string[], priority: string | null,
 *   effort: string | null, blockedBy: { number: number, repo: string, open: boolean }[], subIssues: { total: number, completed: number },
 *   pullRequests: { number: number, open: boolean }[] }[], cfg: Config, exists?: (path: string) => boolean }} args
 *   what `gh.listCandidates` and `gh.listOpenIssues` give; `exists` tells whether a worktree folder exists (none do when left out)
 * @returns {Inbox} a setup entry stays in `stopped` too
 */
export function inbox({ candidates, openIssues, cfg, exists = () => false }) {
  const byNumber = new Map(candidates.map((c) => [c.number, c]));
  /** @type {Stopped[]} */
  const stopped = inboxOf(candidates, cfg, exists).map((entry) => {
    // inboxOf only gives back candidates, so the entry's item is always there.
    const { comments } = /** @type {(typeof candidates)[number]} */ (byNumber.get(entry.number));
    const label = entry.stop === null ? null : stopLabel(entry.stop);
    return {
      ...entry, label, at: stopOf(comments, cfg.owner).at, stage: entry.stop === null ? null : stageOf(entry.stop),
      ...scoresOf(entry.stop ?? '', label), blockers: blockersOf(entry.stop ?? '', label),
      reworks: comments.filter((c) => same(c.author, cfg.owner) && isRework(c.body)).length,
      draft: label === DRAFT,
    };
  });
  // A labelled entry always has its stop text.
  const setup = stopped.filter((s) => s.label === BEFORE_SETUP)
    .map((s) => ({ ...s, sha: shaOf(/** @type {string} */ (s.stop)), files: filesOf(/** @type {string} */ (s.stop)) }));
  const open = openIssues.map((i) => i.number);
  const ready = sortReady(openIssues.filter((i) => readiness(i, /** @type {Config & { repo: string }} */ (cfg), open) === null)
    .map((i) => ({ number: i.number, title: i.title, url: i.url, priority: i.priority, effort: i.effort, body: i.body.slice(0, BODY_MAX) })));
  return { stopped, ready, setup };
}
