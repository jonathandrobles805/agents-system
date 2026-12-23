// Layer 3: the catalog. Run: node --test tools/regression/part-5.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildMap } from '../../zi-platform/scripts/inspect_project.js';
import { takeInventory } from '../../zi-platform/scripts/inventory.js';
import { makeCatalog, updateCatalog } from '../../zi-platform/scripts/catalog.js';

const start = {
  'package.json': '{"name":"shop","workspaces":["apps/*","packages/*"]}',
  'apps/web/package.json': '{"name":"@shop/web","dependencies":{"next":"1","@shop/ui":"*"}}',
  'apps/web/app/page.tsx': "import { Button } from '../../../packages/ui/button';\nexport default () => <Button />;",
  'apps/web/app/api/pay/route.ts': 'export async function POST() {}',
  'packages/ui/package.json': '{"name":"@shop/ui"}',
  'packages/ui/button.tsx': 'export const Button = () => null;',
  'packages/db/package.json': '{"name":"@shop/db"}',
  'packages/db/schema.prisma': 'model User {\n  id Int @id\n}',
  'packages/db/index.ts': 'export const db = 1;',
};
const entriesOf = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part5-'));
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
  const map = buildMap(dir);
  return makeCatalog(dir, map, takeInventory(dir, map), 'shop');
};
const block = (file, name) => file.split('\n---\n').find((b) => b.includes(`  name: "${name}"`));

test('one entry for each app, package, group of APIs and database, with who uses whom', () => {
  const e = entriesOf(start);
  assert.deepEqual(e.map((x) => `${x.kind} ${x.name}`).sort(), ['API shop-web-http', 'Component shop-db', 'Component shop-ui', 'Component shop-web', 'Resource shop-db-prisma-db', 'System shop']);
  const web = e.find((x) => x.name === 'shop-web');
  assert.equal(web.spec.type, 'website');
  assert.deepEqual([web.spec.dependsOn, web.spec.providesApis], [['component:shop-ui'], ['shop-web-http']]);
});

test('a program that is only started is a service, not a library', () => {
  const e = entriesOf({ ...start, 'apps/smtp/package.json': '{"name":"smtp","scripts":{"start":"node dist/server.js"}}', 'apps/smtp/src/server.ts': 'listen();' });
  assert.equal(e.find((x) => x.name === 'smtp').spec.type, 'service');
  assert.equal(e.find((x) => x.name === 'shop-ui').spec.type, 'library');
});

test('no owner is made up; one answer covers the APIs and database of a part', () => {
  const first = updateCatalog(entriesOf(start));
  assert.deepEqual(first.report.no_owner.sort(), ['shop', 'shop-db', 'shop-ui', 'shop-web']);
  assert.equal(first.file.match(/owner: "unknown"/g).length, 6);
  const second = updateCatalog(entriesOf(start), first.file, { owners: { 'shop-web': 'ana' } });
  assert.match(block(second.file, 'shop-web-http'), /owner: "ana"/);
  assert.match(block(second.file, 'shop-ui'), /owner: "unknown"/);
});

test('after a change: new ones are added, owners stay, gone ones are marked and only deleted with a yes', () => {
  const first = updateCatalog(entriesOf(start), '', { owners: { 'shop-web': 'ana', 'shop-ui': 'ben' } });
  const changed = { ...start, 'apps/admin/package.json': '{"name":"admin"}', 'apps/admin/a.ts': 'export {};', 'packages/db/other.ts': 'export {};' };
  for (const f of Object.keys(changed)) if (f.startsWith('packages/ui/')) delete changed[f];
  const own = 'apiVersion: backstage.io/v1alpha1\nkind: Component\nmetadata:\n  name: by-hand\nspec:\n  type: service\n  lifecycle: production\n  owner: cleo';
  const byHand = `${first.file.replace(/(name: "shop-web"[\s\S]*?lifecycle: )"unknown"/, '$1production')}---\n${own}\n`;
  const second = updateCatalog(entriesOf(changed), byHand);
  assert.deepEqual(second.report.added, ['admin']);
  assert.deepEqual(second.report.gone, ['shop-ui']);
  assert.match(block(second.file, 'shop-ui'), /no longer found in the code[\s\S]*owner: "ben"/);
  assert.match(block(second.file, 'shop-web'), /lifecycle: "production"\n  owner: "ana"/);
  assert.ok(second.file.includes(own));
  const third = updateCatalog(entriesOf(changed), second.file);
  assert.equal(third.file, second.file, 'running again changes nothing');
  assert.equal(block(updateCatalog(entriesOf(changed), third.file, { remove: ['shop-ui'] }).file, 'shop-ui'), undefined);
});
