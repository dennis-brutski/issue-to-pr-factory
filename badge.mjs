#!/usr/bin/env node
// Draws the README's badges, branch coverage and CI, in the look of GitHub's own CI badge.
// The colours are darker than GitHub's (#34D058 to #28A745), because white text on those
// fails the WCAG 2.1 AA / BITV contrast of 4.5:1; so we draw the CI badge ourselves too.
// CI runs it: node badge.mjs 98.76 > coverage.svg, node badge.mjs ci passing > ci.svg
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LABEL = 'branch coverage';
const LABEL_WIDTH = 93; // DejaVu Sans at 11px
const PAD = 5;
// shortcut: widths only for the characters a percentage has; add more if the badge ever shows text.
const CHAR_WIDTH = { '.': 3.5, '%': 10.5 }; // digits are 7
const textWidth = (text) => [...text].reduce((sum, c) => sum + (CHAR_WIDTH[c] ?? 7), 0);

const GREEN = /** @type {[string, string]} */ (['#1A7F37', '#116329']); // white on these: 5.1:1 and 7.4:1
const RED = /** @type {[string, string]} */ (['#CF222E', '#A40E26']); // white on these: 5.4:1 and 7.9:1
const CI_LABEL_WIDTH = 11; // 'CI' in DejaVu Sans at 11px
/** @type {Record<string, { width: number, fill: [string, string] }>} widths in DejaVu Sans at 11px */
const CI_STATES = { passing: { width: 42, fill: GREEN }, failing: { width: 34, fill: RED } };

const gradient = (id, top, bottom) =>
  `<linearGradient id="${id}" x1="50%" y1="0%" x2="50%" y2="100%"><stop stop-color="${top}" offset="0%"/><stop stop-color="${bottom}" offset="100%"/></linearGradient>`;
const text = (x, length, words) =>
  `<text x="${x}" y="15" fill="#010101" fill-opacity=".3" textLength="${length}" aria-hidden="true">${words}</text>` +
  `<text x="${x}" y="14" fill="#FFFFFF" textLength="${length}">${words}</text>`;

/**
 * Draw a badge: a dark label on the left, a coloured value on the right, both in white text.
 * @param {string} label the left text
 * @param {number} labelWidth the width of the label text
 * @param {string} value the right text
 * @param {number} valueWidth the width of the value text
 * @param {[string, string]} fill the value background, top and bottom colour
 * @returns {string} the badge as an SVG document
 */
function draw(label, labelWidth, value, valueWidth, [top, bottom]) {
  const left = labelWidth + 2 * PAD, right = valueWidth + 2 * PAD, width = left + right;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${label}: ${value}">` +
    `<title>${label}: ${value}</title>` +
    `<defs>${gradient('label-fill', '#444D56', '#24292E')}${gradient('value-fill', top, bottom)}` +
    `<clipPath id="round"><rect width="${width}" height="20" rx="3"/></clipPath></defs>` +
    `<g clip-path="url(#round)"><rect width="${left}" height="20" fill="url(#label-fill)"/>` +
    `<rect x="${left}" width="${right}" height="20" fill="url(#value-fill)"/></g>` +
    `<g font-family="'DejaVu Sans',Verdana,Geneva,sans-serif" font-size="11">` +
    `${text(PAD, labelWidth, label)}${text(left + PAD, valueWidth, value)}</g></svg>\n`;
}

/**
 * Whether a value is a plain coverage number, such as '98.76': digits, optionally a dot and digits.
 * @param {unknown} value the value to check
 * @returns {boolean} true only for such a string
 */
export const isCoverageNumber = (value) => typeof value === 'string' && /^[0-9]+(\.[0-9]+)?$/.test(value);

/**
 * Draw the branch coverage badge.
 * @param {string} branches the branch coverage, such as '98.76'
 * @returns {string} the badge as an SVG document
 * @throws when branches is not a plain number, so nothing else lands in the SVG
 */
export function coverageBadge(branches) {
  if (!isCoverageNumber(branches)) throw new Error(`branch coverage is not a number: '${branches}'`);
  const value = `${branches}%`;
  return draw(LABEL, LABEL_WIDTH, value, textWidth(value), GREEN);
}

/**
 * Draw the CI badge, which replaces GitHub's own so its text meets the contrast too.
 * @param {string} state 'passing' or 'failing': whether the checks on main passed
 * @returns {string} the badge as an SVG document
 * @throws for any other state, so nothing else lands in the SVG
 */
export function ciBadge(state) {
  if (!Object.hasOwn(CI_STATES, state)) throw new Error(`CI state is not passing or failing: '${state}'`);
  const { width, fill } = CI_STATES[state];
  return draw('CI', CI_LABEL_WIDTH, state, width, fill);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what = '', state = ''] = process.argv.slice(2);
  try { process.stdout.write(what === 'ci' ? ciBadge(state) : coverageBadge(what)); }
  catch (e) { console.error(`badge cannot be made: ${e.message}`); process.exitCode = 1; }
}
