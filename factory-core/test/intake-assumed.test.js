// `factory intake check`: agent defaults ([assumed]), the question budget and a bounded Consumers list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeFixture, runCli } from './helpers.js';

const D = '[decided: Ana, 2026-12-16, D1]';
const NAMES = ['alpha', 'bravo', 'charlie', 'delta'];
const TARGETS = NAMES.map((n) => `src/services/flat/${n}.js`);
const imports = NAMES.map((n) => `import { ${n} } from './${n}';\n`).join('');
const files = {
  ...Object.fromEntries(NAMES.map((n) => [`src/services/flat/${n}.js`, `export function ${n}() {}\n`])),
  'src/services/flat/hub.js': `${imports}export function hub() { return [${NAMES}]; }\n`,
  ...Object.fromEntries(Array.from({ length: 79 }, (_, i) => [`src/services/flat/s${i}.js`, `import { hub } from './hub';\nexport const v${i} = hub();\n`])),
};
const root = makeFixture({ files });
runCli(root, ['map', 'build']);
const facts = JSON.parse(runCli(root, ['intake', 'facts', ...NAMES, '--json']).out).consumers;
const cite = `[verified: factory impact ${TARGETS.join(' ')}]`;
const rows = [...facts.in_repo.map((f) => `- ${f.file} ${cite}`), ...facts.more.map((m) => `- section ${m.section}: ${m.files} more ${cite}`)];
const goal = [
  '# Goal: tune the helpers', '- Request: clear', '## Change type and size', `- Change type: feature ${D}`, `- One PR: yes ${D}`,
  '## Contract', '| Name | Type | Nullable | Example | Change | Tag |', '|---|---|---|---|---|---|',
  ...NAMES.map((n, i) => `| \`${n}\` | function | - | - | change | [verified: ${TARGETS[i]}:1] |`),
  '## Consumers', ...rows, '## Compatibility', `- Class: additive ${D}`, '## Security and privacy',
  '## Acceptance criteria', `- AC1. When \`alpha\` runs, the helper shall return \`1\`. ${D}`,
  '## Decisions', '- D1: What should it return? → one [decided: Ana, 2026-12-16]', '',
].join('\n');

function check(text) {
  writeFileSync(join(root, 'goal.md'), text);
  const r = runCli(root, ['intake', 'check', 'goal.md']);
  return { ...r, lines: r.out.split('\n').filter((l) => /^(error|warning):/.test(l)) };
}

test('a reversible outcome row marked [assumed] passes with no decision', () => {
  const r = check(goal.replace('## Decisions', '- AC2. When `bravo` runs, the helper shall return `2`. [assumed: 2, matches alpha]\n## Decisions'));
  assert.equal(r.code, 0, r.out);
});

test('[assumed] on an auth, pii, secrets or tenant row fails', () => {
  const keys = ['auth', 'pii', 'secrets', 'tenant'];
  const text = goal.replace('## Security and privacy', ['## Security and privacy', ...keys.map((k) => `- ${k}: unchanged [assumed: unchanged, likely]`)].join('\n'));
  const r = check(text);
  assert.equal(r.code, 1, r.out);
  for (const k of keys) {
    const n = text.split('\n').findIndex((l) => l.startsWith(`- ${k}:`)) + 1;
    assert.ok(r.lines.some((l) => l.startsWith('error:') && new RegExp(`line ${n}\\b|\\b${k}\\b`).test(l)), `${k}: ${r.out}`);
  }
});

test('a clear request with more than one asked decision is told about the question budget', () => {
  const r = check(`${goal}- D2: Which colour? → red [decided: Ana, 2026-12-16]\n`);
  assert.ok(r.lines.some((l) => /question budget/i.test(l)), r.out);
  assert.doesNotMatch(check(goal).out, /question budget/i);
});

test('80 flat siblings and 4 targets: at most 50 named consumers, and a dropped target is named', () => {
  const named = rows.filter((l) => !l.startsWith('- section ')).length;
  assert.ok(named <= 50, `${named} named consumer rows`);
  const r = check(goal);
  assert.equal(r.code, 0, r.out);
  const dropped = check(goal.replaceAll(cite, cite.replace(` ${TARGETS[3]}`, '')));
  assert.equal(dropped.code, 1, dropped.out);
  assert.ok(dropped.lines.some((l) => l.startsWith('error:') && l.includes(TARGETS[3]) && /target/i.test(l)), dropped.out);
});
