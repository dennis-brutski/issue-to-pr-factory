import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { renderPrompt, schemas } from '../lib/prompts.mjs';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// The prompts name whoever runs the factory, from cfg.ownerName, not a fixed person.
const vars = { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', findings: 'F', baseSha: 'b'.repeat(40) };

test('every prompt uses the configured owner name and no other', () => {
  for (const name of ['gate', 'implement', 'review', 'fix', 'rework', 'merge', 'explore']) {
    assert.doesNotMatch(renderPrompt(name, vars, { ownerName: 'Alex' }), /Dennis/, name);
  }
  const implement = renderPrompt('implement', vars, { ownerName: 'Alex' });
  assert.match(implement, /### Comments from Alex\n/);
  assert.match(implement, /Alex has authorised commits/);
  assert.match(renderPrompt('rework', vars, { ownerName: 'Alex' }), /^Alex reviewed this branch/m);
});
test('without an owner name the prompts say "the owner"', () =>
  assert.match(renderPrompt('implement', vars), /### Comments from the owner/));

// The review session also checks changes to existing tests, and reports what it finds as test concerns.
describe('review of test changes', () => {
  const vars = { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', baseSha: 'b'.repeat(40) };
  const p = renderPrompt('review', vars, { testDirs: ['test/'] });

  test('the review prompt asks whether added lines form new tests', () => {
    assert.match(p, /added lines form new tests, not lines inside an existing one/);
  });
  test('the review prompt asks whether test changes match the Tests that change section', () => {
    assert.match(p, /`## Tests that change`/);
  });
  test('the review prompt asks whether an existing test is weakened', () => {
    assert.match(p, /weakened/);
    assert.match(p, /removed assertions/);
    assert.match(p, /early `return`/);
  });
  test('the review prompt asks for test_concerns', () => {
    assert.match(p, /`test_concerns`/);
  });
  test('the review schema requires test_concerns, a list of strings', () => {
    assert.deepEqual(schemas.review.properties.test_concerns, { type: 'array', items: { type: 'string' } });
    assert.ok(schemas.review.required.includes('test_concerns'));
  });
});

// A target's AGENTS.md may name a look check: screenshots the review compares (#432).
test('the review prompt runs the look check AGENTS.md names, and reports what differs as findings', () => {
  const p = renderPrompt('review', { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', baseSha: 'b'.repeat(40) });
  assert.match(p, /`AGENTS\.md` has a look check for files this diff changes, run it/);
  assert.match(p, /report each difference it asks about as a finding/);
});
test('the look check is its own part before the report, and the rule against running things does not cover it', () => {
  const p = renderPrompt('review', { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', baseSha: 'b'.repeat(40) });
  assert.ok(p.indexOf('## Look check') > p.indexOf('## Try to break it'));
  assert.ok(p.indexOf('## Look check') < p.indexOf('## What to report'));
  assert.match(p, /not done until you have run it/);
  assert.match(p, /even when the diff alone already shows the problem/);
});

// After the general checks, the review tries to break the change.
describe('review: try to break it', () => {
  const p = renderPrompt('review', { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', baseSha: 'b'.repeat(40) });

  test('the review prompt has a try-to-break-it part after the existing checks', () => {
    assert.match(p, /## Try to break it/);
    assert.ok(p.indexOf('## Try to break it') > p.indexOf('Check, in this order'));
    assert.ok(p.indexOf('## Try to break it') < p.indexOf('## What to report'));
  });
  test('it asks for concrete inputs or states that go wrong', () => assert.match(p, /concrete inputs or states/));
  test('it asks for changes the issue did not ask for', () => assert.match(p, /the issue did not ask for/));
  test('it asks whether each new test would fail without the change', () => assert.match(p, /would fail without the change/));
  test('it asks for new code that repeats existing logic', () => {
    const section = p.slice(p.indexOf('## Try to break it'), p.indexOf('## What to report'));
    assert.match(section, /repeats logic already in the repo/);
  });
});

const root = join(import.meta.dirname, '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('explore and fix name the skills that fit them', () => {
  const want = {
    explore: ['systematic-debugging'],
    fix: ['receiving-code-review'],
  };
  for (const [p, names] of Object.entries(want))
    for (const n of names) assert.match(read(`prompts/${p}.md`), new RegExp(`factory:${n}\\b`), `${p}.md names ${n}`);
});

test('explore and merge say what to do when a skill says to ask', () => {
  for (const p of ['explore', 'merge']) assert.match(read(`prompts/${p}.md`), /cannot ask/, `${p}.md`);
});

test('explore answers skill questions and permissions in writeup', () => {
  const t = read('prompts/explore.md');
  assert.match(t, /cannot ask.*`writeup`/);
  assert.match(t, /permission.*use your judgement.*`writeup`/s);
  assert.match(t, /write a test or change code, describe it in `writeup` instead/);
});

test('merge lets the agent decide where a skill asks for permission', () => {
  assert.match(read('prompts/merge.md'), /permission.*use your judgement.*`summary`/s);
});

test('explore and merge keep their session marker as the first line', () => {
  for (const p of ['explore', 'merge'])
    assert.equal(read(`prompts/${p}.md`).split('\n')[0], `<!-- session: ${p} -->`);
});

test('each code prompt names its skills', () => {
  const want = {
    implement: ['test-driven-development'],
    fix: ['systematic-debugging'],
    rework: ['receiving-code-review', 'systematic-debugging'],
  };
  for (const [p, names] of Object.entries(want))
    for (const n of names) assert.match(read(`prompts/${p}.md`), new RegExp(`factory:${n}\\b`), `${p}.md names ${n}`);
});

// verification-before-completion asks for the full test command, which the factory runs itself.
test('no code prompt names verification-before-completion', () => {
  for (const p of ['implement', 'fix', 'rework', 'merge'])
    assert.doesNotMatch(read(`prompts/${p}.md`), /verification-before-completion/, `${p}.md`);
});

test('every skill a prompt names is vendored', () => {
  for (const f of readdirSync(join(root, 'prompts')).filter((f) => f.endsWith('.md'))) // a sandbox may leave folders here
    for (const [, name] of read(`prompts/${f}`).matchAll(/factory:([a-z-]+)/g))
      assert.ok(existsSync(join(root, 'skills', 'skills', name, 'SKILL.md')), `${f} names factory:${name}, which is not in skills/`);
});

test('code prompts say what to do when a skill says to ask', () => {
  for (const p of ['implement', 'fix', 'rework']) assert.match(read(`prompts/${p}.md`), /cannot ask/);
});

test('review prompt stays without skills', () => assert.ok(!read('prompts/review.md').includes('factory:')));

test('code prompts let the agent decide where a skill asks for permission', () => {
  for (const p of ['implement', 'fix', 'rework'])
    assert.match(read(`prompts/${p}.md`), /permission.*use your judgement.*`summary`/s, `${p}.md`);
});

// The rules tell agents when an existing test may change: when the task says so, and lines added to test support.
describe('test change rules', () => {
  const vars = { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', findings: 'F' };

  test('the rules allow the test change the task asks for, as a draft', () => {
    const p = renderPrompt('implement', vars, { testDirs: ['test/'] });
    assert.match(p, /you may change or delete an existing test when the task's change needs it \(a new signature, message or behaviour the task changes, logic the task removes\); change only what that needs; never weaken a test to make it pass \(no removed assertions, looser expected values, `try`\/`catch` around a failure, early `return`\); add new test cases to the test file they belong in\. The pull request is a draft unless the task lists the test file under `## Tests that change`/);
  });
  test('the rules allow adding lines to test support files', () => {
    const p = renderPrompt('implement', vars, { testDirs: ['test/'], testSupport: ['test/fakes/', 'test/x.test.mjs'] });
    assert.match(p, /You may add lines to `test\/fakes\/`, `test\/x\.test\.mjs` \(fakes and contract tests\); do not change or remove their existing lines\./);
  });
  test('without test support files the rules do not mention them', () => {
    assert.doesNotMatch(renderPrompt('implement', vars, { testDirs: ['test/'] }), /fakes and contract tests/);
  });
});

// Read is refused outside the worktree, so agents must not save images in the temp folder (#692).
test('the rules say where to save an image to look at', () => {
  for (const name of ['gate', 'implement', 'review', 'fix', 'rework', 'merge', 'explore'])
    assert.ok(renderPrompt(name, vars).includes('\n- Read cannot open files in `$TMPDIR` or `/tmp`. Save an image you want to look at in a git-ignored folder of the worktree.\n'), name);
});

// The owner can let a run change protected files by listing them in the issue. The pull request stays a draft.
describe('protected files the task lists', () => {
  const vars = { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', findings: 'F', baseSha: 'b'.repeat(40) };

  test('the rules allow the listed protected files, as a draft', () => {
    for (const name of ['gate', 'implement', 'review', 'fix']) {
      const p = renderPrompt(name, { ...vars, protectedThatChange: ['config.mjs', 'lib/agent.mjs'] }, { protectedFiles: ['config.mjs', 'lib/agent.mjs'] });
      assert.match(p, /Do not touch .*`config\.mjs`.*\. You may change `config\.mjs`, `lib\/agent\.mjs` because the task lists them under `## Protected files that change`; the pull request is then a draft\. Add new test cases/, name);
    }
  });
  test('the rules name the built-in protected paths, as the brakes do', () => {
    assert.match(renderPrompt('implement', vars, {}), /`AGENTS\.md`, `CLAUDE\.md`, `\.github\/`, `\.claude\/`/);
  });
  test('without a list the rules allow no protected file', () => {
    assert.doesNotMatch(renderPrompt('implement', vars, { protectedFiles: ['config.mjs'] }), /Protected files that change/);
    assert.doesNotMatch(renderPrompt('implement', { ...vars, protectedThatChange: [] }, {}), /Protected files that change/);
  });
});

// The review diffs against the base commit the factory pinned, not the clone's origin ref, which a session can move.
describe('the base the sessions compare against', () => {
  const vars = { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', findings: 'F', baseSha: 'c0ffee'.padEnd(40, '0') };

  test('the review prompt diffs against the pinned sha and not origin/', () => {
    const p = renderPrompt('review', vars);
    assert.ok(p.includes(`git diff ${vars.baseSha}...HEAD`));
    assert.doesNotMatch(p, /origin\//);
  });
  test('the merge prompt names MERGE_HEAD and not origin/', () => {
    const p = renderPrompt('merge', vars);
    assert.match(p, /`MERGE_HEAD`/);
    assert.match(p, /`git rev-parse MERGE_HEAD`/);
    assert.doesNotMatch(p, /origin\//);
  });
  test('no prompt tells a session to use origin/', () => {
    for (const name of ['gate', 'implement', 'review', 'fix', 'rework', 'merge', 'explore'])
      assert.doesNotMatch(renderPrompt(name, vars), /origin\//, name);
  });
});

// The gate reports contradictions and missing files; its prompt explains both.
test('the gate prompt explains contradictions and missing', () => {
  const p = renderPrompt('gate', vars);
  assert.match(p, /- `contradictions`: statements in the issue that cannot all hold\. One line each, naming both parts/);
  assert.match(p, /Any contradiction stops the run, whatever the confidence/);
  assert.match(p, /- `missing`: files, functions or tests the issue names that do not exist in the repo and that the issue does not ask to create/);
});

// The gate checks each claim the issue makes about today's code; a wrong one stops the run.
test('the gate prompt explains claims', () => {
  const p = renderPrompt('gate', vars);
  assert.match(p, /- `claims`: each statement the issue makes about how the code behaves today/);
  assert.match(p, /`\{ claim, verdict, evidence \}`/);
  assert.match(p, /`verdict` is `holds`, `wrong` or `unclear`/);
  assert.match(p, /Any `wrong` claim stops the run, whatever the confidence/);
  assert.match(p, /Only claims about the current code, not about what to build/);
});

// On a retry the branch may hold earlier work; the gate judges claims against the base commit, not the worktree.
test('the gate prompt judges claims against baseSha', () => {
  const p = renderPrompt('gate', vars);
  assert.ok(p.includes(`git log ${vars.baseSha}..HEAD`));
  assert.ok(p.includes(`git show ${vars.baseSha}:<path>`));
  assert.ok(p.includes(`git grep <text> ${vars.baseSha}`));
  assert.match(p, /judge each one against the base commit/);
  assert.match(p, /Earlier work on the branch is not a reason to say the issue is done/);
});

// The gate scores three parts of the issue; its prompt explains each and that a 1 stops the run.
test('the gate prompt explains the three scores', () => {
  const p = renderPrompt('gate', vars);
  assert.match(p, /- `scores`: `\{ clarity, size, checkable \}`, each 1–3 \(3 good, 2 partial, 1 bad\)/);
  assert.match(p, /`clarity`: the outcome, the scope and what done means are decided/);
  assert.match(p, /`size`: one agent session can build it without someone steering/);
  assert.match(p, /`checkable`: a test or a check can show it works/);
  assert.match(p, /A score of 1 stops the run, whatever the confidence/);
});

// The explore write-up goes to gate and implement, so the owner's comments can refer to it.
describe('explore write-up section', () => {
  const HEADING = '### The factory\'s explore write-up';
  for (const name of ['gate', 'implement']) {
    test(`${name} holds the write-up section and its text when given one`, () => {
      const p = renderPrompt(name, { ...vars, writeup: 'Step 1: fix the guard.' });
      assert.ok(p.includes(`${HEADING}\n\nStep 1: fix the guard.\n\n`), name);
      assert.ok(p.indexOf(HEADING) > p.indexOf('### Comments from'), name);
      assert.match(p, /the write-up alone is not a request/);
    });
    test(`${name} holds neither the heading nor the variable without a write-up`, () => {
      for (const p of [renderPrompt(name, vars), renderPrompt(name, { ...vars, writeup: '' })]) {
        assert.ok(!p.includes(HEADING), name);
        assert.ok(!p.includes('{{writeup}}'), name);
      }
    });
  }
  test('the gate and implement prompts keep their session marker as the first line', () => {
    assert.equal(read('prompts/gate.md').split('\n')[0], '<!-- session: gate -->');
    assert.equal(read('prompts/implement.md').split('\n')[0], '<!-- session: implement -->');
  });
});

// Full test runs are slow: the review and the code sessions leave them to the factory.
describe('when sessions run the tests', () => {
  const vars = { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', findings: 'F', baseSha: 'b'.repeat(40) };
  const cfg = { checks: [['npm', ['test']]] };

  test('the review prompt says not to run the full suite or the checks', () => {
    const p = renderPrompt('review', vars, cfg);
    assert.match(p, /Do not run the full test suite or the checks; the factory runs them after the review/);
  });
  test('the review judges whether a test would fail without the change by reading it', () => {
    assert.match(renderPrompt('review', vars, cfg), /by reading the test and the diff/);
  });
  test('the review runs at most the test files the branch adds or changes, one at a time', () => {
    assert.match(renderPrompt('review', vars, cfg), /only the test files the branch adds or changes, one at a time/);
  });
  for (const name of ['implement', 'fix', 'rework', 'merge']) {
    test(`${name} runs only the test files concerned and leaves the full suite to the factory`, () => {
      const p = renderPrompt(name, vars, cfg);
      assert.match(p, /Do not run the full test suite or the end-to-end tests\. The factory runs every check after you and sends failures back to you:\n- `npm test`\n/, name);
      assert.match(p, /Run the test files you added or changed, and those your change affects\./, name);
      assert.match(p, /This overrides any skill that asks you to run the whole suite\./, name);
      assert.match(p, /Quick checks of the whole project that take seconds, such as a linter or a type check, are fine\./, name);
      assert.doesNotMatch(p, /Run these checks once|both test commands pass/, name);
    });
    test(`${name} reports complete only when the work is committed and the test files concerned pass`, () => {
      assert.match(renderPrompt(name, vars, cfg), /`status`: `complete` only if .*committed, and the test files concerned pass\./, name);
    });
  }
});

// The fix session gets review findings or a failed factory check; its prompt covers both.
test('the fix prompt says a finding may be a failed check, and what to do then', () => {
  const p = renderPrompt('fix', vars);
  assert.match(p, /^# Fix the findings for issue #7$/m);
  assert.match(p, /A reviewer, or the factory's own check run, found the problems below/);
  assert.match(p, /When a finding is a failed check, find its cause in the output, fix it, and run that test file again\./);
  assert.equal(read('prompts/fix.md').split('\n')[0], '<!-- session: fix -->');
});

// Each gate question comes with a few options, so the owner can answer `1a`.
test('the gate schema asks for each question with options and a recommended index', () => {
  assert.deepEqual(schemas.gate.properties.questions, {
    type: 'array',
    items: {
      type: 'object', additionalProperties: false, required: ['question', 'options', 'recommended'],
      properties: {
        question: { type: 'string' }, options: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4 },
        recommended: { type: ['integer', 'null'], minimum: 0 },
      },
    },
  });
});

test('the gate prompt asks for options and a recommended one, and only questions that change what gets built', () => {
  const p = renderPrompt('gate', vars);
  assert.match(p, /- `questions`: .*Each is `\{ question, options, recommended \}`/);
  assert.match(p, /`options`: 2–4 answers of a few words each/);
  assert.match(p, /`recommended`: the index of the option the code or the issue points to, listed first; `null` when none does/);
  assert.match(p, /Ask only what changes what gets built; decide small things yourself/);
});
