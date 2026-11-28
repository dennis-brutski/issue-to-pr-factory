// The live footer on a terminal: under the scrolling log, one line per running session (lib/screen.mjs draws them),
// redrawn once a second and around every log line. `k` asks for an issue number and stops that session.
// Plain ANSI codes. The cursor stays at the footer's first line, so "erase to the end of the screen" removes the footer.
import { paint } from './look.mjs';
import { fit } from './screen.mjs';

const ERASE = '\r\x1b[J'; // to the line's start, then clear to the end of the screen
const HIDE_CURSOR = '\x1b[?25l', SHOW_CURSOR = '\x1b[?25h';
const NOTE_MS = 5000; // how long "stopping #228" or "cancelled" stays
const CTRL_C = '\x03', ESC = '\x1b', BACKSPACE = ['\x7f', '\b'], ENTER = ['\r', '\n'];

/**
 * Whether the terminal can show the footer and send keys one at a time.
 * Not when the output is piped or in a file, without a keyboard, on a dumb terminal or with NO_COLOR.
 * @param {{ isTTY?: boolean, columns?: number }} out
 * @param {{ isTTY?: boolean, setRawMode?: Function }} input
 * @param {Record<string, string | undefined>} env
 * @returns {boolean}
 */
export function canGoLive(out, input, env) {
  return Boolean(out.isTTY && out.columns && input.isTTY && typeof input.setRawMode === 'function' && env.TERM !== 'dumb' && !env.NO_COLOR);
}

/**
 * Where the factory's log lines go. On a terminal that can take it (canGoLive), the footer goes under them,
 * and the keyboard is in raw mode until close(): `k` stops a session through `stoppers`, Ctrl-C calls onInterrupt.
 * Elsewhere each line is written as it is.
 * @param {{ show: { footer: (width?: number) => string[] }, out: NodeJS.WriteStream | any, input: NodeJS.ReadStream | any,
 *   env: Record<string, string | undefined>, stoppers: Map<number, () => void>, onInterrupt: () => void, now?: () => number }} opts
 * @returns {{ print: (line: string) => void, close: () => void }} close: erases the footer and puts the terminal back; safe to call twice
 */
export function terminalLog({ show, out, input, env, stoppers, onInterrupt, now = Date.now }) {
  if (!canGoLive(out, input, env)) return { print: (line) => { out.write(`${line}\n`); }, close: () => {} };

  let asking = null; // the digits typed after `k`, while the footer asks; null when it does not ask
  let note = null; // { text, until }: what the last answer did
  let shown = false; // whether a footer is on screen now
  let closed = false;

  const frame = () => {
    const width = out.columns;
    const rows = show.footer(width);
    if (asking !== null) rows.push(fit(`stop which session? #${asking}▏            (Enter stops it, Esc cancels)`, width - 1));
    else if (note && now() < note.until) rows.push(fit(note.text, width - 1));
    if (!rows.length) return '';
    const all = [paint('─'.repeat(width - 1), 'dim', out), ...rows];
    return `${all.join('\n')}${all.length > 1 ? `\x1b[${all.length - 1}A` : ''}\r`;
  };
  // One write per redraw, so the terminal never shows half of one.
  const draw = (line) => {
    const footer = frame();
    if (line === undefined && !footer && !shown) return;
    out.write(`${ERASE}${line === undefined ? '' : `${line}\n`}${footer}`);
    shown = Boolean(footer);
  };
  const say = (text) => { note = { text, until: now() + NOTE_MS }; };

  // One key → whether the footer changed.
  const onOne = (key) => {
    if (asking === null) {
      if (key !== 'k') return false;
      asking = ''; note = null;
    } else if (key === ESC) { asking = null; say('cancelled: nothing stopped'); }
    else if (ENTER.includes(key)) {
      const stop = asking ? stoppers.get(Number(asking)) : undefined;
      say(stop ? `stopping #${asking}` : `no running session #${asking}: nothing stopped`);
      asking = null;
      stop?.();
    } else if (BACKSPACE.includes(key)) asking = asking.slice(0, -1);
    else if (/^\d$/.test(key) && asking.length < 7) asking += key;
    else return false;
    return true;
  };
  // A chunk can hold several keys (a paste, a slow link); one that starts with ESC and has more is one key (an arrow).
  const onKey = (data) => {
    const chunk = String(data);
    if (chunk.includes(CTRL_C)) { onInterrupt(); return; } // as SIGINT is without raw mode
    const keys = chunk.startsWith(ESC) && chunk.length > 1 ? [chunk] : [...chunk];
    let changed = false;
    for (const key of keys) changed = onOne(key) || changed;
    if (changed) draw();
  };

  input.setRawMode(true);
  input.on('data', onKey);
  input.resume();
  out.write(HIDE_CURSOR);
  const timer = setInterval(() => draw(), 1000);
  timer.unref?.();

  return {
    print: (line) => draw(line),
    close: () => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      input.off('data', onKey);
      input.setRawMode(false);
      input.pause();
      out.write(`${ERASE}${SHOW_CURSOR}`);
    },
  };
}
