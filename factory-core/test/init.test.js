// Regression tests for `factory init` defects 15 and 16 from the independent
// acceptance report: nested folders, monorepo packages, "hooks" context, and
// vendored/generated code in the default ignore list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

import { dirname, join } from 'node:path';
import { init, DEFAULT_IGNORE, proposeSections, packageSection } from '../lib/init.js';
import { checkSections } from '../lib/sections.js';
import { checkCards } from '../lib/cards.js';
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
  // Unknown name and contents: platform by default, proposed for a person to check.
  assert.equal(r.owner('packages/odd/index.ts'), 'platform');
  assert.ok(r.log.some((l) => /^ {2}place:packages\/odd\/\*\* {2}proposed: platform: packages\/odd\/\*\* \(2 files; a package with no evidence/.test(l)), r.log.join('\n'));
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
  assert.ok(!log.some((l) => /proposed risk: .* in .*knowledge|loginBackground/.test(l)), 'only code files are tagged');
  assert.ok(log.some((l) => /^ {2}risk:backend:auth {2}proposed risk: auth in backend: src\/services\/RbacGuard\.ts, src\/services\/sessions\/\*\* \(and 8 exclusions\); /.test(l)), log.join('\n'));
});

// ---------- review of the setup run on Rallly (rows 1, 2, 4-7, 12) ----------

const webApp = {
  'package.json': { name: 'mono', workspaces: ['apps/*', 'packages/*'] },
  'apps/web/package.json': { name: 'web', dependencies: { next: '15', react: '19' } },
  'apps/web/src/components/Poll.tsx': 'export const P = 1;\n',
  'apps/web/src/components/LoginForm.tsx': "import { authClient } from 'better-auth/react';\n",
  'apps/web/src/app/page.tsx': 'export default 1;\n',
  'apps/web/src/app/api/polls/route.ts': "import { NextResponse } from 'next/server';\n",
  'apps/web/src/app/api/users/route.ts': 'export const GET = 1;\n',
  'apps/web/src/trpc/routers/polls.ts': "import { TRPCError } from '@trpc/server';\n",
  'apps/web/src/trpc/client.ts': "import { createTRPCReact } from '@trpc/react-query';\n",
  'apps/web/src/features/poll/actions.ts': '"use server";\nexport const a = 1;\n',
  'apps/web/src/features/poll/data.ts': "import { prisma } from '@acme/db';\n",
  'apps/web/src/features/poll/queries.ts': "import { useState } from 'react';\n",
  'apps/web/src/features/poll/ability.ts': 'export const can = 1;\n',
  'apps/web/src/proxy.ts': "import { getSession } from './lib/auth';\n",
  'apps/web/src/lib/auth.ts': "import { betterAuth } from 'better-auth';\n",
  'apps/web/src/lib/format.ts': 'export const f = 1;\n',
};

test('row 1: route handlers, server-only files and auth files inside a ui app go to api, backend and security, proposed', () => {
  const r = run(webApp);
  noOverlap(r.check);
  const want = {
    'apps/web/src/app/api/polls/route.ts': 'api',
    'apps/web/src/trpc/routers/polls.ts': 'api',
    'apps/web/src/features/poll/actions.ts': 'backend',
    'apps/web/src/features/poll/data.ts': 'backend',
    'apps/web/src/features/poll/ability.ts': 'security',
    'apps/web/src/proxy.ts': 'security',
    'apps/web/src/lib/auth.ts': 'security',
    // A component that calls the auth client, client data hooks and the tRPC client stay ui.
    'apps/web/src/components/LoginForm.tsx': 'ui',
    'apps/web/src/features/poll/queries.ts': 'ui',
    'apps/web/src/trpc/client.ts': 'ui',
    'apps/web/src/lib/format.ts': 'ui',
  };
  for (const [f, s] of Object.entries(want)) assert.equal(r.owner(f), s, f);
  // A folder whose code files all agree moves whole.
  assert.ok(r.sections.api.paths.includes('apps/web/src/app/api/**'), r.sections.api.paths.join(' '));
  const prov = JSON.parse(readFileSync(join(r.root, 'factory/init-provenance.json'), 'utf8'));
  assert.equal(prov.entries.find((e) => e.section === 'security' && matchesAny('apps/web/src/proxy.ts', [e.pattern])).status, 'proposed');
  assert.ok(r.log.some((l) => l.startsWith('  place:apps/web/src/**/proxy.ts  proposed: security: ')), r.log.join('\n'));
});

test('row 2: packages, dot and tool folders, translations and root config files all get a section', () => {
  const r = run({
    'package.json': { name: 'mono', workspaces: ['packages/*'], devDependencies: { '@biomejs/biome': '2' } },
    'biome.json': '{ "plugins": ["./biome-plugins/no-x.grit"] }',
    'biome-plugins/no-x.grit': 'x',
    '.oss-scanner/Dockerfile': 'FROM x',
    'i18n/lock/en/common.json': '{}',
    'vitest.workspace.ts': 'export default [];\n',
    'packages/billing/package.json': { name: '@acme/billing', dependencies: { stripe: '1' } },
    'packages/billing/src/index.ts': '',
    'packages/logger/package.json': { name: '@acme/logger', dependencies: { pino: '9' } },
    'packages/logger/src/index.ts': '',
    'packages/kit/package.json': { name: '@acme/kit', dependencies: { '@radix-ui/react-dialog': '1' } },
    'packages/kit/src/index.ts': '',
    'packages/shots/package.json': { name: '@acme/shots', scripts: { capture: 'playwright test' } },
    'packages/shots/capture/run.ts': '',
    'packages/utils/package.json': { name: '@acme/utils' },
    'packages/utils/src/index.ts': '',
  });
  assert.deepEqual(r.check.errors, []);
  const want = {
    'packages/billing/src/index.ts': 'backend',
    'packages/logger/src/index.ts': 'platform',
    'packages/kit/src/index.ts': 'ui',
    'packages/shots/capture/run.ts': 'quality',
    'packages/utils/src/index.ts': 'backend',
    'biome-plugins/no-x.grit': 'platform',
    '.oss-scanner/Dockerfile': 'platform',
    'i18n/lock/en/common.json': 'ui',
    'vitest.workspace.ts': 'platform',
  };
  for (const [f, s] of Object.entries(want)) assert.equal(r.owner(f), s, f);
});

test('rows 4-6: auth and payment imports and crypto, signature and env files are tagged; migrations get only migrations', () => {
  const { root } = run({
    'package.json': { name: 'app' },
    'src/services/checkout.ts': "import Stripe from 'stripe';\n",
    'src/services/tokens.ts': "import { jwtVerify } from 'jose';\nexport const check = (t, k) => jwtVerify(t, k);\n",
    'src/services/signature.ts': 'export const s = 1;\n',
    'src/services/encryption.ts': 'export const e = 1;\n',
    'src/services/env.ts': 'export const env = {};\n',
    'src/db/migrations/20230101_next_auth_stripe/migration.sql': 'create table x();\n',
  });
  const tags = (id, f) => JSON.parse(readFileSync(join(root, `factory/cards/${id}.json`), 'utf8')).risk.filter((x) => matchesAny(f, x.paths)).flatMap((x) => x.tags).sort();
  assert.deepEqual(tags('backend', 'src/services/checkout.ts'), ['payments']);
  assert.deepEqual(tags('backend', 'src/services/tokens.ts'), ['auth']);
  for (const f of ['signature', 'encryption', 'env']) assert.deepEqual(tags('backend', `src/services/${f}.ts`), ['secrets'], f);
  assert.deepEqual(tags('data', 'src/db/migrations/20230101_next_auth_stripe/migration.sql'), ['migrations']);
});

test('row 7: verify uses the lockfile\'s package manager and a test script that exists', () => {
  const verify = (files) => JSON.parse(readFileSync(join(run(files).root, 'factory/cards/ui.json'), 'utf8')).verify;
  assert.deepEqual(verify({ 'package.json': { scripts: { 'test:unit': 'turbo test:unit', test: 'x' } }, 'pnpm-lock.yaml': '', 'src/components/A.tsx': '' }), ['pnpm run test:unit']);
  assert.deepEqual(verify({ 'package.json': { scripts: { test: 'jest' } }, 'yarn.lock': '', 'src/components/A.tsx': '' }), ['yarn run test']);
  const none = run({ 'package.json': { scripts: { build: 'x' } }, 'bun.lock': '', 'src/components/A.tsx': '' });
  const card = JSON.parse(readFileSync(join(none.root, 'factory/cards/ui.json'), 'utf8'));
  assert.ok(!card.verify.some((c) => /\btest\b/.test(c) && !/exit 1/.test(c)), card.verify.join());
  assert.ok(none.log.some((l) => /verify: no test script/.test(l)), none.log.join('\n'));
});

test('row 7: proposed contracts from ORM models, route handlers and API specs', () => {
  const r = run({ ...webApp, 'packages/db/package.json': { name: '@acme/db', dependencies: { '@prisma/client': '6' } }, 'packages/db/prisma/schema.prisma': 'model Poll { id String @id }\n', 'docs/openapi.json': '{}' });
  const contracts = (id) => JSON.parse(readFileSync(join(r.root, `factory/cards/${id}.json`), 'utf8')).contracts;
  assert.deepEqual(contracts('data').map((c) => [c.files, c.status]), [[['packages/db/prisma/schema.prisma'], 'proposed']]);
  const api = contracts('api').flatMap((c) => c.files).sort();
  assert.deepEqual(api, ['apps/web/src/app/api/polls/route.ts', 'apps/web/src/app/api/users/route.ts', 'apps/web/src/trpc/routers/polls.ts', 'docs/openapi.json']);
  assert.deepEqual(checkCards(r.root).errors, []);
});

test('row 12: the review list shows every item: empty sections, unplaced, proposed placements, risk tags, migrations last', () => {
  const files = { 'package.json': { scripts: { test: 'x' } }, 'src/components/A.tsx': '', 'src/services/user-migration.ts': '', 'src/services/billing.ts': '' };
  for (let i = 0; i < 25; i++) files[`zone${i}/x.bin`] = '';
  const r = run(files);
  const i = r.log.findIndex((l) => l.startsWith('To review'));
  const lines = r.log.slice(i + 1, r.log.indexOf('', i));
  const kind = (raw) => {
    const l = raw.replace(/^ {2}\S+ {2}/, '  ');
    return /^ {2}empty:/.test(l) ? 0 : /^ {2}needs a section/.test(l) ? 1 : /^ {2}proposed: /.test(l) ? 2 : /^ {2}(proposed )?risk: migrations/.test(l) ? 4 : /^ {2}(proposed )?(risk|contract)/.test(l) ? 3 : 9;
  };
  assert.equal(lines.filter((l) => kind(l) === 1).length, 25, lines.join('\n'));
  assert.ok(lines.some((l) => l.includes('empty: security')), lines.join('\n'));
  assert.deepEqual(lines.map(kind), [...lines.map(kind)].sort((a, b) => a - b), lines.join('\n'));
  assert.match(r.log[i], /\((\d+) item/);
  assert.equal(Number(/\((\d+) item/.exec(r.log[i])[1]), lines.length);
});

test('N2: placements inside an app are globs by file name under their shared folder, so a new file lands the same way', () => {
  const files = { ...webApp };
  for (let i = 0; i < 4; i++) {
    files[`apps/web/src/features/f${i}/actions.ts`] = '"use server";\n';
    files[`apps/web/src/features/f${i}/view.tsx`] = 'export const V = 1;\n';
  }
  const r = run(files);
  noOverlap(r.check);
  assert.ok(r.sections.backend.paths.includes('apps/web/src/features/**/actions.ts'), r.sections.backend.paths.join(' '));
  mkdirSync(join(r.root, 'apps/web/src/features/f0/new'));
  writeFileSync(join(r.root, 'apps/web/src/features/f0/new/actions.ts'), '"use server";\n');
  assert.equal(checkSections(r.root).owners.get('apps/web/src/features/f0/new/actions.ts'), 'backend');
  // A client file of the same name keeps its own glob from forming.
  const c = run({ ...files, 'apps/web/src/components/data.ts': "import { useState } from 'react';\n" });
  noOverlap(c.check);
  assert.equal(c.owner('apps/web/src/components/data.ts'), 'ui');
  assert.equal(c.owner('apps/web/src/features/poll/data.ts'), 'backend');
});

test('row 1: loaders and services are server files, router index and context files api, env schema files platform with secrets', () => {
  const r = run({
    ...webApp,
    'apps/web/src/features/poll/loaders.ts': 'export const load = 1;\n',
    // "server-only" proves a file runs on the server, even when it imports react's cache.
    'apps/web/src/features/poll/limits/data.ts': "import 'server-only';\nimport { cache } from 'react';\n",
    'apps/web/src/features/poll/service.ts': 'export const svc = 1;\n',
    'apps/web/src/trpc/routers/index.ts': "export { polls } from './polls';\n",
    'apps/web/src/trpc/context.ts': 'export const createContext = 1;\n',
    'apps/web/src/env.ts': "import { createEnv } from '@t3-oss/env-nextjs';\n",
  });
  noOverlap(r.check);
  for (const [f, s] of [['features/poll/loaders.ts', 'backend'], ['features/poll/limits/data.ts', 'backend'], ['features/poll/service.ts', 'backend'], ['trpc/routers/index.ts', 'api'], ['trpc/context.ts', 'api'], ['env.ts', 'platform']]) assert.equal(r.owner(`apps/web/src/${f}`), s, f);
  const card = JSON.parse(readFileSync(join(r.root, 'factory/cards/platform.json'), 'utf8'));
  assert.ok(card.risk.some((x) => x.tags.includes('secrets') && matchesAny('apps/web/src/env.ts', x.paths)));
});

test('N3, row 4: auth is tagged on files that define or enforce it, never on their users', () => {
  const { root } = run({
    ...webApp,
    'apps/web/src/trpc/trpc.ts': "import { TRPCError } from '@trpc/server';\nexport const privateProcedure = t.procedure.use(({ ctx }) => { if (!ctx.user) throw new TRPCError({ code: 'UNAUTHORIZED' }); });\n",
    'apps/web/src/lib/safe-action.ts': "export const authActionClient = client.use(({ ctx }) => { if (!ctx.user) throw new Error('UNAUTHORIZED'); });\n",
    'apps/web/src/features/poll/rename.ts': "import { authActionClient } from '../../lib/safe-action';\nexport const rename = authActionClient.action(() => 1);\n",
    'apps/web/src/app/error.tsx': "import { signOut } from '../lib/auth';\nexport default function E() { return null; }\n",
    'apps/web/src/app/api/middleware/api-key.ts': "import { bearerAuth } from 'hono/bearer-auth';\nexport const apiKeyAuth = bearerAuth({ verifyToken: async (key) => check(key) });\n",
  });
  const rules = ['ui', 'api', 'backend'].flatMap((id) => JSON.parse(readFileSync(join(root, `factory/cards/${id}.json`), 'utf8')).risk.filter((x) => x.tags.includes('auth')));
  const auth = (f) => rules.some((x) => matchesAny(f, x.paths));
  for (const f of ['app/api/middleware/api-key.ts', 'lib/safe-action.ts', 'trpc/trpc.ts']) assert.ok(auth(`apps/web/src/${f}`), f);
  for (const f of ['features/poll/rename.ts', 'app/error.tsx']) assert.ok(!auth(`apps/web/src/${f}`), f);
});

test('row 5, user.prisma: plan, license and billing-package code is payments; auth tables are auth', () => {
  const { root } = run({
    'package.json': { name: 'mono', workspaces: ['packages/*', 'apps/*'] },
    'packages/billing/package.json': { name: '@acme/billing', dependencies: { stripe: '1' } },
    'packages/billing/src/index.ts': '',
    'packages/db/package.json': { name: '@acme/db', dependencies: { '@prisma/client': '6' } },
    'packages/db/prisma/user.prisma': 'model User {\n  id String @id\n}\nmodel Session {\n  id String @id\n}\n',
    'packages/db/prisma/licensing.prisma': 'model License {\n  id String @id\n}\n',
    'packages/db/prisma/poll.prisma': 'model Poll {\n  id String @id\n}\n',
    'apps/api/package.json': { name: 'api', dependencies: { express: '4' } },
    'apps/api/src/features/licensing/data.ts': 'export const l = 1;\n',
    'apps/api/src/polls/limit.ts': 'export const ok = (s) => isSubscriptionActive(s);\n',
    'apps/api/src/polls/checkout.ts': "import { prices } from '@acme/billing';\n",
    'apps/api/src/polls/list.ts': 'export const list = (s) => resolveSpaceTier(s);\n',
  });
  const tags = (id, f) => [...new Set(JSON.parse(readFileSync(join(root, `factory/cards/${id}.json`), 'utf8')).risk.filter((x) => matchesAny(f, x.paths)).flatMap((x) => x.tags))].sort();
  for (const f of ['features/licensing/data.ts', 'polls/limit.ts', 'polls/checkout.ts']) assert.deepEqual(tags('backend', `apps/api/src/${f}`), ['payments'], f);
  assert.deepEqual(tags('backend', 'apps/api/src/polls/list.ts'), []);
  assert.deepEqual(tags('data', 'packages/db/prisma/licensing.prisma'), ['payments']);
  assert.deepEqual(tags('data', 'packages/db/prisma/user.prisma'), ['auth']);
  assert.deepEqual(tags('data', 'packages/db/prisma/poll.prisma'), []);
});

test('row 7: each card verifies its own packages; the whole repo only when none has a test; knowledge runs a docs check or says why not', () => {
  const r = run({
    ...webApp,
    'pnpm-lock.yaml': '',
    'package.json': { name: 'mono', workspaces: ['apps/*', 'packages/*'], scripts: { 'test:unit': 'turbo test:unit' } },
    'apps/web/package.json': { name: 'web', dependencies: { next: '15', react: '19' }, scripts: { 'test:unit': 'vitest' } },
    'packages/db/package.json': { name: '@acme/db', dependencies: { '@prisma/client': '6' }, scripts: { test: 'vitest' } },
    'packages/db/src/index.ts': '',
    'apps/docs/package.json': { name: 'docs', scripts: { validate: 'mint validate' } },
    'apps/docs/intro.md': '',
  });
  const verify = (id) => JSON.parse(readFileSync(join(r.root, `factory/cards/${id}.json`), 'utf8')).verify;
  assert.deepEqual(verify('ui'), ['pnpm --filter web run test:unit']);
  assert.deepEqual(verify('backend'), ['pnpm --filter web run test:unit']);
  assert.deepEqual(verify('data'), ['pnpm --filter @acme/db run test']);
  assert.deepEqual(verify('platform'), ['pnpm run test:unit']);
  assert.deepEqual(verify('knowledge'), ['pnpm --filter docs run validate']);
  const none = run({ 'package.json': { scripts: { test: 'x' } }, 'src/components/A.tsx': '', 'docs/a.md': '' });
  assert.match(JSON.parse(readFileSync(join(none.root, 'factory/cards/knowledge.json'), 'utf8')).verify[0], /^echo "no docs check/);
});

test('row 10: Dockerfiles, compose files and shell scripts are platform wherever they sit', () => {
  const r = run({ ...webApp, 'apps/web/Dockerfile': 'FROM node', 'apps/web/scripts/start.sh': 'echo', 'docs/run.sh': 'echo', 'apps/web/docker-compose.yml': 'x: 1', 'install.sh': 'echo' });
  assert.deepEqual(r.check.errors, []);
  for (const f of ['apps/web/Dockerfile', 'apps/web/scripts/start.sh', 'docs/run.sh', 'apps/web/docker-compose.yml', 'install.sh']) assert.equal(r.owner(f), 'platform', f);
});

test('N4: a file inside an auth folder stays security, whatever weaker evidence says', () => {
  const r = run({ ...webApp, 'apps/web/src/lib/oauth/server.ts': "import { Hono } from 'hono';\n", 'apps/web/src/lib/oauth/types.ts': 'export type T = 1;\n' });
  assert.equal(r.owner('apps/web/src/lib/oauth/server.ts'), 'security');
});

test('row 12: each proposed placement and each risk rule is one line with its id and every path in full', () => {
  const r = run({ ...webApp, 'apps/web/src/features/poll/loaders.ts': '', 'apps/web/src/lib/session.ts': '' });
  const lines = r.log.filter((l) => /^ {2}\S+ {2}proposed( risk)?: /.test(l));
  assert.ok(lines.includes('  place:apps/web/src/features/poll/**/loaders.ts  proposed: backend: apps/web/src/features/poll/**/loaders.ts (1 file; server-only file (apps/web/src/features/poll/loaders.ts))'), lines.join('\n'));
  assert.ok(lines.includes('  risk:ui:auth  proposed risk: auth in ui: apps/web/src/components/LoginForm.tsx, apps/web/src/lib/session.ts (and 8 exclusions); path words: login, session'), lines.join('\n'));
  assert.ok(!lines.some((l) => l.includes('e.g.')), lines.join('\n'));
  const prov = JSON.parse(readFileSync(join(r.root, 'factory/init-provenance.json'), 'utf8'));
  assert.ok(prov.entries.some((e) => e.pattern === 'apps/web/src/features/poll/**/loaders.ts' && e.status === 'proposed'), prov.entries.map((e) => e.pattern).join(' '));
});

test('middleware and proxy files are security only when they touch auth', () => {
  const r = run({
    ...webApp,
    'apps/web/src/proxy.ts': "import createMiddleware from 'next-intl/middleware';\nexport default createMiddleware({ locales: ['en'] });\n",
    'apps/admin/package.json': { name: 'admin', dependencies: { next: '15' } },
    'apps/admin/src/components/A.tsx': '',
    'apps/admin/src/middleware.ts': 'export function middleware(req) { return req.cookies.get("session"); }\n',
  });
  assert.equal(r.owner('apps/web/src/proxy.ts'), 'ui');
  assert.equal(r.owner('apps/admin/src/middleware.ts'), 'security');
});
