import { describe, expect, it } from 'vitest';
import { closedLines, commandOf, runningEntry, sameStep, shortText, stepText, toolOf } from './activity';
import { makeRun } from '../components/live/fixtures';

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

describe('stepText', () => {
  const at = (text: string, session = 'implement') => stepText({ session, text, at: 0 });

  it('gives a command its description and every line', () => {
    expect(at('⚙ # Run the tests\ncd web\nnpm test')).toEqual({ tool: 'Bash', title: 'Run the tests', lines: ['cd web', 'npm test'] });
  });

  it('gives a command with no description no title', () => {
    expect(at('⚙ npm test')).toEqual({ tool: 'Bash', title: '', lines: ['npm test'] });
  });

  it('gives Read and Edit their path', () => {
    expect(at('📖 lib/a.mjs')).toEqual({ tool: 'Read', title: 'lib/a.mjs', lines: ['lib/a.mjs'] });
    expect(at('✏ lib/b.mjs')).toEqual({ tool: 'Edit', title: 'lib/b.mjs', lines: ['lib/b.mjs'] });
  });

  it('says thinking for a thinking step', () => {
    expect(at('🧠 thinking')).toEqual({ tool: 'thinking', title: 'thinking', lines: ['thinking'] });
  });

  it('gives a factory step a $', () => {
    expect(at('npm test', 'factory')).toEqual({ tool: 'factory', title: 'npm test', lines: ['$ npm test'] });
  });
});

describe('runningEntry', () => {
  const steps = [{ name: 'implement', kind: 'agent' as const, at: 5, failed: false }];

  it('is the last activity line when it is the running step', () => {
    const last = { session: 'implement', text: '📖 b', at: 9 };
    expect(runningEntry(makeRun({ steps, step: '📖 b', activity: [{ session: 'implement', text: '📖 a', at: 7 }, last] }))).toBe(last);
  });

  it('is made from the step when the activity has not got it', () => {
    expect(runningEntry(makeRun({ steps, step: '📖 b', session: 'implement', lastStepAt: 8 }))).toEqual({ session: 'implement', text: '📖 b', at: 8 });
    expect(runningEntry(makeRun({ steps: [{ name: 'checks', kind: 'factory', at: 5, failed: false }], step: 'npm test' })))
      .toEqual({ session: 'factory', text: 'npm test', at: 5 });
  });

  it('is null with no step, or when the run has ended', () => {
    expect(runningEntry(makeRun({ steps }))).toBeNull();
    expect(runningEntry(makeRun({ steps, step: 'x', status: 'done' }))).toBeNull();
  });
});

describe('sameStep', () => {
  it('compares the session, the text and the time', () => {
    const a = { session: 'implement', text: '📖 a', at: 1 };
    expect(sameStep(a, { ...a })).toBe(true);
    expect(sameStep(a, { ...a, at: 2 })).toBe(false);
    expect(sameStep(a, null)).toBe(false);
  });
});
