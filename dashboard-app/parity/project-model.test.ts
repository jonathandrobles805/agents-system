// The Project tab's counting. Run in dashboard-app: node --test parity/project-model.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { levelOf, rowsOf, settle, treeOf, usersOf, type PData, type PFile } from '../src/projectModel.ts';

const paths: [string, number, PFile['role'], number[]][] = [
  ['apps/web/src/page.ts', 0, 'code', [2, 3]], ['apps/web/src/page.test.ts', 0, 'test', [0, 3]],
  ['apps/web/src/lib/help.ts', 0, 'code', []], ['packages/ui/a.ts', 1, 'code', [4]], ['packages/ui/b.ts', 1, 'code', [3]], ['README.md', -1, 'document', []],
];
const d: PData = {
  name: 'x', root: '/x', made: '', branch: null, commit: null, problems: [], searched: false, left_out: [], counts: {}, screens: 0,
  parts: [{ dir: 'apps/web', name: 'web', type: 'website', owner: null }, { dir: 'packages/ui', name: 'ui', type: 'library', owner: null }],
  files: paths.map(([path, part, role, uses]) => ({ path, part, role, uses, lines: 1, owner: null, tests: 0, ai: null })),
};

test('the first step shows the parts; tests do not bend it, and count only when asked', () => {
  const l = levelOf(d, '');
  assert.deepEqual(l.boxes.map((b) => [b.name, b.files.length]), [['web', 2], ['ui', 2]]);
  assert.deepEqual(l.links, [{ from: 'apps/web', to: 'packages/ui', n: 1 }]);
  assert.equal(levelOf(d, '', true).links[0]!.n, 2);
  assert.deepEqual(rowsOf(l), [['apps/web'], ['packages/ui']]);
});

test('going inside: a step with only one folder is skipped, and links to the outside are counted', () => {
  assert.equal(settle(d, 'apps/web'), 'apps/web/src');
  const l = levelOf(d, 'apps/web/src');
  assert.deepEqual(l.boxes.map((b) => [b.key, b.open]), [['apps/web/src/page.ts', false], ['apps/web/src/lib', true]]);
  assert.deepEqual(l.outside, { usedBy: 0, uses: 1 });
});

test('files that use each other do not hang the layout', () => {
  assert.equal(rowsOf(levelOf(d, 'packages/ui')).flat().length, 2);
});

test('the tree holds every file once, and who uses a file is the other side of what it uses', () => {
  const all = new Set(d.files.flatMap((f) => f.path.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))));
  assert.deepEqual(treeOf(d, all, () => true).filter((r) => !r.folder).map((r) => r.path).sort(), paths.map(([p]) => p).sort());
  assert.deepEqual(usersOf(d)[3], [0, 1, 4]);
});
