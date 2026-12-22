// What the cockpit's retry, approve, backlog and approve setup buttons do on GitHub: the same label and comment steps the owner takes by hand. Pure: no I/O.
import { stopOf } from './stops.mjs';
import { isDraftStop, stoppedStage, thread } from './thread.mjs';
import { approveSetup } from './comments.mjs';
import { inbox } from './inbox.mjs';
import { readiness, BACKLOG } from './ready.mjs';

/** @import { Config } from './settings.mjs' */

/** @typedef {{ comment?: string, add?: string[], remove?: string[] }} Step */

/**
 * An action on an item that waits for the owner. `sha` is the full commit whose setup is approved.
 * @typedef {{ kind: 'retry', number: number, answer?: string } | { kind: 'approve setup', number: number, sha: string }} WaitingAction
 */
/**
 * An action on an open issue. `backlog` true puts a ready issue in the backlog, false takes it out.
 * @typedef {{ kind: 'approve', number: number, stage: string } | { kind: 'backlog', number: number, backlog: boolean }} IssueAction
 */
/** @typedef {WaitingAction | IssueAction} Action */

/** The stages the owner can approve an issue for. */
export const APPROVE_STAGES = ['implement', 'explore'];

/**
 * Why an item has no setup to approve.
 * @param {number} n
 * @returns {string}
 */
export const notWaitingForSetup = (n) => `#${n} is not waiting for a setup approval`;

/**
 * An item's setup entry in the inbox.
 * @param {any} item as `gh.listCandidates` gives it; undefined when GitHub no longer lists it
 * @param {Config} cfg
 * @returns {import('./cockpit-types.mjs').Setup | undefined} undefined when it does not wait for a setup approval
 */
export const setupOf = (item, cfg) => (item ? inbox({ candidates: [item], openIssues: [], cfg }).setup[0] : undefined);

/**
 * The GitHub steps one cockpit action takes, in order, or why it does nothing.
 * @param {WaitingAction | (IssueAction & { open: number[] })} action `open` is every open issue number, for readiness
 * @param {any} item for a retry or a setup approval, the item as `gh.listCandidates` gives it; for an approve or backlog, the issue as
 *   `gh.listOpenIssues` gives it; undefined when GitHub no longer lists it
 * @param {Config} cfg
 * @returns {Step[] | { refuse: string }}
 */
export function plan(action, item, cfg) {
  const n = action.number;
  if (action.kind === 'retry') {
    if (!item?.labels.includes(cfg.states.needsHuman)) return { refuse: `#${n} is not waiting for you` };
    /** @type {Step[]} */
    const steps = [];
    if (action.answer?.trim()) steps.push({ comment: action.answer });
    // An implement draft took the trigger off the issue; its stop says to add it back before removing needs-human.
    const { stop } = stopOf(item.comments, cfg);
    if (stop !== null && isDraftStop(stop) && stoppedStage(stop) === 'implement') steps.push({ add: [cfg.triggers.implement] });
    steps.push({ remove: [cfg.states.needsHuman] });
    return steps;
  }
  if (action.kind === 'approve setup') {
    const { sha } = action;
    const setup = setupOf(item, cfg);
    if (!setup) return { refuse: notWaitingForSetup(n) };
    if (setup.sha !== sha) return { refuse: 'the branch moved; read the new diff first' };
    if (thread(item.comments, cfg).setupApprovals().includes(sha)) return { refuse: `setup for ${sha.slice(0, 7)} is already approved; retry #${n} to run it` };
    return [{ comment: approveSetup(sha) }, { remove: [cfg.states.needsHuman] }];
  }
  if (action.kind === 'backlog') {
    if (!item) return { refuse: `#${n} is not open` };
    if (!action.backlog) return item.labels.includes(BACKLOG) ? [{ remove: [BACKLOG] }] : { refuse: `#${n} is not in the backlog` };
    const held = readiness(item, /** @type {Config & { repo: string }} */ (cfg), action.open);
    return held ? { refuse: `#${n} ${held}` } : [{ add: [BACKLOG] }];
  }
  if (!APPROVE_STAGES.includes(action.stage)) return { refuse: `${action.stage} is not a stage you can approve` };
  if (!item) return { refuse: `#${n} is not open` };
  const held = readiness(item, /** @type {Config & { repo: string }} */ (cfg), action.open);
  if (held) return { refuse: `#${n} ${held}` };
  return [{ add: [cfg.triggers[action.stage]] }];
}
