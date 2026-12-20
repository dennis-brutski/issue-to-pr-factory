import { describe, expect, it } from 'vitest';
import { closedLines, commandOf, shortText, toolOf } from './activity';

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

describe('commandOf', () => {
  it.each([
    ['⚙ # Run the tests\ncd web\nnpm test', 'Run the tests', 'cd web\nnpm test'],
    ['⚙ npm test', '', 'npm test'],
    ['⚙ # only a comment', '', '# only a comment'],
    ['📖 src/a.ts', '', '📖 src/a.ts'],
    ['📖 # a pattern', '', '📖 # a pattern'],
    ['npm ci', '', 'npm ci'],
  ])('%j', (text, title, command) => {
    expect(commandOf(text)).toEqual({ title, command });
  });
});

describe('closedLines', () => {
  it.each([
    ['a\nb\nc\nd', 3, 'a\nb\nc'],
    ['a\nb', 3, 'a\nb'],
    ["cd x\ncat > a <<'E'\nscript\nE", 3, "cd x\ncat > a <<'E'"],
    ['cat <<-E | sh\nscript\nE', 2, 'cat <<-E | sh'],
    ['cat <<< "$x"\nnpm test', 3, 'cat <<< "$x"\nnpm test'],
  ])('%j in %i lines', (command, max, shown) => {
    expect(closedLines(command, max)).toBe(shown);
  });
});

describe('shortText', () => {
  it('gives the description of a command, else its first line, with the icon', () => {
    expect(shortText('⚙ # Run the tests\nnpm test')).toBe('⚙ Run the tests');
    expect(shortText('⚙ cd web\nnpm test')).toBe('⚙ cd web');
    expect(shortText('checks')).toBe('checks');
  });
});
