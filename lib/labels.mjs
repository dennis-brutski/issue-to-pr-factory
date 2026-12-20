import { issueOf } from './names.mjs';
import { requeued } from './log-lines.mjs';
import { unavailable } from './github.mjs';
/** @import { Config } from './settings.mjs' */
/** @import { Gh, Item } from './github.mjs' */
/** What a log line needs to name an item's issue. @typedef {Pick<Item, 'kind' | 'number' | 'headRef'>} ItemRef */

/**
 * An item's factory labels on GitHub: start, park, release, drop the trigger, re-queue, clear a stop.
 * Each step keeps its own rule for a gh call that fails halfway. Only start and requeue throw, and clearStop when GitHub is unavailable; the rest log.
 * Log lines name the item's issue (a pull request's issue for a factory pull request) unless a number is given.
 * @param {{ cfg: Config, gh: Partial<Pick<Gh, 'addLabel' | 'removeLabel' | 'comment' | 'disableAutoMerge'>>, log?: (msg: string) => void }} deps
 */
export function itemLabels({ cfg, gh, log = () => {} }) {
  const { needsHuman, inProgress } = cfg.states;
  return {
    /**
     * Marks a run's item in-progress, so no poll starts it again.
     * @param {number} target @returns {Promise<void>} throws when the label fails, so nothing runs
     */
    async start(target) { await gh.addLabel(cfg, target, inProgress); },

    /**
     * Parks a running item: needs-human, then a comment saying why. Label first, so a failed comment never leaves
     * the item queued again. If the label fails, in-progress stays on in its place (no poll starts an item with a
     * state label; recover() re-queues it after a restart), and the comment names in-progress as the label to remove.
     * Failures are logged; never throws.
     * @param {number} issueNumber for the log @param {number} target
     * @param {(label: string) => Promise<string>} body makes the comment from the label to remove
     * @returns {Promise<boolean>} whether in-progress must stay
     */
    async park(issueNumber, target, body) {
      let label = needsHuman, keepInProgress = false;
      try { await gh.addLabel(cfg, target, label); } catch (e) {
        log(`#${issueNumber} could not record the park on GitHub: ${e.message}`);
        label = inProgress; keepInProgress = true;
      }
      try { await gh.comment(cfg, target, await body(label)); } catch (e) { log(`#${issueNumber} could not record the park on GitHub: ${e.message}`); }
      return keepInProgress;
    },

    /**
     * Parks an item a poll may not start: needs-human, then the comment. No in-progress is on, so a failed label
     * posts nothing: the next poll tries again without a second comment. Failures are logged; never throws.
     * @param {ItemRef} item @param {string} comment
     * @returns {Promise<boolean>} whether the label is on
     */
    async parkPoll(item, comment) {
      try { await gh.addLabel(cfg, item.number, needsHuman); } catch (e) { log(`#${issueOf(item)} could not be parked: ${e.message}`); return false; }
      try { await gh.comment(cfg, item.number, comment); } catch (e) { log(`#${issueOf(item)} could not be parked: ${e.message}`); }
      return true;
    },

    /**
     * Parks a factory pull request on auto-merge whose CI failed: needs-human, auto-merge off, then the comment.
     * ciFailed matches only while auto-merge is on, so auto-merge goes off only after the label is on: a failed label
     * leaves it on and the next poll tries again, as does a failed auto-merge off. The comment comes last, once both
     * worked, so it is posted once and never names a label that is not on. Failures are logged; never throws.
     * @param {ItemRef} pr @param {string} comment
     * @returns {Promise<boolean>} whether all three worked
     */
    async parkCiFailed(pr, comment) {
      const tag = `#${issueOf(pr)}`;
      try { await gh.addLabel(cfg, pr.number, needsHuman); } catch (e) { log(`${tag} could not be parked: ${e.message}`); return false; }
      try { await gh.disableAutoMerge(cfg, pr.number); } catch (e) { log(`${tag} could not turn auto-merge off: ${e.message}`); return false; }
      try { await gh.comment(cfg, pr.number, comment); } catch (e) { log(`${tag} could not be parked: ${e.message}`); return false; }
      return true;
    },

    /**
     * Takes in-progress off once a run is over. A failure is only logged.
     * @param {number} issueNumber for the log @param {number} target @returns {Promise<void>}
     */
    async release(issueNumber, target) {
      try { await gh.removeLabel(cfg, target, inProgress); } catch (e) { log(`#${issueNumber} could not remove in-progress: ${e.message}`); }
    },

    /**
     * Removes the trigger once its run is over and the status label is on. A failure is only logged: the run is still done.
     * @param {number} target @param {string} trigger @returns {Promise<void>}
     */
    async dropTrigger(target, trigger) {
      try { await gh.removeLabel(cfg, target, trigger); } catch (e) { log(`#${target} could not remove ${trigger}: ${e.message}`); }
    },

    /**
     * Takes in-progress off items an interrupted run left, one line each.
     * @param {ItemRef[]} items @returns {Promise<void>} throws on the first failure, so startup fails loudly
     */
    async requeue(items) {
      for (const i of items) { await gh.removeLabel(cfg, i.number, inProgress); log(requeued(issueOf(i))); }
    },

    /**
     * Takes needs-human off a closed item. A failure is logged; the next poll tries again.
     * @param {number} n @returns {Promise<boolean>} whether it worked; throws when GitHub is unavailable, so the caller stops asking
     */
    async clearStop(n) {
      try { await gh.removeLabel(cfg, n, needsHuman); } catch (e) {
        if (unavailable(e)) throw e;
        log(`#${n} could not remove ${needsHuman}: ${e.message}`);
        return false;
      }
      log(`#${n} closed; ${needsHuman} removed`);
      return true;
    },
  };
}
