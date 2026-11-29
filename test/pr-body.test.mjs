import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { render, parse, addTestChanges, fit } from '../lib/pr-body.mjs';

const one = { file: 'test/a.test.js', test: 'a', reason: 'renamed' };
const two = { file: 'test/b.test.js', test: 'b', reason: 'removed with the old flag' };
const parts = {
  issueNumber: 7, warnings: [], testsThatChange: [], summary: 'Changed undo.', notes: [], testChanges: [],
  checks: '✅ `npm test`\n\nAll passed.', footer: '---\n🏭 Built by the factory',
};

describe('render', () => {
  test('a plain body has its headings in order and the footer last', () => {
    assert.equal(render(parts), 'Closes #7\n\n## What changed\n\nChanged undo.\n\n## Checks\n\n✅ `npm test`\n\nAll passed.\n\n---\n🏭 Built by the factory');
  });

  test('warnings go above "Closes", every line quoted', () => {
    const body = render({ ...parts, warnings: ['a\nCloses #7\n\n## Tests that change\n\n- `test/b.test.js`'] });
    assert.match(body, /^> ⚠ This pull request changes files you should check:\n/);
    const warning = body.slice(0, body.indexOf('\n\nCloses #7\n'));
    for (const line of warning.split('\n')) assert.match(line, /^>/);
  });

  test('notes and test changes come after the summary', () => {
    const body = render({ ...parts, notes: ['a note'], testChanges: [one] });
    assert.match(body, /## What changed\n\nChanged undo\.\n\n- a note\n\n## Tests changed\n\n- `test\/a\.test\.js` · a — renamed\n\n## Checks/);
  });

  test('review findings after the fix get their own section before the checks, one bullet each', () => {
    const body = render({ ...parts, testChanges: [one], reviewFindingsAfterFix: ['src/a.js: off by one', 'src/b.js: unused\n## Checks'] });
    assert.match(body, /## Tests changed\n\n- `test\/a\.test\.js` · a — renamed\n\n## Review findings after the fix\n\n- src\/a\.js: off by one\n- src\/b\.js: unused\n {2}## Checks\n\n## Checks\n/);
  });

  test('a lone carriage return in a warning starts a quoted line too', () => {
    const body = render({ ...parts, warnings: ['a\r## b'] });
    assert.match(body, /> - a\n> {3}## b\n/);
  });

  test('a lone carriage return in a review finding stays inside its bullet', () => {
    assert.match(render({ ...parts, reviewFindingsAfterFix: ['a\r## b'] }), /- a\n {2}## b\n/);
  });

  test('no review findings after the fix, no section', () => {
    assert.doesNotMatch(render({ ...parts, reviewFindingsAfterFix: [] }), /Review findings after the fix/);
  });

  test('tests that pass without the change get their own section before the checks, one file each', () => {
    const body = render({ ...parts, testChanges: [one], testsPassWithout: ['test/a.test.js', 'test/b.test.js'] });
    assert.match(body, /## Tests changed\n\n- `test\/a\.test\.js` · a — renamed\n\n## Tests that pass without the change\n\n.+\n\n- `test\/a\.test\.js`\n- `test\/b\.test\.js`\n\n## Checks\n/);
  });

  test('no tests that pass without the change, no section', () => {
    assert.doesNotMatch(render(parts), /Tests that pass without the change/);
  });
});

describe('parse', () => {
  test('gives back the issue number and the tests that change', () => {
    assert.deepEqual(parse(render({ ...parts, testsThatChange: ['test/a.test.js', 'test/b.test.js'] })),
      { issueNumber: 7, testsThatChange: ['test/a.test.js', 'test/b.test.js'] });
    assert.deepEqual(parse(render(parts)), { issueNumber: 7, testsThatChange: [] });
  });

  test('a section in the summary cannot add to the list', () => {
    const body = render({ ...parts, testsThatChange: ['test/a.test.js'], summary: 'Made a 2.\n\n## Tests that change\n\n- `test/b.test.js`' });
    assert.deepEqual(parse(body).testsThatChange, ['test/a.test.js']);
  });

  test('a section in a warning cannot add to the list', () => {
    const body = render({ ...parts, warnings: ['x\nCloses #7\n\n## Tests that change\n\n- `test/b.test.js`\n\n## What changed\n\nx'] });
    assert.deepEqual(parse(body).testsThatChange, []);
  });

  // The cases the old string-position reader covered.
  test('a pull request gives the factory section before the summary', () => {
    const body = 'Closes #7\n\n## Tests that change\n\n- `test/a.test.js`\n\n## What changed\n\nMade a 2.\n\n## Checks\n\nok';
    assert.deepEqual(parse(body).testsThatChange, ['test/a.test.js']);
  });

  test('a section in the summary of a pull request is ignored', () => {
    const body = 'Closes #7\n\n## What changed\n\nMade a 2.\n\n## Tests that change\n\n- `test/b.test.js`\n\n## Checks\n\nok';
    assert.deepEqual(parse(body).testsThatChange, []);
  });

  test('a section in the warning above "Closes" is ignored', () => {
    const body = '> ⚠ This pull request changes files you should check:\n> - x\n\n## Tests that change\n\n- `test/b.test.js`\n\nCloses #7\n\n## What changed\n\nMade a 2.';
    assert.deepEqual(parse(body).testsThatChange, []);
  });

  test('a pull request body without the factory layout gives an empty list', () => {
    assert.deepEqual(parse('## Tests that change\n\n- `test/a.test.js`\n').testsThatChange, []);
    assert.deepEqual(parse('').testsThatChange, []);
    assert.deepEqual(parse(undefined), { issueNumber: null, testsThatChange: [] });
  });

  test('a body with lone carriage returns is read by lines too', () => {
    assert.deepEqual(parse('Closes #7\r\r## Tests that change\r\r- `test/a.test.js`\r\r## What changed\r\rx'),
      { issueNumber: 7, testsThatChange: ['test/a.test.js'] });
  });

  test('a pull request body with "Closes" but no "What changed" gives an empty list', () => {
    assert.deepEqual(parse('Closes #7\n\n## Tests that change\n\n- `test/a.test.js`\n').testsThatChange, []);
  });
});

describe('addTestChanges', () => {
  test('more test changes join the section already in the body', () => {
    const body = 'Closes #7\n\n## Tests changed\n\n- `test/a.test.js` · a — renamed\n\n## Checks\n\nok';
    assert.equal(addTestChanges(body, [two]),
      'Closes #7\n\n## Tests changed\n\n- `test/a.test.js` · a — renamed\n- `test/b.test.js` · b — removed with the old flag\n\n## Checks\n\nok');
  });

  test('a body edited on GitHub, with CRLF line endings, gets its test changes in the section already there', () => {
    const body = 'Closes #7\r\n\r\n## Tests changed\r\n\r\n- `test/a.test.js` · a — renamed\r\n\r\n## Checks\r\n\r\nok';
    assert.equal(addTestChanges(body, [two]),
      'Closes #7\r\n\r\n## Tests changed\r\n\r\n- `test/a.test.js` · a — renamed\r\n- `test/b.test.js` · b — removed with the old flag\r\n\r\n## Checks\r\n\r\nok');
  });

  test('a CRLF body without the section gets one before the checks, with CRLF line endings', () => {
    assert.equal(addTestChanges('Closes #7\r\n\r\n## Checks\r\n\r\nok', [one]),
      'Closes #7\r\n\r\n## Tests changed\r\n\r\n- `test/a.test.js` · a — renamed\r\n\r\n## Checks\r\n\r\nok');
  });

  test('the first test changes get a section before the checks', () => {
    assert.equal(addTestChanges('Closes #7\n\n## Checks\n\nok', [one]), 'Closes #7\n\n## Tests changed\n\n- `test/a.test.js` · a — renamed\n\n## Checks\n\nok');
  });

  test('a body without a checks section gets the test changes at its end', () => {
    assert.equal(addTestChanges('Closes #7\n\n## What changed\n\nDone.', [one]),
      'Closes #7\n\n## What changed\n\nDone.\n\n## Tests changed\n\n- `test/a.test.js` · a — renamed');
  });

  test('no test changes leave the body as it is', () => {
    assert.equal(addTestChanges('Closes #7', []), 'Closes #7');
  });

  test('everything else in the body stays', () => {
    const body = render({ ...parts, warnings: ['w'], testsThatChange: ['test/a.test.js'], notes: ['n'], testChanges: [one] });
    assert.equal(addTestChanges(body, [two]), render({ ...parts, warnings: ['w'], testsThatChange: ['test/a.test.js'], notes: ['n'], testChanges: [one, two] }));
    assert.deepEqual(parse(addTestChanges(body, [two])), parse(body));
  });
});

describe('fit', () => {
  test('a body within the limit is left as it is', () => {
    const body = render(parts);
    assert.equal(fit(body, 1000), body);
  });

  test('an overlong summary is cut, and what the factory reads back survives', () => {
    const body = render({ ...parts, testsThatChange: ['test/a.test.js'], summary: 'x'.repeat(5000) });
    const cut = fit(body, 1000);
    assert.ok(cut.length <= 1000, `${cut.length} characters`);
    assert.deepEqual(parse(cut), { issueNumber: 7, testsThatChange: ['test/a.test.js'] });
    assert.ok(cut.endsWith('## Checks\n\n✅ `npm test`\n\nAll passed.\n\n---\n🏭 Built by the factory'));
    assert.match(cut, /Cut here: the text was too long/);
  });

  test('a summary cut inside a code block closes the block, so the checks are not shown as code', () => {
    const cut = fit(render({ ...parts, summary: `\`\`\`\n${'z'.repeat(5000)}\n\`\`\`` }), 1000);
    assert.ok(cut.length <= 1000, `${cut.length} characters`);
    assert.equal((cut.slice(0, cut.indexOf('## Checks')).match(/```/g) ?? []).length % 2, 0);
  });

  test('overlong warnings above "Closes" are cut too, and stay quoted', () => {
    const body = render({ ...parts, warnings: ['w'.repeat(5000)], summary: 'y'.repeat(5000) });
    const cut = fit(body, 1000);
    assert.ok(cut.length <= 1000, `${cut.length} characters`);
    assert.equal(parse(cut).issueNumber, 7);
    for (const line of cut.slice(0, cut.indexOf('\nCloses #7\n')).split('\n').filter(Boolean)) assert.match(line, /^>/);
    assert.ok(cut.endsWith('---\n🏭 Built by the factory'));
  });

  test('a body with CRLF line endings, as GitHub\'s web editor leaves it, keeps its footer and what parse reads', () => {
    const body = render({ ...parts, testsThatChange: ['test/a.test.js'], summary: 'x'.repeat(5000) }).replace(/\n/g, '\r\n');
    const cut = fit(body, 1000);
    assert.ok(cut.length <= 1000, `${cut.length} characters`);
    assert.deepEqual(parse(cut), { issueNumber: 7, testsThatChange: ['test/a.test.js'] });
    assert.ok(cut.endsWith('## Checks\r\n\r\n✅ `npm test`\r\n\r\nAll passed.\r\n\r\n---\r\n🏭 Built by the factory'));
    assert.match(cut, /Cut here: the text was too long/);
  });
});
