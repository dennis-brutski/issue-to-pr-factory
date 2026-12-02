import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { logPath, issueTotals, readSessions, readLog } from '../lib/sessions.mjs';
import { tempDir } from './fakes/tmp.mjs';

const result = (extra = {}) => JSON.stringify({ type: 'result', num_turns: 3, usage: { input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 50 }, total_cost_usd: 0.25, permission_denials: [], terminal_reason: 'completed', ...extra });
const write = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };

test('two sessions written through the module read back as totals and as sessions', () => {
  const logs = join(tempDir('sessions-'), 'logs'), dir = join(logs, 'issue-7');
  const gate = logPath(dir, 1, 'gate', 1000), implement = logPath(dir, 2, 'implement', 2000);
  write(gate, `${result()}\n--- stderr ---\n\n`);
  write(implement, `${result({ num_turns: 10, total_cost_usd: 0.5 })}\n--- stderr ---\n\n`);

  assert.equal(readLog(gate), `${result()}\n--- stderr ---\n\n`);
  const t = issueTotals(dir);
  assert.equal(t.sessions, 2);
  assert.equal(t.usage.turns, 13);
  assert.equal(t.usage.costUsd, 0.75);
  assert.deepEqual(readSessions(logs).map((s) => [s.issue, s.stage, s.at, s.usage.turns]).sort(), [[7, 'gate', 1000, 3], [7, 'implement', 2000, 10]]);
});

test('a log folder as written today still reads', () => {
  const logs = join(tempDir('sessions-old-'), 'logs');
  write(join(logs, 'issue-3', '1795806044592-3-review.json'), result());
  assert.equal(basename(logPath(join(logs, 'issue-3'), 3, 'review', 1795806044592)), '1795806044592-3-review.json');
  assert.equal(issueTotals(join(logs, 'issue-3')).sessions, 1);
  assert.deepEqual(readSessions(logs).map((s) => [s.issue, s.stage, s.at]), [[3, 'review', 1795806044592]]);
});

test('a .json file that is not a session log counts neither in the totals nor in the sessions', () => {
  const logs = join(tempDir('sessions-stray-'), 'logs'), dir = join(logs, 'issue-4');
  write(join(dir, '1000-1-gate.json'), result());
  write(join(dir, 'checks-smoke.json'), result());
  write(join(dir, 'notes.json'), result());
  assert.equal(issueTotals(dir).sessions, 1);
  assert.equal(readSessions(logs).length, 1);
});

test('no folder, or no readable log, has no totals', () => {
  const root = tempDir('sessions-none-');
  assert.equal(issueTotals(join(root, 'missing')), null);
  mkdirSync(join(root, '1-1-gate.json'), { recursive: true }); // named like a log, but a folder
  assert.equal(issueTotals(root), null);
  assert.equal(readLog(join(root, 'missing.json')), null);
});
