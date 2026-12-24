// The Project tab's counting. Run in dashboard-app: node --test parity/project-model.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { levelOf, readBy, rowsOf, settle, treeOf, usersOf, type PData, type PFile } from '../src/projectModel.ts';

const paths: [string, number, PFile['role'], number[]][] = [
  ['apps/web/src/page.ts', 0, 'code', [2, 3]], ['apps/web/src/page.test.ts', 0, 'test', [0, 3]],
  ['apps/web/src/lib/help.ts', 0, 'code', []], ['packages/ui/a.ts', 1, 'code', [4]], ['packages/ui/b.ts', 1, 'code', [3]], ['README.md', -1, 'document', []],
];
const d: PData = {
  name: 'x', root: '/x', made: '', branch: null, commit: null, problems: [], searched: false, counts: {}, screens: 0,
  parts: [{ dir: 'apps/web', name: 'web', type: 'website', owner: null }, { dir: 'packages/ui', name: 'ui', type: 'library', owner: null }],
  files: paths.map(([path, part, role, uses]) => ({ path, part, role, uses, lines: 1, owner: null, tests: 0, ai: null })),
};

test('the first step shows the parts; tests do not bend it, and count only when asked', () => {
  const l = levelOf(d, '');
  assert.deepEqual(l.boxes.map((b) => [b.name, b.files.length]), [['web', 2], ['ui', 2], ['other files here', 1]]);
  assert.deepEqual(l.links, [{ from: 'apps/web', to: 'packages/ui', n: 1 }]);
  assert.equal(levelOf(d, '', true).links[0]!.n, 2);
  assert.deepEqual(rowsOf(l), [['apps/web'], ['packages/ui'], ['\0loose']]);
});

test('going inside: a step with only one folder is skipped, and links to the outside are counted', () => {
  assert.equal(settle(d, 'apps/web'), 'apps/web/src');
  const l = levelOf(d, 'apps/web/src');
  assert.deepEqual(l.boxes.map((b) => [b.key, b.open]), [['apps/web/src/page.ts', false], ['apps/web/src/lib', true], ['apps/web/src\0loose', true]]);
  assert.deepEqual(l.outside, { usedBy: 0, uses: 1 });
});

test('a folder that was not analysed is shown beside the source, never skipped', () => {
  const more: PData = { ...d, files: [...d.files, ...['apps/web/dist/a.js', 'apps/web/dist/b.js', 'rust/lib.rs'].map((path): PFile => ({ path, part: -1, role: 'outside', why: 'git ignores it', uses: [], lines: 0, owner: null, tests: 0, ai: null })), { path: 'node_modules', part: -1, role: 'closed', count: 900, why: 'installed packages', uses: [], lines: 0, owner: null, tests: 0, ai: null }] };
  assert.equal(settle(more, 'apps/web'), 'apps/web');
  const dist = levelOf(more, 'apps/web').boxes.find((b) => b.key === 'apps/web/dist')!;
  assert.deepEqual([dist.note, dist.why], ['2 files', 'git ignores it']);
  assert.deepEqual(levelOf(more, '').boxes.map((b) => b.name), ['web', 'ui', 'other files here', 'rust/', 'node_modules/']);
});

test('the map names every folder, also those without code', () => {
  const more: PData = { ...d, files: [...d.files, ...([['docs/a.md', 'document'], ['e2e/x.test.ts', 'test'], ['packages/tokens/t.json', 'settings'], ['.github/ci.yml', 'other']] as const).map(([path, role]): PFile => ({ path, part: -1, role, uses: [], lines: 0, owner: null, tests: 0, ai: null }))] };
  const l = levelOf(more, '');
  assert.equal(readBy({ ...more, searched: true, files: more.files.map((f, i) => (i ? f : { ...f, ai: 'read' })) }, [0, 1, 2])!.read, 1);
  assert.deepEqual([...l.boxes].sort((a, b) => ['docs', 'e2e', 'packages/tokens', '.github'].indexOf(a.key) - ['docs', 'e2e', 'packages/tokens', '.github'].indexOf(b.key) || 0).filter((b) => b.quiet && b.key !== '\0loose').concat(l.boxes.filter((b) => b.key === '\0loose')).map((b) => [b.key, b.note]), [['docs', 'documents · 1 file'], ['e2e', 'tests · 1 file'], ['packages/tokens', 'settings · 1 file'], ['.github', 'other files · 1 file'], ['\0loose', 'not code · 1 file']]);
  assert.deepEqual(rowsOf(l).at(-1), ['docs', 'e2e', 'packages/tokens', '.github', '\0loose']);
});

test('files that use each other do not hang the layout', () => {
  assert.equal(rowsOf(levelOf(d, 'packages/ui')).flat().length, 2);
});

test('the tree holds every file once, and who uses a file is the other side of what it uses', () => {
  const all = new Set(d.files.flatMap((f) => f.path.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))));
  assert.deepEqual(treeOf(d, all, () => true).filter((r) => !r.folder).map((r) => r.path).sort(), paths.map(([p]) => p).sort());
  assert.deepEqual(usersOf(d)[3], [0, 1, 4]);
});
