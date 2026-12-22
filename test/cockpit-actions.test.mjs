import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan } from '../lib/cockpit-actions.mjs';
import { config as cfg } from './fixtures/config.mjs';
import { stopped, reasons, approveSetup } from '../lib/comments.mjs';
import { verifyBranch } from '../lib/verify.mjs';
import { fakeWorkspace, fakeView } from './fakes/workspace.mjs';

const NEEDS = cfg.states.needsHuman;
const stopComment = (stage, reason) => ({ author: cfg.owner, body: stopped(stage, reason, NEEDS), at: '2026-11-01T01:00:00Z' });
const item = ({ labels = [NEEDS], comments = [stopComment('implement', 'It broke.')] } = {}) =>
  ({ number: 7, kind: 'issue', title: 'Item 7', body: 'Body 7', labels, headRef: null, assignees: [cfg.owner], comments });
const issue = (over = {}) => ({ number: 9, title: 'Issue 9', url: 'u', body: 'Do it.', labels: [], blockedBy: [],
  subIssues: { total: 0, completed: 0 }, pullRequests: [], priority: null, effort: null, ...over });

test('a plain retry removes needs-human only', () => {
  assert.deepEqual(plan({ kind: 'retry', number: 7 }, item(), cfg), [{ remove: [NEEDS] }]);
});

test('a retry with an answer posts it as it is, then removes needs-human', () => {
  assert.deepEqual(plan({ kind: 'retry', number: 7, answer: ' Use b, not a.\n' }, item(), cfg), [{ comment: ' Use b, not a.\n' }, { remove: [NEEDS] }]);
});

test('a blank answer posts no comment', () => {
  assert.deepEqual(plan({ kind: 'retry', number: 7, answer: '  \n' }, item(), cfg), [{ remove: [NEEDS] }]);
});

test('an implement draft retry adds the implement trigger before it removes needs-human', () => {
  const draft = stopComment('implement', reasons.draft('https://x/pull/8', '- package.json'));
  assert.deepEqual(plan({ kind: 'retry', number: 7 }, item({ comments: [draft] }), cfg), [{ add: [cfg.triggers.implement] }, { remove: [NEEDS] }]);
});

test('a review draft retry does not add the implement trigger', () => {
  const draft = stopComment('review', reasons.reworkDraft('- package.json'));
  assert.deepEqual(plan({ kind: 'retry', number: 7 }, item({ comments: [draft] }), cfg), [{ remove: [NEEDS] }]);
});

test('an item that does not wait for the owner is refused', () => {
  assert.deepEqual(plan({ kind: 'retry', number: 7 }, item({ labels: [] }), cfg), { refuse: '#7 is not waiting for you' });
});

test('an item that is not there at all is refused the same way', () => {
  assert.deepEqual(plan({ kind: 'retry', number: 7 }, undefined, cfg), { refuse: '#7 is not waiting for you' });
});

test('approve for implement adds the implement trigger', () => {
  assert.deepEqual(plan({ kind: 'approve', number: 9, stage: 'implement', open: [9] }, issue(), cfg), [{ add: [cfg.triggers.implement] }]);
});

test('approve for explore adds the explore trigger', () => {
  assert.deepEqual(plan({ kind: 'approve', number: 9, stage: 'explore', open: [9] }, issue(), cfg), [{ add: [cfg.triggers.explore] }]);
});

test('approve for an issue readiness holds back is refused with its reason', () => {
  const held = issue({ labels: [cfg.triggers.implement] });
  assert.deepEqual(plan({ kind: 'approve', number: 9, stage: 'implement', open: [9] }, held, cfg), { refuse: `#9 has ${cfg.triggers.implement}` });
});

test('approve for an issue that is not open is refused', () => {
  assert.deepEqual(plan({ kind: 'approve', number: 9, stage: 'implement', open: [] }, undefined, cfg), { refuse: '#9 is not open' });
});

test('approve for an unknown stage is refused', () => {
  assert.deepEqual(plan({ kind: 'approve', number: 9, stage: 'review', open: [9] }, issue(), cfg), { refuse: 'review is not a stage you can approve' });
});

test('backlog for a ready issue adds the backlog label', () => {
  assert.deepEqual(plan({ kind: 'backlog', number: 9, backlog: true, open: [9] }, issue(), cfg), [{ add: ['backlog'] }]);
});

test('back to ready for a backlog issue removes the backlog label', () => {
  assert.deepEqual(plan({ kind: 'backlog', number: 9, backlog: false, open: [9] }, issue({ labels: ['backlog'] }), cfg), [{ remove: ['backlog'] }]);
});

test('backlog for an issue that waits for another is refused with its reason', () => {
  const waits = issue({ body: '## Depends on\n- #3\n' });
  assert.deepEqual(plan({ kind: 'backlog', number: 9, backlog: true, open: [3, 9] }, waits, cfg), { refuse: '#9 waits for #3' });
});

test('backlog for an issue already in the backlog is refused', () => {
  assert.deepEqual(plan({ kind: 'backlog', number: 9, backlog: true, open: [9] }, issue({ labels: ['backlog'] }), cfg), { refuse: '#9 in the backlog' });
});

test('back to ready for an issue without the backlog label is refused', () => {
  assert.deepEqual(plan({ kind: 'backlog', number: 9, backlog: false, open: [9] }, issue(), cfg), { refuse: '#9 is not in the backlog' });
});

test('backlog or back to ready for an issue that is not open is refused', () => {
  assert.deepEqual(plan({ kind: 'backlog', number: 9, backlog: true, open: [] }, undefined, cfg), { refuse: '#9 is not open' });
  assert.deepEqual(plan({ kind: 'backlog', number: 9, backlog: false, open: [] }, undefined, cfg), { refuse: '#9 is not open' });
});

const SHA = 'a'.repeat(40);
// The stop before setup as lib/verify.mjs writes it.
const { park } = await verifyBranch(fakeWorkspace({ againstBase: async () => fakeView({ changes: async () => [{ status: 'M', path: 'package.json' }] }),
  headInfo: async () => ({ sha: SHA }) }), { ...cfg, protectedFiles: ['package.json'] }, '/w', { before: 'setup' });
const setupStop = stopComment('implement', park);
const planSetup = (it, sha = SHA) => plan({ kind: 'approve setup', number: 7, sha }, it, { ...cfg, repo: 'me/web', runDir: '/f/runs/web' });

test('approve setup posts the approval, then removes needs-human', () => {
  assert.deepEqual(planSetup(item({ comments: [setupStop] })), [{ comment: approveSetup(SHA) }, { remove: [NEEDS] }]);
});

test('approve setup for an item that does not wait for it is refused', () => {
  const refused = { refuse: '#7 is not waiting for a setup approval' };
  assert.deepEqual(planSetup(item()), refused);
  assert.deepEqual(planSetup(item({ labels: [], comments: [setupStop] })), refused);
  assert.deepEqual(planSetup(undefined), refused);
});

test('approve setup for another commit than the stop names is refused', () => {
  assert.deepEqual(planSetup(item({ comments: [setupStop] }), 'b'.repeat(40)), { refuse: 'the branch moved; read the new diff first' });
});

test('approve setup that is already approved is refused', () => {
  const approved = { author: cfg.owner, body: approveSetup(SHA), at: '2026-11-01T02:00:00Z' };
  assert.deepEqual(planSetup(item({ comments: [setupStop, approved] })), { refuse: 'setup for aaaaaaa is already approved; retry #7 to run it' });
});
