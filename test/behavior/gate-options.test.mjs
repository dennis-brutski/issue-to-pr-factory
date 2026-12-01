// A gate stop lists its questions with lettered options; a reply like `1a` reaches the next gate as plain text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './world.mjs';
import { gate, settled } from './steps.mjs';

const BLANK = { question: 'Should the limit count blank lines?', options: ['No, only code lines', 'Yes, every line'], recommended: 0 };
const factoryComments = (w, n) => w.item(n).comments.filter((c) => c.body.includes('Factory stopped'));

test('a gate stop with options numbers the questions, letters the options and marks the recommended one', async () => {
  const w = await world();
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(20, [BLANK])]);
    const f = w.start();
    await w.until(settled(w, n, 'agent:needs-human'), 20000, 'agent:needs-human');
    const park = factoryComments(w, n);
    assert.equal(park.length, 1);
    assert.match(park[0].body, /Questions:\n\n1\. Should the limit count blank lines\?\n {3}a\. No, only code lines \(recommended\)\n {3}b\. Yes, every line\n\nAnswer in a comment, for example `1a`, then remove the label\./);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

test('a reply of 1a reaches the next gate session as the question and the chosen option', async () => {
  const w = await world();
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(20, [BLANK])]);
    const f = w.start();
    await w.until(settled(w, n, 'agent:needs-human'), 20000, 'agent:needs-human');
    w.script(n, [gate(20, [BLANK])]);
    w.comment(n, '1a');
    w.unlabel(n, 'agent:needs-human');
    await w.until(() => w.claudeCalls().filter((c) => c.session === 'gate').length === 2 && settled(w, n, 'agent:needs-human')(), 20000, 'the second gate');
    const second = w.claudeCalls().filter((c) => c.session === 'gate')[1].prompt;
    assert.match(second, /^- Should the limit count blank lines\? No, only code lines$/m);
    assert.doesNotMatch(second, /Factory stopped/);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});
