import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import IssueTag from './IssueTag.vue';

test('an issue number shows with its colour', () => {
  const tag = mount(IssueTag, { props: { issue: 412 } });
  expect(tag.text()).toBe('#412');
  expect(tag.classes()).toContain('tag');
  expect(tag.classes()).toContain('t5');
});

test('the colour wraps around after twelve', () => {
  expect(mount(IssueTag, { props: { issue: 6 } }).classes()).toContain('t7');
  expect(mount(IssueTag, { props: { issue: 12 } }).classes()).toContain('t1');
});

test('a big tag is larger and a small one is not', () => {
  expect(mount(IssueTag, { props: { issue: 1, big: true } }).classes()).toContain('big');
  expect(mount(IssueTag, { props: { issue: 1 } }).classes()).not.toContain('big');
});
