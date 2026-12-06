import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import FactoryEnded from './FactoryEnded.vue';

test('the page says the factory stopped and to close this tab for the next run\'s link, with no button', () => {
  const page = mount(FactoryEnded);
  expect(page.find('h1').text()).toBe('The factory has stopped.');
  expect(page.text()).toContain('close this tab');
  expect(page.text()).toContain('The next factory run prints a new link in the terminal');
  expect(page.find('button').exists()).toBe(false);
});
