// Layer 5: the list of files to read for problems. Run: node --test tools/regression/part-4.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildMap } from '../../zi-platform/scripts/inspect_project.js';
import { takeInventory } from '../../zi-platform/scripts/inventory.js';
import { readHistory, readingList, shareOut } from '../../zi-platform/scripts/reading_list.js';

const files = {
  'package.json': '{"name":"x"}',
  'src/payments.ts': "import { db } from './db';\nexport async function POST(req: Request) {\n  const { amount } = await req.json();\n  const charge = await stripe.charge(amount);\n  await db.payment.create({ data: { amount, charge } });\n}",
  'src/pricing-page.tsx': 'export const Pricing = () => <p>Our price: the price is low. Price list.</p>;',
  'src/color.ts': "export const red = '#f00';",
  'src/quiet.ts': 'export async function load() { try { await go(); } catch (e) { } }',
  'src/people.ts': 'export const peopleOf = (team: string) => db.person.findMany({ select: { email: true } });',
  'src/db.ts': 'export const db = {} as any;',
  'src/payments.test.ts': "import './payments';",
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part4-'));
for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
const map = buildMap(dir);
const list = (options) => readingList(dir, map, takeInventory(dir, map), options);

test('what moves money comes first, each file says why, and a swallowed error is on the list', () => {
  const r = list();
  assert.equal(r.read[0].file, 'src/payments.ts');
  assert.ok(r.read[0].why.includes('money') && r.read[0].why.includes('receives requests'));
  assert.ok(r.read.every((f) => f.why.length));
  assert.ok(r.read.find((f) => f.file === 'src/quiet.ts').why.includes('an error is swallowed'));
});

test('a file that only reads stored data is on the list', () => {
  assert.ok(list().read.some((f) => f.file === 'src/people.ts'));
});

test('every code file is accounted for, also when the limit is reached', () => {
  for (const r of [list(), list({ chars: 300 })]) {
    const all = [...r.read, ...r.not_read].length + r.no_sign.length + r.set_aside.tests + r.set_aside.no_logic + r.could_not_read.length;
    assert.equal(all, 7);
  }
  assert.ok(list({ chars: 300 }).not_read.length > 0);
});

test('the shares hold every file once', () => {
  const r = list();
  assert.deepEqual(shareOut(r.read, 2).flat().map((f) => f.file).sort(), r.read.map((f) => f.file).sort());
});

test('a file that was repaired often goes up, and without a history the list says so', () => {
  assert.equal(list().history, false);
  const history = new Map([['src/color.ts', { changes: 9, repairs: 6, people: new Set(['a']) }]]);
  const r = list({ history });
  assert.equal(r.history, true);
  assert.ok(r.read.find((f) => f.file === 'src/color.ts').why.includes('repaired 6 times in a year'));
});

test('the history is read from git: repairs are counted, a change of everything is not', () => {
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=a', '-c', 'user.email=a@example.com', ...a], { stdio: 'ignore' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'start');
  for (let i = 0; i < 20; i += 1) { fs.appendFileSync(path.join(dir, 'src/color.ts'), '\n'); git('commit', '-qam', i % 2 ? 'fix: color' : 'new color'); }
  const h = readHistory(dir);
  assert.equal(h.get('src/color.ts').repairs, 10);
  fs.rmSync(path.join(dir, '.git'), { recursive: true });
});

test('a short file that keeps keys is read before a long script', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part4-'));
  const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
  put('package.json', '{}');
  put('src/safe/key-secret.ts', 'export async function open(k: CryptoKey) { return crypto.subtle.decrypt("AES", k, b); }');
  put('scripts/clean-up.mjs', 'const secret = 1, encrypt = 2, decrypt = 3, password = 4, session = 5;\nawait db.user.delete({}); await db.user.update({}); await fetch("x");\n'.repeat(40));
  const m = buildMap(d);
  const r = readingList(d, m, takeInventory(d, m));
  assert.equal(r.read[0].file, 'src/safe/key-secret.ts');
});
