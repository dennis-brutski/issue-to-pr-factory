import { mount } from '@vue/test-utils';
import { afterEach, expect, test } from 'vitest';
import ThemeSwitch from './ThemeSwitch.vue';

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

test('offers System, Light and Dark, with System pressed by default', () => {
  const sw = mountSwitch();
  const buttons = sw.findAll('button');
  expect(buttons.map((b) => b.attributes('aria-label'))).toEqual(['System theme', 'Light theme', 'Dark theme']);
  expect(buttons.map((b) => b.attributes('aria-pressed'))).toEqual(['true', 'false', 'false']);
});

test('a click picks the theme and presses its button', async () => {
  const sw = mountSwitch();
  await sw.find('[aria-label="Dark theme"]').trigger('click');
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(sw.find('[aria-label="Dark theme"]').attributes('aria-pressed')).toBe('true');
  expect(sw.find('[aria-label="System theme"]').attributes('aria-pressed')).toBe('false');
  await sw.find('[aria-label="System theme"]').trigger('click');
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
});

function mountSwitch() {
  return mount(ThemeSwitch);
}

test('each theme button names its theme on hover', () => {
  expect(mountSwitch().findAll('button').map((b) => b.attributes('title'))).toEqual(['System theme', 'Light theme', 'Dark theme']);
});
