// M2: a package whose dependencies point at two layers is not silently confirmed as one of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir, writeFiles, git, commitAll, runCli } from './helpers.js';

const UNIT = 'apps/courier';

test('a server package that uses react only for email templates is not silently ui', () => {
  const root = tempDir('deps-');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  const route = "import { Hono } from 'hono';\nexport const app = new Hono();\n";
  const table = "import { pgTable } from 'drizzle-orm/pg-core';\nexport const t = pgTable('t', {});\n";
  const plain = 'export const x = 1;\n';
  writeFiles(root, {
    'package.json': { name: 'acme', private: true, workspaces: ['apps/*'], scripts: { test: 'node --test' } },
    [`${UNIT}/package.json`]: { name: '@acme/courier', dependencies: { 'drizzle-orm': '1', hono: '4', react: '19' } },
    [`${UNIT}/src/parcels.ts`]: route,
    [`${UNIT}/src/drivers.ts`]: route,
    [`${UNIT}/src/depots.ts`]: route,
    [`${UNIT}/src/labels.ts`]: route,
    [`${UNIT}/src/clock.ts`]: plain,
    [`${UNIT}/src/schema.ts`]: table,
    [`${UNIT}/emails/receipt.tsx`]: "import * as React from 'react';\nexport const Receipt = () => <p>Sent</p>;\n",
  });
  commitAll(root);

  const run = runCli(root, ['setup', '--json']);
  const { review } = JSON.parse(run.out);
  const { entries } = JSON.parse(readFileSync(join(root, 'factory/init-provenance.json'), 'utf8'));
  const placed = entries.find((e) => e.pattern === `${UNIT}/**`);

  const isUnit = (i) => i.id === `place:${UNIT}/**` || i.id === `conflict:${UNIT}`;
  const asks = review.filter((i) => isUnit(i) && /\bui\b/.test(i.text) && /\bbackend\b/.test(i.text));
  assert.ok(
    placed?.section === 'backend' || asks.length === 1,
    `${UNIT} is ${placed?.section} (${placed?.status}, "${placed?.evidence[0].note}") and no review item offers ui or backend`,
  );
  const inside = review.filter((i) => !isUnit(i) && `${i.id} ${i.text}`.includes(`${UNIT}/`));
  assert.ok(inside.length <= 2, `${inside.length} items about single files:\n${inside.map((i) => i.text).join('\n')}`);
});
