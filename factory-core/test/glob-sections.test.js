import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globToRegex, matchesAny } from '../lib/glob.js';
import { checkSections, classify, isWithin, loadSections, validateSections } from '../lib/sections.js';
import { baseSections, cleanup, makeFixture, writeFiles } from './helpers.js';

test('glob: ** crosses folders, * stays in one, ? is one char', () => {
  assert.ok(globToRegex('src/**').test('src/a/b/c.js'));
  assert.ok(globToRegex('src/**/x.js').test('src/x.js'));
  assert.ok(globToRegex('src/**/x.js').test('src/a/b/x.js'));
  assert.ok(globToRegex('src/*.js').test('src/a.js'));
  assert.ok(!globToRegex('src/*.js').test('src/a/b.js'));
  assert.ok(globToRegex('a?.js').test('ab.js'));
  assert.ok(!globToRegex('a?.js').test('abc.js'));
  assert.ok(globToRegex('file.(x).js').test('file.(x).js'), 'special characters are literal');
});

test('glob: ! excludes', () => {
  assert.ok(matchesAny('src/ui/a.js', ['src/ui/**', '!**/*.test.*']));
  assert.ok(!matchesAny('src/ui/a.test.js', ['src/ui/**', '!**/*.test.*']));
  assert.ok(!matchesAny('src/api/a.js', ['src/ui/**']));
  assert.ok(!matchesAny('src/ui/a.js', ['!src/ui/**']), 'only exclusions never include');
});

test('sections: validation errors', () => {
  assert.ok(validateSections({ version: 2, sections: { ui: { paths: ['a'] } } }).some((e) => e.includes('version')));
  assert.ok(validateSections({ version: 1, sections: { UI: { paths: ['a'] } } }).some((e) => e.includes('"UI"')));
  assert.ok(validateSections({ version: 1, sections: { ui: { paths: ['a'], owner: 'x' } } }).some((e) => e.includes('unknown field "owner"')));
  assert.ok(validateSections({ version: 1, sections: { ui: {} } }).some((e) => e.includes('needs "paths"')));
  assert.ok(validateSections({ version: 1, sections: {} }).some((e) => e.includes('empty')));
  assert.ok(validateSections({ version: 1, sections: { ui: { paths: ['a'], children: { Bad: { paths: ['a'] } } } } }).some((e) => e.includes('"ui.Bad"')));
  assert.deepEqual(validateSections(baseSections()), []);
});

test('sections: one level classify, unmapped, overlap', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  const tree = loadSections(root);
  assert.deepEqual(classify(tree, 'src/ui/history.js'), { section: 'ui', problem: null });
  assert.deepEqual(classify(tree, 'src/ui/history.test.js'), { section: 'quality', problem: null });
  assert.deepEqual(classify(tree, 'src/api/history.js'), { section: 'api', problem: null });
  assert.equal(classify(tree, 'random/x.txt').problem, 'unmapped');

  const r = checkSections(root);
  assert.deepEqual(r.errors, []);
  assert.equal(r.counts.ui, 3);

  writeFiles(root, { 'random/x.txt': 'x' });
  assert.ok(checkSections(root).errors.some((e) => e.startsWith('random/x.txt: belongs to no section')));
});

test('sections: overlap is an error', (t) => {
  const s = baseSections();
  s.sections.ui.paths = ['src/ui/**']; // no longer excludes tests -> overlaps quality
  const root = makeFixture({ sections: s });
  t.after(() => cleanup(root));
  const tree = loadSections(root);
  assert.deepEqual(classify(tree, 'src/ui/history.test.js').problem, { overlap: ['ui', 'quality'] });
  assert.ok(checkSections(root).errors.some((e) => e.includes('more than one section')));
});

test('sections: nested levels', (t) => {
  const s = baseSections();
  s.sections.ui.children = { forms: { paths: ['src/ui/forms/**'] } };
  const root = makeFixture({ sections: s, files: { 'src/ui/forms/login.js': 'export const x = 1;\n' } });
  t.after(() => cleanup(root));
  const tree = loadSections(root);
  assert.equal(classify(tree, 'src/ui/forms/login.js').section, 'ui.forms');
  assert.equal(classify(tree, 'src/ui/history.js').section, 'ui', 'files outside every child stay in the parent');
  assert.equal(tree.nodes.get('ui.forms').depth, 2);
  assert.ok(isWithin('ui.forms', 'ui'));
  assert.ok(isWithin('ui', 'ui'));
  assert.ok(!isWithin('ui', 'ui.forms'));
  assert.ok(!isWithin('uix', 'ui'));
  assert.deepEqual(checkSections(root).errors, []);
});

test('sections: child pattern outside its parent is reported', (t) => {
  const s = baseSections();
  s.sections.ui.children = { stray: { paths: ['src/api/history.js'] } };
  const root = makeFixture({ sections: s });
  t.after(() => cleanup(root));
  const errors = checkSections(root).errors;
  assert.ok(errors.some((e) => e.includes('src/api/history.js: matches sub-section "ui.stray" but not its parent "ui"')), errors.join('\n'));
});
