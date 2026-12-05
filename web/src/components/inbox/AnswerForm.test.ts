import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useToasts } from '../../composables/useToasts';
import AnswerForm from './AnswerForm.vue';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

test('Post and retry with an empty answer refuses and marks the field invalid', async () => {
  const form = mount(AnswerForm, { props: { issue: 401, busy: false }, attachTo: document.body });
  await form.find('textarea').setValue('   ');
  await form.find('[data-post]').trigger('click');
  expect(form.emitted('post')).toBeUndefined();
  expect(form.find('textarea').attributes('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(form.find('textarea').element);
  expect(useToasts().toasts.value.at(-1)?.text).toBe('Write an answer first.');
  form.unmount();
});

test('typing clears the mark, and Post and retry sends the answer', async () => {
  const form = mount(AnswerForm, { props: { issue: 401, busy: false } });
  await form.find('[data-post]').trigger('click');
  await form.find('textarea').setValue('Use three columns.');
  expect(form.find('textarea').attributes('aria-invalid')).toBeUndefined();
  await form.find('[data-post]').trigger('click');
  expect(form.emitted('post')).toEqual([['Use three columns.']]);
});

test('the field is labelled, says where the answer goes, and Cancel closes it', async () => {
  const form = mount(AnswerForm, { props: { issue: 401, busy: false } });
  expect(form.find('label').attributes('for')).toBe(form.find('textarea').attributes('id'));
  expect(form.find('label').text()).toBe('Your answer');
  expect(form.text()).toContain('Posted as a comment on #401, then the run is retried.');
  await form.find('[data-cancel]').trigger('click');
  expect(form.emitted('cancel')).toHaveLength(1);
});

test('while busy, Post and retry is disabled', () => {
  const form = mount(AnswerForm, { props: { issue: 401, busy: true } });
  expect(form.find('[data-post]').attributes('disabled')).toBeDefined();
});

test('Cancel and Post and retry say what they do on hover', () => {
  const form = mount(AnswerForm, { props: { issue: 401, busy: false } });
  expect(form.find('[data-cancel]').attributes('title')).toBe('Close the form without posting');
  expect(form.find('[data-post]').attributes('title')).toBe('Post the answer as a comment on the issue, then run the stage again');
});
