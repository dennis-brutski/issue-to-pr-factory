import { mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import StepCommand from './StepCommand.vue';

const SCRIPT = "⚙ # Write the usage model\ncat > usage.ts <<'E'\nimport a;\n\n  indented\nE";
const show = (text: string, shell = false) => mount(StepCommand, { props: { text, shell } });

afterEach(() => vi.restoreAllMocks());

/** Makes every closed command taller than its box, as a browser does with one it cuts. */
function cutCommands() {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(60);
}

test('the description is the headline, the command is below it', () => {
  const box = show('⚙ # Run the tests\nnpm test');
  expect(box.find('[data-title]').text()).toBe('Run the tests');
  expect(box.find('.cmd').text()).toBe('npm test');
  expect(box.find('button').exists()).toBe(false);
});

test('no description: only the command', () => {
  const box = show('⚙ npm test');
  expect(box.find('[data-title]').exists()).toBe(false);
  expect(box.find('.cmd').text()).toBe('npm test');
});

test('a factory command gets a $', () => {
  expect(show('npm test', true).find('.cmd').text()).toBe('$ npm test');
});

test('a closed script stops after the line that opens a heredoc', () => {
  const box = show(SCRIPT);
  expect(box.find('.cmd').text()).toBe("cat > usage.ts <<'E'");
  expect(box.find('button').text()).toBe('Show all 5 lines');
  expect(box.find('button').attributes('aria-expanded')).toBe('false');
});

test('a closed script shows at most 3 lines', () => {
  const box = show('⚙ a\nb\nc\nd');
  expect(box.find('.cmd').element.textContent).toBe('a\nb\nc');
  expect(box.find('button').text()).toBe('Show all 4 lines');
  expect(show('⚙ a\nb\nc').find('button').exists()).toBe(false);
});

test('one line that does not fit gets Show full command', async () => {
  cutCommands();
  const box = show('⚙ node --test');
  await box.vm.$nextTick();
  expect(box.find('button').text()).toBe('Show full command');
});

test('three lines that do not fit get Show all 3 lines', async () => {
  cutCommands();
  const box = show('⚙ a\nb\nc');
  await box.vm.$nextTick();
  expect(box.find('button').text()).toBe('Show all 3 lines');
});

test('the button opens every line as it is, and Show less closes them', async () => {
  const box = show(SCRIPT);
  await box.find('button').trigger('click');
  expect(box.findAll('.code li').map((l) => l.element.textContent)).toEqual(["cat > usage.ts <<'E'", 'import a;', '', '  indented', 'E']);
  expect(box.find('.cmd').exists()).toBe(false);
  expect(box.find('button').text()).toBe('Show less');
  expect(box.find('button').attributes('aria-expanded')).toBe('true');
  await box.find('button').trigger('click');
  expect(box.find('.code').exists()).toBe(false);
  expect(box.find('.cmd').text()).toBe("cat > usage.ts <<'E'");
});

test('an open command stays when the run moves on; closing it shows the current step', async () => {
  const box = show(SCRIPT);
  await box.find('button').trigger('click');
  await box.setProps({ text: 'checks', shell: true });
  expect(box.find('[data-title]').text()).toBe('Write the usage model');
  expect(box.findAll('.code li')).toHaveLength(5);
  await box.find('button').trigger('click');
  expect(box.find('[data-title]').exists()).toBe(false);
  expect(box.find('.cmd').text()).toBe('$ checks');
  expect(box.find('button').exists()).toBe(false);
});
