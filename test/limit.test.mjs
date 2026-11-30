import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usageLimitOf, resetTime, waitLine, NO_RESET_WAIT_MS } from '../lib/limit.mjs';

// One line of claude's stream, as the session log has it.
const line = (e) => JSON.stringify({ session_id: 's', ...e });
const event = (status, rateLimitType, resetsAt) => line({ type: 'rate_limit_event', rate_limit_info: { status, rateLimitType, resetsAt } });
const result = (text) => line({ type: 'result', is_error: true, result: text });
const log = (...lines) => `${lines.join('\n')}\n--- stderr ---\n\n`;

test('a rejected rate limit event is a hit limit, with its type and reset time in ms', () => {
  assert.deepEqual(usageLimitOf(log(line({ type: 'system', subtype: 'init' }), event('rejected', 'five_hour', 1796223600), result('limit'))),
    { type: 'five_hour', resetsAt: 1796223600_000 });
});

test('allowed and allowed_warning are not a hit limit', () => {
  assert.equal(usageLimitOf(log(event('allowed', 'five_hour', 1796223600), result('x'))), null);
  assert.equal(usageLimitOf(log(event('allowed_warning', 'seven_day', 1796223600), result('x'))), null);
});

test('any other status counts as hit', () => {
  assert.deepEqual(usageLimitOf(log(event('blocked', 'seven_day', 1796223600))), { type: 'seven_day', resetsAt: 1796223600_000 });
});

test('the last rate limit event counts', () => {
  assert.equal(usageLimitOf(log(event('rejected', 'five_hour', 1), event('allowed', 'five_hour', 2))), null);
  assert.deepEqual(usageLimitOf(log(event('allowed_warning', 'five_hour', 1), event('rejected', 'seven_day', 2))), { type: 'seven_day', resetsAt: 2000 });
});

test('a hit limit without a type or reset time gives nulls for them', () => {
  assert.deepEqual(usageLimitOf(log(line({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } }))), { type: null, resetsAt: null });
  assert.deepEqual(usageLimitOf(log(event('rejected', 'five_hour', 'soon'))), { type: 'five_hour', resetsAt: null });
});

test('text that only mentions a usage limit is not one: the result, a tool result, stderr', () => {
  assert.equal(usageLimitOf(log(result("You've hit your usage limit · resets 5pm"))), null);
  const quoted = line({ type: 'user', message: { content: [{ type: 'tool_result', content: event('rejected', 'five_hour', 1796223600) }] } });
  assert.equal(usageLimitOf(log(quoted, result('x'))), null);
  assert.equal(usageLimitOf(`${result('x')}\n--- stderr ---\n${event('rejected', 'five_hour', 1796223600)}\n`), null);
  assert.equal(usageLimitOf(''), null);
  assert.equal(usageLimitOf(null), null);
});

const NOW = Date.parse('2026-11-30T12:00:00Z');
const plan = { fiveHour: 100, fiveHourResetsAt: Date.parse('2026-11-30T14:00:00Z'), week: 100, weekResetsAt: Date.parse('2026-12-03T09:00:00Z') };

test('the reset time comes from the session first', () => {
  assert.equal(resetTime({ type: 'five_hour', resetsAt: NOW + 5000 }, plan, NOW), NOW + 5000);
});

test('without one, the five-hour limit waits for the plan lookup\'s five-hour reset', () => {
  assert.equal(resetTime({ type: 'five_hour', resetsAt: null }, plan, NOW), plan.fiveHourResetsAt);
});

test('without one, the weekly limit waits for the plan lookup\'s weekly reset', () => {
  assert.equal(resetTime({ type: 'seven_day', resetsAt: null }, plan, NOW), plan.weekResetsAt);
  assert.equal(resetTime({ type: 'seven_day_opus', resetsAt: null }, plan, NOW), plan.weekResetsAt);
});

test('a limit of no known type waits for the sooner reset of the two', () => {
  assert.equal(resetTime({ type: null, resetsAt: null }, plan, NOW), plan.fiveHourResetsAt);
});

test('without any reset time, or with one already past, it waits 60 minutes', () => {
  assert.equal(NO_RESET_WAIT_MS, 60 * 60_000);
  assert.equal(resetTime({ type: 'five_hour', resetsAt: null }, null, NOW), NOW + NO_RESET_WAIT_MS);
  assert.equal(resetTime({ type: 'seven_day', resetsAt: NOW - 1 }, { weekResetsAt: NOW - 1 }, NOW), NOW + NO_RESET_WAIT_MS);
});

test('the wait line names the date and time in local time', () => {
  const at = new Date(2026, 11, 3, 9, 5).getTime();
  assert.equal(waitLine(at), 'usage limit reached; waiting until 2026-12-03 09:05');
});
