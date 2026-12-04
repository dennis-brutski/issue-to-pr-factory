// What the factory reads back from an item's comments: which are the owner's, the last stop and the last push
// (GLOSSARY), write-ups, setup approvals, the linked pull request. lib/comments.mjs writes them; the markers read
// here come from there. Pure: no I/O.
import { same } from './text.mjs';
import {
  MARK, STOPPED, DID_NOT_START, NO_NEW_COMMENTS, STOP_REASONS, WRITEUP_HEADING, REWORK, PULL_REQUEST, merged, CHECKS_FIXED,
  AUTO_MERGE, ON_PULL, MERGED_BY_AUTO_MERGE, WAIT, approveSetup, reasons,
} from './comments.mjs';

/** @typedef {{ author: string, body: string, at: string }} Comment */

const starts = (body, marker) => String(body).startsWith(marker);

/**
 * Whether a comment is the factory's own. gh posts them as the owner; this tells them from the owner's own words.
 * @param {string} body
 * @returns {boolean}
 */
export const isFactory = (body) => starts(body, MARK);

/**
 * Whether a comment is one of the factory's stops: it stopped, or it did not start.
 * @param {string} body
 * @returns {boolean}
 */
export const isStop = (body) => starts(body, STOPPED) || starts(body, DID_NOT_START);

/**
 * Whether stats counts a stop: a stop, but not a park for want of new comments.
 * @param {string} body
 * @returns {boolean}
 */
export const isCountedStop = (body) => isStop(body) && !String(body).includes(NO_NEW_COMMENTS);

/**
 * Whether a comment is the factory's answer to a rework.
 * @param {string} body
 * @returns {boolean}
 */
export const isRework = (body) => starts(body, REWORK);

/**
 * Whether a comment is an explore write-up.
 * @param {string} body
 * @returns {boolean}
 */
export const isWriteup = (body) => starts(body, WRITEUP_HEADING);

/**
 * Whether a comment says a rework or merge run pushed: a rework, a check fix or a base merge.
 * @param {string} body
 * @returns {boolean}
 */
export const isPushed = (body) => isRework(body) || starts(body, CHECKS_FIXED) || String(body) === merged;

// The stop heading, `🏭 **Factory stopped (<stage>).**`, on the comment's first line. The stage is anything
// up to the last `).**` on that line, so it reads back every stage comments.stopped can write.
const HEADING = new RegExp(`^${STOPPED.replace(/[*()]/g, '\\$&')} \\(([^\\n]+)\\)\\.\\*\\*`);

/**
 * The stage a stop comment names in its heading, `(<stage>)`.
 * @param {string} body
 * @returns {string | null} null for a stop that did not start, or any other comment
 */
export const stoppedStage = (body) => HEADING.exec(String(body))?.[1] ?? null;

/**
 * A stop comment's short label, the one stats counts it by. The reason is the paragraph after the heading.
 * @param {string} body
 * @returns {string} `other: ` and the reason's first 60 characters when no label matches
 */
export function stopLabel(body) {
  const text = String(body).split(/\n\s*\n/)[1]?.trim() ?? '';
  const hit = STOP_REASONS.find(({ match }) => match.test(text));
  return hit ? hit.label : `other: ${text.replace(/\s+/g, ' ').slice(0, 60)}`;
}

/**
 * The link a factory pull request comment names.
 * @param {string} body
 * @returns {string | null} null for any other comment
 */
export const pullRequestOf = (body) => (starts(body, PULL_REQUEST) ? String(body).slice(PULL_REQUEST.length).trim().split(/\s/)[0] : null);

/**
 * The pull request number an Auto-merge comment on an issue names.
 * @param {string} body
 * @returns {number | null} null for any other comment, the one on the pull request itself too
 */
export function autoMergedPull(body) {
  const [first, , text = ''] = String(body).split('\n');
  const m = first === AUTO_MERGE ? /\/pull\/(\d+) was handed to auto-merge/.exec(text) : null;
  return m ? Number(m[1]) : null;
}

// The setup approval line, with the full sha. Agents cannot post comments, and factory comments quote it, so only
// the owner's own comments count.
const APPROVAL = new RegExp(`^${approveSetup('([0-9a-f]{40})')}[ \\t]*\\r?$`, 'gm');

/** @type {<C extends Comment>(comments: C[]) => C | undefined} */
const newest = (comments) => comments.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);

/**
 * What an item's comments tell, read as `owner`'s: gh posts the factory's comments as the owner, so only the
 * owner's comments are the factory's or the owner's.
 * @template {Comment} C
 * @param {C[]} comments any order; the lists keep it
 * @param {string} owner matched in any case
 */
export function thread(comments, owner) {
  const byOwner = comments.filter((c) => same(c.author, owner));
  const factory = byOwner.filter((c) => isFactory(c.body));
  const own = byOwner.filter((c) => !isFactory(c.body));
  const stops = factory.filter((c) => starts(c.body, STOPPED));

  /** When the last push was: the newest factory comment that is not a stop or a wait. GitHub sets that time and agents cannot post comments, unlike a commit date. @returns {string | null} ISO; null when there is none */
  const lastPush = () => newest(factory.filter((c) => !isStop(c.body) && !starts(c.body, WAIT)))?.at ?? null;

  return {
    /** The owner's comments, the factory's among them. */
    byOwner,
    /** The factory's comments. */
    factory,
    /** The owner's own words: their comments that are not the factory's. */
    own,
    lastPush,

    /** The newest stop not older than the last push, a "no new comments" park left out. @returns {string} '' when there is none */
    lastStop() {
      const since = lastPush(), from = since ? Date.parse(since) : -Infinity;
      return newest(stops.filter((c) => !c.body.includes(NO_NEW_COMMENTS) && Date.parse(c.at) >= from))?.body ?? '';
    },

    /**
     * The newest not-clear stop, older than `before` when given: the questions a reply like `1a` answers.
     * @param {string | null} [before] only stops older than this time count
     * @returns {string} '' when there is none
     */
    lastNotClear(before = null) {
      const until = before ? Date.parse(before) : Infinity;
      return newest(stops.filter((c) => reasons.notClear.match.test(c.body) && Date.parse(c.at) < until))?.body ?? '';
    },

    /** The newest explore write-up, without its heading line. @returns {string} '' when there is none */
    lastWriteup() {
      const w = newest(factory.filter((c) => isWriteup(c.body)));
      return w ? w.body.slice(WRITEUP_HEADING.length).trim() : '';
    },

    /** The commits the owner approved setup for (ADR 0007), as full shas. @returns {string[]} */
    setupApprovals: () => own.flatMap((c) => [...String(c.body).matchAll(APPROVAL)].map((m) => m[1])),

    /** The link the newest pull request comment names. @returns {string | null} null when there is none */
    pullRequest: () => factory.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((c) => pullRequestOf(c.body)).filter(Boolean).at(-1) ?? null,

    /**
     * Whether a merged pull request still needs its merged comment: its hand-off comment is there and no merged
     * comment yet. The comments are the only record, so a restart posts nothing twice.
     * @returns {boolean}
     */
    awaitsMergedComment: () => factory.some((c) => starts(c.body, ON_PULL)) && !factory.some((c) => starts(c.body, MERGED_BY_AUTO_MERGE)),
  };
}
