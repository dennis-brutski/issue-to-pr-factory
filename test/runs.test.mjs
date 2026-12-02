import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from './fixtures/config.mjs';
import scorePad from './fixtures/web-app-target.mjs';
import { runBoard } from '../lib/runs.mjs';
import { stopped, reasons } from '../lib/comments.mjs';

const cfg = { ...config, ...scorePad };
const fatal = "the clone's git config at x was changed: credential.helper";

// A board whose gh calls and stoppers write to one list of events, in order.
/** @param {{ addLabel?: (c: any, n: number, l: string) => Promise<void> }} [o] */
function board({ addLabel = async () => {} } = {}) {
  const events = [], comments = [], logs = [];
  const gh = {
    addLabel: async (c, n, l) => { await addLabel(c, n, l); events.push(`${n}:${l}`); },
    comment: async (c, n, b) => { events.push(`${n}:comment`); comments.push(b); },
  };
  return { events, comments, logs, board: runBoard({ cfg, gh, log: (m) => logs.push(m) }) };
}

test('halt parks every run before it calls any stopper', async () => {
  const b = board();
  const runs = [b.board.start(1, { target: 1, stage: 'implement' }), b.board.start(2, { target: 4, stage: 'rework' })];
  for (const [i, h] of runs.entries()) h.onStop((why) => b.events.push(`stop ${i + 1}: ${why}`));
  assert.equal(b.board.halted(), null);
  await b.board.halt(fatal);
  assert.deepEqual(b.events.slice(-2), [`stop 1: ${fatal}`, `stop 2: ${fatal}`]);
  assert.deepEqual(b.events.slice(0, -2).sort(), ['1:agent:needs-human', '1:comment', '4:agent:needs-human', '4:comment']);
  assert.equal(b.board.halted(), fatal);
});

test('halt parks with the comment for a stop on the factory error, label first', async () => {
  const b = board();
  const h = b.board.start(1, { target: 1, stage: 'implement' });
  assert.equal(h.parked(), false);
  await b.board.halt(fatal);
  assert.equal(h.parked(), true);
  assert.deepEqual(b.events, ['1:agent:needs-human', '1:comment']);
  assert.equal(b.comments[0], stopped('implement', reasons.factoryError(fatal), 'agent:needs-human', null, cfg.triggers.review, cfg.triggers.implement));
});

test('halted() is set while halt parks', async () => {
  const seen = [];
  let b;
  const gh = {
    addLabel: async () => { seen.push(b.halted()); },
    comment: async () => { seen.push(b.halted()); },
  };
  b = runBoard({ cfg, gh });
  b.start(1, { target: 1, stage: 'implement' });
  await b.halt(fatal);
  assert.deepEqual(seen, [fatal, fatal]);
});

test('a second halt posts nothing', async () => {
  const b = board();
  b.board.start(1, { target: 1, stage: 'implement' });
  await b.board.halt(fatal);
  const said = b.events.length;
  await b.board.halt(fatal);
  assert.equal(b.events.length, said);
});

test('park after halt posts nothing and returns the halt\'s answer', async () => {
  const b = board({ addLabel: async (c, n, l) => { if (l === 'agent:needs-human') throw new Error('HTTP 502'); } });
  const h = b.board.start(1, { target: 1, stage: 'implement' });
  await b.board.halt(fatal);
  const said = b.comments.length;
  let asked = false;
  assert.equal(await h.park(async () => { asked = true; return 'mine'; }), true);
  assert.equal(asked, false);
  assert.equal(b.comments.length, said);
});

test('park labels needs-human, then comments body(label), and returns false; a second park posts nothing', async () => {
  const b = board();
  const h = b.board.start(3, { target: 5, stage: 'review' });
  assert.equal(await h.park(async (label) => `parked with ${label}`), false);
  assert.equal(h.parked(), true);
  assert.deepEqual(b.events, ['5:agent:needs-human', '5:comment']);
  assert.deepEqual(b.comments, ['parked with agent:needs-human']);
  await h.park(async () => 'again');
  await b.board.halt(fatal);
  assert.deepEqual(b.comments, ['parked with agent:needs-human'], 'a run that parked itself is not parked again');
});

test('a failed label keeps in-progress on and the comment names in-progress', async () => {
  const b = board({ addLabel: async () => { throw new Error('HTTP 502'); } });
  const h = b.board.start(1, { target: 1, stage: 'implement' });
  assert.equal(await h.park(async (label) => `remove ${label}`), true);
  assert.deepEqual(b.comments, ['remove agent:in-progress']);
  assert.deepEqual(b.logs, ['#1 could not record the park on GitHub: HTTP 502']);
});

test('a failed gh call is logged, the other runs are still parked, and halt never throws', async () => {
  const logs = [], comments = [];
  const gh = {
    addLabel: async (c, n) => { if (n === 1) throw new Error('HTTP 502'); },
    comment: async (c, n, b) => { comments.push(`${n}:${b}`); },
  };
  const b = runBoard({ cfg, gh, log: (m) => logs.push(m) });
  b.start(1, { target: 1, stage: 'implement' });
  const two = b.start(2, { target: 4, stage: 'rework' });
  await b.halt(fatal);
  assert.deepEqual(logs, ['#1 could not record the park on GitHub: HTTP 502']);
  assert.ok(comments.some((c) => c.startsWith('4:') && /The factory hit an error/.test(c)));
  assert.equal(two.parked(), true);
});

test('a run that ended is not parked by halt', async () => {
  const b = board();
  b.board.start(1, { target: 1, stage: 'implement' }).end();
  await b.board.halt(fatal);
  assert.deepEqual(b.events, []);
});

test('stop returns false for a run the board does not have', () => {
  const b = board();
  b.board.start(1, { target: 1, stage: 'implement' }).onStop(() => assert.fail('not this run'));
  assert.equal(b.board.stop(2), false);
});

test('stop returns false once the run\'s session ended', () => {
  const b = board();
  const h = b.board.start(1, { target: 1, stage: 'implement' });
  assert.equal(b.board.stop(1), false, 'no session yet');
  const off = h.onStop(() => assert.fail('the session ended'));
  off();
  assert.equal(b.board.stop(1), false);
});

test('stop calls the stopper of that run only, with no reason, and returns true', () => {
  const b = board();
  const calls = [];
  b.board.start(1, { target: 1, stage: 'implement' }).onStop((why) => calls.push(`1: ${why}`));
  b.board.start(2, { target: 4, stage: 'rework' }).onStop((...a) => calls.push(`2: ${a.length}`));
  assert.equal(b.board.stop(2), true);
  assert.deepEqual(calls, ['2: 0']);
});

test('a stopper removed after a newer one was set leaves the newer one', () => {
  const b = board();
  const h = b.board.start(1, { target: 1, stage: 'implement' });
  const calls = [];
  const off = h.onStop(() => calls.push('old'));
  h.onStop(() => calls.push('new'));
  off();
  assert.equal(b.board.stop(1), true);
  assert.deepEqual(calls, ['new']);
});

test('halt calls the stoppers the board holds, and not those removed or of ended runs', async () => {
  const b = board();
  const calls = [];
  b.board.start(1, { target: 1, stage: 'implement' }).onStop((why) => calls.push(`1: ${why}`));
  b.board.start(2, { target: 4, stage: 'rework' }).onStop(() => calls.push('2'))();
  const three = b.board.start(3, { target: 5, stage: 'review' });
  three.onStop(() => calls.push('3'));
  three.end();
  await b.board.halt(fatal);
  assert.deepEqual(calls, [`1: ${fatal}`]);
});
