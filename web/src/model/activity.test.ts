import { describe, expect, it } from 'vitest';
import { toolOf } from './activity';

describe('toolOf', () => {
  it.each([
    ['📖 src/a.ts', 'Read', 'src/a.ts'],
    ['⚙ npm test', 'Bash', 'npm test'],
    ['✏ x', 'Edit', 'x'],
    ['🧠 thinking', 'thinking', 'thinking'],
    ['something else', 'other', 'something else'],
  ])('%s → %s', (text, tool, arg) => {
    expect(toolOf({ session: 'implement', text, at: 0 })).toEqual({ tool, arg });
  });

  it('gives a factory entry the factory tool', () => {
    expect(toolOf({ session: 'factory', text: 'checks', at: 0 })).toEqual({ tool: 'factory', arg: 'checks' });
  });
});
