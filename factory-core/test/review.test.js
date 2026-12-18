// `factory review` and factory/decisions.json: a person's decisions, applied by
// init after its own proposals, so they survive every re-run of `factory setup`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup } from '../lib/setup.js';
import { checkSections } from '../lib/sections.js';
import { tempDir, writeFiles, git, commitAll, runCli } from './helpers.js';

function repo() {
  const root = tempDir('review-');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  writeFiles(root, {
    'package.json': { name: 'mono', private: true, workspaces: ['apps/*', 'packages/*'], scripts: { test: 'node --test' } },
    'apps/web/package.json': { name: 'web', dependencies: { next: '15', react: '19' }, scripts: { test: 'x' } },
    'apps/web/src/components/Poll.tsx': 'export const P = 1;\n',
    'apps/web/src/app/page.tsx': 'export default 1;\n',
    'apps/web/src/app/api/polls/route.ts': "import { NextResponse } from 'next/server';\n",
    'apps/web/src/proxy.ts': "import { getSession } from './lib/auth';\n",
    'apps/web/src/lib/auth.ts': "import { betterAuth } from 'better-auth';\n",
    'apps/web/src/features/poll/actions.ts': '"use server";\nexport const a = 1;\n',
    'apps/web/src/features/vote/actions.ts': '"use server";\nexport const a = 1;\n',
    'packages/tailwind-config/package.json': { name: '@acme/tailwind-config' },
    'packages/tailwind-config/index.js': 'module.exports = {};\n',
    'packages/billing/package.json': { name: '@acme/billing' },
    'packages/billing/src/stripe.ts': 'export const s = 1;\n',
    'biome.json': '{}\n',
    'scripts/deploy.sh': 'echo deploy\n',
  });
  commitAll(root, 'initial');
  return root;
}
const read = (root, rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const ids = (r) => r.review.map((i) => i.id);
function decide(root, ...args) {
  const r = runCli(root, ['review', ...args]);
  assert.equal(r.code, 0, r.out);
}
async function twice(root) {
  await setup(root);
  return setup(root);
}

test('factory review lists every item with its id and every pattern in full; risk rules without a status and contracts are items', async () => {
  const root = repo();
  await setup(root);
  const { code, out } = runCli(root, ['review']);
  assert.equal(code, 0, out);
  for (const line of ['place:apps/web/src/**/proxy.ts', 'place:packages/tailwind-config/**', 'root:biome.json', 'risk:security:auth', 'risk:platform:payments', 'contract:api:routes', 'unread:scripts/:shell']) {
    assert.ok(out.split('\n').some((l) => l.startsWith(`  ${line} `)), `${line} missing:\n${out}`);
  }
  assert.ok(!out.includes('e.g.'), out);
  assert.match(out, /risk:security:auth .*apps\/web\/src\/\*\*\/proxy\.ts.*apps\/web\/src\/lib\/\*\*\/auth\.ts/);
});

test('factory review <id> <action> writes factory/decisions.json and nothing else; an unknown id or a wrong action is refused', async () => {
  const root = repo();
  await setup(root);
  const snapshot = () => {
    const out = {};
    const walk = (d) => readdirSync(join(root, d)).forEach((n) => (statSync(join(root, d, n)).isDirectory() ? walk(`${d}/${n}`) : (out[`${d}/${n}`] = readFileSync(join(root, d, n), 'utf8'))));
    walk('factory');
    return out;
  };
  const before = snapshot();
  decide(root, 'root:biome.json', 'confirm');
  const after = snapshot();
  assert.deepEqual(read(root, 'factory/decisions.json'), { decisions: [{ item: 'root:biome.json', action: 'confirm' }] });
  delete after['factory/decisions.json'];
  assert.deepEqual(after, before);
  assert.notEqual(runCli(root, ['review', 'place:nowhere/**', 'confirm']).code, 0);
  assert.notEqual(runCli(root, ['review', 'unread:scripts/:shell', 'move', 'ui']).code, 0);
  assert.notEqual(runCli(root, ['review', 'place:packages/billing/**', 'move', 'nosuch']).code, 0);
});

test('confirm, move, drop and allow-unread survive two more runs of setup and leave the list', async () => {
  const root = repo();
  await setup(root);
  decide(root, 'place:apps/web/src/lib/**/auth.ts', 'confirm');
  decide(root, 'place:packages/tailwind-config/**', 'move', 'ui');
  decide(root, 'risk:platform:payments', 'drop');
  decide(root, 'unread:scripts/:shell', 'allow-unread', 'run by hand, checked by shellcheck in CI');
  const r = await twice(root);
  const settled = ['place:apps/web/src/lib/**/auth.ts', 'place:packages/tailwind-config/**', 'risk:platform:payments', 'unread:scripts/:shell'];
  assert.deepEqual(ids(r).filter((i) => settled.includes(i)), []);
  const { sections } = read(root, 'factory/sections.json');
  assert.ok(sections.ui.paths.includes('packages/tailwind-config/**') && !sections.platform.paths.includes('packages/tailwind-config/**'));
  const prov = read(root, 'factory/init-provenance.json').entries;
  assert.equal(prov.find((e) => e.pattern === 'apps/web/src/lib/**/auth.ts').status, 'confirmed');
  assert.ok(!read(root, 'factory/cards/platform.json').risk.some((x) => x.tags.includes('payments')));
  const allow = read(root, 'factory/map/settings.json').coverage.allow;
  assert.deepEqual(allow, [{ item: 'unread:scripts/:shell', paths: ['scripts/deploy.sh'], reason: 'run by hand, checked by shellcheck in CI' }]);
  assert.deepEqual(r.notes.filter((n) => n.startsWith('stale')), []);
});

test('a name-glob moved between sections is excluded from its old owner: no "more than one section", on every run', async () => {
  const root = repo();
  await setup(root);
  decide(root, 'place:apps/web/src/**/proxy.ts', 'move', 'platform');
  const r = await twice(root);
  assert.equal(r.failed, undefined, r.error);
  const check = checkSections(root);
  assert.deepEqual(check.errors.filter((e) => /more than one section/.test(e)), []);
  assert.equal(check.owners.get('apps/web/src/proxy.ts'), 'platform');
  assert.ok(!ids(r).includes('place:apps/web/src/**/proxy.ts'));
});

test('drop-paths takes single paths out of a risk rule and keeps the rest', async () => {
  const root = repo();
  await setup(root);
  decide(root, 'risk:security:auth', 'drop-paths', 'apps/web/src/**/proxy.ts');
  await twice(root);
  const auth = read(root, 'factory/cards/security.json').risk.find((x) => x.tags.includes('auth'));
  assert.ok(!auth.paths.includes('apps/web/src/**/proxy.ts') && auth.paths.includes('apps/web/src/lib/**/auth.ts'), auth.paths.join(' '));
  assert.equal(auth.status, 'confirmed');
});

test('a decision whose item is gone is reported as stale once, and kept in decisions.json', async () => {
  const root = repo();
  await setup(root);
  const decisions = { decisions: [{ item: 'place:gone/**', action: 'confirm' }, { item: 'unread:gone/:shell', action: 'allow_unread', reason: 'x' }] };
  writeFileSync(join(root, 'factory/decisions.json'), JSON.stringify(decisions));
  const r = await setup(root);
  assert.deepEqual(r.notes.filter((n) => n.startsWith('stale')), [
    'stale decision: place:gone/** (confirm): no such item now; change or remove it in factory/decisions.json',
    'stale decision: unread:gone/:shell (allow_unread): no such item now; change or remove it in factory/decisions.json',
  ]);
  assert.deepEqual(read(root, 'factory/decisions.json'), decisions);
});

test('a root file stays confirmed: by factory review, and by hand in the provenance file', async () => {
  const root = repo();
  await setup(root);
  decide(root, 'root:biome.json', 'confirm');
  assert.ok(!ids(await twice(root)).includes('root:biome.json'));
  const hand = repo();
  await setup(hand);
  const prov = read(hand, 'factory/init-provenance.json');
  prov.entries.find((e) => e.pattern === 'biome.json').status = 'confirmed';
  writeFileSync(join(hand, 'factory/init-provenance.json'), JSON.stringify(prov));
  assert.ok(!ids(await twice(hand)).includes('root:biome.json'));
});

test('setup exits 3 listing only unsettled items, and 0 once check passes and every item is settled', async () => {
  const root = repo();
  const first = await setup(root);
  assert.equal(first.exit, 3);
  decide(root, 'root:biome.json', 'confirm');
  const second = await setup(root);
  assert.equal(second.exit, 3);
  assert.deepEqual(ids(second), ids(first).filter((i) => i !== 'root:biome.json'));
  for (const { id } of second.review) {
    assert.ok(id, 'every item here has an id');
    if (id.startsWith('unread:')) decide(root, id, 'allow-unread', 'run by hand');
    else decide(root, id, 'confirm');
  }
  const done = await setup(root);
  assert.deepEqual(done.review, []);
  assert.equal(done.exit, 0);
  assert.equal(runCli(root, ['setup']).code, 0);
});
