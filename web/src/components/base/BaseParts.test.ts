import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import BaseCard from './BaseCard.vue';
import BaseChip from './BaseChip.vue';
import BasePill from './BasePill.vue';
import StatusDot from './StatusDot.vue';

test('a card is a section unless told otherwise', () => {
  const card = mount(BaseCard, { slots: { default: 'Hi' } });
  expect(card.element.tagName).toBe('SECTION');
  expect(card.classes()).toContain('card');
  expect(card.text()).toBe('Hi');
  expect(mount(BaseCard, { props: { as: 'article' } }).element.tagName).toBe('ARTICLE');
});

test('a chip has its kind', () => {
  expect(mount(BaseChip).classes()).toEqual(['chip']);
  expect(mount(BaseChip, { props: { kind: 'factory' } }).classes()).toContain('chip-fac');
  expect(mount(BaseChip, { props: { kind: 'running' } }).classes()).toContain('chip-run');
});

test('a pill has its tone', () => {
  const pill = mount(BasePill, { props: { tone: 'draft' }, slots: { default: 'draft' } });
  expect(pill.classes()).toEqual(['pill', 'p-draft']);
  expect(pill.text()).toBe('draft');
});

test('a dot has its tone, and a live dot is its own shape', () => {
  expect(mount(StatusDot).classes()).toEqual(['dot']);
  expect(mount(StatusDot, { props: { tone: 'fail' } }).classes()).toEqual(['dot', 'fail']);
  expect(mount(StatusDot, { props: { live: true } }).classes()).toEqual(['live']);
  expect(mount(StatusDot).attributes('aria-hidden')).toBe('true');
});
