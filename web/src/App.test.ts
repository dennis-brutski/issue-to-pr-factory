import { mount } from '@vue/test-utils';
import { afterEach, expect, test } from 'vitest';
import App from './App.vue';

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

test('the app mounts and names itself', () => {
  expect(mount(App).find('h1').text()).toBe('Cockpit');
});

test('the showcase shows every base part', () => {
  const app = mount(App);
  for (const selector of ['.card', '.btn-primary', '.btn-danger', '.chip-fac', '.p-draft', '.dot.run', '.live', '.tag', 'svg.ico']) {
    expect(app.find(selector).exists(), selector).toBe(true);
  }
});

test('the showcase switches between light and dark', async () => {
  const app = mount(App);
  await app.find('[data-theme-pick=light]').trigger('click');
  expect(document.documentElement.dataset.theme).toBe('light');
  await app.find('[data-theme-pick=dark]').trigger('click');
  expect(document.documentElement.dataset.theme).toBe('dark');
});
