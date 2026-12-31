#!/usr/bin/env node
// Runs every old test of zi-platform on zi-platform-2, unchanged. The tests look for the skill in a folder called
// zi-platform, so this makes a temporary folder where zi-platform-2 stands in that place.
//   node tools/test_copy.js [part-12]      all of it takes about 15 minutes; each file is shown when it is done
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-copy-')));
const to = path.join(dir, 'platform-architecture');
const only = process.argv[2]; // a part of a test file's name, to run just that one
const run = (name, ...args) => {
  // The old tests are about what comes after the map, so they run without its stops.
  const r = spawnSync(process.execPath, args, { cwd: to, encoding: 'utf8', maxBuffer: 200_000_000, env: { ...process.env, ZI_STEPS: 'all' } });
  const text = `${r.stdout}${r.stderr}`;
  const counts = [...text.matchAll(/^# (pass|fail|skipped) \d+/gm)].map((m) => m[0].slice(2)).join(', ');
  console.log(`${r.status === 0 ? 'PASS' : 'FAIL'}  ${name}: ${counts || text.trim().split('\n').at(-1)}`);
  if (r.status !== 0) { console.log(text.split('\n').filter((l) => /^(not ok|FAIL)/.test(l)).join('\n')); process.exitCode = 1; }
};
try {
  for (const f of ['tools', 'test-projects']) fs.cpSync(path.join(ROOT, f), path.join(to, f), { recursive: true });
  fs.cpSync(path.join(ROOT, 'zi-platform-2'), path.join(to, 'zi-platform'), { recursive: true });
  fs.cpSync(path.join(ROOT, '..', 'kit'), path.join(dir, 'kit'), { recursive: true });
  for (const f of fs.readdirSync(path.join(to, 'tools/regression')).filter((x) => x.endsWith('.test.js') && (!only || x.includes(only)))) run(f, '--test', `tools/regression/${f}`);
  if (!only) { run('script cases', 'tools/regression/run.js', 'scripts'); run('skill rules', 'tools/check_skill.js'); }
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
