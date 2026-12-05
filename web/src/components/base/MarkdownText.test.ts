import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import MarkdownText from './MarkdownText.vue';

const html = (text: string, inline = false) => mount(MarkdownText, { props: { text, inline } });

test('renders bold, code and list items', () => {
  const md = html('**Factory stopped.**\n\n- run `npm test`\n- fix it');
  expect(md.find('strong').text()).toBe('Factory stopped.');
  expect(md.findAll('li').map((li) => li.text())).toEqual(['run npm test', 'fix it']);
  expect(md.find('li code').text()).toBe('npm test');
});

test('renders a code block as preformatted text', () => {
  const md = html('```\nexpected 1\ngot 2\n```');
  expect(md.find('pre code').text()).toBe('expected 1\ngot 2');
});

test('escapes raw html instead of rendering it', () => {
  const md = html('<script>alert(1)</script> <img src=x onerror=alert(1)>');
  expect(md.find('script').exists()).toBe(false);
  expect(md.find('img').exists()).toBe(false);
  expect(md.text()).toContain('<script>alert(1)</script>');
});

test('drops javascript: links', () => {
  const md = html('[click](javascript:alert(1))');
  expect(md.find('a').exists()).toBe(false);
});

test('renders no markdown images, so a body cannot make the browser fetch any address', () => {
  for (const inline of [false, true]) {
    const md = html('![x](https://example.com/a.png) ![y](http://192.168.1.1/reboot)', inline);
    expect(md.find('img').exists()).toBe(false);
  }
});

test('opens links in a new tab without access to this page', () => {
  const md = html('see https://github.com/acme/x/pull/3 and [the run](https://example.com/r)');
  const links = md.findAll('a');
  expect(links.map((a) => a.attributes('href'))).toEqual(['https://github.com/acme/x/pull/3', 'https://example.com/r']);
  for (const a of links) {
    expect(a.attributes('target')).toBe('_blank');
    expect(a.attributes('rel')).toBe('noopener');
  }
});

test('inline text has no paragraph around it', () => {
  const md = html('`npm test` **failed**', true);
  expect(md.find('p').exists()).toBe(false);
  expect(md.find('code').text()).toBe('npm test');
  expect(md.find('strong').text()).toBe('failed');
});

test('keeps single line breaks', () => {
  const md = html('one\ntwo');
  expect(md.find('br').exists()).toBe(true);
});

test('shows folded command output as its summary line and the code, without the html tags', () => {
  const md = html('<details><summary>Output (2 lines)</summary>\n\n```\nexpected 1\ngot 2\n```\n\n</details>');
  expect(md.text()).not.toContain('details>');
  expect(md.text()).not.toContain('summary>');
  expect(md.find('p').text()).toBe('Output (2 lines)');
  expect(md.find('pre code').text()).toBe('expected 1\ngot 2');
});

test('inline text joins its lines and drops list and fence markers', () => {
  expect(html('one\ntwo', true).find('br').exists()).toBe(false);
  expect(html('one\ntwo', true).text()).toBe('one two');
  expect(html('files:\n- `a.yml`\n* b.yml\n1. c.yml', true).text()).toBe('files: a.yml b.yml c.yml');
  expect(html('```\nfoo\n```', true).text()).toBe('foo');
});
