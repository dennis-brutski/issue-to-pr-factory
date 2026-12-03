import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './world.mjs';

// A stop puts agent:needs-human on an item; once the owner closes it, the next poll takes the label off.
test('a closed issue with agent:needs-human loses the label after one poll; an open one keeps it', async () => {
  const w = await world({ settings: { pollSec: 600 } }); // only the first poll happens during the test
  try {
    const closed = w.issue({ labels: ['agent:needs-human'] });
    const open = w.issue({ labels: ['agent:needs-human'] });
    w.closeIssue(closed);
    const f = w.start();
    await w.until(() => new RegExp(`#${closed}\\b.*closed; agent:needs-human removed`).test(f.output()), 20000, 'the label removed from the closed issue');
    assert.deepEqual(w.item(closed).labels, []);
    assert.deepEqual(w.item(open).labels, ['agent:needs-human']);
    assert.doesNotMatch(f.output(), new RegExp(`#${open}\\b.*closed;`));
    f.signal('SIGINT');
    await f.exited;
  } finally { w.close(); }
});
