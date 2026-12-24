import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { factorySteps, STEPS } from '../lib/steps.mjs';
import { slots } from '../lib/slots.mjs';
import { readStep, readStepDetail } from '../lib/log-lines.mjs';
import { tempDir } from './fakes/tmp.mjs';

// The steps of issue #1 on a temp log folder: what they log, and what they write to steps.jsonl.
function opened() {
  const root = tempDir('steps-'), logs = join(root, 'issue-1'), lines = [];
  const records = () => {
    try { return readFileSync(join(logs, 'steps.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; }
  };
  // Each line as its step's text, or as its detail's event.
  const told = () => lines.map((l) => readStep(l)?.text ?? readStepDetail(l)?.event ?? l);
  // The usual time its plan tells.
  const usual = (l) => { const d = readStepDetail(l); return d?.event === 'plan' ? d.usualMs : undefined; };
  return { usual, root, logs, lines, records, told, ...factorySteps({ log: (m) => lines.push(m), issueNumber: 1, logs }) };
}
// An earlier run of a step on another issue of the target.
function past(root, record) {
  mkdirSync(join(root, 'issue-77'), { recursive: true });
  writeFileSync(join(root, 'issue-77', 'steps.jsonl'), `${JSON.stringify({ start: '2026-11-01T10:00:00Z', ok: true, ...record })}\n`);
}

test('each step keeps the texts and the steps.jsonl name that older logs have', () => {
  assert.deepEqual(STEPS, {
    setup: { record: 'setup' },
    'waiting for a check slot': { record: 'check slot' },
    brakes: {},
    checks: { record: 'checks', withHeldOut: 'checks and held-out checks' },
    'tests on the base': { record: 'testFiles' },
    push: {},
    'pull request': {},
    'auto-merge': { record: 'auto-merge' },
  });
});

describe('a timed step', () => {
  test('writes its line, the plan with the usual time, then the items, and a record with its fields', async () => {
    const o = opened();
    past(o.root, { step: 'setup', ms: 9000 });
    const r = await o.timedStep('setup', { runs: { kind: 'setup', items: ['npm ci'] }, usual: true, fields: { stage: 'review' } }, async (report) => {
      report.started(0);
      report.line('added 3 packages');
      report.ended(0, true);
      return { ok: true, n: 7 };
    });
    assert.equal(r.n, 7);
    assert.deepEqual(o.lines, [
      '#1 factory step: setup',
      '#1 factory detail: {"event":"plan","kind":"setup","items":["npm ci"],"heldOut":0,"usualMs":9000}',
      '#1 factory detail: {"event":"started","item":0}',
      '#1 factory detail: {"event":"output","text":"added 3 packages"}',
      '#1 factory detail: {"event":"ended","item":0,"ok":true}',
    ]);
    const [record] = o.records();
    assert.deepEqual(Object.keys(record), ['step', 'start', 'ms', 'ok', 'stage']);
    assert.deepEqual([record.step, record.ok, record.stage], ['setup', true, 'review']);
    assert.equal(typeof record.ms, 'number');
    assert.ok(!Number.isNaN(Date.parse(record.start)));
  });

  test('checks with held-out ones have a text of their own, the same record name, and the usual time of the same checks', async () => {
    const o = opened();
    const ran = { commands: ['npm test'], heldOut: 2 };
    past(o.root, { step: 'checks', ms: 5000, ...ran });
    const checks = (runs, same) => o.timedStep('checks', { runs: { kind: 'checks', ...runs }, usual: same, fields: (r) => ({ ...same, failed: r.failed }) },
      async () => ({ ok: false, failed: 'npm test' }));
    await checks({ items: ran.commands, heldOut: 2 }, ran);
    await checks({ items: ran.commands, heldOut: 0 }, { ...ran, heldOut: 0 });
    assert.deepEqual(o.lines.map((l) => readStep(l)?.text ?? o.usual(l)), ['checks and held-out checks', 5000, 'checks', null]);
    assert.deepEqual(o.records().map(({ start, ms, ...r }) => r), [
      { step: 'checks', ok: false, commands: ['npm test'], heldOut: 2, failed: 'npm test' },
      { step: 'checks', ok: false, commands: ['npm test'], heldOut: 0, failed: 'npm test' },
    ]);
  });

  test('without a usual time asked for, the plan has none', async () => {
    const o = opened();
    past(o.root, { step: 'testFiles', ms: 5000 });
    await o.timedStep('tests on the base', { runs: { kind: 'files', items: ['a.test.js'] } }, async () => ({ ok: true }));
    assert.equal(o.usual(o.lines[1]), null);
    assert.equal(o.records()[0].step, 'testFiles');
  });

  test('with nothing to run it has no plan line', async () => {
    const o = opened();
    await o.timedStep('setup', { runs: { kind: 'setup', items: [] }, usual: true }, async () => ({ ok: true }));
    assert.deepEqual(o.told(), ['setup']);
  });

  test('ok decides from the result whether it passed', async () => {
    const o = opened();
    await o.timedStep('auto-merge', { ok: (m) => m !== 'no', fields: (m) => ({ result: m }) }, async () => 'no');
    assert.deepEqual([o.records()[0].ok, o.records()[0].result], [false, 'no']);
  });

  test('that throws is recorded as not ok, and the error goes on', async () => {
    const o = opened();
    const fields = () => assert.fail('there is no result to make fields from');
    await assert.rejects(o.timedStep('checks', { fields }, async () => { throw new Error('boom'); }), /boom/);
    await assert.rejects(o.timedStep('setup', { fields: { stage: 'merge' } }, async () => { throw new Error('boom'); }), /boom/);
    assert.deepEqual(o.records().map((r) => [r.step, r.ok, r.stage]), [['checks', false, undefined], ['setup', false, 'merge']]);
  });

  test('goes on when its record cannot be written', async () => {
    const o = opened();
    writeFileSync(o.logs, 'a file where the folder should be');
    assert.deepEqual(await o.timedStep('setup', {}, async () => ({ ok: true })), { ok: true });
  });
});

test('timed writes the stage it is given on its step in steps.jsonl, and none when not given', async () => {
  const o = opened();
  await o.timedStep('setup', { fields: { stage: 'review' } }, async () => ({ ok: true }));
  await o.timedStep('checks', {}, async () => ({ ok: false }));
  const [setup, checks] = o.records();
  assert.deepEqual([setup.step, setup.ok, setup.stage], ['setup', true, 'review']);
  assert.equal(typeof setup.ms, 'number');
  assert.ok(!Number.isNaN(Date.parse(setup.start)));
  assert.deepEqual([checks.step, checks.ok, 'stage' in checks], ['checks', false, false]);
});

test('a step that is only a line writes its line and no record', () => {
  const o = opened();
  o.step('push');
  assert.deepEqual(o.lines, ['#1 factory step: push']);
  assert.deepEqual(o.records(), []);
});

test('a step that is only a record writes no line', () => {
  const o = opened();
  o.recordStep('auto-merge', { result: 'off' });
  assert.deepEqual(o.lines, []);
  const [{ start, ms, ...record }] = o.records();
  assert.deepEqual(record, { step: 'auto-merge', ok: true, result: 'off' });
});

describe('a step in a check slot', () => {
  // The slot of one step, over the given gate; the wait and the halt say what they do.
  const slotOf = (o, take, goOn = () => {}) => ({ take, waits: () => o.lines.push('waits'), goOn });

  test('that is free has no line and no record of a wait', async () => {
    const o = opened();
    await o.timedStep('checks', { slot: slotOf(o, slots(1)) }, async () => ({ ok: true }));
    assert.deepEqual(o.told(), ['checks']);
    assert.deepEqual(o.records().map((r) => r.step), ['checks']);
  });

  test('that is taken tells the wait and times it, before the step', async () => {
    const o = opened(), take = slots(1);
    let free;
    const other = take(() => new Promise((resolve) => { free = resolve; }));
    const mine = o.timedStep('checks', { slot: slotOf(o, take), runs: { kind: 'checks', items: ['npm test'] } }, async () => ({ ok: true }));
    assert.deepEqual(o.told(), ['waits', 'waiting for a check slot']);
    assert.deepEqual(o.records(), []);
    free();
    await Promise.all([other, mine]);
    assert.deepEqual(o.told(), ['waits', 'waiting for a check slot', 'checks', 'plan']);
    assert.deepEqual(o.records().map((r) => [r.step, r.ok]), [['check slot', true], ['checks', true]]);
  });

  test('is given up before the step starts when the target halted', async () => {
    const o = opened(), take = slots(1);
    const halted = () => { throw new Error('halted'); };
    await assert.rejects(o.timedStep('checks', { slot: slotOf(o, take, halted) }, async () => assert.fail('it ran')), /halted/);
    assert.deepEqual([o.lines, o.records()], [[], []]);
    assert.equal(await take(async () => 'free'), 'free');
  });
});
