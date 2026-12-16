// `factory intake check <goal.md>`: the "clear enough" rules C1-C8 of
// docs/plans/factory-intake-plan.md, on the fixture repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeFixture, runCli } from './helpers.js';

const D = '[decided: Ana, 2026-12-16]';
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
    `- A restore makes a new version; it never moves the version back ${D}`,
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
      .replace(`moves the version back ${D}`, 'moves the version back [decided: Ana]'),
  );
  assert.equal(r.code, 1);
  assert.deepEqual(errors(r).filter((e) => e.startsWith('C1')), [
    'C1 line 10: needs exactly one tag ([verified: …], [decided: name, date] or [open: …]); it has none',
    'C1 line 11: needs exactly one tag ([verified: …], [decided: name, date] or [open: …]); it has 2',
    'C1 line 31: still open: is the restore route public?',
    'C1 line 50: [decided: Ana] needs a name and a date (YYYY-MM-DD)',
  ]);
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
  assert.ok(errors(partial).some((e) => /^C3: factory impact src\/services\/history-service\.js src\/services\/tool\.rb is (partial|unknown): add "- Impact is (partial|unknown): <what was confirmed> \[decided: name, date\]" to Consumers$/.test(e)), partial.out);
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

test('C5: every risk tag on a reached section has a decided security row', () => {
  const goal = cleanGoal().replace('| `listHistory` | function | - | - | change | [verified: src/services/history-service.js:3] |', '| `canRead` | function | - | - | change | [verified: src/security/permissions.js:1] |');
  const r = check(goal);
  assert.deepEqual(errors(r).filter((e) => e.startsWith('C5')), ['C5: risk tag "auth" (src/security/permissions.js) is on a reached section: add "- auth: <decision> [decided: name, date]" to Security and privacy']);
  const verified = check(goal.replace('## Security and privacy\n', '## Security and privacy\n\n- auth: [verified: src/security/permissions.js:1] `canRead`\n'));
  assert.ok(errors(verified).includes('C5 line 35: a security row is a decision: tag it [decided: name, date]'), verified.out);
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
