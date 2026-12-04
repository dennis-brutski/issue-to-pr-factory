import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import ConfidenceBar from './ConfidenceBar.vue';

test('the bar is a meter filled to the confidence, with a mark at what is needed', () => {
  const bar = mount(ConfidenceBar, { props: { confidence: 55, needs: 70 } });
  const meter = bar.find('.conf');
  expect(meter.attributes()).toMatchObject({ role: 'meter', 'aria-valuenow': '55', 'aria-valuemin': '0', 'aria-valuemax': '100' });
  expect(meter.find('span').attributes('style')).toContain('width: 55%');
  expect(meter.find('i').attributes('style')).toContain('left: 70%');
  expect(bar.text()).toBe('confidence 55 of 100, needs 70');
});
