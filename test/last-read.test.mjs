import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { config } from './fixtures/config.mjs';
import { lastReads } from '../lib/last-read.mjs';

const down = () => new Error('gh api graphql failed: gh: Service Unavailable (HTTP 503)');
const a = { ...config, target: 'a', pollSec: 300 }, b = { ...config, target: 'b', pollSec: 300 };

/** The module with a clock the test moves, and two targets, a and b, whose read answers `answers[target]` or throws it when it is an error. */
function setup() {
  const clock = { now: 1000 }, lines = [], logs = [];
  /** @type {Record<string, any>} */
  const answers = { a: { items: [], pulls: [], openIssues: [1] }, b: { items: [], pulls: [], openIssues: [2] } };
  const asked = [];
  /** @type {any} */
  const gh = {
    readRepo: async (c) => { asked.push(c.target); const r = answers[c.target]; if (r instanceof Error) throw r; return r; },
    addLabel: async () => 'added', comment: async () => { throw new Error('no such issue'); },
    notFound: () => false, label: () => { throw new Error('bad label'); }, version: 2,
  };
  const reads = lastReads({ now: () => clock.now });
  const noted = reads.noteCalls(gh);
  const bundles = [a, b].map((cfg) => ({ cfg, gh: noted, log: (m) => logs.push(`${cfg.target}: ${m}`) }));
  const factoryLog = (m) => lines.push(m);
  const poll = () => reads.poll(bundles, { factoryLog });
  return { reads, noted, clock, lines, logs, answers, asked, poll, factoryLog };
}

describe('whether a read is fresh', () => {
  test('no read before the first poll; then the poll\'s read, with when it was asked for', async () => {
    const { reads, clock, answers, poll } = setup();
    assert.equal(reads.fresh('a'), null);
    assert.equal(reads.last('a'), null);
    assert.deepEqual((await poll())?.map((r) => [r.b.cfg.target, r.snapshot]), [['a', answers.a], ['b', answers.b]]);
    clock.now = 2000;
    assert.deepEqual(reads.fresh('a'), { at: 1000, snapshot: answers.a });
    assert.deepEqual(reads.last('a'), { at: 1000, snapshot: answers.a });
  });

  test('a target\'s read stays fresh until another gh call for that target ends after it was asked for', async () => {
    const { reads, noted, clock, poll } = setup();
    await noted.addLabel(a, 1, 'x');
    clock.now = 2000;
    await poll();
    assert.equal(reads.fresh('a')?.at, 2000);
    clock.now = 3000;
    assert.equal(await noted.addLabel(a, 1, 'x'), 'added');
    assert.equal(reads.fresh('a'), null);
    assert.equal(reads.last('a')?.at, 2000, 'housekeeping still gets it');
    assert.equal(reads.fresh('b')?.at, 2000);
    await assert.rejects(noted.comment(b, 1, 'hi'), /no such issue/);
    assert.equal(reads.fresh('b'), null, 'a failed call may have changed something too');
    clock.now = 4000;
    await poll();
    assert.equal(reads.fresh('a')?.at, 4000);
  });

  test('a call that throws at once counts too; one without a target does not, and what is no function stays as it is', async () => {
    const { reads, noted, clock, poll } = setup();
    await poll();
    clock.now = 2000;
    assert.equal(noted.notFound(new Error('x')), false);
    assert.equal(noted.version, 2);
    assert.equal(reads.fresh('a')?.at, 1000);
    assert.throws(() => noted.label(a), /bad label/);
    assert.equal(reads.fresh('a'), null);
  });

  test('a cockpit write makes that target\'s read stale until a poll asks again; another target\'s stays fresh', async () => {
    const { reads, clock, poll } = setup();
    await poll();
    clock.now = 2000;
    reads.changed('a');
    assert.equal(reads.fresh('a'), null);
    assert.equal(reads.fresh('b')?.at, 1000);
    clock.now = 3000;
    await poll();
    assert.equal(reads.fresh('a')?.at, 3000, 'asked for while the write runs');
    clock.now = 4000;
    reads.changed('a');
    assert.equal(reads.fresh('a'), null, 'the write ended after the read was asked for');
  });

  test('a halted target and a read older than one and a half polls give none', async () => {
    const { reads, clock, poll } = setup();
    await poll();
    clock.now = 1000 + 450_000;
    assert.equal(reads.fresh('a', { pollSec: 300 })?.at, 1000);
    assert.equal(reads.fresh('a', { pollSec: 300, halted: true }), null);
    clock.now++;
    assert.equal(reads.fresh('a', { pollSec: 300 }), null);
  });
});

describe('an outage', () => {
  test('one unavailable read stops the poll for every target with one factory line, and no read is fresh', async () => {
    const { reads, lines, logs, answers, poll } = setup();
    await poll();
    answers.a = down();
    assert.equal(await poll(), null);
    assert.equal(reads.isDown(), true);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^warning: GitHub is unavailable; next try in 5 min: .*HTTP 503/);
    assert.deepEqual(logs, []);
    assert.deepEqual([reads.fresh('a'), reads.fresh('b')], [null, null]);
  });

  test('the waits grow 1, 2, 4, 8, 16 polls, then no more', async () => {
    const { answers, asked, poll } = setup();
    answers.a = down();
    const tried = [];
    for (let i = 0; i < 48; i++) {
      await poll();
      if (asked.length) tried.push(i);
      asked.length = 0;
    }
    assert.deepEqual(tried, [0, 1, 3, 7, 15, 31, 47]);
  });

  test('it ends only once the read and the rest of the poll worked, with one line; the next one starts at 1 poll again', async () => {
    const { reads, lines, answers, poll, factoryLog } = setup();
    const answer = answers.a;
    answers.a = down();
    await poll();
    reads.pollWorked(factoryLog);
    assert.equal(lines.length, 1, 'the read failed: it goes on');
    answers.a = answer;
    assert.equal((await poll())?.length, 2);
    assert.equal(reads.isDown(), false);
    assert.equal(reads.fresh('a'), null, 'not over yet');
    reads.pollWorked(factoryLog);
    assert.deepEqual(lines.slice(1), ['GitHub answers again']);
    assert.equal(reads.fresh('a')?.at, 1000);
    reads.pollWorked(factoryLog);
    assert.equal(lines.length, 2);
    answers.a = down();
    await poll();
    assert.match(lines[2], /next try in 5 min/);
  });

  test('a later call that finds GitHub unavailable makes the wait longer, once per poll', async () => {
    const { reads, lines, answers, asked, poll, factoryLog } = setup();
    const answer = answers.a, opts = { pollSec: 300, factoryLog };
    answers.a = down();
    await poll();
    answers.a = answer;
    await poll();
    assert.equal(reads.failed(down(), opts), true);
    assert.equal(reads.failed(down(), opts), true);
    assert.equal(reads.isDown(), true);
    assert.equal(lines.length, 2, lines.join('\n'));
    assert.match(lines[1], /next try in 10 min/);
    reads.pollWorked(factoryLog);
    assert.equal(lines.length, 2);
    asked.length = 0;
    assert.equal(await poll(), null);
    assert.deepEqual(asked, []);
  });

  test('another failure is no outage: a read\'s is that target\'s own line, and only it sits the poll out', async () => {
    const { reads, lines, logs, answers, poll, factoryLog } = setup();
    answers.a = new Error('gh: Bad credentials (HTTP 401)');
    assert.deepEqual((await poll())?.map((r) => r.b.cfg.target), ['b']);
    assert.deepEqual(logs, ['a: could not list issues: gh: Bad credentials (HTTP 401)']);
    assert.equal(reads.failed(new Error('no network'), { pollSec: 300, factoryLog }), false);
    assert.equal(reads.isDown(), false);
    assert.deepEqual(lines, []);
  });
});
