import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.mjs';
import { DEFAULTS } from '../lib/settings.mjs';
import { driftWarnings, setupNetworkWarning } from '../lib/startup.mjs';
import { execFileSync } from 'node:child_process';

const README = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md'), 'utf8');
const at = (text) => README.indexOf(text);
const mermaid = [...README.matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1]);
const firstScreen = README.slice(0, at('## Getting started'));

test('the README has a Getting started section', () => {
  assert.ok(at('## Getting started') > 0);
});

test('the first screen says what the factory is and who it is for', () => {
  assert.match(firstScreen, /software factory for a single maintainer/);
  assert.match(firstScreen, /no dependencies/);
  assert.match(firstScreen, /never pushes to/);
});

test('the first screen shows the batch loop as a diagram', () => {
  assert.match(firstScreen, /```mermaid/);
});

test('the trust model and the accepted risks come before Getting started', () => {
  assert.match(firstScreen, /Trust model/);
  assert.match(firstScreen, /Treat issue text as untrusted input/);
  assert.ok((firstScreen.match(/^- ⚠ /gm) ?? []).length >= 6, 'six risks, one line each with ⚠');
});

test('two Mermaid diagrams, coloured, without HTML in them', () => {
  assert.equal(mermaid.length, 2);
  for (const d of mermaid) {
    assert.match(d, /^(flowchart|stateDiagram-v2)\b/);
    assert.match(d, /classDef/);
    assert.doesNotMatch(d, /<[a-z/]/i, 'no HTML inside a diagram');
  }
});

test('every screenshot slot has alt text and points into docs/img/', () => {
  for (const name of ['terminal-run', 'stats'])
    assert.match(README, new RegExp(`!\\[[^\\]]+\\]\\(docs/img/${name}\\.png\\)`), name);
});

test('every config key a user changes is named in a table row', () => {
  for (const key of ['maxParallel', 'confidenceThreshold', 'maxTurns', 'sessionTimeoutMin', 'checkTimeoutMin', 'model',
    'gateModel', 'simpleModel', 'pollSec', 'autoMerge', 'maxBudgetUsd', 'turns'])
    assert.match(README, new RegExp(`^\\| \`${key}\``, 'm'), key);
});

test('the config table gives the defaults config.mjs has', () => {
  for (const key of ['maxParallel', 'confidenceThreshold', 'maxTurns', 'sessionTimeoutMin', 'checkTimeoutMin', 'pollSec'])
    assert.match(README, new RegExp(`^\\| \`${key}\` \\| ${config[key]} \\|`, 'm'), key);
  for (const key of ['model', 'gateModel', 'simpleModel'])
    assert.match(README, new RegExp(`^\\| \`${key}\` \\| \`${config[key]}\` \\|`, 'm'), key);
});

test('maxParallelChecks is in the settings table with the default lib/settings.mjs gives, and in the glossary', () => {
  assert.match(README, new RegExp(`^\\| \`maxParallelChecks\` \\| ${DEFAULTS.maxParallelChecks} \\|`, 'm'));
  const glossary = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'GLOSSARY.md'), 'utf8');
  assert.match(glossary, /^\*\*maxParallelChecks\*\*:/m);
});

test('runtimeRead is in the Targets table', () => {
  assert.match(README, /^\| `runtimeRead` /m);
});

test('the factory\'s own tests are under Testing the factory', () => {
  assert.match(README, /^## Testing the factory$/m);
  assert.doesNotMatch(README, /^## Checks$/m);
});

test('project history is gone, with a pointer to the design notes', () => {
  assert.doesNotMatch(README, /^Design and plan:/m);
  assert.match(README, /^## History$/m);
  assert.match(README, /docs\/superpowers\//);
});

test('smoke runs say they use a real agent session', () => {
  assert.doesNotMatch(README, /uses? Claude usage/);
  assert.match(README, /runs one real agent session \(uses your Claude plan\)/);
});

test("the README's local row names a server known to work and what a local run shows", () => {
  const row = README.split('\n').find((l) => l.startsWith('| `local` —'));
  assert.match(row, /lemonade/);
  assert.match(row, /Qwen3-Coder-30B-A3B-Instruct-GGUF/);
  assert.match(row, /local, no token counts/);
});

describe('day-to-day', () => {
  const README = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md'), 'utf8');
  const gettingStarted = README.slice(README.indexOf('\n## Getting started\n'), README.indexOf('\n## Use\n'));

  test('Getting started keeps the day-to-day advice', () => {
    assert.match(gettingStarted, /Day to day:/);
    assert.match(gettingStarted, /as clearly as for a colleague/);
    assert.match(gettingStarted, /`agent:explore` when unsure/);
    assert.match(gettingStarted, /pull request \(`agent:done`\) or a stop \(`agent:needs-human`/);
  });
});

describe('diagram direction', () => {
  const README = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md'), 'utf8');
  const mermaid = [...README.matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1]);

  test('the first diagram runs top-down so GitHub\'s zoom buttons sit over empty space', () => {
    assert.match(mermaid[0], /^flowchart TD\n/);
  });

  test('the run diagram follows implement: every stop, the review after a fix as a loop, testFiles and the draft reasons', () => {
    const run = mermaid[1];
    assert.match(run, /^flowchart TD\n/);
    const edge = (from, label, to) => assert.match(run, new RegExp(`\\b${from}\\b[^\\n]*-->\\|"${label}"\\|\\s*${to}\\b`), `${from} -${label}-> ${to}`);
    edge('start', 'fail', 'setupFailed');
    edge('gate', 'below confidenceThreshold, a score of 1 or a contradiction', 'ask');
    edge('impl', 'could not finish or no changes', 'implStop');
    edge('review', 'findings', 'fix');
    edge('fix', 'could not finish', 'fixStop');
    edge('fix', 'after a fix: once more, findings become a note', 'review');
    edge('checks', 'fail, the first time', 'checkFix');
    assert.match(run, /checkFix --> checks\n/);
    edge('checks', 'fail again, held-out or timed out', 'failed');
    assert.match(run, /checks --> testFiles\[[^\n]*testFiles, when set/);
    assert.match(run, /testFiles --> push\["Push exactly the checked commit"\]/);
    edge('pr', 'the brakes flagged something or a review raised a test concern', 'draft');
    edge('auto', 'every condition below holds', 'merged');
    edge('auto', 'otherwise', 'byYou');
    assert.doesNotMatch(run, /review2|Second review/, 'no second review box');
    assert.doesNotMatch(run, /simple, clean, under 100 lines|protected files changed/);
    for (const stop of ['setupFailed', 'ask', 'implStop', 'fixStop', 'failed', 'draft'])
      assert.match(run, new RegExp(`\\b${stop}\\["[^"]+"\\]:::stop`), `${stop} is orange`);
    assert.match(run, /byYou\["[^"]+"\]:::you/);
  });
});

describe('factory resolve stops', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const README = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const SKILL = readFileSync(join(ROOT, 'factory-resolve-stops', 'SKILL.md'), 'utf8');
  const headings = [...README.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  const section = (heading) => {
    const start = README.indexOf(`\n## ${heading}\n`);
    assert.ok(start >= 0, heading);
    const end = README.indexOf('\n## ', start + 1);
    return README.slice(start, end < 0 ? undefined : end);
  };

  test('the Resolve stops section comes right after Statistics', () => {
    assert.equal(headings[headings.indexOf('Statistics') + 1], 'Resolve stops');
  });

  test('Resolve stops says where the skill and its settings live', () => {
    const inbox = section('Resolve stops');
    assert.match(inbox, /~\/\.claude\/skills\/factory-resolve-stops\/SKILL\.md/);
    assert.match(inbox, /~\/\.claude\/skills\/factory-resolve-stops\/config\.json/);
    for (const key of ['owner', 'factoryDir', 'notebookId']) assert.match(inbox, new RegExp(`\`${key}\``), key);
    assert.match(inbox, /`null` skips it/);
    assert.match(inbox, /ships with this repo in `factory-resolve-stops\/`/);
    assert.doesNotMatch(inbox, /not shipped/);
  });

  test('Resolve stops says how to install the shipped skill', () => {
    const inbox = section('Resolve stops');
    assert.match(inbox, /ln -s "\$PWD\/factory-resolve-stops" ~\/\.claude\/skills\/factory-resolve-stops/);
    assert.match(inbox, /`factory-resolve-stops\/config\.example\.json`/);
  });

  test('the repo ships the skill with its frontmatter and start phrases', () => {
    const front = SKILL.match(/^---\n([\s\S]*?)\n---\n/);
    assert.ok(front, 'frontmatter');
    assert.match(front[1], /^name: factory-resolve-stops$/m);
    for (const words of ['factory inbox', 'answer the factory', 'what is the factory waiting for', 'resolve stops', '/factory-resolve-stops'])
      assert.ok(front[1].includes(words), words);
  });

  test('the shipped skill finds stops with stops.mjs and acts only on approve', () => {
    assert.ok(SKILL.includes('node <factoryDir>/stops.mjs'));
    assert.match(SKILL, /oldest first/);
    assert.match(SKILL, /approve \/ edit \/ skip/);
    assert.match(SKILL, /never starts? with 🏭/);
  });

  test('the shipped skill adds agent:implement back before a hand fix on an implement draft', () => {
    const row = SKILL.split('\n').find((line) => line.startsWith('| existing test changed, protected file'));
    assert.ok(row, 'hand fix row');
    assert.match(row, /implement draft/);
    assert.match(row, /add `agent:implement`, then remove `agent:needs-human`/);
    const start = SKILL.indexOf('- **Hand fix:**');
    assert.ok(start >= 0, 'hand fix bullet');
    const bullet = SKILL.slice(start, SKILL.indexOf('\n- **', start + 1));
    const add = bullet.indexOf("gh api repos/<repo>/issues/<n>/labels -f 'labels[]=agent:implement'");
    const remove = bullet.indexOf('gh api -X DELETE repos/<repo>/issues/<n>/labels/agent:needs-human');
    assert.ok(add >= 0, 'adds agent:implement');
    assert.ok(remove > add, 'removes agent:needs-human after adding agent:implement');
  });

  test('the shipped skill lists only the current target when currentTargetOnly is true', () => {
    assert.ok(SKILL.includes('node <factoryDir>/stops.mjs --current'));
    assert.match(SKILL, /`currentTargetOnly`/);
    assert.match(SKILL, /Missing means `false`/);
    assert.doesNotMatch(SKILL, /gh search|gh issue view/);
  });

  test('the skill ships an example config and keeps the real one out of git', () => {
    const example = JSON.parse(readFileSync(join(ROOT, 'factory-resolve-stops', 'config.example.json'), 'utf8'));
    assert.deepEqual(Object.keys(example).sort(), ['currentTargetOnly', 'factoryDir', 'notebookId', 'owner']);
    assert.equal(example.notebookId, null);
    assert.equal(example.currentTargetOnly, false);
    const ignored = execFileSync('git', ['check-ignore', 'factory-resolve-stops/config.json'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(ignored.trim(), 'factory-resolve-stops/config.json');
  });

  test('Files lists the factory-resolve-stops folder', () => {
    assert.match(section('Files'), /^- `factory-resolve-stops\/` — /m);
  });

  test('Resolve stops says how it finds the stops', () => {
    assert.match(section('Resolve stops'), /`node stops\.mjs \[<target> \| --current\]`/);
    assert.match(section('Resolve stops'), /oldest first/);
  });

  test('Resolve stops says nothing happens until you approve an item', () => {
    const inbox = section('Resolve stops');
    assert.match(inbox, /proposed reply, hand fix or relabel/);
    assert.match(inbox, /approve \/ edit \/ skip/);
  });

  test('Resolve stops shows how to start it', () => {
    const inbox = section('Resolve stops');
    assert.match(inbox, /`\/factory-resolve-stops`/);
    for (const words of ['factory inbox', 'answer the factory', 'what is the factory waiting for', 'resolve stops'])
      assert.ok(inbox.includes(`"${words}"`), words);
  });

  test('Resolve stops says currentTargetOnly works for both skills', () => {
    assert.match(section('Resolve stops'), /`currentTargetOnly: true` makes `\/factory-resolve-stops` and `\/factory-approve-issues` work only on the target/);
  });
});

describe('screenshots and sentence length', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const README = readFileSync(join(root, 'README.md'), 'utf8');
  const section = (heading) => {
    const start = README.indexOf(`\n## ${heading}\n`);
    assert.ok(start >= 0, heading);
    const end = README.indexOf('\n## ', start + 1);
    return README.slice(start, end < 0 ? undefined : end);
  };

  test('the three GitHub screenshots are gone from the README and docs/img/', () => {
    for (const name of ['pull-request', 'stop-comment', 'explore-writeup']) {
      assert.doesNotMatch(README, new RegExp(`docs/img/${name}\\.png`), name);
      assert.equal(existsSync(join(root, 'docs', 'img', `${name}.png`)), false, name);
    }
    for (const name of ['terminal-run', 'stats'])
      assert.ok(existsSync(join(root, 'docs', 'img', `${name}.png`)), name);
  });

  test('Getting started says in one sentence what setup and checks may reach', () => {
    const start = section('Getting started');
    assert.doesNotMatch(start, /score pad's target/);
    assert.match(start, /^ {3}Setup has network, checks have none[^.\n]*--ignore-scripts[^.\n]*\.$/m);
  });

  test('Use keeps the target choice and the lock in one sentence', () => {
    const use = section('Use');
    const line = use.split('\n').find((l) => l.includes('factory.lock'));
    assert.ok(line, 'lock line');
    assert.match(line, /choose a target/);
    assert.match(line, /already running/);
    assert.equal((use.match(/^- /gm) ?? []).length, 3);
  });

  test('Testing the factory leaves the sandbox note to AGENTS.md', () => {
    assert.doesNotMatch(section('Testing the factory'), /inside an agent sandbox \(no nested bwrap/);
  });

  test('Use says the target choice and the lock in one short sentence', () => {
    const line = section('Use').split('\n').find((l) => l.includes('factory.lock'));
    assert.ok(line, 'lock line');
    for (const part of ['choose a target', 'already running (pid <n>)', 'runs/<target>/factory.lock', 'died'])
      assert.ok(line.includes(part), part);
    assert.equal((line.match(/[.!?](\s|$)/g) ?? []).length, 1, line);
    assert.ok(line.length <= 200, `${line.length} characters`);
  });

  test('the Polling, Conflicts, Worktree, Setup and Port bullets are one line each', () => {
    const run = section('How a run works').split('\n');
    for (const name of ['Polling:', 'Conflicts:', 'Worktree:', 'Setup**', 'Port:']) {
      const at = run.findIndex((l) => l.startsWith(`- **${name}`));
      assert.ok(at >= 0, name);
      assert.match(run[at + 1], /^- \*\*/, `${name} is followed by the next bullet`);
    }
    const polling = run.find((l) => l.startsWith('- **Polling:'));
    assert.match(polling, /`pollSec`/);
    assert.match(polling, /`maxParallel`/);
  });

  test('Confinement and brakes says held-out checks run in a throwaway copy', () => {
    const line = section('Confinement and brakes').split('\n').find((l) => l.includes('**Setup and checks**'));
    assert.match(line, /Held-out checks run in a throwaway copy of the worktree/);
    assert.match(line, /ADR 0009/);
  });

  test('the Git itself bullet has two sentences and keeps what it guards', () => {
    const line = section('Confinement and brakes').split('\n').find((l) => l.includes('**Git itself:**'));
    assert.ok(line, 'Git itself line');
    assert.equal((line.match(/[.!?](\s|$)/g) ?? []).length, 2, line);
    for (const part of ['.git/config', '`origin`', 'replace refs and grafts'])
      assert.ok(line.includes(part), part);
  });
});

describe('length', () => {
  const README = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md'), 'utf8');
  const section = (heading) => {
    const start = README.indexOf(`\n## ${heading}\n`);
    assert.ok(start >= 0, heading);
    const end = README.indexOf('\n## ', start + 1);
    return README.slice(start, end < 0 ? undefined : end);
  };
  const count = (text, re) => (text.match(re) ?? []).length;

  test('the README is at most 350 lines', () => {
    const lines = README.split('\n').length - (README.endsWith('\n') ? 1 : 0);
    assert.ok(lines <= 350, `${lines} lines`);
  });

  test('the terminal screenshot has no text stand-in any more', () => {
    assert.doesNotMatch(README, /Until the screenshot is there/);
    assert.doesNotMatch(README, /```text/);
  });

  test('the gate is explained only under How a run works', () => {
    assert.equal(count(README, /scores how clear the issue is/g), 0);
    assert.equal(count(README, /from 0 to 100/g), 1);
    assert.match(section('How a run works'), /from 0 to 100/);
  });

  test('the auto-merge rules are written out only under How a run works', () => {
    assert.equal(count(README, /gh pr merge --squash --auto/g), 1);
    assert.match(section('How a run works'), /gh pr merge --squash --auto/);
    assert.doesNotMatch(README.slice(0, README.indexOf('## A day with the factory')), /small, simple, cleanly reviewed/);
  });

  test('the brakes are listed only under Confinement and brakes', () => {
    assert.doesNotMatch(section('How a run works'), /Changed workflow files stop the push/);
    assert.match(section('How a run works'), /\*\*Brakes:\*\*.*Confinement and brakes/);
    const brakes = section('Confinement and brakes');
    for (const part of ['attribution lines', 'Co-Authored-By', 'testSupport', '.only', 'draft', 'git ls-remote'])
      assert.ok(brakes.includes(part), part);
  });

  test('the label state diagram and the two stopping words are gone', () => {
    assert.doesNotMatch(README, /stateDiagram-v2/);
    assert.doesNotMatch(README, /Two words for two kinds of stopping/);
    assert.doesNotMatch(section('Use'), /A day with the factory/);
  });

  test('Statistics says what it prints in a few sentences', () => {
    const stats = section('Statistics');
    assert.match(stats, /only reads from GitHub/);
    assert.match(stats, /`other:`/);
    assert.doesNotMatch(stats, /Revert "<title>"/);
  });
});

describe('plain words and real links', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const README = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const section = (heading) => {
    const start = README.indexOf(`\n## ${heading}\n`);
    assert.ok(start >= 0, heading);
    const end = README.indexOf('\n## ', start + 1);
    return README.slice(start, end < 0 ? undefined : end);
  };

  test('the README says "stop", and "parked:" only once, under When it stops', () => {
    const parks = [...README.matchAll(/\bpark\w*:?/gi)].map((m) => m[0]);
    assert.deepEqual(parks, ['parked:']);
    assert.match(section('When it stops (`agent:needs-human`)'), /⏸ `parked:`/);
  });

  test('every relative Markdown link points to a file or folder in the repo', () => {
    const links = [...README.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1])
      .filter((href) => !/^([a-z]+:|#)/i.test(href))
      .map((href) => href.split('#')[0]);
    for (const href of links) assert.ok(existsSync(join(ROOT, href)), href);
    for (const path of ['SECURITY.md', '.github/ISSUE_TEMPLATE/agent-task.md', 'LICENSE', 'docs/superpowers/', 'docs/releasing.md'])
      assert.ok(README.includes(`[\`${path}\`](${path})`), path);
  });

  test('the first screen says there is nothing to npm install and has no marketing sentence', () => {
    const firstScreen = README.slice(0, README.indexOf('## Getting started'));
    assert.match(firstScreen, /nothing to `npm install`/);
    assert.doesNotMatch(firstScreen, /strategic work/);
  });
});

test('the targets table documents testFiles and its default', () => {
  assert.equal(config.testFiles, null);
  assert.match(README, /^\| `testFiles` — .*Default `null`: off\..*`\[\['node', \['--test', '\{files\}'\]\]\]` \|$/m);
});

describe('easy to scan', () => {
  const README = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md'), 'utf8');
  const section = (heading) => {
    const start = README.indexOf(`\n## ${heading}\n`);
    assert.ok(start >= 0, heading);
    const end = README.indexOf('\n## ', start + 1);
    return README.slice(start, end < 0 ? undefined : end);
  };

  test('the Auto-merge bullet is followed by exactly six indented conditions', () => {
    const run = section('How a run works').split('\n');
    const at = run.findIndex((l) => l.startsWith('- **Auto-merge:**'));
    assert.ok(at >= 0, 'Auto-merge bullet');
    let n = 0;
    while (run[at + 1 + n]?.startsWith('  - ')) n++;
    assert.equal(n, 6);
    assert.doesNotMatch(run[at + 1 + n], /^\s*- /, 'no seventh condition');
  });

  test('the target example says setup has network and checks have none', () => {
    const lines = section('Getting started').split('\n');
    const setup = lines.find((l) => /^\s+setup: /.test(l));
    const checks = lines.find((l) => /^\s+checks: /.test(l));
    assert.ok(setup && checks, 'setup and checks lines');
    assert.match(setup, /\/\/ with network\b[^\n]*$/);
    assert.match(checks, /\/\/ without network\b[^\n]*$/);
  });

  test('Resolve stops has numbered install steps 1, 2 and 3', () => {
    const inbox = section('Resolve stops');
    for (const n of [1, 2, 3]) assert.match(inbox, new RegExp(`^${n}\\. `, 'm'), `${n}.`);
  });
});

describe('containment smoke', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const smoke = readFileSync(join(here, '..', 'smoke', 'containment.mjs'), 'utf8');
  const agents = readFileSync(join(here, '..', 'AGENTS.md'), 'utf8');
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
  const start = README.indexOf('\n## Startup warnings\n');
  const warnings = README.slice(start, README.indexOf('\n## ', start + 1));

  test('Startup warnings lists the target-drift and the setup network warning', () => {
    const setup = setupNetworkWarning({ target: '<name>', setup: [['npm', ['ci']]] });
    assert.ok(warnings.includes(`- \`\` warning: ${setup} \`\` — `), 'setup network warning');
    const [drift] = driftWarnings({ target: '<name>', baseBranch: 'main', testDirs: ['spec/'] }, () => false);
    assert.ok(warnings.includes(`- \`\` warning: ${drift} \`\` — `), 'drift warning');
  });
});

test('the README tells about the live footer, the long-step lines and k to stop a session', () => {
  const howItWorks = README.slice(at('## How a run works'), at('## When it stops'));
  assert.match(howItWorks, /\*\*Live footer:\*\*/);
  assert.match(howItWorks, /⏳ 2m on:/);
  assert.match(howItWorks, /`k`/);
  const stops = README.slice(at('## When it stops'), at('## Targets'));
  assert.match(stops, /^\| stopped by you \|/m);
});

test('the command ceiling and idle limit are in the settings table with their defaults', () => {
  for (const key of ['commandMaxMin', 'sessionIdleMin'])
    assert.match(README, new RegExp(`^\\| \`${key}\` \\| ${config[key]} \\|`, 'm'), key);
});

test('the When it stops table tells a stuck session from a long one', () => {
  assert.match(README, /^\| no new step for /m);
});

describe('factory approve issues: priority and effort', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const SKILL = readFileSync(join(ROOT, 'factory-approve-issues', 'SKILL.md'), 'utf8');
  const at = (text) => { const i = SKILL.indexOf(text); assert.ok(i >= 0, text); return i; };

  test('the README says the approve skill sorts by priority and effort and rates the missing ones', () => {
    const line = README.split('\n').find((l) => l.includes('/factory-approve-issues') && /Priority/.test(l));
    assert.ok(line, 'a README line on Priority and Effort');
    assert.match(line, /Effort/);
    assert.match(line, /missing/);
  });

  test('the skill rates the ready issues that miss a value in one table, before the walk-through', () => {
    assert.ok(at('. Rate priority and effort') < at('. Read one issue'), 'rating comes before the walk-through');
    assert.match(SKILL, /one table/);
    assert.match(SKILL, /one-line reason/);
    assert.match(SKILL, /never overwrite/i);
    assert.match(SKILL, /approves no work/);
  });

  test('the skill says how to set a field value and how to find its id', () => {
    assert.ok(SKILL.includes("gh api -X POST repos/<repo>/issues/<n>/issue-field-values -H 'X-GitHub-Api-Version: 2026-03-10' --input -"));
    assert.ok(SKILL.includes('{"issue_field_values":[{"field_id":<id>,"value":"High"}]}'));
    assert.match(SKILL, /fullDatabaseId/);
    assert.match(SKILL, /issueFields/);
  });

  test('the skill walks the ready list in priority order and copes with a repo without the fields', () => {
    assert.match(SKILL, /`priority` and `effort`/);
    assert.match(SKILL, /in that order/);
    assert.match(SKILL, /without the fields/);
  });
});

test('How a run works and When it stops say the same about the usage limit: a wait, not a stop', () => {
  const howItWorks = README.slice(at('## How a run works'), at('## When it stops'));
  const stops = README.slice(at('## When it stops'), at('## Targets'));
  assert.match(howItWorks, /\*\*Usage limit:\*\*.*`usage limit reached; waiting until <date and time>`/);
  assert.match(stops, /usage limit.*no `agent:needs-human`.*waits for the reset/i);
  assert.doesNotMatch(stops, /^\| timed out \/ max_turns \/ usage limit/m);
  assert.doesNotMatch(stops, /Nothing is ever retried on its own/);
});

describe('factory approve issues: sharpen first', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const SKILL = readFileSync(join(ROOT, 'factory-approve-issues', 'SKILL.md'), 'utf8');
  const at = (text) => { const i = SKILL.indexOf(text); assert.ok(i >= 0, text); return i; };

  test('the skill names the sections a sharpened issue has and how acceptance criteria are written', () => {
    const part = SKILL.slice(at('## Sharpen an issue'));
    for (const name of ['## Problem', '## What to build', '## Acceptance criteria', '## Tests that change', '## Protected files that change'])
      assert.ok(part.includes(`\`${name}\``), name);
    assert.match(part, /check a test can make/);
    assert.match(part, /at most one failure case/);
  });

  test('the skill reads the code read-only before drafting', () => {
    const part = SKILL.slice(at('## Sharpen an issue'));
    assert.match(part, /read-only/);
    assert.ok(part.indexOf('Read the code') >= 0 && part.indexOf('Read the code') < part.indexOf('Draft the'), 'reading comes before drafting');
  });

  test('the skill checks the draft against the issue and comments before showing it', () => {
    const part = SKILL.slice(at('## Sharpen an issue'));
    assert.ok(part.indexOf('Check the draft') > part.indexOf('Draft the'), 'the check comes after drafting');
    assert.match(part, /the issue, its comments or the code/);
    assert.match(part, /remove it, or turn it into a question for the owner/);
  });
});

test('the gate text says a score of 1 stops the run', () => {
  assert.match(README, /\*\*The gate:\*\*[^\n]*three scores[^\n]*is 1 whatever the confidence/);
});

describe('factory skills change labels and bodies with gh api', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const read = (name) => readFileSync(join(ROOT, name, 'SKILL.md'), 'utf8');

  test('neither skill uses gh issue edit or gh pr edit, and each says why', () => {
    for (const name of ['factory-resolve-stops', 'factory-approve-issues']) {
      const skill = read(name);
      assert.doesNotMatch(skill, /gh (issue|pr) edit/, name);
      assert.match(skill, /classic project cards/, name);
    }
  });

  test('resolve stops removes agent:needs-human with a REST DELETE', () => {
    assert.ok(read('factory-resolve-stops').includes('gh api -X DELETE repos/<repo>/issues/<n>/labels/agent:needs-human'));
  });

  test('resolve stops writes out the relabel as gh api calls', () => {
    const skill = read('factory-resolve-stops');
    const relabel = skill.slice(skill.indexOf('- **Relabel:**'));
    assert.ok(relabel.includes("gh api repos/<repo>/issues/<n>/labels -f 'labels[]=agent:implement'"));
    assert.ok(relabel.includes('gh api -X DELETE repos/<repo>/issues/<n>/labels/agent:explore'));
    assert.ok(relabel.includes('gh api -X DELETE repos/<repo>/issues/<n>/labels/agent:needs-human'));
  });

  test('approve issues replaces the body with PATCH and adds the label with gh api', () => {
    const skill = read('factory-approve-issues');
    assert.ok(skill.includes('gh api -X PATCH repos/<repo>/issues/87 -F body=@<file>'));
    assert.ok(skill.includes("gh api repos/<repo>/issues/87/labels -f 'labels[]=agent:implement'"));
    assert.ok(skill.includes("gh api repos/<repo>/issues/<n>/labels -f 'labels[]=agent:implement'"));
  });
});
