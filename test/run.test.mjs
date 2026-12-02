import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './fixtures/config.mjs';
import scorePad from './fixtures/web-app-target.mjs';
import { openRun, Park, UsageLimit } from '../lib/run.mjs';
import { schemas } from '../lib/prompts.mjs';
import { stopped, reasons, gateQuestions } from '../lib/comments.mjs';
import { fakeWorkspace } from './fakes/workspace.mjs';
import { tempDir } from './fakes/tmp.mjs';

const T = '2026-11-01T10:00:00Z', T2 = '2026-11-01T11:00:00Z';
const issue = {
  number: 1, kind: 'issue', title: 'Fix undo', body: 'Undo fails on an empty ledger', author: 'dennis-brutski', bodyEditedAt: null,
  labels: ['agent:implement'], labelEvents: [{ label: 'agent:implement', actor: 'dennis-brutski', at: T }],
  comments: [], headRef: null, headRepo: null,
};

// A run on a temp folder whose sessions write claude's stream to their log file, as runAgent does.
function opened(item, sessions, ws = {}) {
  const root = tempDir('run-'), calls = [], logs = [];
  const deps = {
    cfg: { ...config, ...scorePad }, log: (m) => logs.push(m),
    gh: {}, runSetup: async () => ({ ok: true }), runChecks: async () => ({ ok: true }),
    ws: fakeWorkspace(ws, root),
    runAgent: async (a) => {
      calls.push(a);
      const s = sessions.shift();
      if (!s) throw new Error('unexpected agent call');
      mkdirSync(join(a.logFile, '..'), { recursive: true });
      writeFileSync(a.logFile, `${(s.stream ?? []).join('\n')}\n--- stderr ---\n\n`);
      return s.r;
    },
  };
  const run = openRun(item, 'implement', deps, 4201);
  run.dir = join(root, 'worktree');
  return { run, calls, logs };
}

test('a read-only session that changes the tree parks', async () => {
  const { run } = opened(issue, [{ r: { ok: true, output: { verdict: 'clean', findings: [] }, reason: '' } }], { isClean: async () => false });
  await assert.rejects(run.session('review', { baseSha: 'b' }, schemas.review, { readOnly: true }),
    (e) => e instanceof Park && e.message === reasons.readOnlyChanged('review'));
});

test('a session that hit the usage limit throws UsageLimit', async () => {
  const RESET = 1796223600;
  const stream = [
    JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: RESET, rateLimitType: 'five_hour' } }),
    JSON.stringify({ type: 'result', is_error: true, result: "You've hit your limit" }),
  ];
  const { run, logs } = opened(issue, [{ stream, r: { ok: false, output: null, reason: "You've hit your limit" } }]);
  await assert.rejects(run.session('implement', {}, schemas.work), (e) => e instanceof UsageLimit && e.limit.type === 'five_hour');
  assert.equal(logs[0], '#1 implement session started');
});

test('the prompt gets the expanded 1a answer', async () => {
  const q = gateQuestions([{ question: 'Should the limit count blank lines?', options: ['No, only code lines', 'Yes, every line'], recommended: 0 }]);
  const stop = stopped('implement', reasons.notClear(20, 70, q.text, '', '', undefined, q.coded, ''), 'agent:needs-human');
  const item = { ...issue, comments: [{ author: 'dennis-brutski', body: stop, at: T }, { author: 'dennis-brutski', body: '1a, please', at: T2 }] };
  const { run, calls } = opened(item, [{ r: { ok: true, output: { confidence: 90 }, reason: '' } }]);
  assert.deepEqual(await run.session('gate', {}, schemas.gate, { readOnly: true }), { confidence: 90 });
  assert.match(calls[0].prompt, /^- Should the limit count blank lines\? No, only code lines, please$/m);
});
