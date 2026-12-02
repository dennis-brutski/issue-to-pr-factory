// A stand-in for the gh calls of a run (StageGh in lib/stages.mjs), for unit tests of the stages and the run.
// Every method throws, as a missing one would; a test passes `over` to replace the calls it expects.
// The typecheck then holds each fake to every method the stages call.
/** @import { StageGh } from '../../lib/stages.mjs' */

/** A gh method a test does not expect: calling it throws, and the run parks with the error. */
export const notFaked = (name) => async () => { throw new Error(`gh.${name} is not faked`); };

/** @param {Partial<StageGh>} [over] @returns {StageGh} */
export function fakeGh(over = {}) {
  return {
    addLabel: notFaked('addLabel'),
    removeLabel: notFaked('removeLabel'),
    comment: notFaked('comment'),
    findPullRequest: notFaked('findPullRequest'),
    openPullRequest: notFaked('openPullRequest'),
    updatePullRequestBody: notFaked('updatePullRequestBody'),
    pullRequestBody: notFaked('pullRequestBody'),
    pullRequestSize: notFaked('pullRequestSize'),
    setDraft: notFaked('setDraft'),
    autoMerge: notFaked('autoMerge'),
    disableAutoMerge: notFaked('disableAutoMerge'),
    ...over,
  };
}
