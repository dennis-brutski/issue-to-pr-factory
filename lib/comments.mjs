// The factory's own GitHub comments. Most are written and read back here only,
// so a change to the wording cannot silently break the reader. The `elsewhere` stop
// reasons are the exception: lib/verify.mjs, lib/agent.mjs and lib/eligibility.mjs write
// them, and they are only read here; test/comments.test.mjs ties each to its real text. Pure: no I/O.
import { same, agentText } from './text.mjs';
import { when } from './limit.mjs';
import { AUTO_MERGE_LINES } from './auto-merge.mjs';

const MARK = '🏭';
const STOPPED = `${MARK} **Factory stopped`;

// A park for this says nothing about the code, so it never counts as the last stop.
export const NO_NEW_COMMENTS = 'There are no new comments from you since the last push.';

// A draft is already pushed, so its stop says what to do instead of trying again. An implement draft
// takes the trigger off the issue: removing needs-human starts nothing, so it says how to build it again.
const draftAdvice = (stage, needsHuman, review, implement) =>
  `Read these changes in the pull request. If they are right, mark it ready and merge it. To have them changed, comment on the pull request and add \`${review}\`. ${stage === 'implement'
    ? `To build it again from the issue, add \`${implement}\` and remove \`${needsHuman}\`.`
    : `Removing \`${needsHuman}\` would only build the same draft again.`}`;

/**
 * The stop comment: why the stage stopped and what to do next.
 * @param {string} stage
 * @param {string} reason
 * @param {string} needsHuman the label to remove to try again
 * @param {string | null} [keptBranch] the local branch that holds work so far, if any
 * @param {string} [review] the label that asks for a rework
 * @param {string} [implement] the label that builds the issue again, named by an implement draft's stop
 * @returns {string}
 */
export const stopped = (stage, reason, needsHuman, keptBranch = null, review = 'agent:review', implement = 'agent:implement') =>
  `${STOPPED} (${stage}).**\n\n${reason}\n\n${DRAFT.test(reason) ? draftAdvice(stage, needsHuman, review, implement)
    : `Remove the \`${needsHuman}\` label to try again.${keptBranch ? ` Work so far is kept on the factory's local branch \`${keptBranch}\`.` : ''}`}`;

const DID_NOT_START = `${MARK} **Factory did not start`;
export const didNotStart = (reason, needsHuman) =>
  `${DID_NOT_START}.**\n\nThe ${reason}. Check it, then remove the \`${needsHuman}\` label to approve it again.`;

// A stop reason: the text the owner reads, the short label stats counts it by, and what finds
// that label in a stop comment. `match` must keep finding older comments too.
const reason = (label, match, text) => Object.assign(text, { label, match });
// Posted by the poll (lib/loop.mjs), not by a stage.
const CI_FAILED = reason('CI failed', /^CI failed on /,
  (url, failedUrl) => `CI failed on ${url}, so the factory turned auto-merge off. Failed run: ${failedUrl}`);
/**
 * The stop the poll posts when CI failed on a pull request it handed to auto-merge, after it turned auto-merge off.
 * A stop, so it never marks a push, and a rework is told about it.
 * @param {string} url the pull request
 * @param {string | null} failedUrl the failed check run; null links the pull request's checks
 * @param {string} needsHuman
 * @param {string} review
 * @returns {string}
 */
export const ciFailed = (url, failedUrl, needsHuman, review) =>
  `${STOPPED} (CI).**\n\n${CI_FAILED(url, failedUrl ?? `${url}/checks`)}\n\nRead the failure. Fix it by hand, or comment on this pull request, add \`${review}\` and remove \`${needsHuman}\`. Merge it yourself when it is green.`;

// The old wording stays in DRAFT so stats still counts older stop comments.
const DRAFT = /touches protected files|changes files you should check/, COULD_NOT = /agent could not (finish|fix)/;

// The gate's three scores, after the confidence. An older gate's answer has none.
const scoreText = (s) => (s ? `; clarity ${Number(s.clarity)} · size ${Number(s.size)} · checkable ${Number(s.checkable)}` : '');

// What the setup proxy saw, when setup ran through it (ADR 0008): the hosts it refused and why, or no request at all.
// At most PROXY_HOSTS hosts: setup's code is untrusted, and a comment must stay well under GitHub's size limit.
const PROXY_HOSTS = 10;
const listed = (hosts) => (hosts.length > 1 ? `${hosts.slice(0, -1).join(', ')} and ${hosts.at(-1)}` : hosts[0]);
/** @type {Record<string, (list: string, n: number) => string>} */
const REFUSED_BECAUSE = {
  unlisted: (list, n) => `setup tried to reach ${list}, which ${n > 1 ? 'are' : 'is'} not in \`setupHosts\`.`,
  private: (list, n) => `setup tried to reach ${list}, which ${n > 1 ? 'resolve' : 'resolves'} to an address on this machine or the local network: the proxy refuses those, even for hosts in \`setupHosts\`.`,
  port: (list) => `setup tried to reach ${list}: the proxy allows only port 443.`,
  plain: (list) => `setup sent plain HTTP to ${list}: the proxy allows only HTTPS (\`CONNECT\` to port 443). Use an \`https://\` URL.`,
};
/** @type {(seen: { refused?: { host: string, why: string }[], moreRefused?: number, requests?: number }) => string} */
const proxyNote = ({ refused = [], moreRefused = 0, requests }) => {
  const shown = refused.slice(0, PROXY_HOSTS), more = moreRefused + refused.length - shown.length;
  if (shown.length) {
    const lines = Object.entries(REFUSED_BECAUSE).flatMap(([why, say]) => {
      const hosts = shown.filter((r) => r.why === why).map((r) => `\`${r.host}\``);
      return hosts.length ? [say(listed(hosts), hosts.length)] : [];
    });
    if (more) lines.push(`The proxy refused ${more} more ${more > 1 ? 'requests' : 'request'} to other hosts.`);
    return lines.map((l) => `${l}\n\n`).join('');
  }
  return requests === 0 ? 'The proxy saw no requests at all: the tool may ignore `HTTPS_PROXY`.\n\n' : '';
};

// Every stop reason lib/stages.mjs writes. Arguments that are lists or command output come formatted.
// Agent text on one line, so it cannot break the numbered list.
const oneLine = (text) => agentText(text).replace(/\s*\n\s*/g, ' ').trim();
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const RECOMMENDED = ' (recommended)';

/**
 * The gate's questions, as the not-clear stop lists them.
 * Questions with options are numbered and their options lettered, so the owner can answer `1a`.
 * An older gate's questions are plain strings and stay a bulleted list.
 * @param {(string | { question: string, options: string[], recommended: number | null })[] | undefined} questions
 * @returns {{ text: string, coded: boolean }} coded: the text has numbered questions with lettered options
 */
export function gateQuestions(questions) {
  const qs = questions ?? [];
  if (!qs.some((q) => q && typeof q === 'object')) return { coded: false, text: qs.length ? qs.map((q) => `- ${agentText(q)}`).join('\n') : '- (none given)' };
  const text = qs.map((q, i) => {
    if (typeof q !== 'object' || !q) return `${i + 1}. ${oneLine(q)}`;
    const options = (q.options ?? []).slice(0, LETTERS.length)
      .map((o, j) => `   ${LETTERS[j]}. ${oneLine(o)}${q.recommended === j ? RECOMMENDED : ''}`);
    return [`${i + 1}. ${oneLine(q.question)}`, ...options].join('\n');
  }).join('\n');
  return { coded: true, text };
}

/**
 * An owner's reply with each answer code like `1a` replaced by that question and the chosen option's text,
 * read from a not-clear stop comment. A code with no matching question or option, and the text around codes, stay.
 * @param {string} reply
 * @param {string} stop the not-clear stop comment; '' when there is none
 * @returns {string}
 */
export function expandAnswers(reply, stop) {
  const questions = new Map();
  let current = null;
  for (const line of String(stop).split(/\r?\n/)) {
    const q = line.match(/^(\d+)\. (.*)$/);
    if (q) { current = { text: q[2], options: new Map() }; questions.set(q[1], current); continue; }
    const o = line.match(/^ {3}([a-z])\. (.*)$/);
    if (o && current) current.options.set(o[1], o[2].endsWith(RECOMMENDED) ? o[2].slice(0, -RECOMMENDED.length) : o[2]);
    else current = null;
  }
  return String(reply).replace(/(?<![\w.])(\d+)([a-z])(?!\w)/g, (code, n, letter) => {
    const q = questions.get(n), option = q?.options.get(letter);
    return option === undefined ? code : `${q.text} ${option}`;
  });
}

// Agent text (a failed step's reason, an agent's detail) goes through agentText here.
export const reasons = {
  stepFailed: reason('agent session failed', /step failed:/, (step, why) => `The ${step} step failed: ${agentText(why)}`),
  stoppedByYou: reason('stopped by you', /stopped by you during the/i, (step) => `Stopped by you during the ${step} session.`),
  readOnlyChanged: reason('read-only step changed files', /step is read-only but changed files/,
    (step) => `The ${step} step is read-only but changed files in the worktree.`),
  worktreeDirty: reason('worktree dirty', /worktree has uncommitted changes/,
    (worktree) => `The worktree has uncommitted changes, probably from a run that was killed. Commit or discard them in \`${worktree}\`, then remove the label.`),
  conflictsWithBase: reason('conflicts with base', /conflicts with the latest/,
    (branch, base, worktree) => `The branch \`${branch}\` conflicts with the latest \`${base}\`. Merge it by hand in \`${worktree}\`, then remove the label.`),
  setupFailed: reason('setup failed', /failed in the worktree \(setup\)/,
    (cmd, output, proxy = {}) => `\`${cmd}\` failed in the worktree (setup):\n\n${proxyNote(proxy)}${output}`),
  factoryError: reason('factory error', /^The factory hit an error/, (message) => `The factory hit an error: ${message}`),
  notOnBranch: reason('worktree not on its branch', /worktree is not on its branch/,
    (branch, head) => `The worktree is not on its branch \`${branch}\` (HEAD is ${head ? `on \`${head}\`` : 'detached'}), so the factory did not push.`),
  uncommitted: reason('agent left uncommitted changes', /agent left uncommitted changes/, () => 'The agent left uncommitted changes in the worktree.'),
  heldOutFailed: reason('a held-out check failed', /held-out check failed/,
    (cmd) => `A held-out check failed: \`${cmd}\`. Its output is in the factory's terminal, not here, so agents do not learn the held-out tests.`),
  checkFailed: reason('a check failed', /failed when the factory ran the checks/, (cmd, output) => `\`${cmd}\` failed when the factory ran the checks:\n\n${output}`),
  needsDecision: reason('needs a decision (explore)', /needs your decision/,
    (explore, implement) => `This needs your decision: it is not clearly easy to undo and small in reach. To build it anyway, replace \`${explore}\` with \`${implement}\`.`),
  notClear: reason('not clear enough', /not clear enough to build without guessing/,
    (confidence, needs, questions, contradictions = '', missing = '', scores = null, coded = false, wrongClaims = '') => [
      `This issue is not clear enough to build without guessing (confidence ${confidence} of 100, needs ${needs}${scoreText(scores)}).`,
      ...(contradictions ? [`Contradictions:\n\n${contradictions}`] : []),
      ...(wrongClaims ? [`Claims the code does not support:\n\n${wrongClaims}`] : []), `Questions:\n\n${questions}`,
      ...(missing ? [`Missing:\n\n${missing}`] : []),
      coded ? 'Answer in a comment, for example `1a`, then remove the label.' : 'Answer in a comment, then remove the label.',
    ].join('\n\n')),
  couldNotFinish: reason('agent could not finish', COULD_NOT, (detail) => `The agent could not finish:\n\n${agentText(detail)}`),
  noChanges: reason('no changes', /produced no changes/, () => 'The agent produced no changes.'),
  couldNotFix: reason('agent could not finish', COULD_NOT, (detail) => `The agent could not fix the review findings:\n\n${agentText(detail)}`),
  couldNotFixCheck: reason('agent could not finish', COULD_NOT,
    (cmd, detail) => `The agent could not fix the failed check \`${cmd}\`:\n\n${agentText(detail)}`),
  draft: reason('protected files (draft)', DRAFT, (url, list) => `The pull request ${url} is a draft because it changes files you should check:\n\n${list}`),
  couldNotRework: reason('agent could not finish', COULD_NOT, (detail) => `The agent could not finish the rework:\n\n${agentText(detail)}`),
  reworkDraft: reason('protected files (draft)', DRAFT,
    (list) => `The rework was pushed, but it changes files you should check, so the pull request is now a draft:\n\n${list}`),
  mergeUnresolved: reason('merge unresolved', /merge is still unresolved/,
    (detail) => `The merge is still unresolved. The worktree is left mid-merge.\n\n${agentText(detail)}`),
  mergeDraft: reason('protected files (draft)', DRAFT,
    (list) => `The merge was pushed, but the branch changes files you should check, so the pull request is now a draft:\n\n${list}`),
};

// Reasons lib/verify.mjs, lib/agent.mjs and lib/eligibility.mjs write; their text stays there.
// Each is added to ELSEWHERE, so a test can check it against the real text its module writes.
/** @type {{ label: string, match: RegExp }[]} */
export const ELSEWHERE = [];
const elsewhere = (label, match) => {
  const it = { label, match };
  ELSEWHERE.push(it);
  return it;
};
const WORKFLOWS = elsewhere('workflow files', /CI workflow files/); // verify
const EDITED = elsewhere('edited after approval', /(edited|changed) after it was approved/); // eligibility
const BUDGET = elsewhere('budget cap', /spent its budget/); // agent
const IDLE = elsewhere('no new step', /step failed: no new step for/); // agent: stuck, not long
const TIMED_OUT = elsewhere('timed out / max turns / usage limit', /step failed: (timed out|the agent session stopped)|usage limit/i); // agent
const ATTRIBUTION = elsewhere('attribution lines', /must not carry attribution lines/); // verify
const SECRET = elsewhere('secret', /looks like a secret/); // verify
const BEFORE_SETUP = elsewhere('protected files (before setup)', /did not run setup with network/); // verify
const NO_REPORT = elsewhere('no status report', /ended without the required status report/); // agent
const DOTFILES = elsewhere('dotfiles', /adds dotfiles or editor folders/); // verify

// Checked in order: the first match wins. The older labels keep the order they always had.
const r = reasons;
const LABELS = [
  r.notClear, r.needsDecision, r.heldOutFailed, r.checkFailed, r.setupFailed, r.draft, WORKFLOWS, EDITED,
  r.couldNotFinish, r.noChanges, BUDGET, IDLE, TIMED_OUT, r.worktreeDirty, r.conflictsWithBase, r.factoryError,
  ATTRIBUTION, SECRET, BEFORE_SETUP, r.readOnlyChanged, r.notOnBranch, r.uncommitted, r.mergeUnresolved, NO_REPORT,
  DOTFILES, r.stepFailed, CI_FAILED, r.stoppedByYou,
];

// A stop comment → its short label. The reason is the paragraph after the heading.
export function stopLabel(body) {
  const text = body.split(/\n\s*\n/)[1]?.trim() ?? '';
  const hit = LABELS.find(({ match }) => match.test(text));
  return hit ? hit.label : `other: ${text.replace(/\s+/g, ' ').slice(0, 60)}`;
}

// A stop comment stats counts: stopped or did not start, and not a park for want of new comments.
export const isCountedStop = (body) => (body.startsWith(STOPPED) || body.startsWith(DID_NOT_START)) && !body.includes(NO_NEW_COMMENTS);

// The first line of an explore write-up comment.
export const WRITEUP_HEADING = `${MARK} **Factory explore write-up**`;
export const explore = (writeup, easyToUndo, smallReach) =>
  `${WRITEUP_HEADING}\n\n${agentText(writeup)}\n\nEasy to undo: ${easyToUndo ? 'yes' : 'no'} · Small reach: ${smallReach ? 'yes' : 'no'}`;

const REWORK = `${MARK} **Rework**`;
export const rework = (summary) => `${REWORK}\n\n${agentText(summary)}`;
export const isRework = (body) => String(body).startsWith(REWORK);

const PULL_REQUEST = `${MARK} Pull request: `;
export const pullRequest = (url) => `${PULL_REQUEST}${url}`;

/**
 * The link a factory pull request comment names.
 * @param {string} body
 * @returns {string | null} null for any other comment
 */
export const pullRequestOf = (body) => (String(body).startsWith(PULL_REQUEST) ? String(body).slice(PULL_REQUEST.length).trim().split(/\s/)[0] : null);

// Posted after the merge stage pushed: it marks the last push.
export const merged = `${MARK} Merged the base branch and pushed.`;

/**
 * The note in a pull request that its checks passed only after a fix session.
 * @param {string} cmd the check that failed first
 * @returns {string}
 */
export const checksAfterFix = (cmd) => `The checks passed only after a fix session: \`${cmd}\` failed at first.`;

/**
 * Posted on a pull request after a rework or merge pushed checks that passed only after a fix session.
 * Lists what the review after that fix found; nothing more is fixed.
 * @param {string} cmd the check that failed first
 * @param {string[]} findings the review's findings, already made safe; empty when it was clean or did not run
 * @returns {string}
 */
const CHECKS_FIXED = `${MARK} **Checks fixed**`;
export const checksFixed = (cmd, findings) => `${CHECKS_FIXED}\n\n${checksAfterFix(cmd)}`
  + (findings.length ? `\n\nThe review after the fix found:\n\n${findings.map((f) => `- ${f}`).join('\n')}` : '');

// The first line stats.mjs counts by; a failed hand-over must never start with it.
const AUTO_MERGE = `${MARK} **Auto-merge**`;

// `reviewed`: 'clean' or 'clean after fix'.
export const autoMerged = (url, { reviewed, lines }) =>
  `${AUTO_MERGE}\n\n${url} was handed to auto-merge: simple · review ${reviewed} · ${lines} ${lines === 1 ? 'line' : 'lines'} changed · not a draft. GitHub merges it once it can; revert it if you do not like it.`;

// Posted on the pull request itself; it names the pull request by place, not URL, so autoMergedPull never counts it.
const ON_PULL = `${AUTO_MERGE}\n\nThis pull request merges by itself`;
export const autoMergedOnPull = ({ reviewed, lines }) =>
  `${ON_PULL} once GitHub allows it. It qualified because the issue was rated simple, the review found nothing${reviewed === 'clean after fix' ? ' after the fix' : ''}, the held-out checks passed, ${lines} ${lines === 1 ? 'line' : 'lines'} changed (under ${AUTO_MERGE_LINES}) and no new or changed test passes without the change. Revert it if you do not like it.`;

// Posted by the poll (lib/loop.mjs) on a pull request it handed to auto-merge, once GitHub merged it.
const MERGED_BY_AUTO_MERGE = `${MARK} **Merged by auto-merge**`;
/**
 * The comment that says GitHub merged a pull request the factory handed to auto-merge.
 * @param {string} sha the merge commit
 * @param {string} at when it merged, ISO; shown in local time
 * @returns {string}
 */
export const mergedByAutoMerge = (sha, at) => `${MERGED_BY_AUTO_MERGE}\n\nMerged as ${String(sha).slice(0, 7)} at ${when(Date.parse(at))}.`;

/**
 * Whether a merged pull request still needs its merged comment: `owner` posted the hand-off comment on it
 * (autoMergedOnPull) and no merged comment yet. The comments are the only record, so a restart posts nothing twice.
 * @param {{ author: string, body: string }[]} comments the pull request's own comments
 * @param {string} owner
 * @returns {boolean}
 */
export function awaitsMergedComment(comments, owner) {
  const mine = comments.filter((c) => same(c.author, owner)).map((c) => String(c.body));
  return mine.some((b) => b.startsWith(ON_PULL)) && !mine.some((b) => b.startsWith(MERGED_BY_AUTO_MERGE));
}

export const autoMergeFailed = (url, reason) =>
  `${MARK} **Auto-merge did not start**\n\nGitHub refused auto-merge for ${url}:\n\n\`\`\`\n${String(reason).replaceAll('```', "'''")}\n\`\`\`\n\nMerge it by hand.`;

// Posted once on each item that waits for the usage limit (lib/loop.mjs). Not a push: lastPush skips it.
const WAIT = `${MARK} **Waiting for the usage limit**`;
/**
 * The comment on an item whose run stopped at the Claude plan's usage limit.
 * @param {number} until when the factory starts runs again, in ms
 * @returns {string}
 */
export const usageLimitWait = (until) =>
  `${WAIT}\n\nThe run stopped because the Claude plan's usage limit was reached. The factory starts no new runs until ${when(until)}, then picks this up again by itself. Nothing to do.`;
/**
 * Whether a comment is the factory's wait for the usage limit.
 * @param {string} body
 * @returns {boolean}
 */
export const isUsageLimitWait = (body) => String(body).startsWith(WAIT);

// The pull request number an Auto-merge comment names, or null for any other comment.
export function autoMergedPull(body) {
  const [first, , text = ''] = String(body).split('\n');
  const m = first === AUTO_MERGE ? /\/pull\/(\d+) was handed to auto-merge/.exec(text) : null;
  return m ? Number(m[1]) : null;
}

// gh posts the factory's comments as the owner; this tells them from the owner's own.
export const isFactory = (body) => String(body).startsWith(MARK);

/**
 * Whether a comment is one of the factory's stops: it stopped, or it did not start.
 * @param {string} body
 * @returns {boolean}
 */
export const isStop = (body) => String(body).startsWith(STOPPED) || String(body).startsWith(DID_NOT_START);

/**
 * Whether a comment says a rework or merge run pushed: a rework, a check fix or a base merge.
 * @param {string} body
 * @returns {boolean}
 */
export const isPushed = (body) => isRework(body) || String(body).startsWith(CHECKS_FIXED) || String(body) === merged;

/**
 * The stage a stop comment names in its heading, `(<stage>)`.
 * @param {string} body
 * @returns {string | null} null for a stop that did not start, or any other comment
 */
export const stoppedStage = (body) => (String(body).startsWith(STOPPED) ? /^[^\n]*? \((\w+)\)\.\*\*/.exec(String(body))?.[1] ?? null : null);

const newest = (comments) => comments.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);

// The commits the owner approved setup for (ADR 0007): a line `approve protected setup <sha>`, with the full sha,
// in the owner's own comments. Factory comments quote that line, so they never count; agents cannot post comments.
// The stop before setup shows this line, and the parser below reads it: one definition for both.
export const approveSetup = (sha) => `approve protected setup ${sha}`;
const APPROVAL = new RegExp(`^${approveSetup('([0-9a-f]{40})')}[ \\t]*\\r?$`, 'gm');
export function setupApprovals(comments, owner) {
  return comments.filter((c) => same(c.author, owner) && !isFactory(c.body))
    .flatMap((c) => [...String(c.body).matchAll(APPROVAL)].map((m) => m[1]));
}

// The last push: when `owner` posted the newest factory comment that is not a stop (pull request, rework, merge).
// GitHub sets that time and agents cannot post comments, unlike a commit date. ISO, or null when there is none.
export function lastPush(comments, owner) {
  const push = newest(comments.filter((c) => same(c.author, owner) && isFactory(c.body) && !isStop(c.body) && !isUsageLimitWait(c.body)));
  return push ? push.at : null;
}

/**
 * The newest explore write-up by `owner`, without its heading line.
 * @param {{ author: string, body: string, at: string }[]} comments
 * @param {string} owner
 * @returns {string} '' when there is none
 */
export function lastWriteup(comments, owner) {
  const w = newest(comments.filter((c) => same(c.author, owner) && c.body.startsWith(WRITEUP_HEADING)));
  return w ? w.body.slice(WRITEUP_HEADING.length).trim() : '';
}

/**
 * The newest not-clear stop comment by `owner`, older than `before` when given: the questions a reply like `1a` answers.
 * @param {{ author: string, body: string, at: string }[]} comments
 * @param {string} owner
 * @param {string | null} [before] only stops older than this time count
 * @returns {string} '' when there is none
 */
export function lastNotClear(comments, owner, before = null) {
  const until = before ? Date.parse(before) : Infinity;
  const stop = newest(comments.filter((c) => same(c.author, owner) && c.body.startsWith(STOPPED) && reasons.notClear.match.test(c.body)
    && Date.parse(c.at) < until));
  return stop ? stop.body : '';
}

// The body of the newest stop comment by `owner` not older than the last push; '' when none.
export function lastStop(comments, owner) {
  const since = lastPush(comments, owner);
  const from = since ? Date.parse(since) : -Infinity;
  const stop = newest(comments
    .filter((c) => same(c.author, owner) && c.body.startsWith(STOPPED) && !c.body.includes(NO_NEW_COMMENTS) && Date.parse(c.at) >= from));
  return stop ? stop.body : '';
}
