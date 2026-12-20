import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { config } from './fixtures/config.mjs';
import scorePad from './fixtures/web-app-target.mjs';
import { itemLabels } from '../lib/labels.mjs';

const cfg = { ...config, ...scorePad };

// A gh that records each call in order, and fails the calls named in `fails` (method name, or method:label).
/** @param {string[]} [fails] */
function recording(fails = []) {
  const calls = [], logs = [];
  const call = (name, ...args) => {
    calls.push([name, ...args].join(' '));
    if (fails.includes(name) || fails.includes(`${name}:${args[1]}`)) throw new Error('GitHub is down');
  };
  const gh = {
    addLabel: async (c, n, l) => call('addLabel', n, l),
    removeLabel: async (c, n, l) => call('removeLabel', n, l),
    comment: async (c, n, b) => call('comment', n, b),
    disableAutoMerge: async (c, n) => call('disableAutoMerge', n),
  };
  return { calls, logs, labels: itemLabels({ cfg, gh, log: (m) => logs.push(m) }) };
}

const pr = { kind: 'pr', number: 10, headRef: 'factory/issue-3' };
const issue = { kind: 'issue', number: 7, headRef: null };

describe('start', () => {
  test('adds in-progress', async () => {
    const r = recording();
    await r.labels.start(7);
    assert.deepEqual(r.calls, ['addLabel 7 agent:in-progress']);
  });
  test('throws when the label fails, so nothing runs', async () => {
    const r = recording(['addLabel']);
    await assert.rejects(r.labels.start(7), /GitHub is down/);
  });
});

describe('park', () => {
  test('adds needs-human, then comments with it, and in-progress may go', async () => {
    const r = recording();
    const keep = await r.labels.park(3, 10, async (label) => `stopped, remove ${label}`);
    assert.equal(keep, false);
    assert.deepEqual(r.calls, ['addLabel 10 agent:needs-human', 'comment 10 stopped, remove agent:needs-human']);
  });
  test('a failed label keeps in-progress and the comment names it', async () => {
    const r = recording(['addLabel']);
    const keep = await r.labels.park(3, 10, async (label) => `stopped, remove ${label}`);
    assert.equal(keep, true);
    assert.deepEqual(r.calls.slice(1), ['comment 10 stopped, remove agent:in-progress']);
    assert.deepEqual(r.logs, ['#3 could not record the park on GitHub: GitHub is down']);
  });
  test('a failed comment is logged, never thrown', async () => {
    const r = recording(['comment']);
    assert.equal(await r.labels.park(3, 10, async () => 'x'), false);
    assert.deepEqual(r.logs, ['#3 could not record the park on GitHub: GitHub is down']);
  });
});

describe('parkPoll', () => {
  test('adds needs-human, then comments, and says it worked', async () => {
    const r = recording();
    assert.equal(await r.labels.parkPoll(issue, 'did not start'), true);
    assert.deepEqual(r.calls, ['addLabel 7 agent:needs-human', 'comment 7 did not start']);
  });
  test('a failed label posts no comment, so the next poll does not repeat it', async () => {
    const r = recording(['addLabel']);
    assert.equal(await r.labels.parkPoll(pr, 'did not start'), false);
    assert.deepEqual(r.calls, ['addLabel 10 agent:needs-human']);
    assert.deepEqual(r.logs, ['#3 could not be parked: GitHub is down']);
  });
  test('a failed comment after the label is logged, and the item is parked', async () => {
    const r = recording(['comment']);
    assert.equal(await r.labels.parkPoll(pr, 'did not start'), true);
    assert.deepEqual(r.logs, ['#3 could not be parked: GitHub is down']);
  });
});

describe('parkCiFailed', () => {
  test('adds needs-human, turns auto-merge off, then comments', async () => {
    const r = recording();
    assert.equal(await r.labels.parkCiFailed(pr, 'CI failed'), true);
    assert.deepEqual(r.calls, ['addLabel 10 agent:needs-human', 'disableAutoMerge 10', 'comment 10 CI failed']);
  });
  test('a failed label leaves auto-merge on and posts nothing, so the next poll tries again', async () => {
    const r = recording(['addLabel']);
    assert.equal(await r.labels.parkCiFailed(pr, 'CI failed'), false);
    assert.deepEqual(r.calls, ['addLabel 10 agent:needs-human']);
    assert.deepEqual(r.logs, ['#3 could not be parked: GitHub is down']);
  });
  test('a failed auto-merge off posts nothing', async () => {
    const r = recording(['disableAutoMerge']);
    assert.equal(await r.labels.parkCiFailed(pr, 'CI failed'), false);
    assert.deepEqual(r.calls, ['addLabel 10 agent:needs-human', 'disableAutoMerge 10']);
    assert.deepEqual(r.logs, ['#3 could not turn auto-merge off: GitHub is down']);
  });
  test('a failed comment is logged and not counted as parked', async () => {
    const r = recording(['comment']);
    assert.equal(await r.labels.parkCiFailed(pr, 'CI failed'), false);
    assert.deepEqual(r.logs, ['#3 could not be parked: GitHub is down']);
  });
});

describe('release', () => {
  test('removes in-progress', async () => {
    const r = recording();
    await r.labels.release(3, 10);
    assert.deepEqual(r.calls, ['removeLabel 10 agent:in-progress']);
  });
  test('a failure is only logged', async () => {
    const r = recording(['removeLabel']);
    await r.labels.release(3, 10);
    assert.deepEqual(r.logs, ['#3 could not remove in-progress: GitHub is down']);
  });
});

describe('dropTrigger', () => {
  test('removes the trigger', async () => {
    const r = recording();
    await r.labels.dropTrigger(10, 'agent:implement');
    assert.deepEqual(r.calls, ['removeLabel 10 agent:implement']);
  });
  test('a failure is only logged', async () => {
    const r = recording(['removeLabel']);
    await r.labels.dropTrigger(10, 'agent:implement');
    assert.deepEqual(r.logs, ['#10 could not remove agent:implement: GitHub is down']);
  });
});

describe('requeue', () => {
  test('removes in-progress from each item, with a line each under its issue', async () => {
    const r = recording();
    await r.labels.requeue([issue, pr]);
    assert.deepEqual(r.calls, ['removeLabel 7 agent:in-progress', 'removeLabel 10 agent:in-progress']);
    assert.deepEqual(r.logs, ['#7 re-queued after an interrupted run', '#3 re-queued after an interrupted run']);
  });
  test('throws on a failure, so startup fails loudly', async () => {
    const r = recording(['removeLabel']);
    await assert.rejects(r.labels.requeue([issue]), /GitHub is down/);
  });
});

describe('clearStop', () => {
  test('removes needs-human from a closed item and says so', async () => {
    const r = recording();
    assert.equal(await r.labels.clearStop(7), true);
    assert.deepEqual(r.calls, ['removeLabel 7 agent:needs-human']);
    assert.deepEqual(r.logs, ['#7 closed; agent:needs-human removed']);
  });
  test('a failure is logged, never thrown', async () => {
    const r = recording(['removeLabel']);
    assert.equal(await r.labels.clearStop(7), false);
    assert.deepEqual(r.logs, ['#7 could not remove agent:needs-human: GitHub is down']);
  });
  test('throws without a line of its own when GitHub is unavailable', async () => {
    const logs = [];
    const gh = { removeLabel: async () => { throw new Error('gh: Service Unavailable (HTTP 503)'); } };
    await assert.rejects(itemLabels({ cfg: config, gh, log: (m) => logs.push(m) }).clearStop(7), /HTTP 503/);
    assert.deepEqual(logs, []);
  });
});
