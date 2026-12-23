// `factory locate`, outcome: a new migration lands in a migration folder found by content, not by its name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { git, commitAll, tempDir, writeFiles, runCli } from './helpers.js';

const D = '[decided: Ana, 2026-12-16, D1]';

test('locate migrations: a new table is placed in a drizzle-style folder of the app, and plan owns it', () => {
  const root = tempDir('migrate-');
  git(root, 'init', '-q', '-b', 'main');
  for (const [k, v] of [['user.email', 'test@example.com'], ['user.name', 'Test'], ['commit.gpgsign', 'false']]) git(root, 'config', k, v);
  writeFiles(root, {
    'package.json': { name: 'mono', private: true, workspaces: ['apps/*'] },
    'apps/web/package.json': { name: 'web', private: true, dependencies: { react: '18.0.0', 'drizzle-orm': '0.30.0' } },
    'apps/web/src/ui/Parcels.tsx': 'export const Parcels = () => <ul />;\n',
    'apps/web/drizzle/0001_init.sql': 'CREATE TABLE parcel (id integer PRIMARY KEY);\n',
    'apps/web/drizzle/0002_x.sql': 'ALTER TABLE parcel ADD COLUMN kind text;\n',
    'apps/web/drizzle/meta/_journal.json': { version: '5', dialect: 'pg', entries: [{ idx: 0, tag: '0001_init' }, { idx: 1, tag: '0002_x' }] },
  });
  commitAll(root, 'initial');
  const s = runCli(root, ['setup']);
  assert.ok([0, 3].includes(s.code), s.out);
  const target = 'apps/web/src/ui/Parcels.tsx';
  writeFiles(root, { 'goal.md': ['# Goal: parcel notes', '', '## Change type and size', '', `- Change type: feature ${D}`,
    `- Implementation: adds a new table \`parcel_note\` with columns \`id\` and \`body\`, listed by \`Parcels\` in ${target} ${D}`, '',
    '## Contract', '', '| Name | Type | Nullable | Example | Change | Tag |', '|---|---|---|---|---|---|', `| \`body\` | string | no | x | add | ${D} |`, '',
    '## Consumers', '', `- none [verified: factory impact ${target}]`, '', '## Compatibility', '', `- Class: additive ${D}`, '',
    '## Acceptance criteria', '', `- AC1. When a parcel has a note, the list shall show it. ${D}`, ''].join('\n') });
  const l = runCli(root, ['locate', 'goal.md', '--json']);
  assert.equal(l.code, 0, l.out);
  const fresh = JSON.parse(l.out).entries.filter((e) => e.file.endsWith('<new migration>')).map((e) => e.file);
  const p = runCli(root, ['plan', 'goal.md', '--json']);
  const { problems } = JSON.parse(p.out);
  assert.deepEqual({ fresh, unowned: problems.filter((x) => x.includes('belong to no section')) },
    { fresh: ['apps/web/drizzle/<new migration>'], unowned: [] });
});
