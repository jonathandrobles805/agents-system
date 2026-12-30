// zi-platform-2 and zi-platform never touch each other's results. Run: node --test tools/regression-2/separate.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const NEW = path.join(ROOT, 'zi-platform-2');
const temp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const all = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const f = path.join(e.parentPath, e.name); return `${f} ${fs.readFileSync(f, 'utf8')}`; }).sort();
const make = () => { const project = temp('zi2-shop-'); fs.writeFileSync(path.join(project, 'a.ts'), 'export const a = 1;\n'); return project; };
const envOf = (userHome) => { const env = { ...process.env, HOME: userHome, USERPROFILE: userHome, ZI_SCIP: '' }; delete env.ZI_HOME; return env; };
const run = (skill, script, env, ...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, skill, 'scripts', script), ...args], { encoding: 'utf8', env }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
const startBoth = () => {
  const [userHome, project] = [temp('zi2-home-'), make()], env = envOf(userHome);
  for (const s of ['zi-platform', 'zi-platform-2']) { fs.mkdirSync(path.join(userHome, '.claude', s), { recursive: true }); fs.writeFileSync(path.join(userHome, '.claude', s, 'tools-choice.json'), '{"answer":"no"}'); }
  run('zi-platform', 'discover.js', env, project, '--start', 'existing', '--said', 'yes');
  return { userHome, project, env, old: path.join(userHome, '.claude/zi-platform') };
};

test('a run of the new skill changes nothing in the results of the old one, and nothing in the project', () => {
  const { userHome, project, env, old } = startBoth();
  const before = [all(old), all(project)];
  run('zi-platform-2', 'discover.js', env, project, '--start', 'existing', '--said', 'yes');
  assert.deepEqual([all(old), all(project)], before);
  assert.ok(fs.readdirSync(path.join(userHome, '.claude/zi-platform-2')).some((f) => f.startsWith(path.basename(project))));
});

test('the dashboard of the new skill shows the results of the new skill', async () => {
  const { userHome, project, env } = startBoth();
  run('zi-platform-2', 'discover.js', env, project, '--start', 'existing', '--said', 'yes');
  const dir = path.join(userHome, '.claude/zi-platform-2', fs.readdirSync(path.join(userHome, '.claude/zi-platform-2')).find((f) => f.startsWith(path.basename(project))));
  const file = path.join(dir, 'dashboard.json'), data = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...data, mark: 'new' }));
  const address = run('zi-platform-2', 'open_dashboard.js', env, project, '--no-open').match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  try {
    const got = await (await fetch(`${address}api/project?project=${encodeURIComponent(project)}`)).json();
    assert.equal(got.mark, 'new');
  } finally { process.kill(JSON.parse(fs.readFileSync(path.join(dir, 'dashboard-server.json'), 'utf8')).pid); }
});

test('the guard of the new skill protects its own approval', () => {
  const env = envOf(temp('zi2-home-'));
  const ask = (command) => spawnSync(process.execPath, [path.join(NEW, 'templates/edit-guard.js')], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: os.tmpdir() }), encoding: 'utf8', env });
  assert.equal(ask('echo yes > ~/.claude/zi-platform-2/shop-1/approval.json').status, 2);
  assert.equal(ask('ls ~/.claude/zi-platform-2').status, 0);
});
