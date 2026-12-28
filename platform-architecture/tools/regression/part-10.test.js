// The links between files. Run: ZI_SCIP=/path node --test tools/regression/part-10.test.js (without ZI_SCIP the SCIP half is skipped)
import test from 'node:test';
import './zi_home.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildMap } from '../../zi-platform/scripts/inspect_project.js';
import { connect, joined, ready } from '../../zi-platform/scripts/connections.js';

const make = (files) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part10-')));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  return d;
};
const skip = ready() ? false : 'ZI_SCIP is not set to a folder with the pinned SCIP';
const COMMAND = new URL('../../zi-platform/scripts/connections.js', import.meta.url).pathname;

test('imports inside a Vue, Svelte or Astro page are read; ?raw is not a part of the name; .d.ts files are found', () => {
  const map = buildMap(make({
    'a.vue': "<template>import x from './no'</template>\n<script setup lang=\"ts\">\nimport { b } from './b'\nimport type { T } from './t'\n</script>",
    'c.svelte': "<script>import { b } from './b';</script>", 'd.astro': "---\nimport { b } from './b';\n---\n<p/>", 'b.ts': "import s from './x.toml?raw';\nexport const b = s;", 't.d.ts': 'export type T = 1;', 'x.toml': '',
  }));
  const at = (f) => map.files.find((x) => x.path === f).imports.map((i) => [i.resolved, i.line]);
  assert.deepEqual([at('a.vue'), at('c.svelte'), at('d.astro'), at('b.ts')], [[['b.ts', 3], ['t.d.ts', 4]], [['b.ts', 1]], [['b.ts', 2]], [['x.toml', 1]]]);
});

test('an import of a file that is not here is named, with its line', () => {
  assert.deepEqual(joined(buildMap(make({ 'a.ts': "\nimport { pay } from './pay/program';" })), null).nowhere, [{ file: 'a.ts', line: 2, to: './pay/program' }]);
});

test('nothing is installed without the words of the owner', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part10-home-'));
  const r = spawnSync(process.execPath, [COMMAND, 'install'], { encoding: 'utf8', env: { ...process.env, ZI_HOME: home, ZI_SCIP: '' } });
  assert.equal(r.status, 1);
  assert.deepEqual(fs.readdirSync(home), []);
});

test('SCIP reads every file: beside a broken tsconfig, outside any tsconfig, tests and plain JavaScript, and adds nothing', { skip }, () => {
  const d = make({
    'package.json': '{"name":"x"}',
    'app/tsconfig.json': '{"extends":"@not/installed/base.json","compilerOptions":{"paths":{"~/*":["./src/*"]}},"include":["src"],"exclude":["src/tests"]}',
    'app/src/page.ts': "import { price } from '~/shop';\nexport const p = price;", 'app/src/tests/page.test.ts': "import { price } from '~/shop';\nprice();",
    'app/src/shop/index.ts': "export * from './price';", 'app/src/shop/price.ts': 'export const price = () => 1;',
    'ui/package.json': '{"name":"@x/ui","main":"dist/index.js"}', 'ui/src/index.ts': "export { Button } from './button';", 'ui/src/button.ts': 'export class Button { press() {} }',
    'tool/run.js': "import { Button } from '@x/ui';\nnew Button().press();", 'app/src/global.d.ts': 'interface Window { mine: string }', 'app/src/win.ts': 'export const w: Window = window;',
  });
  const before = fs.readdirSync(d, { recursive: true }).sort();
  const map = buildMap(d);
  const scip = connect(d, map);
  assert.deepEqual(scip.not_read, []);
  const j = joined(map, scip);
  assert.equal(j.confirmed, j.compared);
  assert.deepEqual(j.also.map((l) => `${l.from} > ${l.to}`).sort(), ['app/src/page.ts > app/src/shop/price.ts', 'app/src/tests/page.test.ts > app/src/shop/price.ts', 'tool/run.js > ui/src/button.ts']);
  assert.deepEqual(fs.readdirSync(d, { recursive: true }).sort(), before);
});

test('without SCIP the command stops and asks before the first look; only a no lets it go on; an old version is asked about too', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part10-home-'));
  const d = make({ 'package.json': '{}', 'a.ts': 'export const a = 1;' });
  const env = { ...process.env, ZI_HOME: home, ZI_SCIP: '' };
  const discover = (...more) => spawnSync(process.execPath, [new URL('../../zi-platform/scripts/discover.js', import.meta.url).pathname, d, ...more], { encoding: 'utf8', env }).stdout;
  assert.match(discover(), /TOOL\. SCIP is not installed/);
  const first = discover('--start', 'existing', '--said', 'yes');
  assert.match(first, /^TOOL\. SCIP is not installed[\s\S]*STOP here/);
  assert.doesNotMatch(first, /LOOKED/);
  const at = path.join(home, 'tools/node_modules/@sourcegraph/scip-typescript');
  fs.mkdirSync(at, { recursive: true });
  fs.writeFileSync(path.join(at, 'package.json'), '{"version":"0.1.0"}');
  assert.match(discover(), /TOOL\. SCIP is outdated: 0\.1\.0/);
  fs.rmSync(path.join(home, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(home, 'tools-choice.json'), '{"answer":"yes"}');
  assert.match(discover(), /allowed before, but it is missing/);
  spawnSync(process.execPath, [COMMAND, 'no', '--said', 'no'], { env });
  const after = discover();
  assert.match(after, /LOOKED[\s\S]*without SCIP/);
  assert.doesNotMatch(after, /TOOL\./);
});

test('an install that fails says so and leaves nothing that looks installed', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part10-home-'));
  const r = spawnSync(process.execPath, [COMMAND, 'install', '--said', 'yes'], { encoding: 'utf8', env: { ...process.env, ZI_HOME: home, ZI_SCIP: '', PATH: '/nowhere' } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /NOT INSTALLED[\s\S]*npm was not found/);
  assert.equal(fs.existsSync(path.join(home, 'tools/node_modules')), false);
});

test('the printed commands run as they are when the folders of the skill and the project have a space in their name', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi part10 ')));
  const repo = new URL('../../../', import.meta.url).pathname;
  for (const f of ['platform-architecture/zi-platform', 'kit']) fs.cpSync(path.join(repo, f), path.join(root, "agents system's", f), { recursive: true });
  const d = path.join(root, 'my shop');
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'a.ts'), 'export const a = 1;');
  const env = { ...process.env, ZI_HOME: path.join(root, 'results here'), ZI_SCIP: '' };
  const sh = (command) => { const r = spawnSync('sh', ['-c', command], { encoding: 'utf8', env, cwd: root }); assert.equal(r.status, 0, `${command}\n${r.stderr}`); return r.stdout; };
  const line = (text, at) => text.match(at)[1].replace('PROJECT', "'my shop'").replace('"THEIR WORDS"', '"ok"');
  const first = sh(`node "agents system's/platform-architecture/zi-platform/scripts/discover.js" 'my shop'`);
  sh(line(first, /No: (node .*? no --said "THEIR WORDS")/));
  const looked = sh(line(first, /After the yes: (node .*)/));
  const open = line(looked, /now: (node .*?)\. It shows/);
  try { assert.match(sh(`${open} --no-open`), /Opened: http/); } finally {
    const note = fs.readdirSync(env.ZI_HOME, { recursive: true }).find((f) => f.endsWith('dashboard-server.json'));
    if (note) process.kill(JSON.parse(fs.readFileSync(path.join(env.ZI_HOME, note), 'utf8')).pid);
  }
});
