import MarkdownIt from 'markdown-it';

// html: false escapes raw HTML; markdown-it's link check drops javascript: and similar links.
// Issue bodies and agent output are untrusted, so nothing here may run code on this page.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
// The one line under a stop's title: its newlines join into one line instead of becoming <br>.
const line = new MarkdownIt({ html: false, linkify: true, breaks: false });

for (const it of [md, line]) {
  // No images: an <img> would make the browser fetch any address an issue body names, trackers or home-network devices.
  it.disable('image');
  it.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
    tokens[idx].attrSet('target', '_blank');
    tokens[idx].attrSet('rel', 'noopener');
    return self.renderToken(tokens, idx, options);
  };
}

const FENCE = /^\s*(```|~~~)/;
const OPEN = /^\s*<details>\s*(?:<summary>(.*?)<\/summary>)?\s*$/;
const SUMMARY = /^\s*<summary>(.*?)<\/summary>\s*$/;
const CLOSE = /^\s*<\/details>\s*$/;

/**
 * Replaces the <details> folds the factory puts around command output (folded in lib/run.mjs) with
 * their summary as a plain line, since raw HTML is escaped. Lines inside code blocks stay as they are.
 * @param {string} text markdown
 * @returns {string} the markdown without the fold tags
 */
function unfold(text: string): string {
  let inCode = false;
  const out: string[] = [];
  for (const l of text.split('\n')) {
    if (FENCE.test(l)) inCode = !inCode;
    const m = inCode ? null : (OPEN.exec(l) ?? SUMMARY.exec(l));
    if (m) {
      if (m[1]) out.push(m[1]);
    } else if (inCode || !CLOSE.test(l)) out.push(l);
  }
  return out.join('\n');
}

/**
 * Makes block markdown fit on one line: drops fence lines and list, quote and heading markers, and joins the lines.
 * @param {string} text markdown
 * @returns {string} one line of inline markdown
 */
function oneLine(text: string): string {
  return text
    .split('\n')
    .filter((l) => !FENCE.test(l))
    .map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)]|>|#{1,6})\s+/, '').trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * Turns markdown into HTML that is safe to put in v-html.
 * @param {string} text markdown from GitHub or an agent
 * @param {boolean} inline true for one line without a paragraph around it
 * @returns {string} the HTML
 */
export function render(text: string, inline = false): string {
  const plain = unfold(text);
  return inline ? line.renderInline(oneLine(plain)) : md.render(plain);
}
