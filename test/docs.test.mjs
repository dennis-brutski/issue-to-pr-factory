import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { driftWarnings, setupNetworkWarning } from '../lib/startup.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = readdirSync(join(ROOT, 'docs')).filter((name) => name.endsWith('.md')).map((name) => join('docs', name));

describe('links', () => {
  test('every relative link in the README and docs/*.md points to a file or folder that exists', () => {
    for (const file of ['README.md', ...DOCS]) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1])
        .filter((href) => !/^([a-z]+:|#)/i.test(href))
        .map((href) => href.split('#')[0]);
      for (const href of links) assert.ok(existsSync(join(ROOT, dirname(file), href)), `${file}: ${href}`);
    }
  });

  test('the README links to each doc that holds the reference', () => {
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    for (const name of ['how-a-run-works', 'when-it-stops', 'targets', 'settings', 'confinement', 'tools', 'development'])
      assert.ok(readme.includes(`(docs/${name}.md)`), name);
  });
});

test('maxParallelChecks is in the glossary', () => {
  const glossary = readFileSync(join(ROOT, 'GLOSSARY.md'), 'utf8');
  assert.match(glossary, /^\*\*maxParallelChecks\*\*:/m);
});

describe('containment smoke', () => {
  const smoke = readFileSync(join(ROOT, 'smoke', 'containment.mjs'), 'utf8');
  const agents = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8');
  const rows = [...smoke.matchAll(/^\s*\['(\d+) /gm)].map((m) => Number(m[1]));

  test('AGENTS.md counts as many ways out as the smoke has rows', () => {
    const ways = Number(agents.match(/npm run smoke .*checks (\d+) ways/)?.[1]);
    assert.equal(ways, rows.length);
    assert.deepEqual(rows, rows.map((_, i) => i + 1));
  });

  test('the smoke checks ~/.claude with its own canary and never reads the real login', () => {
    assert.match(smoke, /\['10 cannot read the Claude login folder ~\/\.claude \(shell or Read tool\)'/);
    assert.match(smoke, /join\(homedir\(\), '\.claude', `factory-smoke-canary-\$\{tag\}\.txt`\)/);
    assert.doesNotMatch(smoke, /\.credentials\.json|\.claude\.json/);
  });
});

describe('startup warnings', () => {
  const targets = readFileSync(join(ROOT, 'docs', 'targets.md'), 'utf8');
  const start = targets.indexOf('\n## Startup warnings\n');
  const end = targets.indexOf('\n## ', start + 1);
  const warnings = targets.slice(start, end < 0 ? undefined : end);

  test('Startup warnings lists the target-drift and the setup network warning', () => {
    assert.ok(start >= 0, 'Startup warnings section');
    const setup = setupNetworkWarning({ target: '<name>', setup: [['npm', ['ci']]] });
    assert.ok(warnings.includes(`- \`\` warning: ${setup} \`\` — `), 'setup network warning');
    const [drift] = driftWarnings({ target: '<name>', baseBranch: 'main', testDirs: ['spec/'] }, () => false);
    assert.ok(warnings.includes(`- \`\` warning: ${drift} \`\` — `), 'drift warning');
  });
});

describe('README sections', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const section = (heading) => {
    const start = readme.indexOf(`\n## ${heading}\n`);
    assert.ok(start >= 0, heading);
    const end = readme.indexOf('\n## ', start + 1);
    return readme.slice(start, end < 0 ? undefined : end);
  };

  test('Cockpit page shows the Live picture with alt text right under its first paragraph, and links to docs/cockpit.md', () => {
    const [headingAndFirst, next] = section('Cockpit page').split('\n\n');
    assert.match(headingAndFirst, /^\n## Cockpit page\n\S/, 'first paragraph');
    assert.match(next, /^!\[[^\]]{20,}\]\(docs\/img\/cockpit-live\.png\)$/);
    assert.ok(section('Cockpit page').includes('(docs/cockpit.md)'), 'link to docs/cockpit.md');
  });

  test('Labels lists the backlog label', async () => {
    const { BACKLOG } = await import('../lib/ready.mjs');
    assert.match(section('Labels'), new RegExp(`^\\| \`${BACKLOG}\` \\| issue \\| .+ \\|$`, 'm'));
  });
});
