import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import AppIcon from './AppIcon.vue';

test('an icon is a hidden svg with its paths', () => {
  const icon = mount(AppIcon, { props: { name: 'check' } });
  const svg = icon.find('svg');
  expect(svg.exists()).toBe(true);
  expect(svg.attributes('aria-hidden')).toBe('true');
  expect(svg.attributes('viewBox')).toBe('0 0 24 24');
  expect(svg.classes()).toContain('ico');
  expect(svg.findAll('path').map((p) => p.attributes('d'))).toEqual(['M20 6 9 17l-5-5']);
});

test('an icon draws rects and circles too', () => {
  const icon = mount(AppIcon, { props: { name: 'time' } });
  expect(icon.find('circle').attributes()).toMatchObject({ cx: '12', cy: '12', r: '9' });
  expect(icon.find('path').attributes('d')).toBe('M12 7v5l3 2');
});
