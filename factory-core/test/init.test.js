// Regression tests for `factory init` defects 15 and 16 from the independent
// acceptance report: nested folders, monorepo packages, "hooks" context, and
// vendored/generated code in the default ignore list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

import { dirname, join } from 'node:path';
import { init, DEFAULT_IGNORE, proposeSections, packageSection } from '../lib/init.js';
import { checkSections } from '../lib/sections.js';
import { tempDir } from './helpers.js';
import { matchesAny } from '../lib/glob.js';

function repo(files) {
  const root = tempDir('v3init-');
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return root;
}

function run(files) {
  const root = repo(files);
  const { log } = init(root);
  const sections = JSON.parse(readFileSync(join(root, 'factory/sections.json'), 'utf8')).sections;
  const check = checkSections(root);
  const owner = (f) => check.owners.get(f) || null;
  return { root, log, sections, check, owner };
}

const noOverlap = (check) => assert.deepEqual(check.errors.filter((e) => /more than one section|not its parent/.test(e)), []);

test('15: nested folders are found below unnamed parents (src/app/routes, server/src/controllers)', () => {
  const r = run({
    'src/main.ts': '',
    'src/app/routes/article.ts': '',
    'src/app/routes/auth/login.ts': '',
    'src/app/models/user.ts': '',
    'server/src/controllers/user.js': '',
    'server/src/index.js': '',
    'package.json': '{}',
  });
  noOverlap(r.check);
  assert.equal(r.owner('src/app/routes/article.ts'), 'api');
  assert.equal(r.owner('src/app/routes/auth/login.ts'), 'security');
  assert.equal(r.owner('src/app/models/user.ts'), 'data');
  assert.equal(r.owner('server/src/controllers/user.js'), 'api');
  // The loose entry file stays for a person to decide, and is reported.
  assert.equal(r.owner('src/main.ts'), null);
  assert.ok(r.log.some((l) => l.includes('needs a section: src/')));
});

test('15: switches inside a section follow the allowed list and never overlap', () => {
  const r = run({
    'backend/server.js': '',
    'backend/routes/user.js': '',
    'backend/routes/services/mail.js': '', // back to backend inside api: stays api, no overlap
    'backend/models/user.js': '',
    'backend/config/db.js': '',
    'backend/db/migrations/001.sql': '',
    'frontend/src/App.jsx': '',
    'frontend/src/api/client.js': '', // the UI's API client stays UI
    'frontend/src/auth/LoginForm.jsx': '', // login screens are UI, not security
    'frontend/src/__tests__/App.test.jsx': '',
  });
  noOverlap(r.check);
  assert.equal(r.owner('backend/server.js'), 'backend');
  assert.equal(r.owner('backend/routes/user.js'), 'api');
  assert.equal(r.owner('backend/routes/services/mail.js'), 'api');
  assert.equal(r.owner('backend/models/user.js'), 'data');
  assert.equal(r.owner('backend/config/db.js'), 'platform');
  assert.equal(r.owner('backend/db/migrations/001.sql'), 'data');
  assert.equal(r.owner('frontend/src/App.jsx'), 'ui');
  assert.equal(r.owner('frontend/src/api/client.js'), 'ui');
  assert.equal(r.owner('frontend/src/auth/LoginForm.jsx'), 'ui');
  assert.equal(r.owner('frontend/src/__tests__/App.test.jsx'), 'quality');
  assert.deepEqual(r.check.errors, []);
});

test('15: monorepo packages from package.json workspaces get whole-folder sections by name', () => {
  const r = run({
    'package.json': { name: 'mono', workspaces: { packages: ['packages/*'] } },
    'packages/desktop-client/package.json': { name: '@acme/web' },
    'packages/desktop-client/src/App.tsx': '',
    'packages/loot-core/package.json': { name: '@acme/core' },
    'packages/loot-core/src/server/accounts.ts': '',
    'packages/loot-core/src/server/auth/session.ts': '',
    'packages/loot-core/migrations/001.sql': '',
    'packages/sync-server/package.json': { name: '@acme/sync-server' },
    'packages/sync-server/src/app.ts': '',
    'packages/api/package.json': { name: '@acme/api' },
    'packages/api/index.ts': '',
    'packages/eslint-plugin-acme/package.json': { name: 'eslint-plugin-acme' },
    'packages/eslint-plugin-acme/index.js': '',
    'packages/desktop-electron/package.json': { name: 'desktop-electron' },
    'packages/desktop-electron/main.ts': '',
    'packages/docs/package.json': { name: 'docs' },
    'packages/docs/intro.md': '',
    'packages/widgets-x/package.json': { name: 'mystery' },
    'packages/widgets-x/src/Thing.tsx': '',
    'packages/odd/package.json': { name: 'odd' },
    'packages/odd/index.ts': '',
  });
  noOverlap(r.check);
  assert.equal(r.sections.ui.paths.includes('packages/desktop-client/**'), true);
  assert.equal(r.owner('packages/desktop-client/src/App.tsx'), 'ui');
  assert.equal(r.owner('packages/loot-core/src/server/accounts.ts'), 'backend');
  assert.equal(r.owner('packages/loot-core/src/server/auth/session.ts'), 'security');
  assert.equal(r.owner('packages/loot-core/migrations/001.sql'), 'data');
  assert.equal(r.owner('packages/sync-server/src/app.ts'), 'backend');
  assert.equal(r.owner('packages/api/index.ts'), 'api');
  assert.equal(r.owner('packages/eslint-plugin-acme/index.js'), 'platform');
  assert.equal(r.owner('packages/desktop-electron/main.ts'), 'platform');
  assert.equal(r.owner('packages/docs/intro.md'), 'knowledge');
  // Unknown name, but its contents are frontend files.
  assert.equal(r.owner('packages/widgets-x/src/Thing.tsx'), 'ui');
  // Unknown name and contents: left for a person, and reported.
  assert.equal(r.owner('packages/odd/index.ts'), null);
  assert.ok(r.log.some((l) => l.includes('needs a section: packages/odd/')));
  assert.ok(r.log.some((l) => /Found \d+ workspace package/.test(l)));
});

test('15: pnpm-workspace.yaml and the packages/* fallback are detected', () => {
  const a = run({
    'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n",
    'package.json': '{}',
    'apps/web/package.json': { name: 'web' },
    'apps/web/src/main.ts': '',
  });
  assert.equal(a.owner('apps/web/src/main.ts'), 'ui');
  const b = run({
    'package.json': '{}',
    'packages/server/package.json': { name: 'server' },
    'packages/server/index.js': '',
  });
  assert.equal(b.owner('packages/server/index.js'), 'backend');
});

test('15: "hooks" is UI only next to frontend code', () => {
  const r = run({
    'package.json': '{}',
    'src/components/Button.tsx': '',
    'src/hooks/useThing.ts': '', // React hooks in a frontend src
    'hooks/pre-commit.sh': '', // top-level git hooks: not UI
    '.github/hooks/pre-push': '',
    'server/hooks/beforeSave.js': '', // server hooks: stay backend
  });
  noOverlap(r.check);
  assert.equal(r.owner('src/hooks/useThing.ts'), 'ui');
  assert.notEqual(r.owner('hooks/pre-commit.sh'), 'ui');
  assert.ok(r.log.some((l) => l.includes('needs a section: hooks/')));
  assert.equal(r.owner('.github/hooks/pre-push'), 'platform');
  assert.equal(r.owner('server/hooks/beforeSave.js'), 'backend');
});

test('16: vendored and generated code is ignored by default', () => {
  for (const p of ['.yarn/**', '**/vendor/**', '**/*.min.js', '**/*.bundle.js', '**/dist/**', '**/build/**', '**/coverage/**', '**/node_modules/**', '**/__generated__/**', '**/*.snap']) {
    assert.ok(DEFAULT_IGNORE.includes(p), `missing ${p}`);
  }
  const r = run({
    'package.json': '{}',
    'src/components/A.jsx': '',
    '.yarn/releases/yarn-4.cjs': 'x',
    'src/vendor/lib.js': '',
    'public/app.min.js': '',
    'src/gen/api.bundle.js': '',
    'src/__generated__/types.ts': '',
    'src/components/__snapshots__/A.test.jsx.snap': '',
  });
  // None of the ignored files needs a section, so the check is clean.
  assert.deepEqual(r.check.errors, []);
  assert.equal(r.check.owners.has('.yarn/releases/yarn-4.cjs'), false);
});

test('package names: platform words win over UI words (desktop-electron vs desktop-client)', () => {
  assert.equal(packageSection('packages/desktop-electron', 'desktop-electron'), 'platform');
  assert.equal(packageSection('packages/desktop-client', '@actual-app/web'), 'ui');
  assert.equal(packageSection('packages/vite-plugin-peggy', '@x/vite-plugin-peggy'), 'platform');
  assert.equal(packageSection('packages/crdt', '@x/crdt'), 'backend');
  assert.equal(packageSection('packages/e2e', 'e2e'), 'quality');
});

test('root files: tool dotfiles and config formats go to platform, docs and images to knowledge', () => {
  const { paths, entries } = proposeSections(['.yarnrc.yml', '.oxlintrc.json', 'knip.jsonc', 'sync-server.Dockerfile', 'CODEOWNERS', 'nx.json', 'demo.png', 'CONTRIBUTING.md', 'weird.bin']);
  for (const f of ['.yarnrc.yml', '.oxlintrc.json', 'knip.jsonc', 'sync-server.Dockerfile', 'CODEOWNERS', 'nx.json']) assert.ok(paths.platform.includes(f), f);
  assert.ok(paths.knowledge.includes('demo.png'));
  assert.ok(paths.knowledge.includes('CONTRIBUTING.md'));
  assert.deepEqual(entries.filter((e) => e.status === 'unplaced').map((e) => e.pattern), ['weird.bin']);
});

test('risk: init proposes risk tags in any section from whole words of path segments, never on tests', () => {
  const { root, log } = run({
    'package.json': '{"name":"app"}',
    'src/services/sessions/store.ts': 'export const s = 1;\n',
    'src/services/sessions/store.test.ts': 'test("x", () => {});\n',
    'src/services/RbacGuard.ts': 'export const g = 1;\n',
    'src/services/billing-invoice.ts': 'export const b = 1;\n',
    'src/services/vault_client.ts': 'export const v = 1;\n',
    'src/services/user-migration.ts': 'export const m = 1;\n',
    'src/services/authority.ts': 'export const a = 1;\n',
    'src/services/tokens.ts': 'export const t = 1;\n',
    'src/services/__tests__/login.ts': 'export const l = 1;\n',
    'src/services/assets/loginBackground.png': 'png',
    'docs/guides/auth.md': '# Auth\n',
    'docs/guides/session.mdx': '# Sessions\n',
  });
  const card = JSON.parse(readFileSync(join(root, 'factory/cards/backend.json'), 'utf8'));
  const tags = (f) => card.risk.filter((r) => r.status === 'proposed' && matchesAny(f, r.paths)).flatMap((r) => r.tags).sort();
  assert.deepEqual(tags('src/services/sessions/store.ts'), ['auth']);
  assert.deepEqual(tags('src/services/RbacGuard.ts'), ['auth']);
  assert.deepEqual(tags('src/services/billing-invoice.ts'), ['payments']);
  assert.deepEqual(tags('src/services/vault_client.ts'), ['secrets']);
  assert.deepEqual(tags('src/services/user-migration.ts'), ['migrations']);
  for (const f of ['src/services/authority.ts', 'src/services/tokens.ts', 'src/services/sessions/store.test.ts', 'src/services/__tests__/login.ts']) assert.deepEqual(tags(f), [], f);
  assert.ok(card.risk.every((r) => r.status !== 'proposed' || r.evidence), 'each proposal says why');
  assert.ok(!log.some((l) => /proposed risk: .* in knowledge|loginBackground/.test(l)), 'only code files are tagged');
  assert.ok(log.some((l) => /proposed risk: auth in backend: 2 path\(s\)/.test(l)), log.join('\n'));
});
