import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ciBadge, coverageBadge, isCoverageNumber } from '../badge.mjs';

const script = fileURLToPath(new URL('../badge.mjs', import.meta.url));
const width = (svg) => Number(/<svg[^>]* width="([\d.]+)"/.exec(svg)[1]);

test('the badge says branch coverage and the percentage', () => {
  const svg = coverageBadge('98.76');
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(svg, /<title>branch coverage: 98.76%<\/title>/);
  assert.match(svg, />branch coverage</);
  assert.match(svg, />98.76%</);
});

// WCAG 2.1 relative luminance and contrast ratio, see https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('white badge text has at least 4.5:1 contrast on every background colour (WCAG AA, BITV)', () => {
  const svg = coverageBadge('98.76');
  assert.match(svg, /<text x="[\d.]+" y="14" fill="#FFFFFF"/);
  const stops = [...svg.matchAll(/stop-color="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]);
  assert.equal(stops.length, 4);
  for (const colour of stops) assert.ok(contrast(colour, '#FFFFFF') >= 4.5, `${colour}: ${contrast(colour, '#FFFFFF').toFixed(2)}:1`);
});

test('the badge text has one light shadow, like GitHub\'s, and no blurred one', () => {
  const svg = coverageBadge('98.76');
  assert.equal(svg.match(/fill-opacity=".3"/g).length, 2);
  assert.doesNotMatch(svg, /blur|filter/);
});

test('a longer percentage makes a wider badge', () => {
  assert.ok(width(coverageBadge('100')) < width(coverageBadge('98.76')));
  assert.ok(width(coverageBadge('9.5')) < width(coverageBadge('100')));
});

test('anything but a number is refused', () => {
  for (const bad of ['', '98%', 'abc', '1<script>']) assert.throws(() => coverageBadge(bad), /not a number/, bad);
});

test('run as a script, it prints the badge', () => {
  assert.equal(execFileSync(process.execPath, [script, '98.76'], { encoding: 'utf8' }), coverageBadge('98.76'));
});

test('run as a script with a bad number, it fails and says why', () => {
  const r = spawnSync(process.execPath, [script, 'abc'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /badge cannot be made: branch coverage is not a number: 'abc'/);
  assert.equal(r.stdout, '');
});

test('the CI badge says CI and passing or failing', () => {
  for (const state of ['passing', 'failing']) {
    const svg = ciBadge(state);
    assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    assert.match(svg, new RegExp(`<title>CI: ${state}</title>`));
    assert.match(svg, />CI</);
    assert.match(svg, new RegExp(`>${state}<`));
  }
});

test('white CI badge text has at least 4.5:1 contrast on every background colour, passing and failing (WCAG AA, BITV)', () => {
  for (const state of ['passing', 'failing']) {
    const svg = ciBadge(state);
    assert.match(svg, /<text x="[\d.]+" y="14" fill="#FFFFFF"/);
    const stops = [...svg.matchAll(/stop-color="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]);
    assert.equal(stops.length, 4);
    for (const colour of stops) assert.ok(contrast(colour, '#FFFFFF') >= 4.5, `${state} ${colour}: ${contrast(colour, '#FFFFFF').toFixed(2)}:1`);
  }
});

test('the passing CI badge has the coverage badge green, the failing one another colour', () => {
  const green = /stop-color="#1A7F37"/;
  assert.match(ciBadge('passing'), green);
  assert.doesNotMatch(ciBadge('failing'), green);
});

test('the CI badge refuses any state but passing and failing', () => {
  for (const bad of ['', 'success', 'Passing', 'failure', 'passing<script>', undefined]) {
    assert.throws(() => ciBadge(/** @type {string} */ (bad)), /not passing or failing/, String(bad));
  }
});

test('run as a script with ci and a state, it prints the CI badge', () => {
  assert.equal(execFileSync(process.execPath, [script, 'ci', 'failing'], { encoding: 'utf8' }), ciBadge('failing'));
});

test('run as a script with ci and a bad state, it fails and says why', () => {
  const r = spawnSync(process.execPath, [script, 'ci', 'success'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /badge cannot be made: CI state is not passing or failing: 'success'/);
  assert.equal(r.stdout, '');
});

test('isCoverageNumber accepts plain numbers only', () => {
  for (const ok of ['98.76', '100', '0']) assert.equal(isCoverageNumber(ok), true, ok);
  for (const bad of ['', '98.', '.5', '-1', '1e2', '98.76%', '1\nskip=false', undefined, null, 98.76]) {
    assert.equal(isCoverageNumber(bad), false, String(bad));
  }
});
