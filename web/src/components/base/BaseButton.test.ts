import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import BaseButton from './BaseButton.vue';

test('a button has its variant and size classes', () => {
  const button = mount(BaseButton, { props: { variant: 'primary', size: 'sm' }, slots: { default: 'Approve' } });
  expect(button.element.tagName).toBe('BUTTON');
  expect(button.classes()).toEqual(expect.arrayContaining(['btn', 'btn-primary', 'btn-sm']));
  expect(button.text()).toBe('Approve');
});

test('a plain button has only the base class', () => {
  expect(mount(BaseButton).classes()).toEqual(['btn']);
});

test('disabled passes through', () => {
  const button = mount(BaseButton, { attrs: { disabled: true } });
  expect(button.attributes('disabled')).toBeDefined();
});

test('a button is not a submit button by default', () => {
  expect(mount(BaseButton).attributes('type')).toBe('button');
});
