// Triage lanes: new contract, schema migration, declared domain, secrets; and no over-triage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeFixture, runCli } from './helpers.js';

const root = makeFixture({
  files: { 'src/services/remote-shell.js': 'export const connect = (ssh) => ssh({ privateKey: process.env.SSH_PRIVATE_KEY, vaultKey: process.env.VAULT_KEY });\n' },
});
runCli(root, ['map', 'build']);

const D = '[decided: Sam, 2026-01-05, D1]';
function triage(target, { type = 'feature', domain = 'backend', contract = [], compat = [] } = {}) {
  const table = ['## Contract', '', '| Name | Type | Nullable | Example | Change | Tag |', '|---|---|---|---|---|---|',
    ...contract.map(([name, kind]) => `| \`${name}\` | ${kind} | no | 1 | add | ${D} |`), ''];
  writeFileSync(join(root, 'goal.md'), ['# Goal: sample', '', '## Change type and size', '', `- Change type: ${type} ${D}`, `- Domain: ${domain} ${D}`, '',
    ...(contract.length ? table : []), '## Consumers', '', `- none [verified: factory impact ${target} --json]`, '',
    '## Compatibility', '', `- Class: additive ${D}`, ...compat.map((x) => `- ${x} ${D}`), ''].join('\n'));
  const res = runCli(root, ['triage', 'goal.md', '--json']);
  assert.equal(res.code, 0, res.out);
  return JSON.parse(res.out);
}
const PLAIN = 'src/events/listeners.js';

test('a new public contract in the Contract table is lane 3', () => {
  const t = triage(PLAIN, { contract: [['POST /api/widgets', 'route']] });
  assert.equal(t.lane, 3, t.reasons.join('; '));
});

test('a declared schema migration that adds a table is lane 3', () => {
  const t = triage(PLAIN, { compat: ['Migration: add-only, new table'] });
  assert.equal(t.lane, 3, t.reasons.join('; '));
});

test('every section the Domain names is counted, not only the impact target', () => {
  const t = triage(PLAIN, { domain: 'api, backend, ui' });
  for (const s of ['api', 'backend', 'ui']) assert.ok(t.reviewers.routed.includes(s), `${s} not counted: ${t.reviewers.routed}`);
  assert.ok(t.lane >= 2, t.reasons.join('; '));
});

test('a change to a file that reads an SSH private key or vault key gets the security reviewer', () => {
  const t = triage('src/services/remote-shell.js');
  assert.ok(t.reviewers.forced_by_risk.some((f) => f.reviewer === 'security'), t.reasons.join('; '));
});

test('guard: a one-file text change with no consumers stays lane 0 with no risk reviewer', () => {
  const t = triage(PLAIN, { type: 'text' });
  assert.deepEqual([t.lane, t.reviewers.forced_by_risk], [0, []], t.reasons.join('; '));
});
