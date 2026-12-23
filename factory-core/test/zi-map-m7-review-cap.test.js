// M5/M7: the first review list has 20 items or fewer, batches lose nothing, and a large weak pick stays on its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tempDir, writeFiles, git, commitAll, runCli } from './helpers.js';

const NAMES = ['amber', 'bronze', 'cobalt', 'denim', 'ecru', 'flax', 'gold', 'honey', 'indigo', 'jade', 'khaki', 'lilac'];
const FOLDERS = NAMES.map((n) => `shared/${n}/`);
const FILES = NAMES.map((n) => `apps/portal/src/features/${n}/${n}Login.ts`);
const BIG = 'quarry/views/';

function makeRepo() {
  const root = tempDir('cap-');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  const plain = 'export const x = 1;\n';
  const view = "import React from 'react';\nexport const V = () => <p />;\n";
  const files = {
    'package.json': { name: 'acme', private: true, workspaces: ['apps/*'], scripts: { test: 'node --test' } },
    'apps/portal/package.json': { name: '@acme/portal', dependencies: { react: '19' } },
    'apps/portal/src/App.tsx': view,
    'shared/components/Box.tsx': view, // one placed child, so its siblings are asked about one by one
  };
  for (const d of FOLDERS) files[`${d}a.ts`] = plain;
  for (const f of FILES) {
    files[f] = "'use server';\nexport async function go() {}\n";
    files[f.replace(/[^/]+$/, 'View.tsx')] = view;
  }
  // The planted wrong pick: plain code proposed as ui only because of the folder's name.
  for (let i = 0; i < 40; i++) files[`${BIG}tally${i}.ts`] = plain;
  writeFiles(root, files);
  commitAll(root);
  return root;
}

function setup(root) {
  const run = runCli(root, ['setup', '--json']);
  assert.equal(run.code, 3, run.out);
  return JSON.parse(run.out).review;
}

// A member or path may be written as an item id, a pattern or a file.
const norm = (s) => s.replace(/^(place|root):/, '').replace('/**/', '/').replace(/\*\*$/, '');
// Risk and contract items name files too, but they do not ask where those files belong.
const placements = (review) => review.filter((i) => !/^(risk|contract):/.test(i.id ?? ''));
const listed = (i) => [...(i.members ?? []), ...(i.paths ?? [])].map((m) => norm(m.id ?? m.path ?? m));
const names = (i) => [norm(i.id ?? ''), ...listed(i)];
const has = (i, target) => names(i).some((n) => n === target || (target.endsWith('/') && n.startsWith(target)));

test('the first review list is 20 or fewer, and its batches lose nothing', () => {
  const root = makeRepo();
  const review = setup(root);
  assert.ok(review.length <= 20, `${review.length} items:\n${review.map((i) => i.id).join('\n')}`);

  const items = placements(review);
  const lost = [...FOLDERS, ...FILES, BIG].filter((t) => !items.some((i) => has(i, t)));
  assert.deepEqual(lost, [], 'no item names these');

  const big = items.filter((i) => has(i, BIG));
  assert.equal(big.length, 1, `${BIG} must be in exactly one item`);
  const others = [...FOLDERS, ...FILES].filter((t) => has(big[0], t));
  assert.deepEqual(others, [], `${BIG} is batched with other things in ${big[0].id}`);

  const batch = items.find((i) => [...FOLDERS, ...FILES].filter((t) => has(i, t)).length >= 2);
  assert.ok(batch, 'no batch item');
  const members = [...FOLDERS, ...FILES].filter((t) => has(batch, t));
  const answer = runCli(root, ['review', batch.id, 'confirm']);
  assert.equal(answer.code, 0, answer.out);
  const after = placements(setup(root));
  const back = members.filter((t) => after.some((i) => has(i, t)));
  assert.deepEqual(back, [], `still listed after confirming ${batch.id}`);
});
