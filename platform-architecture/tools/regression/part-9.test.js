// What the dashboard shows. Run: node --test tools/regression/part-9.test.js
import test from 'node:test';
import './zi_home.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { go } from '../../zi-platform/scripts/discover.js';
import { start } from '../../zi-platform/scripts/interview.js';
import { completeness } from '../../zi-platform/scripts/dashboard_data.js';
import { folderOf } from '../../zi-platform/scripts/store.js';

const make = (files, before = () => {}) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part9-')));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  before(d);
  start(d, 'existing', 'yes');
  go(d);
  return JSON.parse(fs.readFileSync(path.join(folderOf(d), 'dashboard.json'), 'utf8'));
};

test('every file is there once, with its part, owner, links and tests', () => {
  const files = {
    'package.json': '{"name":"x","workspaces":["apps/*","packages/*"]}', '.github/CODEOWNERS': '* @all\n/packages/ui/ @ana\n', 'README.md': 'hi',
    'apps/web/package.json': '{"name":"web"}', 'apps/web/a.ts': "import { b } from '../../packages/ui/b';",
    'packages/ui/package.json': '{"name":"ui"}', 'packages/ui/b.ts': 'export const b = 1;', 'packages/ui/b.test.ts': "import { b } from './b';", 'packages/ui/alone.ts': 'export const c = 1;',
  };
  const data = make(files);
  assert.deepEqual(data.files.map((f) => f.path).sort(), Object.keys(files).sort());
  const at = (p) => data.files.find((f) => f.path === p);
  assert.equal(data.parts[at('packages/ui/b.ts').part].name, 'ui');
  assert.deepEqual(at('apps/web/a.ts').uses.map((i) => data.files[i].path), ['packages/ui/b.ts']);
  assert.deepEqual([at('packages/ui/b.ts').tests, at('packages/ui/alone.ts').tests], [1, 0]);
  assert.deepEqual([at('packages/ui/b.ts').owner, at('apps/web/a.ts').owner], ['@ana', '@all']);
  assert.deepEqual([at('README.md').role, at('packages/ui/b.test.ts').role, at('package.json').role], ['document', 'test', 'settings']);
});

test('nothing on the disk is missing: built, ignored and installed folders are there, with the reason', () => {
  const data = make({ 'package.json': '{}', '.gitignore': 'dist/\nrust/\nnode_modules/\n.env\n', 'src/a.ts': 'export const a = 1;', 'app/package.json': '{}', 'app/src/b.ts': 'export {};', 'app/dist/manifest.json': '{}', 'rust/src/lib.rs': 'fn a() {}', 'node_modules/x/i.js': '1', '.env': 'KEY=abcdefgh' },
    (d) => { spawnSync('git', ['-C', d, 'init', '-q']); spawnSync('git', ['-C', d, 'add', '-A']); });
  const at = (p) => data.files.find((f) => f.path === p);
  assert.deepEqual([at('app/dist/manifest.json').role, at('app/dist/manifest.json').why], ['outside', 'built from the source']);
  assert.deepEqual([at('rust/src/lib.rs').role, at('rust/src/lib.rs').why], ['outside', 'git ignores it']);
  assert.deepEqual([at('node_modules').role, at('node_modules').count], ['closed', 1]);
  assert.equal(at('.git').why, 'the history kept by git');
  assert.equal(new Set(data.files.map((f) => f.path)).size, data.files.length, 'no file twice');
  assert.ok(!JSON.stringify(data).includes('abcdefgh'));
});

test('an empty folder and a linked repository that was not downloaded are named', () => {
  const data = make({ 'package.json': '{}', '.gitmodules': '[submodule "x"]\n\tpath = programs/escrow\n\turl = https://example.com/x\n', 'src/a.ts': 'export {};' },
    (d) => { fs.mkdirSync(path.join(d, 'programs/escrow'), { recursive: true }); fs.mkdirSync(path.join(d, 'later')); });
  const at = (p) => data.files.find((f) => f.path === p);
  assert.equal(at('programs').why, 'another repository, linked here and not downloaded');
  assert.equal(at('later').why, 'an empty folder');
});

test('the disk is listed a second time by another tool, and a file that is missing or there twice is named', () => {
  const data = make({ 'package.json': '{}', 'src/[id]/a.ts': 'export {};', 'src/a b.ts': 'export {};', 'coins/Pay.sol': 'contract Pay {}', '.gitignore': 'dist/\n', 'dist/x/y.js': '1', 'node_modules/p/i.js': '1' },
    (d) => { fs.mkdirSync(path.join(d, 'dist/none'), { recursive: true }); spawnSync('git', ['-C', d, 'init', '-q']); spawnSync('git', ['-C', d, 'add', '-A']); fs.rmSync(path.join(d, 'src/a b.ts')); });
  assert.deepEqual([data.check.missing, data.check.twice, data.check.deleted], [[], [], ['src/a b.ts']]);
  assert.ok(data.files.some((f) => f.path === 'dist/none' && f.why === 'an empty folder'));
  assert.deepEqual(data.unknown.map((u) => [u.kind, u.n]), [['.sol', 1]]);
  const less = data.files.filter((f) => f.path !== 'src/[id]/a.ts');
  assert.deepEqual(completeness(data.root, less).missing, ['src/[id]/a.ts', 'src', 'src/[id]']);
  assert.deepEqual(completeness(data.root, [...data.files, data.files[0]]).twice, [data.files[0].path]);
});

test('the skill leaves the project exactly as it was: no new file, no change, nothing for git to see', () => {
  const state = (d) => fs.readdirSync(d, { recursive: true }).filter((f) => !f.startsWith('.git/')).sort().map((f) => { const s = fs.lstatSync(path.join(d, f)); return [f, s.size, s.mtimeMs]; });
  let before;
  const data = make({ 'package.json': '{}', 'src/a.ts': 'export const a = 1;' }, (d) => { spawnSync('git', ['-C', d, 'init', '-q']); before = state(d); });
  go(data.root, { again: true });
  assert.deepEqual(state(data.root), before);
  assert.ok(!folderOf(data.root).startsWith(data.root));
});
