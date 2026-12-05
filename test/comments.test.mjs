// The factory's own GitHub comments: what lib/comments.mjs writes. lib/thread.mjs reads them back (test/thread.test.mjs).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { stopped, didNotStart, explore, rework, pullRequest, merged, autoMerged, autoMergeFailed, autoMergedOnPull, reasons, ciFailed, usageLimitWait, gateQuestions, expandAnswers } from '../lib/comments.mjs';
import { isFactory, isStop, stopLabel, autoMergedPull } from '../lib/thread.mjs';
import { proxyServer } from '../lib/proxy.mjs';
import { connect } from 'node:net';
import { mergedByAutoMerge } from '../lib/comments.mjs';

const LABEL = 'agent:needs-human';

test('the wording of each comment stays word for word', () => {
  assert.equal(stopped('implement', '`npm test` failed', LABEL),
    '🏭 **Factory stopped (implement).**\n\n`npm test` failed\n\nRemove the `agent:needs-human` label to try again.');
  assert.equal(stopped('review', 'RED', LABEL, 'factory/issue-3'),
    "🏭 **Factory stopped (review).**\n\nRED\n\nRemove the `agent:needs-human` label to try again. Work so far is kept on the factory's local branch `factory/issue-3`.");
  assert.equal(didNotStart('issue text was edited after it was approved', LABEL),
    '🏭 **Factory did not start.**\n\nThe issue text was edited after it was approved. Check it, then remove the `agent:needs-human` label to approve it again.');
  assert.equal(explore('Notes', true, false), '🏭 **Factory explore write-up**\n\nNotes\n\nEasy to undo: yes · Small reach: no');
  assert.equal(rework('Renamed a'), '🏭 **Rework**\n\nRenamed a');
  assert.equal(pullRequest('https://github.com/x/y/pull/5'), '🏭 Pull request: https://github.com/x/y/pull/5');
});

test('an implement draft stop says how to build it again; rework and merge drafts keep their advice', () => {
  const draft = reasons.draft('https://github.com/x/y/pull/3', '- package.json');
  assert.equal(stopped('implement', draft, LABEL, null, 'agent:review', 'agent:implement'),
    `🏭 **Factory stopped (implement).**\n\n${draft}\n\nRead these changes in the pull request. If they are right, mark it ready and merge it. To have them changed, comment on the pull request and add \`agent:review\`. To build it again from the issue, add \`agent:implement\` and remove \`agent:needs-human\`.`);
  assert.doesNotMatch(stopped('implement', draft, LABEL), /same draft/);
  assert.match(stopped('review', reasons.reworkDraft('- package.json'), LABEL), /Removing `agent:needs-human` would only build the same draft again\.$/);
  assert.match(stopped('merge', reasons.mergeDraft('- package.json'), LABEL), /Removing `agent:needs-human` would only build the same draft again\.$/);
});

test('the usage-limit wait comment says when the factory goes on, and asks nothing', () => {
  const at = new Date(2026, 11, 3, 9, 5).getTime();
  const body = usageLimitWait(at);
  assert.ok(isFactory(body));
  assert.match(body, /usage limit/);
  assert.match(body, /2026-12-03 09:05/);
  assert.match(body, /by itself/);
  assert.doesNotMatch(body, /agent:needs-human/);
});

test('the merge comment says the base branch was merged and pushed', () => {
  assert.equal(merged, '🏭 Merged the base branch and pushed.');
});

// The auto-merge comments: written by lib/comments.mjs.
const URL = 'https://github.com/x/y/pull/50';

test('the wording of the auto-merge comments stays word for word', () => {
  assert.equal(autoMerged(URL, { reviewed: 'clean', lines: 40 }),
    `🏭 **Auto-merge**\n\n${URL} was handed to auto-merge: simple · review clean · 40 lines changed · not a draft. GitHub merges it once it can; revert it if you do not like it.`);
  assert.equal(autoMerged(URL, { reviewed: 'clean after fix', lines: 1 }),
    `🏭 **Auto-merge**\n\n${URL} was handed to auto-merge: simple · review clean after fix · 1 line changed · not a draft. GitHub merges it once it can; revert it if you do not like it.`);
  assert.equal(autoMergeFailed(URL, 'gh pr merge failed: not allowed'),
    `🏭 **Auto-merge did not start**\n\nGitHub refused auto-merge for ${URL}:\n\n\`\`\`\ngh pr merge failed: not allowed\n\`\`\`\n\nMerge it by hand.`);
});

test('the pull request comment says it merges by itself and names each reason, with the line count and the limit', () => {
  assert.equal(autoMergedOnPull({ reviewed: 'clean', lines: 48 }),
    '🏭 **Auto-merge**\n\nThis pull request merges by itself once GitHub allows it. It qualified because the issue was rated simple, the review found nothing, the held-out checks passed, 48 lines changed (under 100) and no new or changed test passes without the change. Revert it if you do not like it.');
  assert.match(autoMergedOnPull({ reviewed: 'clean', lines: 1 }), /, 1 line changed \(under 100\) /);
});

test('the pull request comment says when the review was clean only after the fix', () => {
  assert.match(autoMergedOnPull({ reviewed: 'clean after fix', lines: 48 }), /the review found nothing after the fix, the held-out checks passed/);
  assert.ok(isFactory(autoMergedOnPull({ reviewed: 'clean', lines: 3 })));
  assert.equal(autoMergedPull(autoMergedOnPull({ reviewed: 'clean', lines: 3 })), null);
});

test('the auto-merge comments are recognised as the factory\'s own', () => {
  for (const body of [autoMerged(URL, { reviewed: 'clean', lines: 3 }), autoMergeFailed(URL, 'x')]) assert.ok(isFactory(body), body);
});

test('notClear lists the claims the code does not support after the contradictions', () => {
  const body = reasons.notClear(95, 70, '- Which?', '- A says x, B says y', '', null, false, '- a.mjs drops lines: a.mjs:3 keeps them');
  assert.match(body, /\n\nContradictions:\n\n- A says x, B says y\n\nClaims the code does not support:\n\n- a\.mjs drops lines: a\.mjs:3 keeps them\n\nQuestions:\n\n- Which\?/);
  assert.doesNotMatch(reasons.notClear(95, 70, '- Which?'), /Claims the code/);
});

test('notClear shows the three scores in its first line when the gate gave them', () => {
  const first = (body) => body.split('\n')[0];
  assert.equal(first(reasons.notClear(55, 70, '- Which?', '', '', { clarity: 2, size: 3, checkable: 1 })),
    'This issue is not clear enough to build without guessing (confidence 55 of 100, needs 70; clarity 2 · size 3 · checkable 1).');
  assert.equal(first(reasons.notClear(55, 70, '- Which?')),
    'This issue is not clear enough to build without guessing (confidence 55 of 100, needs 70).');
});

const BLANK = { question: 'Should the limit count blank lines?', options: ['No, only code lines', 'Yes, every line'], recommended: 0 };
const NAME = { question: 'What is the flag called?', options: ['--max', '--limit', '--cap'], recommended: null };

test('gateQuestions numbers the questions, letters the options and marks the recommended one', () => {
  assert.deepEqual(gateQuestions([BLANK, NAME]), {
    coded: true,
    text: [
      '1. Should the limit count blank lines?', '   a. No, only code lines (recommended)', '   b. Yes, every line',
      '2. What is the flag called?', '   a. --max', '   b. --limit', '   c. --cap',
    ].join('\n'),
  });
});

test('gateQuestions lists an older gate\'s plain questions as before, and none as (none given)', () => {
  assert.deepEqual(gateQuestions(['Which?', 'Where?']), { coded: false, text: '- Which?\n- Where?' });
  assert.deepEqual(gateQuestions([]), { coded: false, text: '- (none given)' });
  assert.deepEqual(gateQuestions(undefined), { coded: false, text: '- (none given)' });
});

test('gateQuestions makes agent text safe and keeps each question and option on one line', () => {
  const { text } = gateQuestions([{ question: 'Ask @someone?\nReally', options: ['Fixes #9', 'b'], recommended: 5 }]);
  assert.doesNotMatch(text, /(?<![\w.@])@someone/);
  assert.doesNotMatch(text, /Fixes #9/);
  assert.match(text, /^1\. Ask .*someone\? Really$/m);
  assert.doesNotMatch(text, /recommended/);
});

test('notClear with coded questions asks for an answer like 1a', () => {
  const body = reasons.notClear(40, 70, gateQuestions([BLANK]).text, '', '', null, true);
  assert.equal(body, [
    'This issue is not clear enough to build without guessing (confidence 40 of 100, needs 70).',
    'Questions:\n\n1. Should the limit count blank lines?\n   a. No, only code lines (recommended)\n   b. Yes, every line',
    'Answer in a comment, for example `1a`, then remove the label.',
  ].join('\n\n'));
  assert.match(reasons.notClear(40, 70, '- Which?'), /\n\nAnswer in a comment, then remove the label\.$/);
});

describe('expandAnswers', () => {
  const stop = stopped('implement', reasons.notClear(40, 70, gateQuestions([BLANK, NAME]).text, '', '', null, true), LABEL);

  test('replaces each code with the question and the chosen option', () => {
    assert.equal(expandAnswers('1a', stop), 'Should the limit count blank lines? No, only code lines');
    assert.equal(expandAnswers('1b, 2c', stop), 'Should the limit count blank lines? Yes, every line, What is the flag called? --cap');
  });

  test('keeps the text around the codes', () => {
    assert.equal(expandAnswers('I pick 2a because it is short.', stop), 'I pick What is the flag called? --max because it is short.');
  });

  test('leaves a code with no matching question or option as written', () => {
    assert.equal(expandAnswers('1c and 3a and 2b', stop), '1c and 3a and What is the flag called? --limit');
  });

  test('leaves the reply alone when there is no stop with questions', () => {
    assert.equal(expandAnswers('1a', ''), '1a');
    assert.equal(expandAnswers('1a', stopped('implement', reasons.notClear(40, 70, '- Which?'), LABEL)), '1a');
  });

  test('reads a stop comment with CRLF line endings', () => {
    assert.equal(expandAnswers('1a', stop.replace(/\n/g, '\r\n')), 'Should the limit count blank lines? No, only code lines');
  });

  test('does not read codes inside words or numbers', () => {
    assert.equal(expandAnswers('x1a 11a 1ab', stop), 'x1a 11a 1ab');
  });
});

test('the reason texts stay as the owner knows them', () => {
  assert.equal(reasons.uncommitted(), 'The agent left uncommitted changes in the worktree.');
  assert.equal(reasons.notOnBranch('factory/issue-1', null), 'The worktree is not on its branch `factory/issue-1` (HEAD is detached), so the factory did not push.');
  assert.equal(reasons.notOnBranch('factory/issue-1', 'main'), 'The worktree is not on its branch `factory/issue-1` (HEAD is on `main`), so the factory did not push.');
  assert.equal(reasons.readOnlyChanged('gate'), 'The gate step is read-only but changed files in the worktree.');
  assert.equal(reasons.mergeUnresolved('Gave up.'), 'The merge is still unresolved. The worktree is left mid-merge.\n\nGave up.');
  assert.equal(reasons.stepFailed('gate', 'timed out after 45 min'), 'The gate step failed: timed out after 45 min');
});

test('a failed setup through the proxy names the hosts it refused, before the output', () => {
  const one = reasons.setupFailed('npm ci', '<details>out</details>', { refused: [{ host: 'x.com', why: 'unlisted' }], requests: 2 });
  assert.equal(one, '`npm ci` failed in the worktree (setup):\n\nsetup tried to reach `x.com`, which is not in `setupHosts`.\n\n<details>out</details>');
  const two = reasons.setupFailed('npm ci', 'out', { refused: [{ host: 'x.com', why: 'unlisted' }, { host: 'y.org', why: 'unlisted' }], requests: 2 });
  assert.match(two, /setup tried to reach `x.com` and `y.org`, which are not in `setupHosts`\./);
  assert.equal(stopLabel(stopped('implement', two, 'agent:needs-human')), 'setup failed');
});
test('a failed setup names hosts in setupHosts refused for another reason with that reason, not as unlisted', () => {
  const r = reasons.setupFailed('npm ci', 'out', { requests: 4, refused: [{ host: 'x.com', why: 'unlisted' }, { host: 'a.test', why: 'private' },
    { host: 'registry.npmjs.org:22', why: 'port' }, { host: 'registry.npmjs.org', why: 'plain' }] });
  assert.equal(r, '`npm ci` failed in the worktree (setup):\n\n'
    + 'setup tried to reach `x.com`, which is not in `setupHosts`.\n\n'
    + 'setup tried to reach `a.test`, which resolves to an address on this machine or the local network: the proxy refuses those, even for hosts in `setupHosts`.\n\n'
    + 'setup tried to reach `registry.npmjs.org:22`: the proxy allows only port 443.\n\n'
    + 'setup sent plain HTTP to `registry.npmjs.org`: the proxy allows only HTTPS (`CONNECT` to port 443). Use an `https://` URL.\n\n'
    + 'out');
});
test('a failed setup with more refusals than the proxy recorded says how many more', () => {
  const refused = Array.from({ length: 10 }, (_, i) => ({ host: `h${i}.test`, why: 'unlisted' }));
  const r = reasons.setupFailed('npm ci', 'out', { refused, moreRefused: 2990, requests: 3000 });
  assert.match(r, /setup tried to reach `h0.test`, .* and `h9.test`, which are not in `setupHosts`\.\n\nThe proxy refused 2990 more requests to other hosts\.\n\nout$/);
  assert.ok(r.length < 2000, String(r.length));
  // Even a list longer than the proxy records prints only the first 10.
  const long = reasons.setupFailed('npm ci', 'out', { refused: Array.from({ length: 3000 }, (_, i) => ({ host: `h${i}.test`, why: 'unlisted' })), requests: 3000 });
  assert.match(long, /`h9.test`, which are not in `setupHosts`\.\n\nThe proxy refused 2990 more requests to other hosts\.\n\nout$/);
  assert.ok(!long.includes('h10.test'));
});
test('a failed setup after ten refused 8,000-character hosts gives a comment well under GitHub\'s limit', async () => {
  const proxy = proxyServer({ hosts: [] });
  await new Promise((r) => proxy.server.listen(0, '127.0.0.1', () => r(undefined)));
  const port = /** @type {import('node:net').AddressInfo} */ (proxy.server.address()).port;
  try {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve, reject) => {
        const s = connect(port, '127.0.0.1', () => s.write(`CONNECT ${String(i).repeat(8000)}.test:443 HTTP/1.1\r\n\r\n`));
        s.once('data', () => { s.destroy(); resolve(undefined); });
        s.once('error', reject);
      });
    }
    assert.equal(proxy.refused().length, 10);
    const r = reasons.setupFailed('npm ci', 'out', { refused: proxy.refused(), moreRefused: proxy.moreRefused(), requests: proxy.requests() });
    assert.ok(r.length < 5000, String(r.length));
    assert.ok(stopped('implement', r, LABEL).length < 65_536);
  } finally { await proxy.close(); }
});
test('a failed setup the proxy saw no request from says the tool may ignore HTTPS_PROXY', () => {
  const r = reasons.setupFailed('npm ci', 'out', { refused: [], requests: 0 });
  assert.match(r, /The proxy saw no requests at all: the tool may ignore `HTTPS_PROXY`\./);
});
test('a failed setup with requests and nothing refused, or with full network, adds nothing', () => {
  assert.equal(reasons.setupFailed('npm ci', 'out', { refused: [], requests: 3 }), '`npm ci` failed in the worktree (setup):\n\nout');
  assert.equal(reasons.setupFailed('npm ci', 'out', {}), '`npm ci` failed in the worktree (setup):\n\nout');
});

test('agent text in a comment cannot notify, close or fetch', () => {
  const bad = 'Fixes #3 @someone ![](https://e.example/x)';
  const r = reasons;
  for (const body of [explore(bad, true, true), rework(bad), r.stepFailed('implement', bad), r.couldNotFinish(bad),
    r.couldNotFix(bad), r.couldNotRework(bad), r.mergeUnresolved(bad)]) {
    assert.doesNotMatch(body, /Fixes #3|@someone|!\[\]/, body);
  }
});

test('ciFailed says CI failed, that auto-merge is off, links the failed run and says what to do', () => {
  const body = ciFailed('https://github.com/o/r/pull/50', 'https://github.com/o/r/actions/runs/7', 'agent:needs-human', 'agent:review');
  assert.equal(body, '🏭 **Factory stopped (CI).**\n\n'
    + 'CI failed on https://github.com/o/r/pull/50, so the factory turned auto-merge off. Failed run: https://github.com/o/r/actions/runs/7\n\n'
    + 'Read the failure. Fix it by hand, or comment on this pull request, add `agent:review` and remove `agent:needs-human`. Merge it yourself when it is green.');
  assert.ok(isStop(body), 'a stop, so it never marks a push');
  assert.equal(stopLabel(body), 'CI failed');
});
test('ciFailed without a failed run links the checks of the pull request', () =>
  assert.match(ciFailed('https://github.com/o/r/pull/50', null, 'agent:needs-human', 'agent:review'), /Failed run: https:\/\/github\.com\/o\/r\/pull\/50\/checks\n/));

describe('the merged comment on an auto-merged pull request', () => {
  const at = new Date(2026, 10, 30, 22, 24).toISOString(); // local time, as the comment shows it

  test('names the short merge commit and the local time', () => {
    assert.equal(mergedByAutoMerge('abc1234def5678', at), '🏭 **Merged by auto-merge**\n\nMerged as abc1234 at 2026-11-30 22:24.');
    assert.ok(isFactory(mergedByAutoMerge('abc1234', at)));
  });
});
