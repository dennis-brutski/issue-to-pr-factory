import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { autoMergeRefusal } from '../lib/auto-merge.mjs';

// The auto-merge rules on their own, without GitHub.
describe('autoMergeRefusal', () => {
  const ready = { heldOutChecks: [['node', ['--test', '{heldOut}/']]], testFiles: [['node', ['--test', '{files}']]], isDraft: false, passWithout: [], difficulty: 'simple', reviewed: 'clean', lines: 99 };

  test('a simple, clean, 99-line pull request is not refused', () => {
    assert.equal(autoMergeRefusal(ready), null);
  });
  test('no held-out checks', () => {
    assert.equal(autoMergeRefusal({ ...ready, heldOutChecks: [] }), 'no held-out checks');
  });
  test('no testFiles: no test ran on the base, even when everything else allows it', () => {
    assert.equal(autoMergeRefusal({ ...ready, testFiles: undefined }), 'no tests run on the base (testFiles unset)');
    assert.equal(autoMergeRefusal({ ...ready, testFiles: null }), 'no tests run on the base (testFiles unset)');
    assert.equal(autoMergeRefusal({ ...ready, testFiles: [] }), 'no tests run on the base (testFiles unset)');
  });
  test('with testFiles set and the other facts as before, it is not refused', () => {
    assert.equal(autoMergeRefusal({ ...ready, testFiles: [['npm', ['test', '--', '{files}']]] }), null);
  });
  test('a draft', () => {
    assert.equal(autoMergeRefusal({ ...ready, isDraft: true }), 'draft');
  });
  test('tests that pass without the change', () => {
    assert.equal(autoMergeRefusal({ ...ready, passWithout: ['test/a.test.js'] }), 'tests pass without the change');
  });
  test('not simple', () => {
    assert.equal(autoMergeRefusal({ ...ready, difficulty: 'normal' }), 'not simple (normal)');
  });
  test('review not clean', () => {
    assert.equal(autoMergeRefusal({ ...ready, reviewed: null }), 'review not clean');
  });
  test('review not clean after the fix', () => {
    assert.equal(autoMergeRefusal({ ...ready, reviewed: 'findings after fix' }), 'review not clean after the fix');
  });
  test('100 lines or more', () => {
    assert.equal(autoMergeRefusal({ ...ready, lines: 100 }), '100 lines changed, needs fewer than 100');
  });
});
