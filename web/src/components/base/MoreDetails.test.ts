import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import MoreDetails from './MoreDetails.vue';

test('a fold is closed, says Details with the chevron, and holds its body in the log box', () => {
  const fold = mount(MoreDetails, { slots: { default: '<p>Inside</p>' } });
  expect(fold.element.tagName).toBe('DETAILS');
  expect(fold.classes()).toContain('more');
  expect(fold.attributes('open')).toBeUndefined();
  expect(fold.find('summary').text()).toBe('Details');
  expect(fold.find('summary .ico').exists()).toBe(true);
  expect(fold.find('.log p').text()).toBe('Inside');
});

test('a fold takes its own label and extra classes', () => {
  const fold = mount(MoreDetails, { props: { label: 'Decisions' }, attrs: { class: 'decisions' } });
  expect(fold.find('summary').text()).toBe('Decisions');
  expect(fold.classes()).toEqual(['more', 'decisions']);
});
