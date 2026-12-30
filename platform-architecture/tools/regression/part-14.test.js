// Part 14: the free checking tools: only after a yes, the project locked, what was not checked is said, and the AI decides
// what is harmless. The tools themselves are replaced by small programs here, so no network is needed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import './zi_home.js';
import { check, checksNow, packagesIn, sortUnused, takeVerdicts, words } from '../../zi-platform/scripts/checks.js';
import { offline } from '../../zi-platform/scripts/connections.js';
import { folderOf } from '../../zi-platform/scripts/store.js';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const SCRIPT = path.join(HERE, '../../zi-platform/scripts/checks.js');
const real = (d) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), d)));
const put = (d, f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const vuln = (id, name, fixed) => ({ id, summary: `${id} is bad`, affected: [{ package: { name }, ranges: [{ events: [{ introduced: '0' }, ...fixed.map((f) => ({ fixed: f }))] }] }] });

// A folder of tools whose programs answer what the test says.
function tools({ osv, ruff }) {
  const t = real('zi-tools-');
  const say = (name, out) => { put(t, `bin/${name}`, `#!/bin/sh\ncat <<'END'\n${JSON.stringify(out)}\nEND\n`); fs.chmodSync(path.join(t, 'bin', name), 0o755); };
  if (osv) say('osv-scanner', osv);
  if (ruff) say('ruff', ruff);
  for (const e of ['npm', 'PyPI']) put(t, `lists/osv-scalibr/${e}/all.zip`, 'x');
  process.env.ZI_CHECKS = t;
  process.env.ZI_OSV_LISTS = 'http://127.0.0.1:9';
  return t;
}

test('nothing is installed or refused without the owner\'s words', () => {
  for (const c of ['install', 'no']) {
    const r = spawnSync(process.execPath, [SCRIPT, c], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Only the owner decides this/);
  }
});

test('while a tool runs, the project cannot be written to and the network is off', { skip: !offline(os.tmpdir()).length && 'this computer cannot lock a folder' }, () => {
  const d = real('zi-lock-');
  put(d, 'a.txt', 'as it was');
  const [c, ...a] = [...offline(d), process.execPath, '-e', `const fs=require('fs');for(const f of ['a.txt','new.txt']){try{fs.writeFileSync(f,'changed')}catch(e){console.log(e.code)}}require('net').connect(80,'127.0.0.1').on('error',()=>console.log('no network'))`];
  const r = spawnSync(c, a, { cwd: d, encoding: 'utf8' });
  assert.match(r.stdout, /(EROFS|EPERM)[\s\S]*(EROFS|EPERM)/, r.stderr);
  assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'as it was');
  assert.deepEqual(fs.readdirSync(d), ['a.txt']);
});

test('unsafe packages: how they are used comes first, and the version that repairs all of them is named', () => {
  const p = (name, version, severity, ...v) => ({ package: { name, version, ecosystem: 'npm' }, groups: [{ max_severity: severity }], vulnerabilities: v });
  const list = packagesIn({ results: [{ source: { path: 'package-lock.json' }, packages: [
    p('deep', '1.0.0', '9.9', vuln('CVE-1', 'deep', ['1.0.1'])),
    p('build', '1.0.0', '9.9', vuln('CVE-2', 'build', ['2.0.0'])),
    p('main', '2.3.0', '7.5', vuln('CVE-3', 'main', ['1.9.9', '2.3.4', '3.0.1']), vuln('CVE-4', 'main', ['2.10.0'])),
    p('never', '1.0.0', '5.0', vuln('CVE-5', 'never', [])),
    p('trap', '1.0.0', '', vuln('MAL-6', 'trap', [])),
  ] }] }, new Set(['main', 'never', 'trap']), new Set(['build']));
  assert.deepEqual(list.map((x) => [x.name, x.level, x.use, x.fixed]), [
    ['trap', 'critical', 'used directly', null], ['main', 'high', 'used directly', '2.10.0'], ['never', 'medium', 'used directly', null],
    ['deep', 'critical', 'behind another package', '1.0.1'], ['build', 'critical', 'only for building', '2.0.0']]);
});

test('what was not checked is said, with the reason, and never counts as "nothing found"', async () => {
  tools({ osv: { results: [] } });
  const d = real('zi-checks-');
  put(d, 'package.json', '{"name":"x","dependencies":{"a":"1"}}');
  put(d, 'package-lock.json', '{}');
  put(d, 'main.py', 'x = 1\n');
  put(d, 'services/go.mod', 'module x\n');
  put(d, 'services/main.go', 'package main\n\nimport "example.com/not/here"\n\nfunc main() { here.Go() }\n');
  const r = await check(d);
  const state = Object.fromEntries(r.tools.map((t) => [t.tool, t]));
  assert.equal(state['OSV-Scanner'].state, 'partly');
  assert.match(state['OSV-Scanner'].why, /^the list for Go could not be fetched/);
  assert.deepEqual([state.Knip.state, state.Knip.why], ['not checked', 'the packages of the project are not installed']);
  assert.deepEqual([state.Ruff.state, state.Ruff.why], ['not checked', 'it is not installed']);
  assert.equal(state['go vet'].state, 'not checked');
  assert.equal(state.Clippy, undefined, 'no Rust here, so nothing is said about it');
  assert.match(words(r).join('\n'), /Ruff \(sure mistakes in Python\): not checked\. it is not installed/);
});

test('without the list of unsafe packages nothing is called safe', async () => {
  const t = tools({ osv: { results: [] } });
  fs.rmSync(path.join(t, 'lists'), { recursive: true });
  const d = real('zi-checks-');
  put(d, 'package.json', '{"name":"x"}');
  put(d, 'package-lock.json', '{}');
  const o = (await check(d)).tools.find((x) => x.tool === 'OSV-Scanner');
  assert.equal(o.state, 'not checked');
  assert.match(o.why, /the list for npm could not be fetched/);
});

test('a place in the code is a problem only after the AI, and is not asked again while its line stays the same', async () => {
  const d = real('zi-checks-');
  put(d, 'app/a.py', 'import os\nprint(nme)\n');
  put(d, 'app/b.py', 'def f(x=[]):\n    return x\n');
  const at = (f, row, code) => ({ filename: path.join(d, f), location: { row }, code, message: `${code} here` });
  tools({ ruff: [at('app/a.py', 2, 'F821'), at('app/b.py', 1, 'B006')] });
  await check(d);
  const work = path.join(folderOf(d), 'work');
  // The ids come from the reports themselves, so an answer to an older list never lands on another report.
  const [first, second] = json(path.join(work, 'tool-check-1.json'));
  assert.deepEqual([first.quote, second.quote], ['print(nme)', 'def f(x=[]):']);
  assert.notEqual(first.id, second.id);
  assert.deepEqual([checksNow(d).problems.length, checksNow(d).waiting], [0, 2]);
  put(work, 'tool-verdict-1.json', JSON.stringify([{ id: first.id, verdict: 'confirmed', harm: 'high', reason: 'It stops there' }]));
  assert.deepEqual(takeVerdicts(d), ['1'], 'one answer is missing, so the list stays open');
  put(work, 'tool-verdict-1.json', JSON.stringify([{ id: first.id, verdict: 'confirmed', harm: 'high', reason: 'It stops there' }, { id: second.id, verdict: 'wrong', harm: 'none', reason: 'never changed' }]));
  assert.deepEqual(takeVerdicts(d), []);
  const now = checksNow(d);
  assert.deepEqual([now.problems.map((x) => [x.file, x.line, x.harm, x.by]), now.harmless, now.waiting], [[['app/a.py', 2, 'high', 'Ruff']], 1, 0]);

  // The line moved down, and another file has something new.
  put(d, 'app/a.py', 'import os\n\n\nprint(nme)\n');
  put(d, 'app/c.py', 'print(other)\n');
  tools({ ruff: [at('app/a.py', 4, 'F821'), at('app/b.py', 1, 'B006'), at('app/c.py', 1, 'F821')] });
  await check(d);
  assert.deepEqual(json(path.join(work, 'tool-check-1.json')).map((x) => x.file), ['app/c.py']);
  assert.deepEqual([checksNow(d).problems[0].line, checksNow(d).waiting], [4, 1]);
  put(work, 'tool-verdict-1.json', JSON.stringify([{ id: second.id, verdict: 'confirmed', harm: 'high', reason: 'a late answer to the list before' }]));
  assert.deepEqual(takeVerdicts(d), ['1']);
  assert.deepEqual([checksNow(d).harmless, checksNow(d).waiting], [1, 1], 'the late answer changed nothing');
});

test('a file that a browser, a setting or a person can start is never called unused', () => {
  const d = real('zi-unused-');
  put(d, 'package.json', '{"name":"root","scripts":{"check":"node jobs/nightly.js"}}');
  put(d, '.claude/settings.json', '{"hooks":[{"command":"node .claude/hooks/guard.js"}]}');
  put(d, 'apps/extension/package.json', '{"name":"ext","dependencies":{"react":"1","zustand":"1"}}');
  put(d, 'apps/extension/popup.html', '<script src="./src/popup.tsx"></script>');
  put(d, 'apps/web/package.json', '{"name":"web","dependencies":{"react":"1","left-over":"1"}}');
  const code = (path_, ...imports) => ({ path: path_, language: 'typescript', imports: imports.map(([spec, resolved]) => ({ spec, resolved })) });
  const files = [
    code('apps/extension/src/popup.tsx', ['./app', 'apps/extension/src/app.tsx'], ['react']), code('apps/extension/src/app.tsx', ['zustand']), code('apps/extension/src/background.ts'),
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => code(`apps/web/src/page${n}.tsx`, ['react'])), code('apps/web/src/old.tsx'), code('jobs/nightly.js'), code('scripts/clean.js'), code('.claude/hooks/guard.js'),
  ];
  for (const f of files) put(d, f.path, 'export {};\n');
  const map = { files: [...files, ...['package.json', '.claude/settings.json', 'apps/extension/package.json', 'apps/extension/popup.html', 'apps/web/package.json'].map((p) => ({ path: p }))] };
  const said = ['apps/extension/src/popup.tsx', 'apps/extension/src/app.tsx', 'apps/extension/src/background.ts', 'apps/web/src/old.tsx', 'jobs/nightly.js', 'scripts/clean.js', '.claude/hooks/guard.js'];
  const packages = [['react', 'apps/extension'], ['zustand', 'apps/extension'], ['left-over', 'apps/web']].map(([name, h]) => ({ name, file: `${h}/package.json` }));
  const r = sortUnused(d, map, said, packages);
  assert.deepEqual(r.files, ['apps/web/src/old.tsx']);
  assert.deepEqual(r.packages, [{ name: 'left-over', file: 'apps/web/package.json' }]);
  const why = Object.fromEntries(r.not_sure.files.map((x) => [x.file, x.why]));
  assert.equal(Object.keys(why).length + r.files.length, said.length, 'every file is in one list');
  assert.match(why['apps/extension/src/popup.tsx'], /popup\.html/);
  assert.match(why['apps/extension/src/background.ts'], /did not see how it starts/);
  assert.match(why['.claude/hooks/guard.js'], /settings\.json/);
  assert.match(why['jobs/nightly.js'], /package\.json/);
  for (const x of [...r.not_sure.files, ...r.not_sure.packages]) assert.ok(x.why);
});
