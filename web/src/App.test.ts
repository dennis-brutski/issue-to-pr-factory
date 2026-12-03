import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import App from './App.vue';

test('the app mounts and names itself', () => {
  expect(mount(App).text()).toBe('Cockpit');
});
