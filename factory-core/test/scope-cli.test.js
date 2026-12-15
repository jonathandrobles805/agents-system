import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { checkDiff, checkWrite } from '../lib/scope.js';
import { baseSections, cleanup, commitAll, git, makeFixture, runCli, runHook, writeFiles } from './helpers.js';

test('scope: section limit', (t) => {
  const s = baseSections();
  s.sections.ui.children = { forms: { paths: ['src/ui/forms/**'] } };
  const root = makeFixture({ sections: s });
  t.after(() => cleanup(root));
  const api = checkWrite(root, 'src/api/x.js', { section: 'ui' });
  assert.equal(api.allowed, false);
  assert.match(api.reason, /belongs to section "api"; this agent may only write section "ui"/);
  assert.equal(checkWrite(root, 'src/ui/history.js', { section: 'ui' }).allowed, true);
  assert.equal(checkWrite(root, join(root, 'src/ui/widget.js'), { section: 'ui' }).allowed, true, 'absolute paths work');
  assert.equal(checkWrite(root, 'src/ui/forms/new.js', { section: 'ui' }).allowed, true, 'sub-section inside ui');
  assert.equal(checkWrite(root, 'src/ui/history.js', { section: 'ui.forms' }).allowed, false, 'child agent cannot write parent files');
  assert.equal(checkWrite(root, 'src/ui/x.js', { section: 'nope' }).allowed, false);
});

test('scope: protected config, unmapped, outside repo', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  assert.equal(checkWrite(root, 'factory/sections.json', { section: 'ui' }).allowed, false);
  assert.equal(checkWrite(root, '.claude/settings.json').allowed, false);
  assert.equal(checkWrite(root, 'factory/sections.json', { allowFactory: true }).allowed, true);
  const un = checkWrite(root, 'random/x.txt', { section: 'ui' });
  assert.equal(un.allowed, false);
  assert.match(un.reason, /belongs to no section/);
  assert.equal(checkWrite(root, '/etc/passwd').allowed, false);
});

test('scope: job plan limits writes', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  writeFiles(root, { '.factory/scope.json': { job: 'T-1', files: ['src/ui/history.js'] } });
  assert.equal(checkWrite(root, 'src/ui/history.js', { section: 'ui' }).allowed, true);
  const w = checkWrite(root, 'src/ui/widget.js', { section: 'ui' });
  assert.equal(w.allowed, false);
  assert.match(w.reason, /not in this job's plan.*job T-1/);
});

test('hook: end to end', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  const ok = runHook(root, { tool_name: 'Write', cwd: root, tool_input: { file_path: join(root, 'src/ui/new.js') } }, ['--section', 'ui']);
  assert.equal(ok.code, 0, ok.stderr);
  const bad = runHook(root, { tool_name: 'Edit', cwd: root, tool_input: { file_path: join(root, 'src/api/history.js') } }, ['--section', 'ui']);
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /Blocked by scope-guard: .*belongs to section "api"/);
  const read = runHook(root, { tool_name: 'Read', cwd: root, tool_input: { file_path: join(root, 'src/api/history.js') } }, ['--section', 'ui']);
  assert.equal(read.code, 0);
  const nb = runHook(root, { tool_name: 'NotebookEdit', cwd: root, tool_input: { notebook_path: join(root, 'src/api/n.ipynb') } }, ['--section', 'ui']);
  assert.equal(nb.code, 2);
  const cfg = runHook(root, { tool_name: 'Write', cwd: root, tool_input: { file_path: join(root, 'factory/cards/ui.json') } });
  assert.equal(cfg.code, 2, 'config protected even without --section');
});

test('scope-check: changed files outside the plan', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  const base = git(root, 'rev-parse', 'HEAD');
  writeFiles(root, {
    'src/ui/history.js': 'export const changed = 1;\n',
    'src/ui/widget.js': 'export const changed = 2;\n',
  });
  commitAll(root, 'work');
  writeFiles(root, { '.factory/scope.json': { job: 'T-2', files: ['src/ui/history.js'] } });

  const r = checkDiff(root, base);
  assert.deepEqual(r.outside, ['src/ui/widget.js']);
  assert.deepEqual(r.sections, ['ui']);

  const cli = runCli(root, ['scope-check', '--base', base]);
  assert.equal(cli.code, 1, cli.out);
  assert.match(cli.out, /src\/ui\/widget\.js changed but is not in the job's plan/);

  writeFiles(root, { '.factory/scope.json': { files: ['src/ui/*.js'] } });
  assert.equal(runCli(root, ['scope-check', '--base', base]).code, 0);
});

test('CLI: sections, cards, check on the valid fixture, then an unmapped file', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  for (const args of [['sections'], ['cards']]) {
    const r = runCli(root, args);
    assert.equal(r.code, 0, `${args}: ${r.out}`);
  }
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  const all = runCli(root, ['check']);
  assert.equal(all.code, 0, all.out);

  writeFiles(root, { 'random/x.txt': 'x' });
  const s = runCli(root, ['sections']);
  assert.equal(s.code, 1, s.out);
  assert.match(s.out, /random\/x\.txt: belongs to no section/);
  assert.equal(runCli(root, ['check']).code, 1);
  assert.equal(runCli(root, ['nonsense']).code, 1);
});
