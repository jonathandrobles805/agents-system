import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createResolver, mockTargets } from '../lib/map/packages.js';

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'pkg-'));
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return { root, files: Object.keys(files).sort() };
}

const r = repo({
  'packages/core/package.json': {
    name: '@acme/core',
    exports: { './accounts/*': './src/accounts/*.ts', '.': { types: './dist/index.d.ts', default: './src/index.ts' } },
    imports: { '#db': './src/db.ts', '#platform/*': { electron: './src/platform/*.electron.ts', default: './src/platform/*.ts' } },
  },
  'packages/core/src/index.ts': '',
  'packages/core/src/accounts/sync.ts': '',
  'packages/core/src/db.ts': '',
  'packages/core/src/platform/fs.ts': '',
  'packages/core/src/platform/fs.electron.ts': '',
  'packages/core/src/store.ts': '',
  'packages/core/src/store.web.ts': '',
  'packages/core/src/__mocks__/store.ts': '',
  'packages/ui/package.json': { name: '@acme/ui' },
  'packages/ui/src/Button.tsx': '',
  'packages/web/tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", /* note */ "paths": { "@/*": ["src/*"], }, } }',
  'packages/web/src/app.ts': '',
  'packages/web/src/util/date.ts': '',
});
const resolve = createResolver(r.root, r.files);

test('workspace package with an exports map (pattern and conditions)', () => {
  assert.deepEqual(resolve('packages/web/src/app.ts', '@acme/core/accounts/sync'), ['packages/core/src/accounts/sync.ts']);
  assert.deepEqual(resolve('packages/web/src/app.ts', '@acme/core'), ['packages/core/src/index.ts']);
});

test('workspace package without exports falls back to its folders', () => {
  assert.deepEqual(resolve('packages/web/src/app.ts', '@acme/ui/src/Button'), ['packages/ui/src/Button.tsx']);
});

test('#imports of the importing package, every platform variant', () => {
  assert.deepEqual(resolve('packages/core/src/accounts/sync.ts', '#db'), ['packages/core/src/db.ts']);
  assert.deepEqual(resolve('packages/core/src/index.ts', '#platform/fs').sort(), [
    'packages/core/src/platform/fs.electron.ts',
    'packages/core/src/platform/fs.ts',
  ]);
});

test('relative import also links platform variants', () => {
  assert.deepEqual(resolve('packages/core/src/index.ts', './store').sort(), ['packages/core/src/store.ts', 'packages/core/src/store.web.ts']);
});

test('tsconfig paths with comments and trailing commas, scoped to the folder', () => {
  assert.deepEqual(resolve('packages/web/src/app.ts', '@/util/date'), ['packages/web/src/util/date.ts']);
  assert.deepEqual(resolve('packages/core/src/index.ts', '@/util/date'), []);
});

test('npm packages from node_modules resolve to nothing', () => {
  assert.deepEqual(resolve('packages/web/src/app.ts', 'react'), []);
});

test('manual mocks are paired with the real module', () => {
  assert.deepEqual(mockTargets(r.files), [['packages/core/src/__mocks__/store.ts', 'packages/core/src/store.ts']]);
});
