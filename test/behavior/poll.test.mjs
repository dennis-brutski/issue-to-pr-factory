import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './world.mjs';
import { gate, ok, AT_ONCE } from './steps.mjs';



describe('polls', { concurrency: AT_ONCE }, () => {
  // A poll that starts nothing new while a run goes on still says so.
  test('a poll during a run logs how many are running', async () => {
    const w = await world();
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [gate(90), { session: 'implement', hang: true, output: ok('x') }]);
      const f = w.start();
      await w.until(() => /\b1 running\b/.test(f.output()), 20000, 'a "1 running" line');
      assert.doesNotMatch(f.output().split('1 running')[0], /0 eligible/); // the run started on the first poll
      f.signal('SIGINT');
      await w.until(() => f.output().includes('Ctrl-C again'), 5000, 'the first Ctrl-C');
      f.signal('SIGINT');
      await f.exited;
    } finally { w.close(); }
  });

  // A poll that starts runs also says how many are running, so the next check shows right away.
  test('the poll that starts a run logs how many are running', async () => {
    const w = await world({ settings: { pollSec: 600 } }); // only the first poll happens during the test
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [gate(90), { session: 'implement', hang: true, output: ok('x') }]);
      const f = w.start();
      await w.until(() => /\b1 running\b/.test(f.output()), 10000, 'a "1 running" line after the first poll');
      assert.ok(f.output().indexOf('implement started') < f.output().indexOf('1 running'));
      f.signal('SIGINT');
      await w.until(() => f.output().includes('Ctrl-C again'), 5000, 'the first Ctrl-C');
      f.signal('SIGINT');
      await f.exited;
    } finally { w.close(); }
  });

  // The poll's one read of GitHub (gh.readRepo): one GraphQL call, which lists the open issue numbers as openIssues.
  const isRead = (call) => call[0] === 'api' && call[1] === 'graphql' && call.some((a) => a.startsWith('query=') && a.includes('openIssues: issues('));

  // After the first poll, which also looks for merged pull requests and closed stops, a poll where nothing changed asks GitHub one thing.
  test('an idle poll asks GitHub one thing: the read of the repo', async () => {
    const w = await world();
    try {
      const f = w.start();
      await w.until(() => (f.output().match(/0 eligible/g) ?? []).length >= 4, 20000, 'four polls');
      f.signal('SIGINT');
      await f.exited;
      const { calls } = w.state();
      const reads = calls.flatMap((c, i) => (isRead(c) ? [i] : []));
      assert.ok(reads.length >= 4, `${reads.length} reads`);
      assert.deepEqual(calls.slice(reads[1]).filter((c) => !isRead(c)), []);
    } finally { w.close(); }
  });

  // GitHub answers 503 to every call: one line per try, the tries further apart each time, and the poll goes on once it answers.
  test('a GitHub outage shows one line per try, not one per call, and the factory goes on once GitHub answers', async () => {
    const w = await world();
    try {
      const n = w.issue({ labels: ['agent:needs-human'] }); // something for each step of a poll to ask about
      const f = w.start();
      await w.until(() => /0 eligible/.test(f.output()), 20000, 'the first poll');
      const from = f.output().length;
      w.change((s) => { s.outage = 'gh: Service Unavailable (HTTP 503)'; });
      await w.until(() => (f.output().slice(from).match(/GitHub is unavailable/g) ?? []).length >= 3, 30000, 'three tries');
      w.change((s) => { delete s.outage; });
      await w.until(() => f.output().slice(from).includes('GitHub answers again'), 30000, 'GitHub back');
      const during = f.output().slice(from).split('GitHub answers again')[0];
      assert.match(during, /warning: GitHub is unavailable; next try in 1s: .*HTTP 503/);
      assert.match(during, /next try in 2s/);
      assert.match(during, /next try in 4s/);
      assert.doesNotMatch(during, /could not/);
      assert.deepEqual(w.item(n).labels, ['agent:needs-human']);
      f.signal('SIGINT');
      await f.exited;
    } finally { w.close(); }
  });
});
