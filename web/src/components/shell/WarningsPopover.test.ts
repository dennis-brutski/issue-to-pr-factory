import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import WarningsPopover from './WarningsPopover.vue';

function mountOpen(warnings: string[]) {
  const pop = mount(WarningsPopover, {
    attachTo: document.body,
    props: { warnings, open: true, 'onUpdate:open': (open: boolean) => pop.setProps({ open }) },
  });
  return pop;
}

test('lists the warnings', () => {
  const pop = mountOpen(['setupHosts is not set: setup has the full network']);
  expect(pop.find('[role=dialog]').text()).toContain('setupHosts is not set: setup has the full network');
  pop.unmount();
});

test('Escape closes it', async () => {
  const pop = mountOpen(['a']);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await pop.vm.$nextTick();
  expect(pop.find('[role=dialog]').exists()).toBe(false);
  pop.unmount();
});

test('another key leaves it open', async () => {
  const pop = mountOpen(['a']);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  await pop.vm.$nextTick();
  expect(pop.find('[role=dialog]').exists()).toBe(true);
  pop.unmount();
});

test('Close closes it', async () => {
  const pop = mountOpen(['a']);
  await pop.find('button').trigger('click');
  expect(pop.find('[role=dialog]').exists()).toBe(false);
  pop.unmount();
});

test('hidden when there are no warnings', () => {
  const pop = mountOpen([]);
  expect(pop.find('[role=dialog]').exists()).toBe(false);
  pop.unmount();
});

test('Close says what it does on hover', () => {
  const pop = mountOpen(['a']);
  expect(pop.find('button').attributes('title')).toBe('Close the warnings');
  pop.unmount();
});
