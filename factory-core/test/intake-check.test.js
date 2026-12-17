// `factory intake check <goal.md>`: the "clear enough" rules C1-C9 of
// docs/plans/factory-intake-plan.md, on the fixture repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeFixture, runCli } from './helpers.js';

// A field's decision cites the entry behind it; the entry itself is the person's answer.
const D = '[decided: Ana, 2026-12-16, D1]';
const ENTRY = '[decided: Ana, 2026-12-16]';
const IMPACT = 'factory impact src/services/history-service.js';

const fixture = (() => {
  let root = null;
  return () => {
    if (root) return root;
    root = makeFixture();
    runCli(root, ['map', 'build']);
    return root;
  };
})();

// The clean goal: every file impact links to the history service is a consumer.
function cleanGoal(root = fixture()) {
  const linked = Object.values(JSON.parse(runCli(root, ['impact', 'src/services/history-service.js', '--json']).out).impacted).flat().map((e) => e.file).sort();
  return [
    '# Goal: restore a history entry',
    '',
    '## What we want',
    '',
    'People can undo a change.',
    '',
    '## Change type and size',
    '',
    `- Change type: feature ${D}`,
    `- Size: S ${D}`,
    `- One PR: yes ${D}`,
    '',
    '## Contract',
    '',
    '| Name | Type | Nullable | Example | Change | Tag |',
    '|---|---|---|---|---|---|',
    '| `listHistory` | function | - | - | change | [verified: src/services/history-service.js:3] |',
    `| \`restoreVersion\` | number \\| null | no | \`restoreVersion(2)\` | add | ${D} |`,
    '',
    '## Consumers',
    '',
    ...linked.map((f) => `- ${f} [verified: ${IMPACT}]`),
    '',
    '## Compatibility',
    '',
    `- Class: additive ${D}`,
    '',
    '## Security and privacy',
    '',
    '## Acceptance criteria',
    '',
    `- AC1. When \`restoreVersion\` restores version 2 from 5, the history service shall return version \`6\`. ${D}`,
    `- AC2. If \`restoreVersion\` is given a version that does not exist, then the history service shall return \`null\`. ${D}`,
    '',
    '## Glossary',
    '',
    '- history: `route:/api/history` [verified: src/api/history.js:4] `/history`',
    '',
    '## Facts looked up',
    '',
    '- The history service emits `history.updated` [verified: src/services/history-service.js:6]',
    '',
    '## Decisions',
    '',
    `- D1: Does a restore move the version back? → No: a restore makes a new version ${ENTRY}`,
    '',
  ].join('\n');
}

function check(text, root = fixture()) {
  writeFileSync(join(root, 'goal.md'), text);
  return runCli(root, ['intake', 'check', 'goal.md']);
}
const errors = (r) => r.out.split('\n').filter((l) => l.startsWith('error:')).map((l) => l.replace(/^error:\s+/, ''));
const warnings = (r) => r.out.split('\n').filter((l) => l.startsWith('warning:'));

test('a goal that meets every rule is clear: exit 0, no warnings', () => {
  const r = check(cleanGoal());
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /The goal is clear/);
  assert.deepEqual(warnings(r), []);
});

test('C1: every field has exactly one tag, no [open] is left, and each tag is well formed', () => {
  const r = check(
    cleanGoal()
      .replace(`- Size: S ${D}`, '- Size: S')
      .replace(`- One PR: yes ${D}`, `- One PR: yes ${D} [verified: factory sections]`)
      .replace(`- Class: additive ${D}`, '- Class: additive [open: is the restore route public?]')
      .replace(`makes a new version ${ENTRY}`, 'makes a new version [decided: Ana]'),
  );
  assert.equal(r.code, 1);
  assert.deepEqual(errors(r).filter((e) => e.startsWith('C1')), [
    'C1 line 10: needs exactly one tag ([verified: …], [decided: name, date, D<n>] or [open: …]); it has none',
    'C1 line 11: needs exactly one tag ([verified: …], [decided: name, date, D<n>] or [open: …]); it has 2',
    'C1 line 31: still open: is the restore route public?',
    'C1 line 50: [decided: Ana] needs a name and a date (YYYY-MM-DD)',
  ]);
});

test('C1: a placeholder ({{…}}, TBD) fails in a field, but a logged question, the request and a verified quote stay as written', () => {
  const quoted = cleanGoal()
    .replace('Does a restore move the version back?', 'Should the toast say "Restored {{version}}" or TBD?')
    .replace('emits `history.updated` [verified: src/services/history-service.js:6]', 'emits `history.updated` [verified: src/services/history-service.js:6] `history.updated`')
    .concat(`\n## Request\n\n> Show "Restored {{version}}".\n\n- R1: "Show "Restored {{version}}"." ${ENTRY}\n`);
  assert.equal(check(quoted).code, 0, check(quoted).out);
  const field = cleanGoal().replace(`- Size: S ${D}`, `- Size: {{size}} ${D}`);
  assert.deepEqual(errors(check(field)).filter((e) => e.startsWith('C1')), ['C1 line 10: holds a placeholder (TBD or {{…}})']);
});

test('C2: a path:line must hold its quoted text, and a factory command re-runs and gives the same answer', () => {
  const r = check(
    cleanGoal()
      .replace('history-service.js:3]', 'history-service.js:4]')
      .replace('[verified: src/api/history.js:4] `/history`', '[verified: src/api/missing.js:4] `/history`')
      .replace('emits `history.updated` [verified: src/services/history-service.js:6]', 'emits `history.updated` [verified: src/services/history-service.js:99]\n- The API lives in `src/api` [verified: src/api:1]')
      .replace(`- src/api/history.js [verified: ${IMPACT}]`, '- src/api/history.js [verified: factory init --force]')
      .replace('\n\n## Compatibility', `\n- src/lib/format.js [verified: ${IMPACT}]\n\n## Compatibility`),
  );
  assert.deepEqual(errors(r).filter((e) => e.startsWith('C2')), [
    'C2 line 17: src/services/history-service.js:4 does not hold `listHistory`',
    'C2 line 23: "factory init --force" is not a read-only factory command: only impact, sections, cards, packs, map skips and intake facts are re-run',
    `C2 line 28: "${IMPACT}" does not list src/lib/format.js`,
    'C2 line 43: src/api/missing.js does not exist',
    'C2 line 47: src/services/history-service.js has no line 99',
    'C2 line 48: src/api cannot be read',
  ]);
});

test('C2: factory intake facts --change is a read-only command, re-run like the others', () => {
  const r = check(cleanGoal().replace('\n\n## Decisions', '\n- Adding it is `additive` [verified: factory intake facts restoreVersion --change add:restoreVersion]\n\n## Decisions'));
  assert.equal(r.code, 0, r.out);
});

test('a [verified: path:line] quote may hold backticks, written as a code span with more backticks around it', () => {
  const fact = (q) => cleanGoal().replace('\n\n## Decisions', `\n- The widget calls \`fetchOne\` [verified: src/ui/widget.js:3] ${q}\n\n## Decisions`);
  assert.equal(check(fact('``axios.get(`${BASE}/api/history/${id}`)``')).code, 0);
  assert.deepEqual(errors(check(fact('``axios.post(`${BASE}`)``'))), ['C2 line 47: src/ui/widget.js:3 does not hold `axios.post(`${BASE}`)`']);
});

test('a path with brackets (a file-based route) is one tag, read and re-run whole', () => {
  const root = makeFixture({ files: { 'src/api/[id]/route.js': "import { listHistory } from '../../services/history-service';\nexport const GET = () => listHistory();\n" } });
  runCli(root, ['map', 'build']);
  const r = check(cleanGoal(root).replace('| change | [verified: src/services/history-service.js:3] |', '| change | [verified: src/services/history-service.js:3] |\n| `GET` | function | - | - | change | [verified: src/api/[id]/route.js:2] |'), root);
  assert.equal(r.code, 0, r.out);
});

test('C3: consumers include every file factory impact links to the contract, and a partial answer has a decided row', () => {
  const dropped = check(cleanGoal().replace(`- src/api/history.js [verified: ${IMPACT}]\n`, ''));
  assert.deepEqual(errors(dropped), ['C3: factory impact src/services/history-service.js links 1 file the Consumers do not list: src/api/history.js']);
  // a Ruby file is unread code in this map: the answer for it is unknown
  const root = makeFixture({ files: { 'src/services/tool.rb': 'def tool\n  1\nend\n' } });
  runCli(root, ['map', 'build']);
  const partial = check(cleanGoal(root).replace('| change | [verified: src/services/history-service.js:3] |', '| change | [verified: src/services/history-service.js:3] |\n| `tool` | method | - | - | change | [verified: src/services/tool.rb:1] |'), root);
  assert.ok(errors(partial).some((e) => /^C3: factory impact src\/services\/history-service\.js src\/services\/tool\.rb is (partial|unknown): add "- Impact is (partial|unknown): <what was confirmed> \[decided: name, date, D<n>\]", or "- Impact is \1: <each item it could not read> \[verified: factory impact src\/services\/history-service\.js src\/services\/tool\.rb\]", to Consumers$/.test(e)), partial.out);
});

test('C3: a partial answer may be a fact: [verified: factory impact <the same targets>] naming every item impact could not read', () => {
  const root = makeFixture({ files: { 'src/services/tool.rb': 'def tool\n  1\nend\n' } });
  runCli(root, ['map', 'build']);
  const row = (text, tag) => cleanGoal(root).replace('\n\n## Compatibility', `\n- Impact is partial: ${text} ${tag}\n\n## Compatibility`);
  assert.equal(check(row('`src/services/tool.rb` is Ruby, which the map does not read', `[verified: ${IMPACT}]`), root).code, 0);
  // or as counts per reason, the way factory intake facts prints a long list
  assert.equal(check(row('1 file not fully read (no-extractor-for-language: 1)', `[verified: ${IMPACT}]`), root).code, 0);
  // text mentions counted per folder, and unresolved callers per kind
  const mention = makeFixture({ files: { 'src/services/tool.rb': '# history-service\ndef tool\n  1\nend\n', 'src/services/loader.js': 'export const load = (name) => import(name);\n' } });
  runCli(mention, ['map', 'build']);
  const counts = (text) => check(cleanGoal(mention).replace('\n\n## Compatibility', `\n- Impact is partial: ${text} [verified: ${IMPACT}]\n\n## Compatibility`), mention);
  assert.equal(counts('2 files not fully read (dynamic-import: 1, no-extractor-for-language: 1); 1 caller (dynamic-import: 1); 1 mention (src/services: 1)').code, 0);
  assert.deepEqual(errors(counts('2 files not fully read (dynamic-import: 1, no-extractor-for-language: 1); 1 caller (dynamic-import: 1); 1 mention (src/services: 12)')), [`C3: "- Impact is partial" [verified: ${IMPACT}] does not name 1 item impact could not read: src/services/tool.rb`]);
  assert.deepEqual(errors(check(row('nothing else uses it', `[verified: ${IMPACT}]`), root)), [`C3: "- Impact is partial" [verified: ${IMPACT}] does not name 1 item impact could not read: src/services/tool.rb`]);
  assert.deepEqual(errors(check(row('`tool` is Ruby', '[verified: src/services/tool.rb:1]'), root)), [`C3: ${IMPACT} is partial: add "- Impact is partial: <what was confirmed> [decided: name, date, D<n>]", or "- Impact is partial: <each item it could not read> [verified: ${IMPACT}]", to Consumers`]);
});

test('C3: up to 50 consumers in all, every one is named: a count fails', () => {
  const counted = check(cleanGoal().replace(`- src/ui/history.js [verified: ${IMPACT}]\n- src/ui/widget.js [verified: ${IMPACT}]`, `- section ui: 2 more [verified: ${IMPACT}]`));
  assert.deepEqual(errors(counted), [`C3: "- section ui: 2 more" [verified: ${IMPACT}]: impact leaves 0 file(s) to count in section ui`, `C3: ${IMPACT} links 2 files the Consumers do not list: src/ui/history.js, src/ui/widget.js`]);
});

test('C3: past 50 consumers, the goal names what factory intake facts names (top-ranked, and every test of a target or a direct consumer) and counts the rest per section', () => {
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`src/ui/many/m${String(i).padStart(2, '0')}.js`, "import { listHistory } from '../../services/history-service';\nexport const v = listHistory;\n"]));
  const root = makeFixture({ files: { ...many, 'src/ui/many/m59.test.js': "import { v } from './m59';\ntest('x', () => v);\n" } });
  runCli(root, ['map', 'build']);
  const c = JSON.parse(runCli(root, ['intake', 'facts', 'listHistory', '--json']).out).consumers;
  const rows = [...c.in_repo.map((f) => `- ${f.file} [verified: ${IMPACT}]`), ...c.more.map((m) => `- section ${m.section}: ${m.files} more [verified: ${IMPACT}]`)];
  const r = check(cleanGoal(root).replace(/(## Consumers\n\n)(?:- .*\n)+/, `$1${rows.join('\n')}\n`), root);
  assert.equal(r.code, 0, r.out);
  const test = `- src/ui/many/m59.test.js [verified: ${IMPACT}]\n`;
  assert.ok(rows.join('\n').includes(test.trim()));
  assert.match(errors(check(cleanGoal(root).replace(/(## Consumers\n\n)(?:- .*\n)+/, `$1${rows.join('\n')}\n`.replace(test, '')), root)).join('\n'), /links 1 file the Consumers do not list: src\/ui\/many\/m59\.test\.js/);
});

test('C3: consumers are checked against the files that define the contract names (factory intake facts), not only the seeds the goal chose', () => {
  // `listHistory` is quoted at its import in the route file, the symptom, so impact was seeded there
  const seed = 'factory impact src/api/history.js';
  const linked = Object.values(JSON.parse(runCli(fixture(), ['impact', 'src/api/history.js', '--json']).out).impacted).flat().map((e) => e.file).sort();
  const goal = cleanGoal().replace('[verified: src/services/history-service.js:3]', '[verified: src/api/history.js:3]').replace(/(## Consumers\n\n)(?:- .*\n)+/, `$1${linked.map((f) => `- ${f} [verified: ${seed}]\n`).join('')}`);
  assert.deepEqual(errors(check(goal)), ['C3: factory impact src/api/history.js src/services/history-service.js links 1 file the Consumers do not list: src/events/listeners.js']);
  // a name declared in two files, with no line to say which: both are the contract
  const root = makeFixture({ files: { 'src/lib/legacy.js': 'export function listHistory() {}\n', 'src/ui/legacy-view.js': "import { listHistory } from '@/lib/legacy';\nexport const v = listHistory;\n" } });
  runCli(root, ['map', 'build']);
  const ambiguous = check(cleanGoal(root).replace('| change | [verified: src/services/history-service.js:3] |', `| change | ${D} |`), root);
  assert.deepEqual(errors(ambiguous), ['C3: factory impact src/lib/legacy.js src/services/history-service.js links 1 file the Consumers do not list: src/ui/legacy-view.js']);
  // a name found nowhere is reported, but a missing map entry is not the goal's error
  const unknown = check(cleanGoal().replace('| `listHistory` | function | - | - | change | [verified: src/services/history-service.js:3] |', `| \`listHistory\` | function | - | - | change | [verified: src/services/history-service.js:3] |\n| \`readLedger\` | function | - | - | change | ${D} |`));
  assert.equal(unknown.code, 0, unknown.out);
  assert.deepEqual(warnings(unknown), ['warning: `readLedger` is in neither the map nor the code (factory intake facts), so which file defines it is unknown: tag its contract row [verified: path:line] where it is declared']);
});

test('C4: when factory intake facts --change classes the change breaking, the goal accepts the break, or says how compatibility is kept with a reason read in the code', () => {
  const cmd = 'factory intake facts listHistory --change remove:listHistory';
  const goal = cleanGoal().replace('\n\n## Decisions', `\n- Removing it is \`breaking\` [verified: ${cmd}]\n\n## Decisions`);
  const kept = (line) => goal.replace(`- Class: additive ${D}`, `- Class: additive ${D}\n${line}`);
  const fail = `C4: ${cmd} classes this change breaking, but Compatibility says additive: accept the break ("- Class: breaking" and "- Breaking: <accepted, and how it is versioned> [decided: name, date, D<n>]"), or say how compatibility is kept ("- Compatible: <how> [verified: path:line] \`quote\`")`;
  assert.deepEqual(errors(check(goal)), [fail]);
  assert.deepEqual(errors(check(kept(`- Compatible: additive [verified: ${cmd}]`))), [fail]);
  assert.equal(check(kept('- Compatible: the old name stays exported [verified: src/services/history-service.js:3] `listHistory`')).code, 0);
  assert.equal(check(goal.replace(`- Class: additive ${D}`, `- Class: breaking ${D}\n- Breaking: accepted, shipped as v2 ${D}`)).code, 0);
});

test('C4: a config or migration change says its rollout, supported platforms and versions, and cleanup of what exists', () => {
  const goal = cleanGoal().replace('- Change type: feature', '- Change type: config');
  assert.deepEqual(errors(check(goal)), ['C4: a config or migration change needs "- Rollout: …", "- Platforms: …" and "- Cleanup: …" in Compatibility, each asked or read in the code (missing: Rollout, Platforms, Cleanup)']);
  const rows = goal.replace(`- Class: additive ${D}`, `- Class: additive ${D}\n- Rollout: behind an off-by-default flag ${D}\n- Platforms: Node 20 and 22 ${D}\n- Cleanup: none, nothing is stored ${D}`);
  assert.equal(check(rows).code, 0, check(rows).out);
});

test('C4: a database column, entity field or migration in the Contract or Implementation needs a decided Migration or Breaking row, not bare additive', () => {
  const impl = cleanGoal().replace(`- One PR: yes ${D}`, `- One PR: yes ${D}\n- Implementation: store it in a new database column \`restored_from\` [proposed: Claude, one table]`);
  const fail = 'C4: the goal adds a database column, entity field or migration (Implementation): add "- Migration: <accepted as breaking or not, and how existing data is migrated> [decided: name, date, D<n>]" (or a decided "- Breaking:" row) to Compatibility';
  assert.deepEqual(errors(check(impl)), [fail]);
  assert.equal(check(impl.replace(`- Class: additive ${D}`, `- Class: additive ${D}\n- Migration: not breaking; old rows get null ${D}`)).code, 0);
  const row = cleanGoal().replace('| `restoreVersion` | number \\| null |', '| `restoreVersion` | entity column |');
  assert.deepEqual(errors(check(row)), [fail.replace('(Implementation)', '(Contract)')]);
  const migration = cleanGoal().replace('- Change type: feature', '- Change type: migration');
  assert.ok(errors(check(migration)).includes(fail.replace('(Implementation)', '(Change type)')));
  // a UI table column is no database change
  assert.equal(check(cleanGoal().replace(`- One PR: yes ${D}`, `- One PR: yes ${D}\n- Implementation: a new column in the history table view [proposed: Claude, one file]`)).code, 0);
});

test('C4: compatibility follows the rule table, and a breaking change needs a decided row', () => {
  const removed = check(cleanGoal().replace('| change | [verified: src/services/history-service.js:3]', '| remove | [verified: src/services/history-service.js:3]').replace('| number \\| null | no |', '| string → number | required |'));
  assert.deepEqual(errors(removed).filter((e) => e.startsWith('C4')), [
    'C4: the rule table (AIP-180) makes this change breaking (`listHistory` is removed; `restoreVersion` changes type; `restoreVersion` is a new required input), but Compatibility says additive',
    'C4: a breaking change needs "- Breaking: <accepted or not, and how it is versioned> [decided: name, date]" in Compatibility',
  ]);
  const declared = check(cleanGoal().replace('- Class: additive', '- Class: breaking').replace(`- Class: breaking ${D}`, `- Class: breaking ${D}\n- Breaking: accepted, shipped as v2 of the route ${D}`));
  assert.equal(declared.code, 0, declared.out);
});

test('C5: every risk tag on a reached section has a security row: a decision, or a fact', () => {
  const goal = cleanGoal().replace('| `listHistory` | function | - | - | change | [verified: src/services/history-service.js:3] |', '| `canRead` | function | - | - | change | [verified: src/security/permissions.js:1] |');
  const r = check(goal);
  assert.deepEqual(errors(r).filter((e) => e.startsWith('C5')), ['C5: risk tag "auth" (src/security/permissions.js) is on a reached section: add "- auth: <decision> [decided: name, date, D<n>]", or the fact that the change does not touch it [verified: …], to Security and privacy']);
  // the code can show the change does not touch the risky behaviour: then the row is a fact
  const verified = check(goal.replace('## Security and privacy\n', '## Security and privacy\n\n- auth: `canRead` still runs before every route [verified: src/api/history.js:4] `canRead`\n'));
  assert.deepEqual(errors(verified).filter((e) => e.startsWith('C5')), []);
});

test('C6: 1 to 7 criteria, each EARS with one shall, a literal, a contract or section named, failure cases for outside input, amounts with decimals', () => {
  const ac = (n, s) => `- AC${n}. ${s} ${D}`;
  const goal = (lines) => cleanGoal().replace(/- AC1\.[^\n]*\n- AC2\.[^\n]*/, lines.join('\n'));
  const r = check(
    goal([
      ac(1, 'The restore is quick and `restoreVersion` works.'),
      ac(2, 'If `restoreVersion` fails, the history service shall return `null`.'),
      ac(3, 'When `restoreVersion` runs, the history service shall return the new version and shall log `6`.'),
      ac(4, 'When `restoreVersion` runs, the history service shall return the new version.'),
      ac(5, 'When a restore runs, the history service shall return `6`.'),
      ac(6, 'When `GET /api/restore` is called, the history service shall return `200`. Covers: `GET /api/restore`, section:nowhere.'),
      ac(7, 'When `restoreVersion` sends 1.5 ETH, the wallet shall show `1.5 ETH`.'),
    ]).replace('| add | [decided', '| add | [decided').replace('\n\n## Consumers', `\n| \`GET /api/restore\` | route | - | - | add | ${D} |\n\n## Consumers`),
  );
  assert.deepEqual(errors(r).filter((e) => e.startsWith('C6')), [
    'C6 AC1: does not match an EARS pattern (The/When/While/Where/If … then … <subject> shall <response>): it has no "shall"',
    'C6 AC2: "If" needs ", then" before the subject',
    'C6 AC3: has 2 "shall": one criterion, one response',
    'C6 AC4: names no literal expected value after "shall" (a number, `code`, "text", null, true/false), nor an Expect: part',
    'C6 AC5: names no contract row or section id (a contract name in the text, or Covers: `name`, section:<id>)',
    'C6 AC6: Covers names "section:nowhere", which is neither a contract row nor a section id',
    'C6 AC7: an amount (1.5 ETH) must name its asset and decimals',
    'C6 AC6: takes outside input (`GET /api/restore`) but no "If … then" criterion on it says what happens when that input is wrong',
  ]);
  const none = check(goal([]));
  assert.ok(errors(none).includes('C6: 0 acceptance criteria; a goal has 1 to 7'), none.out);
  const eight = check(goal(Array.from({ length: 8 }, (_, i) => ac(i + 1, 'When `restoreVersion` runs, the history service shall return `6`.'))));
  assert.ok(errors(eight).includes('C6: 8 acceptance criteria; a goal has 1 to 7 (more means more than one PR: split it)'), eight.out);
});

test('C6: a [verified] tag in a criterion, with its quote, is not part of Covers', () => {
  const r = check(cleanGoal().replace(/- AC1\. [^\n]*/, '- AC1. When a restore runs, the history service shall return version `6`. Covers: `listHistory`. [verified: src/services/history-service.js:3] `listHistory`'));
  assert.equal(r.code, 0, r.out);
});

test('C6: a criterion may cover a section id from factory/sections.json', () => {
  const r = check(cleanGoal().replace(/- AC1\. [^\n]*/, `- AC1. When a restore runs, the history service shall return version \`6\`. Covers: section:backend. ${D}`));
  assert.equal(r.code, 0, r.out);
});

test('C7: every glossary term resolves to a map id or is marked new', () => {
  const r = check(cleanGoal().replace('- history: `route:/api/history` [verified: src/api/history.js:4] `/history`', `- history: \`route:/api/history\` [verified: src/api/history.js:4] \`/history\`\n- ledger: \`table:ledger\` ${D}\n- snapshot: new ${D}\n- blank: ${D}`));
  assert.deepEqual(errors(r), [
    'C7 line 43: "ledger" maps to "table:ledger", which is not in the map (a file, or an id like route:/x, table:x, env:X) and is not marked new',
    'C7 line 45: "blank" maps to "", which is not in the map (a file, or an id like route:/x, table:x, env:X) and is not marked new',
  ]);
});

test('C8: one PR, and the change type is one of the plan\'s', () => {
  const r = check(cleanGoal().replace('- One PR: yes', '- One PR: no, split into the route and the UI').replace('- Change type: feature', '- Change type: rewrite'));
  assert.deepEqual(errors(r), [
    'C8: Change type must be one of feature, fix, refactor, config, security, migration',
    'C8: One PR is "no, split into the route and the UI": a goal is one PR; split it and check each part',
  ]);
});

test('C9: every [decided] tag cites a Decisions entry (D<n>) or a Request quote (R<n>) by the same person, and each entry is well formed', () => {
  const text = cleanGoal()
    .replace(`- Size: S ${D}`, `- Size: S ${ENTRY}`)
    .replace(`- One PR: yes ${D}`, '- One PR: yes [decided: Ana, 2026-12-16, D7]')
    .replace(`- Class: additive ${D}`, '- Class: additive [decided: Bo, 2026-12-16, D1]')
    .replace(/(- AC2\. .*?)\[decided: [^\]]+\]/, '$1[decided: Ana, 2026-12-16, R1]')
    .replace(`version ${ENTRY}`, `version ${ENTRY}\n- D2: Who may restore? → ${ENTRY}\n- Restores are cheap ${ENTRY}\n- D1: Is a restore logged? → Yes ${ENTRY}`)
    .concat(`\n## Request\n\n> People can undo a change.\n\n- R1: "People can undo a change." ${ENTRY}\n- R2: people can undo ${ENTRY}\n`);
  const at = (s) => text.split('\n').findIndex((l) => l.includes(s)) + 1;
  assert.deepEqual(errors(check(text)), [
    `C9 line ${at('- D2:')}: a Decisions entry is "D<n>: <question> → <answer>", with an answer`,
    `C9 line ${at('Restores are cheap')}: a Decisions entry is "D<n>: <question> → <answer>", with an answer`,
    `C9 line ${at('Is a restore logged')}: D1 is numbered twice`,
    `C9 line ${at('- R2:')}: a Request entry is R<n>: "<the requester's words, quoted>"`,
    `C9 line ${at('- Size:')}: [decided: Ana, 2026-12-16] cites no decision: add the D<n> of its ## Decisions entry, or the R<n> of the ## Request line that states it`,
    `C9 line ${at('- One PR:')}: cites D7, which is not in ## Decisions`,
    `C9 line ${at('- Class:')}: cites D1, which Ana decided, not Bo`,
  ]);
});

test('C9: ## Request holds the request as given ("> " lines), and each R<n> quotes it word for word', () => {
  const goal = (request, quote) => cleanGoal().replace(/(- AC2\. .*?)\[decided: [^\]]+\]/, '$1[decided: Ana, 2026-12-16, R1]').concat(`\n## Request\n\n${request}- R1: "${quote}" ${ENTRY}\n`);
  const request = '> Let people undo a change: a "restore" makes\n> a new version.\n\n';
  // word for word, across the request's line breaks, inner quotes included
  assert.equal(check(goal(request, 'a "restore" makes a new version.')).code, 0);
  const text = goal(request, 'a restore creates a new version');
  const at = text.split('\n').findIndex((l) => l.startsWith('- R1:')) + 1;
  assert.deepEqual(errors(check(text)), [`C9 line ${at}: R1 is not the request's words: "a restore creates a new version" is not in the request as given`]);
  assert.deepEqual(errors(check(goal('', 'a restore makes a new version.'))), ['C9: ## Request has R<n> lines but not the request as given: put it first, word for word, as "> " lines']);
});

test('C9: a [decided] tag may not cite an answer that declines its question, unless the entry records the delegated choice ("so: <option>")', () => {
  const refused = `- D2: Who may restore? → That is not one of my decisions; use your recommendation. ${ENTRY}`;
  const text = cleanGoal().replace(`- Class: additive ${D}`, '- Class: additive [decided: Ana, 2026-12-16, D2]').replace(/(- D1: .*)$/m, `$1\n${refused}`);
  const at = text.split('\n').findIndex((l) => l.startsWith('- Class:')) + 1;
  assert.deepEqual(errors(check(text)), [`C9 line ${at}: cites D2, whose answer declines the question ("not one of my decisions") and records no "so: <option>": ask again in other words, or leave the field [open]`]);
  assert.equal(check(text.replace('recommendation.', 'recommendation.; so: anyone who can edit')).code, 0);
});

test('C9: an agreed goal holds no "still open", "open point" or "TBD" text anywhere, the request aside', () => {
  const agreed = cleanGoal().replace('# Goal: restore a history entry\n', '# Goal: restore a history entry\n\n- Status: agreed\n');
  const hidden = agreed.replace('People can undo a change.', 'People can undo a change. Still open: may a restore be undone? The rest is TBD.').concat('\n## Request\n\n> keep the open points TBD\n');
  const at = hidden.split('\n').findIndex((l) => l.startsWith('People can undo')) + 1;
  assert.deepEqual(errors(check(hidden)), [`C9 line ${at}: the goal is agreed, but "Still open" is left here: settle it (a decision, or a fact), or set Status: draft and tag the field [open]`]);
  assert.equal(check(hidden.replace('Status: agreed', 'Status: draft')).code, 0);
  // a logged question is quoted as asked, and what is out of scope is not open: only answers and agreed fields count
  const quoted = agreed.replace('→ No: a restore', '(is undo of undo still open?) → No: a restore').replace('## Change type and size', '## Not in this goal\n\n- Undoing a restore stays an open point for later.\n\n## Change type and size');
  assert.equal(check(quoted).code, 0, check(quoted).out);
  const answer = agreed.replace('→ No: a restore makes a new version', '→ TBD');
  assert.deepEqual(errors(check(answer)).filter((e) => e.startsWith('C9')), [`C9 line ${answer.split('\n').findIndex((l) => l.startsWith('- D1:')) + 1}: the goal is agreed, but "TBD" is left here: settle it (a decision, or a fact), or set Status: draft and tag the field [open]`]);
  // the template's heading is not an open point
  assert.equal(check(agreed.replace('People can undo a change.', 'People can undo a change.\n\n## Open points settled during discussion\n\n- None.')).code, 0);
});

test('C1/C9: a clear request may leave ## Decisions empty, or say "None asked"', () => {
  const clear = cleanGoal().replaceAll(D, '[decided: Ana, 2026-12-16, R1]').replace(/- D1: .*\n/, '- None asked: the request states every choice.\n')
    .replace('## What we want', '- Request: clear\n\n## What we want').concat(`\n## Request\n\n> People can undo a change.\n\n- R1: "People can undo a change." ${ENTRY}\n`);
  for (const goal of [clear, clear.replace(/- None asked.*\n/, '')]) {
    const r = check(goal);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(warnings(r), []);
  }
});

test('[proposed: <who>, <why>] is accepted on Change type, Size, One PR and Implementation only, the values the agent estimates for the human to review', () => {
  const P = '[proposed: Claude, one service file]';
  const ok = cleanGoal().replace(`- Change type: feature ${D}`, `- Change type: feature ${P}\n- Implementation: restores in batches of 100 ${P}`).replace(`- Size: S ${D}`, `- Size: S ${P}`).replace(`- One PR: yes ${D}`, `- One PR: yes ${P}`);
  assert.equal(check(ok).code, 0, check(ok).out);
  const bad = ok.replace(`- Class: additive ${D}`, `- Class: additive ${P}`).replace(`- Size: S ${P}`, '- Size: S [proposed: Claude]');
  const at = (s) => bad.split('\n').findIndex((l) => l.startsWith(s)) + 1;
  assert.deepEqual(errors(check(bad)), [
    `C1 line ${at('- Size:')}: [proposed: Claude] needs who proposes it and why: [proposed: <who>, <why>]`,
    `C1 line ${at('- Class:')}: [proposed] is only for Change type, Size, One PR and Implementation; this field needs [verified], [decided] or [open]`,
  ]);
});

test('a missing section is reported under its rule, never skipped', () => {
  const r = check(cleanGoal().replace(/## Compatibility\n\n[^\n]*\n/, ''));
  assert.deepEqual(errors(r), ['C4: the goal has no "## Compatibility" section']);
});

test('warnings never block: vague and escape words, adjectives with no fit criterion, pronoun subjects; [accepted: reason] silences a line', () => {
  const r = check(cleanGoal().replace('the history service shall return version `6`.', 'it shall return version `6` where possible, and stay fast.'));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(warnings(r), [
    'warning: AC1: escape clause "where possible" (INCOSE R8): fix it or mark the line [accepted: reason]',
    'warning: AC1: "fast" has no fit criterion (a baseline, a target with a unit, a percentile and the command that measures it) (Volere)',
    'warning: AC1: the subject "it" is a pronoun (INCOSE R24): name the thing',
  ]);
  const accepted = check(cleanGoal().replace('the history service shall return version `6`.', 'it shall return version `6` where possible. [accepted: the owner wants best effort]'));
  assert.deepEqual(warnings(accepted), []);
});

test('a goal marked "Request: vague" with no Decisions warns; a Consumers section warns over 50 lines and fails over 100', () => {
  const vague = check(cleanGoal().replace('## What we want', '- Request: vague\n\n## What we want').replace(/## Decisions\n\n- D1:.*\n/, '## Decisions\n'));
  assert.ok(warnings(vague).includes('warning: the request is marked vague but ## Decisions is empty: walk the decision checklist and ask what the code cannot answer'), vague.out);
  const long = check(cleanGoal().replace('\n## Compatibility', `${`- docs/api.md [verified: ${IMPACT}]\n`.repeat(50)}\n## Compatibility`));
  assert.ok(warnings(long).includes('warning: ## Consumers has 56 lines: name what factory intake facts names, and count the rest as "- section <id>: <n> more"'), long.out);
  const longer = check(cleanGoal().replace('\n## Compatibility', `${`- docs/api.md [verified: ${IMPACT}]\n`.repeat(95)}\n## Compatibility`));
  assert.deepEqual(errors(longer), ['C3: ## Consumers has 101 lines, past 100: name what factory intake facts names, and count the rest as "- section <id>: <n> more"']);
});
