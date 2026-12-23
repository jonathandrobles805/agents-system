// Part 1: every file is accounted for, and the picture shows only what the map proves. Run: node --test tools/regression/part-1.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildMap } from '../../zi-platform/scripts/inspect_project.js';
import { chooseBoxes, countArrows, drawPage } from '../../zi-platform/scripts/picture.js';

const make = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part1-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
};
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

test('a language whose links are not read is named with its count', () => {
  const c = buildMap(make({ 'A.java': '', 'B.java': '', 'c.js': '', 'D.vue': '' })).coverage;
  assert.deepEqual(c.links_not_read, { java: 2, vue: 1 });
  assert.deepEqual(c.links_read, { javascript: 1 });
});

test('every file is in exactly one group, also the ones left out', () => {
  const dir = make({ 'a.js': '', 'B.java': '', 'README.md': '', 'big.js': 'x'.repeat(6000), 'build/deploy.js': '', 'vendor/x/y.php': '', '.env': 'A=1' });
  fs.symlinkSync(path.join(dir, 'vendor'), path.join(dir, 'linked'));
  const c = buildMap(dir).coverage;
  assert.equal(c.total, 7);
  assert.equal(sum(c.links_read) + sum(c.links_not_read) + c.not_code + sum(c.not_opened) + sum(Object.fromEntries(c.left_out.map((l) => [l.path, l.files]))), c.total);
  assert.deepEqual(c.left_out.map((l) => l.path).sort(), ['build', 'linked', 'vendor']);
});

test('package files the scanner cannot read are named, not counted as zero', () => {
  const c = buildMap(make({ 'pom.xml': '<x/>', 'svc/build.gradle': '', 'package.json': '{}' })).coverage;
  assert.deepEqual(c.packages_not_read, ['pom.xml', 'svc/build.gradle']);
});

test('links to the repository\'s own packages that are not followed are counted', () => {
  const c = buildMap(make({ 'packages/ui/package.json': '{"name":"@me/ui"}', 'app/a.js': "import '@me/ui';\nimport 'react';" })).coverage;
  assert.equal(c.own_package_links_not_followed, 1);
});

test('the picture: at most 15 boxes, every code file in one box, arrows equal the links in the map', () => {
  const files = {};
  for (let i = 0; i < 30; i += 1) for (let j = 0; j < i + 1; j += 1) files[`src/m${i}/f${j}.js`] = i ? `import '../m${i - 1}/f0.js';` : '';
  files['main.js'] = "import './src/m29/f0.js';";
  const map = buildMap(make(files));
  const { boxes, boxOf } = chooseBoxes(map);
  assert.ok(boxes.length <= 15 && boxes.length >= 4, `${boxes.length} boxes`);
  assert.equal(boxes.reduce((n, b) => n + b.files, 0), Object.keys(files).length);
  const arrows = countArrows(map, boxOf);
  const between = map.files.flatMap((f) => (f.imports ?? []).filter((i) => i.resolved && boxOf.get(f.path) !== boxOf.get(i.resolved))).length;
  assert.equal(arrows.reduce((n, a) => n + a.links, 0), between);
});

test('the page needs no network, says what is missing, and cannot be broken by a folder name', () => {
  const html = drawPage(buildMap(make({ 'a<script>x/a.js': '', 'B.java': '' })), 'demo');
  assert.ok(!/(src|href)=["']?https?:/.test(html) && !html.includes('a<script>x'));
  assert.match(html, /java/i);
});

test('a link to a file that is not code, such as a .json, is not drawn and breaks nothing', () => {
  const map = buildMap(make({ 'a/x.js': "import '../b/y.js';\nimport '../data/z.json';", 'b/y.js': '', 'data/z.json': '{}' }));
  const { boxOf } = chooseBoxes(map);
  assert.deepEqual(countArrows(map, boxOf).map((a) => [a.from, a.to, a.links]), [['a', 'b', 1]]);
  assert.ok(drawPage(map, 'demo').includes('</html>'));
});

// ---------- links: nothing missed, nothing invented ----------

const linksOf = (files, file) => {
  const imports = buildMap(make(files)).files.find((f) => f.path === file).imports;
  return [...new Set(imports.map((i) => i.resolved ?? `outside ${i.package ?? i.spec}`))].sort();
};

test("a repository's own packages are linked: main, exports, a file inside, and a real outside one stays outside", () => {
  const files = {
    'packages/ui/package.json': '{"name":"@me/ui","main":"./index.ts"}', 'packages/ui/index.ts': '', 'packages/ui/form/button.tsx': '',
    'packages/db/package.json': '{"name":"@me/db","exports":{".":{"types":"./src/main.ts"},"./q/*":"./src/queries/*.ts"}}', 'packages/db/src/main.ts': '', 'packages/db/src/queries/all.ts': '',
    'packages/built/package.json': '{"name":"built","main":"dist/index.js"}', 'packages/built/src/index.ts': '',
    'app/a.ts': "import '@me/ui';import x from '@me/ui/form/button';import '@me/db';import '@me/db/q/all';import 'built';import 'react';",
  };
  assert.deepEqual(linksOf(files, 'app/a.ts'), ['outside react', 'packages/built/src/index.ts', 'packages/db/src/main.ts', 'packages/db/src/queries/all.ts', 'packages/ui/form/button.tsx', 'packages/ui/index.ts']);
  assert.equal(buildMap(make(files)).coverage.own_package_links_not_followed, 0);
});

test('short names come from the nearest tsconfig.json, also through "extends", and from #imports', () => {
  const files = {
    'tsconfig.json': '{"compilerOptions":{"paths":{"@/*":["./root/*"]}}}', 'root/x.ts': '',
    'web/tsconfig.json': '{"extends":"./base.json"}', 'web/base.json': '{"compilerOptions":{"paths":{"@/*":["./src/*"],"~/*":["./app/*"]}}}', 'web/src/x.ts': '', 'web/app/y.ts': '',
    'web/package.json': '{"imports":{"#z":"./app/z.ts"}}', 'web/app/z.ts': '', 'web/src/a.ts': "import '@/x';import '~/y';import '#z';", 'b.ts': "import '@/x';",
  };
  assert.deepEqual(linksOf(files, 'web/src/a.ts'), ['web/app/y.ts', 'web/app/z.ts', 'web/src/x.ts']);
  assert.deepEqual(linksOf(files, 'b.ts'), ['root/x.ts']);
});

test('export ... from is a link, in every form, and .mts files are read', () => {
  const files = { 'i.mts': "export * from './a';\nexport * as n from './b';\nexport { x,\n y } from './c';\nexport type { T } from './d';\nexport const e = 1;", 'a.ts': '', 'b.ts': '', 'c.ts': '', 'd.ts': '' };
  assert.deepEqual(linksOf(files, 'i.mts'), ['a.ts', 'b.ts', 'c.ts', 'd.ts']);
});

test('Python links to the module itself, to each of several, and inside a src folder', () => {
  const files = {
    'src/shop/__init__.py': '', 'src/shop/a.py': 'from shop import b, c as d\nfrom . import (\n  e,\n  VERSION,\n)\nimport shop.f, os\nfrom .g import thing', 'src/shop/b.py': '', 'src/shop/c.py': '', 'src/shop/e.py': '', 'src/shop/f.py': '', 'src/shop/g.py': '',
  };
  assert.deepEqual(linksOf(files, 'src/shop/a.py'), ['outside os', 'src/shop/__init__.py', 'src/shop/b.py', 'src/shop/c.py', 'src/shop/e.py', 'src/shop/f.py', 'src/shop/g.py']);
});

test('an import in a comment, a text or a docstring is not a link', () => {
  const js = { 'a.tsx': "// import './b'\n/* import './b' */\nconst s = \"import './b'\";\nconst t = `import './b' ${1 + 1}`;\nconst r = /['\"`]/; const u = 'http://x';\nconst v = <p>Don't</p>;\nimport './c';", 'b.ts': '', 'c.ts': '' };
  assert.deepEqual(linksOf(js, 'a.tsx'), ['c.ts']);
  const py = { 'a.py': '"""\nimport b\n"""\n# import b\ns = "x # y"\nimport c', 'b.py': '', 'c.py': '' };
  assert.deepEqual(linksOf(py, 'a.py'), ['c.py']);
});

// ---------- found on a real project: built files counted as source, packages hidden ----------

const workspace = () => {
  const files = { '.gitignore': 'dist/\n.env\nout-*/\n', '.env': 'KEY=1', 'package.json': '{"name":"root"}', 'architecture/map/components.json': '{}', 'packages/ui/storybook-static/s.js': '', 'out-x/gen.js': '' };
  const names = ['ui', 'menu', 'cellar', 'recipes', 'pantry', 'core', 'stamps', 'ovens', 'courier', 'colors', 'config', 'testing', 'i18n', 'logger'];
  names.forEach((n, i) => {
    files[`packages/${n}/package.json`] = `{"name":"@me/${n}","main":"src/index.ts"}`;
    files[`packages/${n}/dist/index.js`] = files[`packages/${n}/dist/index.d.ts`] = "export * from '@me/core';";
    for (let j = 0; j < 30 - i; j += 1) files[`packages/${n}/src/${j ? `f${j}` : 'index'}.ts`] = j === 1 ? "import '@me/core';" : '';
  });
  for (const n of ['shop', 'kitchen']) Object.assign(files, { [`apps/${n}/package.json`]: `{"name":"${n}"}`, [`apps/${n}/src/a.ts`]: "import '@me/ui';" });
  return { files, packages: [...names.map((n) => `packages/${n}`), 'apps/shop', 'apps/kitchen'] };
};
const git = (dir) => { spawnSync('git', ['init', '-q'], { cwd: dir }); return dir; };

test('built files are not source: ignored by git, or in a dist folder beside a package.json. A .env is still watched', () => {
  for (const dir of [git(make(workspace().files)), make(workspace().files)]) {
    const map = buildMap(dir);
    const paths = map.files.map((f) => f.path);
    assert.deepEqual(paths.filter((f) => /dist\/|storybook-static\//.test(f)), []);
    assert.ok(paths.includes('.env') && paths.includes('architecture/map/components.json'));
    const c = map.coverage;
    assert.equal(sum(c.links_read) + sum(c.links_not_read) + c.not_code + sum(c.not_opened) + c.left_out.reduce((n, l) => n + l.files, 0), c.total);
  }
  assert.ok(!buildMap(git(make(workspace().files))).files.some((f) => f.path.startsWith('out-x')));
});

test('a second copy of the repository (a git worktree) inside the project is left out', () => {
  const dir = git(make({ 'a.js': '', 'copies/one/.git': 'gitdir: /x/.git/worktrees/one', 'copies/one/a.js': '' }));
  assert.deepEqual(buildMap(dir).files.map((f) => f.path), ['a.js']);
});

test('each package and app has its own box, and every connection is listed even when it is not drawn', () => {
  const { files, packages } = workspace();
  const map = buildMap(git(make(files)));
  const { boxes, boxOf } = chooseBoxes(map);
  for (const p of packages) assert.ok(boxes.some((b) => b.key === p), `${p} has no box`);
  const html = drawPage(map, 'demo');
  for (const a of countArrows(map, boxOf)) assert.ok(html.includes(`<tr><td>${a.from}</td><td>${a.to}</td><td>${a.links}</td>`), `${a.from} to ${a.to}`);
});

test('the page says what made it and when, counts links from tests apart, and names everything left out', () => {
  const files = { 'package.json': '{}', 'a/x/m.ts': "import '../../b/y/n';", 'a/x/m.test.ts': "import '../../b/y/n';", 'a/x/k.ts': '', 'b/y/n.ts': '', 'b/z/o.ts': '' };
  for (let i = 0; i < 8; i += 1) Object.assign(files, { [`p${i}/package.json`]: '{}', [`p${i}/dist/i.js`]: '' });
  const map = buildMap(make(files));
  const html = drawPage(map, 'demo', { made: '2026-12-22 23:30' });
  assert.match(html, /zi-platform/);
  assert.match(html, /2026-12-22 23:30/);
  assert.match(html, /1 of (the )?2 links/);
  for (let i = 0; i < 8; i += 1) assert.ok(html.includes(`p${i}/dist`), `p${i}/dist is not named`);
  assert.doesNotMatch(html, /Links read in/);
});
