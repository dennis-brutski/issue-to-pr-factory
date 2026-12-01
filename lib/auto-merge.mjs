// Decides whether a pull request is handed to GitHub's auto-merge. Pure: no I/O.
// Auto-merge needs held-out checks (the one check the agent cannot see, so cannot bend), testFiles
// (without them no test runs on the base, so "no test passes without the change" says nothing) and a
// pull request that is simple, cleanly reviewed, under AUTO_MERGE_LINES lines and has no tests
// that pass without the change.
export const AUTO_MERGE_LINES = 100;

/**
 * Why a pull request is not auto-merged, or null. Without `lines` (the size is not read yet) the size is not judged.
 * @param {{ heldOutChecks?: any[], testFiles?: any[] | null, isDraft?: boolean, passWithout?: string[], difficulty?: string, reviewed?: string | null, lines?: number }} facts
 * @returns {string | null}
 */
export function autoMergeRefusal({ heldOutChecks, testFiles, isDraft, passWithout = [], difficulty, reviewed, lines }) {
  if (!heldOutChecks?.length) return 'no held-out checks';
  if (!testFiles?.length) return 'no tests run on the base (testFiles unset)';
  if (isDraft) return 'draft';
  if (passWithout.length) return 'tests pass without the change';
  if (difficulty !== 'simple') return `not simple (${difficulty})`;
  if (reviewed === 'findings after fix') return 'review not clean after the fix';
  if (!reviewed) return 'review not clean';
  if (lines !== undefined && !(lines < AUTO_MERGE_LINES)) return `${lines} lines changed, needs fewer than ${AUTO_MERGE_LINES}`;
  return null;
}
