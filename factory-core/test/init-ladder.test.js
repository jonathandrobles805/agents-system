// Gap 9: `factory init` places folders by an evidence ladder (lib/init/).
// The seven planted faults from the design, then the readers, the
// provenance file, the review list, --check, kept edits and determinism.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { init, proposeSections, reviewList } from '../lib/init.js';
import { checkSections } from '../lib/sections.js';
import { parseYamlDocuments, parseToml, Unread } from '../lib/init/formats.js';
import { findUnits } from '../lib/init/evidence.js';
import { tempDir, runCli, git } from './helpers.js';

function writeRepo(root, files) {
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }
  return root;
}
const repo = (files) => writeRepo(tempDir('ladder-'), files);

function run(files, opts = {}) {
  const root = typeof files === 'string' ? files : repo(files);
  const { log, ok } = init(root, opts);
  const sections = JSON.parse(readFileSync(join(root, 'factory/sections.json'), 'utf8')).sections;
  const prov = JSON.parse(readFileSync(join(root, 'factory/init-provenance.json'), 'utf8'));
  const check = checkSections(root);
  const owner = (f) => check.owners.get(f) || null;
  const entry = (pattern) => prov.entries.find((e) => e.pattern === pattern);
  return { root, log, ok, sections, prov, check, owner, entry };
}

const overlapFree = (check) => assert.deepEqual(check.errors.filter((e) => /more than one section|not its parent/.test(e)), []);
const reviewLines = (log) => {
  const i = log.findIndex((l) => l.startsWith('To review'));
  if (i === -1) return [];
  const out = [];
  for (let j = i + 1; j < log.length && log[j].startsWith('  '); j++) out.push(log[j]);
  return out;
};

// ---------- the seven planted faults ----------

test('planted 1: docs inside packages, a Docusaurus site and a package README all go to knowledge', () => {
  const r = run({
    'package.json': { name: 'mono', private: true, workspaces: ['packages/*', 'apps/*'] },
    'packages/foo/package.json': { name: '@acme/foo', dependencies: { express: '^4' } },
    'packages/foo/src/server.ts': "import express from 'express';\n",
    'packages/foo/docs/guide.md': '# Guide\n',
    'packages/foo/docs/diagram.png': 'png',
    'packages/bar/package.json': { name: '@acme/bar', dependencies: { react: '^18' } },
    'packages/bar/src/Button.tsx': 'export const B = 1;\n',
    'packages/bar/README.md': '# bar\n',
    'packages/bar/CHANGELOG.md': '# 1.0\n',
    'apps/website/package.json': { name: 'website', dependencies: { '@docusaurus/core': '^3', react: '^18' } },
    'apps/website/src/components/Hero.tsx': 'export const H = 1;\n',
    'apps/website/src/pages/index.tsx': 'export default 1;\n',
    'apps/website/docusaurus.config.js': 'module.exports = {};\n',
    'apps/website/docs/intro.md': '# Intro\n',
  });
  overlapFree(r.check);
  for (const f of ['packages/foo/docs/guide.md', 'packages/foo/docs/diagram.png', 'packages/bar/README.md', 'packages/bar/CHANGELOG.md', 'apps/website/docs/intro.md', 'apps/website/src/components/Hero.tsx', 'apps/website/docusaurus.config.js']) {
    assert.equal(r.owner(f), 'knowledge', f);
  }
  assert.equal(r.owner('packages/foo/src/server.ts'), 'backend');
  assert.equal(r.owner('packages/bar/src/Button.tsx'), 'ui');
  // The docs site is confirmed by its manifest, with the line that says so.
  const site = r.entry('apps/website/**');
  assert.equal(site.status, 'confirmed');
  assert.equal(site.tier, 2);
  assert.equal(site.evidence[0].file, 'apps/website/package.json');
  assert.match(site.evidence[0].note, /@docusaurus\/core/);
  assert.ok(site.evidence[0].line > 0);
  // No documentation file is in a code section.
  for (const [f, s] of r.check.owners) if (/\.md$/.test(f)) assert.equal(s, 'knowledge', f);
  assert.deepEqual(r.check.errors, []);
});

test('planted 2: a workspace package renamed to a meaningless word keeps its section (from what it depends on)', () => {
  const files = (name) => ({
    'package.json': { name: 'mono', workspaces: ['packages/*'] },
    [`packages/${name}/package.json`]: { name, dependencies: { react: '^18', 'react-dom': '^18' } },
    [`packages/${name}/src/state.ts`]: 'export const s = 1;\n',
    [`packages/${name}/src/format.ts`]: 'export const f = 1;\n',
    [`packages/${name}/src/App.tsx`]: 'export default 1;\n',
    'packages/zap/package.json': { name: 'zap', dependencies: { fastify: '^4', '@prisma/client': '^5' } },
    'packages/zap/index.ts': '',
    'packages/orm/package.json': { name: 'quux', dependencies: { 'drizzle-orm': '^1' } },
    'packages/orm/index.ts': '',
  });
  const a = run(files('desktop-client'));
  const b = run(files('zephyr'));
  assert.equal(a.owner('packages/desktop-client/src/state.ts'), 'ui');
  assert.equal(b.owner('packages/zephyr/src/state.ts'), 'ui');
  assert.equal(b.entry('packages/zephyr/**').status, 'confirmed');
  assert.equal(b.owner('packages/zap/index.ts'), 'backend');
  assert.equal(b.owner('packages/orm/index.ts'), 'data');
});

test('planted 3: an unsupported CODEOWNERS line is reported, never used; the last matching line wins', () => {
  const r = run({
    'package.json': {},
    '.github/CODEOWNERS': ['# owners', '* @acme/everyone', '/console/ @acme/web-frontend', '!/console/legacy/ @acme/backend', '/jobs/[ab]*/ @acme/backend', '/reports/ @acme/backend-team', '/reports/ @acme/data-team', ''].join('\n'),
    'console/main.ts': '',
    'console/legacy/old.ts': '',
    'reports/q1.ts': '',
  });
  const unread = r.prov.unread.filter((u) => u.file === '.github/CODEOWNERS');
  assert.deepEqual(unread.map((u) => u.line), [4, 5]);
  assert.match(unread[0].reason, /negation/);
  assert.match(unread[1].reason, /ranges/);
  assert.ok(reviewLines(r.log).some((l) => l.includes('unread: .github/CODEOWNERS')));
  // A team name proposes a section; it is never confirmed.
  const c = r.entry('console/**');
  assert.equal(c.section, 'ui');
  assert.equal(c.status, 'proposed');
  assert.equal(c.tier, 3);
  assert.equal(c.evidence[0].line, 3);
  // The negated line was ignored: legacy stays with console.
  assert.equal(r.owner('console/legacy/old.ts'), 'ui');
  // Last match wins: reports belongs to the data team.
  assert.equal(r.owner('reports/q1.ts'), 'data');
});

test('planted 4: a Gradle settings file built by code makes its units unread; literal include() is read', () => {
  const modules = {
    'modules/orders/build.gradle.kts': 'dependencies {\n  implementation("org.springframework.boot:spring-boot-starter-web:3.2.0")\n}\n',
    'modules/orders/src/main/kotlin/Orders.kt': '',
    'modules/store/build.gradle.kts': 'dependencies { implementation("org.springframework.boot:spring-boot-starter-data-jpa") }\n',
    'modules/store/src/main/kotlin/Store.kt': '',
  };
  const dynamic = run({
    'settings.gradle.kts': 'rootProject.name = "shop"\nfile("modules").listFiles()!!.filter { it.isDirectory }.forEach { include(":modules:${it.name}") }\n',
    ...modules,
  });
  const u = dynamic.prov.unread.find((x) => x.file === 'settings.gradle.kts');
  assert.ok(u, 'the settings file is listed as unread');
  assert.equal(u.line, 2);
  assert.match(u.reason, /built by code/);
  assert.ok(!dynamic.prov.entries.some((e) => e.status === 'confirmed' && e.pattern.startsWith('modules/')));
  assert.equal(dynamic.owner('modules/orders/src/main/kotlin/Orders.kt'), null);

  const literal = run({ 'settings.gradle.kts': 'rootProject.name = "shop"\ninclude(":modules:orders", ":modules:store")\n', ...modules });
  assert.equal(literal.entry('modules/orders/**').status, 'confirmed');
  assert.equal(literal.owner('modules/orders/src/main/kotlin/Orders.kt'), 'backend');
  assert.equal(literal.owner('modules/store/src/main/kotlin/Store.kt'), 'data');
  assert.deepEqual(literal.prov.unread, []);
});

test('planted 5: a Cargo workspace "exclude" member is not a unit', () => {
  const r = run({
    'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\nexclude = ["crates/legacy"]\nresolver = "2"\n',
    'crates/api/Cargo.toml': '[package]\nname = "api"\nversion = "0.1.0"\n\n[dependencies]\naxum = "0.7"\nstore = { path = "../store" }\n',
    'crates/api/src/main.rs': '',
    'crates/store/Cargo.toml': '[package]\nname = "store"\n\n[dependencies]\nsqlx = { version = "0.7", features = ["postgres"] }\n',
    'crates/store/src/lib.rs': '',
    'crates/legacy/Cargo.toml': '[package]\nname = "legacy"\n\n[dependencies]\naxum = "0.6"\n',
    'crates/legacy/src/main.rs': '',
  });
  assert.equal(r.owner('crates/api/src/main.rs'), 'backend');
  assert.equal(r.owner('crates/store/src/lib.rs'), 'data');
  assert.equal(r.entry('crates/legacy/**'), undefined);
  assert.ok(!r.prov.entries.some((e) => e.evidence.some((x) => x.file === 'crates/legacy/Cargo.toml')));
  assert.equal(r.owner('crates/legacy/src/main.rs'), null);
  assert.ok(r.log.some((l) => l.includes('needs a section: crates/legacy/')));
});

test('planted 6: a catalog "website" in a folder named server goes to ui, and the conflict is listed', () => {
  const r = run({
    'package.json': {},
    'server/catalog-info.yaml': [
      'apiVersion: backstage.io/v1alpha1',
      'kind: Component',
      'metadata:',
      '  name: storefront',
      '  description: >',
      '    The public shop.',
      '  annotations:',
      '    backstage.io/techdocs-ref: dir:./handbook',
      'spec:',
      '  type: website',
      '  owner: team-shop',
      '  lifecycle: production',
      '',
    ].join('\n'),
    'server/src/index.ts': '',
    'server/handbook/setup.txt': '',
    'server/handbook/notes.md': '',
  });
  assert.equal(r.owner('server/src/index.ts'), 'ui');
  const e = r.entry('server/**');
  assert.equal(e.tier, 1);
  assert.equal(e.status, 'confirmed');
  assert.deepEqual(e.evidence[0], { file: 'server/catalog-info.yaml', line: 10, note: 'Backstage component "storefront" has spec.type website' });
  const c = r.prov.conflicts.find((x) => x.path === 'server');
  assert.equal(c.chosen.section, 'ui');
  assert.deepEqual(c.over.map((o) => o.section), ['backend']);
  assert.ok(reviewLines(r.log).some((l) => l.startsWith('  conflict: server/') && l.includes('-> ui') && l.includes('over backend')));
  // TechDocs source folder is knowledge.
  assert.equal(r.owner('server/handbook/setup.txt'), 'knowledge');
});

test('planted 7: a top-level folder with no evidence stays unplaced', () => {
  const r = run({ 'package.json': {}, 'src/components/A.tsx': '', 'zed/thing.bin': '', 'zed/more/data.bin': '' });
  assert.equal(r.owner('zed/thing.bin'), null);
  const u = r.entry('zed/');
  assert.equal(u.status, 'unplaced');
  assert.equal(u.section, null);
  assert.equal(u.files, 2);
  assert.ok(reviewLines(r.log).includes('  needs a section: zed/ (2 files)'));
  assert.ok(!Object.values(r.sections).some((s) => s.paths.some((p) => p.startsWith('zed'))));
});

// ---------- more ecosystems ----------

test('go.work and go.mod modules, pyproject with uv workspace members, Maven modules', () => {
  const r = run({
    'go.work': 'go 1.22\n\nuse (\n\t./svc/api\n\t./mods/gen\n)\n',
    'svc/api/go.mod': 'module example.com/api\n\ngo 1.22\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.1\n\tgolang.org/x/text v0.14.0 // indirect\n)\n',
    'svc/api/main.go': '',
    'mods/gen/go.mod': 'module example.com/gen\n',
    'mods/gen/main.go': '',
    'pyproject.toml': '[project]\nname = "root"\n\n[tool.uv.workspace]\nmembers = ["py/*"]\nexclude = ["py/scratch"]\n',
    'py/web/pyproject.toml': '[project]\nname = "web"\ndependencies = [\n  "Django>=5.0",  # the framework\n  "psycopg[binary]",\n]\n',
    'py/web/app/views.py': '',
    'py/scratch/pyproject.toml': '[project]\nname = "scratch"\ndependencies = ["flask"]\n',
    'py/scratch/x.py': '',
    'pom.xml': '<project><modules><module>jvm/store</module><!-- <module>jvm/old</module> --></modules></project>',
    'jvm/store/pom.xml': '<project><parent><artifactId>root</artifactId></parent><artifactId>store</artifactId><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-data-jpa</artifactId></dependency></dependencies></project>',
    'jvm/store/src/main/java/Store.java': '',
    'jvm/old/pom.xml': '<project><artifactId>old</artifactId><dependencies><dependency><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>',
    'jvm/old/Old.java': '',
  });
  assert.equal(r.owner('svc/api/main.go'), 'backend');
  assert.equal(r.owner('py/web/app/views.py'), 'backend');
  assert.equal(r.owner('py/scratch/x.py'), null);
  assert.equal(r.owner('jvm/store/src/main/java/Store.java'), 'data');
  assert.equal(r.owner('jvm/old/Old.java'), null);
  // A module with no layer evidence is not guessed: its folder stays unplaced.
  assert.equal(r.entry('mods/').status, 'unplaced');
});

test('declared architecture: Structurizr !docs, dependency-cruiser and ArchUnit layers named after sections', () => {
  const r = run({
    'package.json': {},
    'arch/workspace.dsl': 'workspace {\n  !docs ../handbook\n  !adrs decisions\n}\n',
    'arch/decisions/0001.txt': '',
    'handbook/a.txt': '',
    '.dependency-cruiser.json': JSON.stringify({ forbidden: [{ name: 'no-ui-to-data', from: { path: '^lib/ui' }, to: { path: '^lib/data(/|$)' } }] }),
    'lib/ui/a.ts': '',
    'lib/data/b.ts': '',
    'jvm/src/test/java/ArchitectureTest.java': 'layeredArchitecture().layer("Api").definedBy("..web..").layer("Data").definedBy("com.acme.store..");',
    'jvm/src/main/java/com/acme/web/C.java': '',
    'jvm/src/main/java/com/acme/store/S.java': '',
  });
  assert.equal(r.owner('handbook/a.txt'), 'knowledge');
  assert.equal(r.owner('arch/decisions/0001.txt'), 'knowledge');
  assert.equal(r.owner('lib/ui/a.ts'), 'ui');
  assert.equal(r.owner('lib/data/b.ts'), 'data');
  assert.equal(r.entry('lib/ui/**').tier, 1);
  assert.equal(r.owner('jvm/src/main/java/com/acme/web/C.java'), 'api');
  assert.equal(r.owner('jvm/src/main/java/com/acme/store/S.java'), 'data');
});

test('file kinds and imports: an unnamed folder that imports react is proposed as ui, with the files that say so', () => {
  const r = run({
    'package.json': {},
    'app/stores/Doc.ts': "import { observable } from 'mobx';\nimport { useState } from 'react';\n",
    'app/scenes/Home.ts': "import * as React from 'react';\n",
    'app/utils/x.ts': "import React from 'react';\n",
    'svc/a.ts': "import express from 'express';\n",
    'svc/b.ts': "import { Router } from 'express';\n",
    'svc/c.ts': "import { z } from 'zod';\n",
  });
  const a = r.entry('app/**');
  assert.equal(a.section, 'ui');
  assert.equal(a.status, 'proposed');
  assert.equal(a.tier, 4);
  assert.ok(a.evidence.some((e) => e.file === 'app/scenes/Home.ts' && e.line === 1 && /imports react/.test(e.note)));
  assert.equal(r.owner('app/stores/Doc.ts'), 'ui');
  assert.equal(r.owner('svc/c.ts'), 'backend');
});

test('a UI unit whose routes are .mdx pages keeps them, listed as an exception; .gitattributes marks docs', () => {
  const r = run({
    'package.json': { workspaces: ['apps/*'] },
    'apps/site/package.json': { name: 'site', dependencies: { next: '14' } },
    'apps/site/app/blog/page.mdx': '# Post\n',
    'apps/site/app/layout.tsx': '',
    'apps/site/README.md': '# site\n',
    'notes/guide.mdx': '# Guide\n',
    '.gitattributes': 'samples/** linguist-documentation\n*.png binary\n',
    'samples/demo.ts': '',
  });
  overlapFree(r.check);
  assert.equal(r.owner('apps/site/app/blog/page.mdx'), 'ui');
  assert.equal(r.owner('apps/site/README.md'), 'knowledge');
  assert.equal(r.owner('notes/guide.mdx'), 'knowledge');
  assert.equal(r.owner('samples/demo.ts'), 'knowledge');
  assert.ok(r.prov.exceptions.some((e) => e.pattern === 'apps/site/**/*.mdx' && e.section === 'ui'));
  assert.deepEqual(r.check.errors, []);
});

test('agent prompts under .claude/ stay platform; docs elsewhere never land in platform', () => {
  const root = repo({ 'package.json': {}, 'infra/README.md': '# infra\n', 'infra/main.tf': '', '.claude/agents/ui.md': '# ui agent\n' });
  const r = run(root);
  assert.equal(r.owner('.claude/agents/ui.md'), 'platform');
  assert.equal(r.owner('infra/README.md'), 'knowledge');
  assert.equal(r.owner('infra/main.tf'), 'platform');
  assert.deepEqual(r.check.errors, []);
});

// ---------- subset readers ----------

test('YAML subset: reads what it supports, refuses the rest with a line', () => {
  const parseYaml = (t) => parseYamlDocuments(t)[0];
  assert.deepEqual(parseYaml("packages:\n  - 'apps/*'\n  - \"pkgs/**\" # c\n  - '!**/test/**'\n"), { packages: ['apps/*', 'pkgs/**', '!**/test/**'] });
  const docs = parseYamlDocuments('kind: Component\nspec:\n  type: service\n  tags: [a, "b"]\n---\nkind: API\nlist:\n- x: 1\n  y: two\n');
  assert.deepEqual(docs, [{ kind: 'Component', spec: { type: 'service', tags: ['a', 'b'] } }, { kind: 'API', list: [{ x: '1', y: 'two' }] }]);
  assert.equal(parseYaml('d: |\n  line one\n  line two\nk: v\n').d, 'line one\nline two\n');
  for (const [text, line] of [['a: &x 1\nb: *x\n', 1], ['a: !!str 1\n', 1], ['a: one\n  two\n', 2], ['? complex\n', 1], ['a: [1, [2]]\n', 1]]) {
    assert.throws(() => parseYaml(text), (e) => e instanceof Unread && e.line === line, text);
  }
});

test('TOML subset: tables, arrays over lines, inline tables; refuses what it does not read', () => {
  const t = parseToml('# c\n[workspace]\nmembers = [\n  "a/*", # x\n  "b",\n]\n[dependencies]\nx = { path = "../x", version = "1" }\n"y.z" = \'1\'\n[[bin]]\nname = "one"\n[[bin]]\nname = "two"\n[tool.uv.workspace]\nmembers = ["p/*"]\n');
  assert.deepEqual(t.workspace.members, ['a/*', 'b']);
  assert.deepEqual(t.dependencies, { x: { path: '../x', version: '1' }, 'y.z': '1' });
  assert.deepEqual(t.bin.map((b) => b.name), ['one', 'two']);
  assert.deepEqual(t.tool.uv.workspace.members, ['p/*']);
  assert.throws(() => parseToml('a = 1\na = 2\n'), (e) => e instanceof Unread && e.line === 2);
  assert.throws(() => parseToml('a = what\n'), Unread);
});

test('an unreadable manifest is reported as unread, never guessed', () => {
  const files = ['Cargo.toml', 'pnpm-workspace.yaml', 'crates/a/Cargo.toml'];
  const text = { 'Cargo.toml': '[workspace]\nmembers = [ "crates/*" \n', 'pnpm-workspace.yaml': 'packages: &p\n  - a\n', 'crates/a/Cargo.toml': '' };
  const { units, unread } = findUnits(files, (f) => text[f] ?? null);
  assert.deepEqual(units, []);
  assert.deepEqual(unread.map((u) => u.file).sort(), ['Cargo.toml', 'pnpm-workspace.yaml']);
});

// ---------- review list, --check, kept edits, determinism ----------

test('the review list never has more than 20 lines: overflow rolls up to parent folders', () => {
  const files = { 'package.json': {} };
  for (let i = 0; i < 30; i++) for (let j = 0; j < 3; j++) files[`area${i % 3}/mod${i}/part${j}/x.bin`] = '';
  for (let i = 0; i < 3; i++) files[`area${i}/components/A.tsx`] = '';
  const r = run(files);
  const lines = reviewLines(r.log);
  assert.ok(lines.length <= 20, `${lines.length} lines`);
  assert.ok(lines.some((l) => l.includes('review: area0/')), lines.join('\n'));
  // The provenance file still has every item.
  assert.ok(r.prov.entries.filter((e) => e.status === 'unplaced').length >= 30);
  const many = reviewList({ entries: Array.from({ length: 50 }, (_, i) => ({ pattern: `top${i}/`, status: 'unplaced', files: i })), conflicts: [], unread: [] });
  assert.equal(many.lines.length, 20);
  assert.match(many.lines[19], /and 31 more/);
});

test('init --check writes nothing, exits 0 when up to date and 1 with a diff when the evidence changed', () => {
  const root = repo({ 'package.json': {}, 'src/components/A.tsx': '', 'docs/a.md': '' });
  init(root);
  const before = readFileSync(join(root, 'factory/sections.json'), 'utf8');
  const ok = runCli(root, ['init', '--check', '--repo', root]);
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /up to date/);
  writeRepo(root, { 'server/package.json': { name: 'x', dependencies: { express: '4' } }, 'server/index.js': '' });
  const changed = runCli(root, ['init', '--check', '--repo', root]);
  assert.equal(changed.code, 1, changed.out);
  assert.match(changed.out, /\+ factory\/sections\.json: "server\/\*\*",/);
  assert.equal(readFileSync(join(root, 'factory/sections.json'), 'utf8'), before);
  assert.equal(runCli(root, ['init', '--check', '--force', '--repo', root]).code, 1);
});

test('re-running init --force keeps a person\'s edits and accepted proposals, and does not re-add removed ones', () => {
  const root = repo({ 'package.json': {}, 'zed/a.bin': '', 'server/index.js': '', 'tools/x.sh': '', 'src/components/A.tsx': '' });
  const first = run(root);
  assert.equal(first.owner('zed/a.bin'), null);
  assert.equal(first.owner('tools/x.sh'), 'platform');
  // A person places zed/, moves tools/ to backend, accepts server/.
  const s = JSON.parse(readFileSync(join(root, 'factory/sections.json'), 'utf8'));
  s.sections.backend.paths.unshift('zed/**', 'tools/**');
  s.sections.platform.paths = s.sections.platform.paths.filter((p) => p !== 'tools/**');
  s.sections.ui.children = { widgets: { paths: ['src/components/**'] } };
  writeFileSync(join(root, 'factory/sections.json'), JSON.stringify(s, null, 2));
  const prov = JSON.parse(readFileSync(join(root, 'factory/init-provenance.json'), 'utf8'));
  prov.entries.find((e) => e.pattern === 'server/**').status = 'confirmed';
  writeFileSync(join(root, 'factory/init-provenance.json'), JSON.stringify(prov, null, 2));
  assert.equal(checkSections(root).warnings.some((w) => w.includes('server/** -> backend')), false);

  const again = run(root, { force: true });
  assert.equal(again.owner('zed/a.bin'), 'backend');
  assert.equal(again.owner('tools/x.sh'), 'backend');
  assert.equal(again.owner('src/components/A.tsx'), 'ui.widgets');
  assert.equal(again.entry('zed/**').tier, 0);
  assert.equal(again.entry('server/**').tier, 0);
  assert.equal(again.sections.platform.paths.includes('tools/**'), false);
  assert.deepEqual(again.check.errors, []);
  // And the kept state is stable.
  assert.equal(runCli(root, ['init', '--check', '--repo', root]).code, 0);
});

test('factory sections warns while proposed placements remain', () => {
  const r = run({ 'package.json': {}, 'server/index.js': '' });
  assert.equal(r.entry('server/**').status, 'proposed');
  assert.ok(r.check.warnings.some((w) => /1 placement\(s\) proposed by "factory init"/.test(w) && w.includes('server/** -> backend')));
});

test('output is byte-identical across runs and file order', () => {
  const files = {
    'package.json': { workspaces: ['packages/*'] },
    'packages/a/package.json': { name: 'a', dependencies: { vue: '3' } },
    'packages/a/src/App.vue': '',
    'packages/b/package.json': { name: 'b' },
    'packages/b/x.ts': '',
    '.github/CODEOWNERS': '/packages/b/ @acme/platform-team\n',
    'docs/x.md': '',
    'misc/y.bin': '',
  };
  const a = repo(files);
  const b = tempDir('ladder-copy-');
  cpSync(a, b, { recursive: true });
  init(a);
  init(b);
  for (const f of ['factory/sections.json', 'factory/init-provenance.json']) {
    assert.equal(readFileSync(join(a, f), 'utf8'), readFileSync(join(b, f), 'utf8'), f);
  }
  const list = ['b/x.ts', 'a/b/c.tsx', 'README.md', 'docs/z.md', 'tests/t.test.js', 'zz/q.bin', 'a/q.md'];
  const one = proposeSections(list);
  const two = proposeSections([...list].reverse());
  assert.deepEqual(one.paths, two.paths);
  assert.deepEqual(one.entries, two.entries);
});

// ---------- fix round (independent tester A: D1, m8, m9; tester B: D5) ----------

test('init --force keeps hand-written cards, declared, consumers and settings; --check names the missing ones', () => {
  const root = repo({ 'package.json': {}, 'src/components/A.tsx': '' });
  init(root);
  const mine = {
    'factory/map/declared.json': '[{ "from": "a", "to": "b", "why": "x" }]\n',
    'factory/map/consumers.json': '[{ "name": "mobile" }]\n',
    'factory/map/settings.json': '{ "coverage": { "allow": [] } }\n',
    'factory/cards/backend.json': '{ "section": "backend", "owner_agent": "my-agent" }\n',
  };
  writeRepo(root, mine);
  rmSync(join(root, 'factory/cards/data.json'));
  const check = runCli(root, ['init', '--check', '--repo', root]);
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /\+ factory\/cards\/data\.json \(does not exist yet\)/);
  assert.doesNotMatch(check.out, /declared\.json|consumers\.json|settings\.json|backend\.json/);
  const r = init(root, { force: true });
  for (const [f, text] of Object.entries(mine)) {
    assert.equal(readFileSync(join(root, f), 'utf8'), text, f);
    assert.ok(r.log.includes(`kept     ${f} (exists; init never replaces it)`), f);
  }
  assert.ok(r.log.includes('created  factory/cards/data.json'));
  assert.equal(runCli(root, ['init', '--check', '--repo', root]).code, 0);
});

test('proven-vendored folders go to ignore with their evidence, never into a section or the review list', () => {
  const root = repo({
    'go.mod': 'module example.com/app\n',
    'main.go': '',
    'api/h.go': '',
    'vendor/modules.txt': '# github.com/x/y v1.0.0\n',
    'vendor/github.com/x/y/security/s.go': '',
    'vendor/github.com/x/y/api/a.go': '',
    'lib/vendor/z/z.go': '',
  });
  git(root, 'init', '-q');
  const r = run(root);
  const s = JSON.parse(readFileSync(join(r.root, 'factory/sections.json'), 'utf8'));
  assert.ok(s.ignore.includes('vendor/**'), s.ignore.join(', '));
  assert.ok(!Object.values(r.sections).some((x) => x.paths.some((p) => p.includes('vendor/github.com'))));
  assert.ok(!r.log.some((l) => /vendor\/github|review: vendor/.test(l)), r.log.join('\n'));
  assert.deepEqual(r.prov.ignored, [{ pattern: 'vendor/**', evidence: [{ file: 'vendor/modules.txt', note: 'vendored (go-mod-vendor)' }] }]);
  // A folder merely named vendor, with no proof, is still placed or listed.
  assert.ok(r.prov.entries.some((e) => e.pattern.startsWith('lib/')));
  assert.deepEqual(r.check.errors.filter((e) => e.startsWith('vendor/')), []);
});

test('Foundry build files at the root are platform; a root pyproject on django places its package as backend', () => {
  const r = run({
    'foundry.toml': '[profile.default]\n',
    'remappings.txt': 'forge-std/=lib/forge-std/src/\n',
    'src/Pool.sol': '',
    'pyproject.toml': '[project]\nname = "shop-core"\ndependencies = ["Django>=5"]\n',
    'shop_core/__init__.py': '',
    'shop_core/order/utils.py': '',
    'shop_core/order/migrations/0001.py': '',
  });
  assert.equal(r.owner('remappings.txt'), 'platform');
  assert.equal(r.entry('remappings.txt').status, 'confirmed');
  assert.equal(r.entry('foundry.toml').status, 'confirmed');
  assert.equal(r.owner('shop_core/order/utils.py'), 'backend');
  assert.equal(r.owner('shop_core/order/migrations/0001.py'), 'data');
  assert.equal(r.entry('shop_core/**').evidence[0].note, 'depends on django');
});

test('outside git, a declared workspace member named vendor is not ignored', () => {
  const r = run({
    'package.json': { workspaces: ['packages/*'] },
    'packages/vendor/package.json': { name: 'vendor-app', dependencies: { react: '18' } },
    'packages/vendor/src/App.tsx': '',
    'dist/x.js': '',
  });
  const s = JSON.parse(readFileSync(join(r.root, 'factory/sections.json'), 'utf8'));
  assert.ok(!s.ignore.includes('**/vendor/**'), s.ignore.join(', '));
  assert.ok(s.ignore.includes('**/dist/**'));
  assert.equal(r.owner('packages/vendor/src/App.tsx'), 'ui');
});

test('*.e2e-spec.* files are tests (quality), wherever they are', () => {
  const r = run({
    'apps/api/package.json': { name: 'api', dependencies: { '@nestjs/core': '10' } },
    'apps/api/src/app.ts': '',
    'apps/api/src/app.e2e-spec.ts': '',
    'apps/api/test/me.spec.ts': '',
  });
  assert.equal(r.owner('apps/api/src/app.ts'), 'backend');
  assert.equal(r.owner('apps/api/src/app.e2e-spec.ts'), 'quality');
  assert.equal(r.owner('apps/api/test/me.spec.ts'), 'quality');
});
