import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { config as defaults } from './fixtures/config.mjs';
import { readiness, sortReady, BACKLOG } from '../lib/ready.mjs';

const cfg = { ...defaults, repo: 'example/web-app', baseBranch: 'master' };
const issue = (o = {}) => ({ number: 5, title: 'Fix undo', url: 'u', body: 'Do it.', labels: [], blockedBy: [],
  subIssues: { total: 0, completed: 0 }, pullRequests: [], ...o });

test('ready when nothing holds it back', () =>
  assert.equal(readiness(issue(), cfg, [5]), null));

test('an issue with a trigger or state label is not ready', () => {
  assert.equal(readiness(issue({ labels: ['bug', 'agent:implement'] }), cfg, [5]), 'has agent:implement');
  assert.equal(readiness(issue({ labels: ['agent:done'] }), cfg, [5]), 'has agent:done');
});

test('an issue that waits for another is not ready', () => {
  assert.equal(readiness(issue({ body: '## Depends on\n- #3\n' }), cfg, [3, 5]), 'waits for #3');
  assert.equal(readiness(issue({ blockedBy: [{ number: 4, repo: 'o/other', open: true }] }), cfg, [5]), 'waits for o/other#4');
});

test('an issue with open sub-issues is not ready', () =>
  assert.equal(readiness(issue({ subIssues: { total: 13, completed: 10 } }), cfg, [5]), 'has 3 open sub-issues'));

test('ready when every sub-issue is closed', () =>
  assert.equal(readiness(issue({ subIssues: { total: 13, completed: 13 } }), cfg, [5]), null));

test('an issue with an open pull request is not ready', () =>
  assert.equal(readiness(issue({ pullRequests: [{ number: 6, open: false }, { number: 7, open: true }] }), cfg, [5]),
    'has an open pull request: #7'));

test('an issue with the backlog label is in the backlog', () => {
  assert.equal(BACKLOG, 'backlog');
  assert.equal(readiness(issue({ labels: ['bug', 'backlog'] }), cfg, [5]), 'in the backlog');
});

test('ready when its pull request is closed', () =>
  assert.equal(readiness(issue({ pullRequests: [{ number: 6, open: false }] }), cfg, [5]), null));

describe('sortReady', () => {
  const at = (number, priority = null, effort = null) => ({ number, priority, effort });
  const order = (list) => sortReady(list).map((i) => i.number);

  test('Urgent, High, Medium, Low, then no priority', () =>
    assert.deepEqual(order([at(1), at(2, 'Low'), at(3, 'Urgent'), at(4, 'Medium'), at(5, 'High')]), [3, 5, 4, 2, 1]));

  test('within one priority, Effort Low, Medium, High, then no effort', () =>
    assert.deepEqual(order([at(1, 'High'), at(2, 'High', 'High'), at(3, 'High', 'Low'), at(4, 'High', 'Medium')]), [3, 4, 2, 1]));

  test('the lower number first when priority and effort match', () =>
    assert.deepEqual(order([at(9, 'Low', 'Low'), at(2, 'Low', 'Low'), at(7), at(4)]), [2, 9, 4, 7]));

  test('an unknown option name sorts as no value', () =>
    assert.deepEqual(order([at(1, 'Someday'), at(2, 'Low')]), [2, 1]));

  test('leaves the given list as it is', () => {
    const list = [at(2), at(1, 'High')];
    sortReady(list);
    assert.deepEqual(list.map((i) => i.number), [2, 1]);
  });
});
