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

test('unread code is one item per language and folder; a reason written by hand in coverage.allow settles it too', async () => {
  const root = repo();
  const r = await setup(root);
  assert.equal(r.exit, 3);
  const unread = r.review.filter((i) => i.id.startsWith('unread:'));
  assert.deepEqual(unread.map((i) => [i.id, i.paths]), [['unread:apps/web/:docker', ['apps/web/Dockerfile']], ['unread:scripts/:shell', ['scripts/build.sh', 'scripts/deploy.sh']]]);
  assert.ok(r.review.some((i) => i.text.startsWith('proposed')), "init's list comes first, in the same list");
  const settings = JSON.parse(readFileSync(settingsPath(root), 'utf8'));
  settings.coverage = { allow: unread.map((i) => ({ paths: i.paths, reason: 'run by hand in CI' })) };
  writeFileSync(settingsPath(root), JSON.stringify(settings));
  const again = await setup(root);
  assert.deepEqual(again.review.filter((i) => i.id?.startsWith('unread:')), []);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath(root), 'utf8')).coverage, settings.coverage);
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
  assert.deepEqual(r.review.filter((i) => i.text.startsWith('needs a section')).map((i) => [i.id, i.text]), [['place:zed/', 'needs a section: zed/ (2 files)']]);
});

test('factory setup --json prints the result and exits with its code', () => {
  const { code, out } = runCli(repo(), ['setup', '--json']);
  assert.equal(code, 3);
  assert.equal(JSON.parse(out).exit, 3);
});
