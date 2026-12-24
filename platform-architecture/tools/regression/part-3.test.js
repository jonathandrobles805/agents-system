// Layer 1: follow one action from the button to the database. Needs scip-typescript: ZI_SCIP is the folder it is installed in.
// Run: ZI_SCIP=/path node --test tools/regression/part-3.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildMap } from '../../zi-platform/scripts/inspect_project.js';
import { takeInventory } from '../../zi-platform/scripts/inventory.js';
import './zi_home.js';
import { follow } from '../../zi-platform/scripts/follow.js';
import { connect, indexOf, ready } from '../../zi-platform/scripts/connections.js';

const files = {
  'package.json': '{"name":"x"}', 'tsconfig.json': '{"compilerOptions":{"jsx":"react-jsx","experimentalDecorators":true},"include":["**/*"]}',
  'app/button.tsx': "import { action } from './lib';\nimport { Item } from './item';\nexport const removeItem = action({\n  name: 'Remove',\n  perform: (item: Item) => item.remove(),\n});\nexport const nothing = action({ name: 'No', perform: () => 1 });\nexport const made = action({ name: 'Made', perform: (item: Item) => item.touch() });\nexport const menu = action({ name: 'Menu', children: [removeItem, nothing] });\nexport const eraseItem = action({ name: 'Erase', perform: (item: Item, soft: boolean) => soft ? item.remove() : item.touch() });",
  'app/ask.tsx': "import { action } from './lib';\nimport Dialog from './dialog';\nexport const askFirst = action({ name: 'Ask', perform: () => <Dialog /> });",
  'app/dialog.tsx': "import { Item } from './item';\nconst wrap = <T,>(x: T) => x;\nfunction Dialog() { return new Item().remove(); }\nexport default wrap(Dialog);",
  'app/lib.ts': "import { client } from './client';\nexport const action = <T,>(x: T) => { client.post('/events.track'); return x; };",
  'app/client.ts': 'export const client = { post(url: string, body?: unknown) { return fetch(url); } };',
  'app/item.ts': "import { client } from './client';\nexport class Item {\n  id = 1;\n  kind = 'items';\n  remove = () => client.post('/items.remove', { id: this.id });\n  touch() { return client.post(`/${this.kind}.touch`); }\n}",
  'server/routes.ts': "import express from 'express';\nimport { ItemModel } from './model';\nimport { check } from './check';\nimport { LogModel } from './log';\nconst router = express();\nrouter.post('items.remove', async () => {\n  check();\n  const x = new ItemModel();\n  await x.wipe();\n  new LogModel();\n});\nrouter.post('events.track', () => 1);",
  'server/check.ts': 'export function check() { return true; }',
  'server/log.ts': "import { Table } from 'orm';\n@Table({ name: 'logs' })\nexport class LogModel {}",
  'server/model.ts': "import { Table } from 'orm';\n@Table({ name: 'items' })\nexport class ItemModel {\n  async wipe() { await this.destroy(); }\n  async destroy() {}\n}",
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part3-'));
for (const [name, text] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
}
const skip = ready() ? false : 'ZI_SCIP is not set to a folder with the pinned SCIP';
if (!skip) connect(dir);
const index = skip ? null : indexOf(dir);
const go = (name) => follow({ project: dir, index, inventory: takeInventory(dir, buildMap(dir)), start: name });

test('from the button to the database, across the API, each step a real line', { skip }, async () => {
  const r = await go('removeItem');
  assert.deepEqual(r.steps.map((s) => [s.kind, s.name]), [['start', 'removeItem'], ['code', 'remove'], ['call', '/items.remove'], ['api', 'POST items.remove'], ['table', 'ItemModel']]);
  for (const s of r.steps) assert.ok(files[s.file].split('\n')[s.line - 1].includes(s.text), `${s.file}:${s.line}`);
  assert.ok(r.touches.some((t) => t.name === 'wipe'));
  assert.deepEqual(r.tables.map((t) => t.name).sort(), ['ItemModel', 'LogModel']);
  assert.match(r.gaps.map((g) => g.why).join(), /^2 tables are used here/);
});

test('another call on the way is listed, not mixed in', { skip }, async () => {
  assert.deepEqual((await go('removeItem')).others.map((o) => o.name), ['/events.track']);
});

test('an address made in code is a gap that is shown, and an action that goes nowhere says so', { skip }, async () => {
  const made = await go('made');
  assert.ok(made.gaps.some((g) => g.file === 'app/item.ts' && g.line === 6 && /made in code/.test(g.why)));
  assert.equal(made.reached, 'stops in the app');
  const nothing = await go('nothing');
  assert.equal(nothing.steps.length, 1);
  assert.match(nothing.gaps[0].why, /or the call was missed/);
});

test('an address that does not say what the action does is a best guess, never a fact', { skip }, async () => {
  assert.equal((await go('removeItem')).sure, true);
  const r = await go('eraseItem');
  assert.equal(r.sure, false);
  assert.match(r.gaps[0].why, /best guess|made in code/);
});

test('a menu of actions is not an action', { skip }, async () => {
  const r = await go('menu');
  assert.equal(r.sure, false);
  assert.match(r.gaps.map((g) => g.why).join(), /a menu of other actions/);
});

test('an action that opens a dialog first is followed through the dialog', { skip }, async () => {
  assert.equal((await go('askFirst')).steps.at(-1).name, 'ItemModel');
});

test('the project is not changed', { skip }, async () => {
  assert.deepEqual(fs.readdirSync(dir).sort(), ['app', 'package.json', 'server', 'tsconfig.json']);
});
