// `factory setup`: the install-time run of init, sections, cards, map build,
// rank train and check, with one review list at the end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup } from '../lib/setup.js';
import { tempDir, writeFiles, git, commitAll, runCli } from './helpers.js';

function repo(extra = {}) {
  const root = tempDir('setup-');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  writeFiles(root, {
    'package.json': { name: 'app', private: true, scripts: { test: 'node --test' } },
    'src/ui/App.tsx': 'import React from "react";\nexport const App = () => null;\n',
    'scripts/deploy.sh': 'echo deploy\n',
    'scripts/build.sh': 'echo build\n',
    'apps/web/Dockerfile': 'FROM node\n',
    ...extra,
  });
  commitAll(root, 'initial');
  return root;
}
const settingsPath = (root) => join(root, 'factory/map/settings.json');

test('runs the six steps in order, timing each', async () => {
  const r = await setup(repo());
  assert.deepEqual(r.steps.map((s) => s.name), ['init', 'sections', 'cards', 'map build', 'rank train', 'check']);
  assert.ok(r.steps.every((s) => s.ok && Number.isInteger(s.ms) && s.ms >= 0));
});

test('unread code is grouped by language and folder with an allow entry; exit 3, then 0 once reasons are written', async () => {
  const root = repo();
  const r = await setup(root);
  assert.equal(r.exit, 3);
  const unread = r.review.filter((l) => l.startsWith('unread code:'));
  assert.deepEqual(unread.map((l) => l.replace(/;.*/, '')), ['unread code: 1 docker file(s) in apps/web/', 'unread code: 2 shell file(s) in scripts/']);
  const allow = unread.map((l) => JSON.parse(l.slice(l.indexOf('{'))));
  assert.deepEqual(allow[1], { paths: ['scripts/build.sh', 'scripts/deploy.sh'], reason: '' });
  assert.ok(r.review.some((l) => l.startsWith('proposed')), "init's list comes first, in the same list");
  const settings = JSON.parse(readFileSync(settingsPath(root), 'utf8'));
  settings.coverage = { allow: allow.map((a) => ({ ...a, reason: 'run by hand in CI' })) };
  writeFileSync(settingsPath(root), JSON.stringify(settings));
  const again = await setup(root);
  assert.equal(again.exit, 0, again.review.join('\n'));
});

test('stops at the first hard error and names the step', async () => {
  const root = repo();
  await setup(root);
  writeFileSync(join(root, 'factory/cards/ui.json'), '{ not json');
  const r = await setup(root);
  assert.equal(r.exit, 1);
  assert.equal(r.failed, 'cards');
  assert.deepEqual(r.steps.map((s) => s.name), ['init', 'sections', 'cards']);
  assert.match(r.error, /ui\.json/);
});

test('a folder no section owns is one review item, not one per file', async () => {
  const r = await setup(repo({ 'zed/a.bin': '', 'zed/b.bin': '' }));
  assert.equal(r.exit, 3);
  assert.deepEqual(r.review.filter((l) => l.startsWith('needs a section')), ['needs a section: zed/ (2 files)']);
});

test('factory setup --json prints the result and exits with its code', () => {
  const { code, out } = runCli(repo(), ['setup', '--json']);
  assert.equal(code, 3);
  assert.equal(JSON.parse(out).exit, 3);
});
