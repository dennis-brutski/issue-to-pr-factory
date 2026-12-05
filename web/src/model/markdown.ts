import MarkdownIt from 'markdown-it';

// html: false escapes raw HTML; markdown-it's link check drops javascript: and similar links.
// Issue bodies and agent output are untrusted, so nothing here may run code on this page.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });

md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
  tokens[idx].attrSet('target', '_blank');
  tokens[idx].attrSet('rel', 'noopener');
  return self.renderToken(tokens, idx, options);
};

/**
 * Turns markdown into HTML that is safe to put in v-html.
 * @param {string} text markdown from GitHub or an agent
 * @param {boolean} inline true for one line without a paragraph around it
 * @returns {string} the HTML
 */
export function render(text: string, inline = false): string {
  return inline ? md.renderInline(text) : md.render(text);
}
