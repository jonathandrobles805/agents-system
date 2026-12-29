// The one command, from start to approval, with written answers in place of the agents and the owner.
// Run: node --test tools/regression/part-8.test.js
import test from 'node:test';
import './zi_home.js';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { go } from '../../zi-platform/scripts/discover.js';
import { add, start, TOPICS } from '../../zi-platform/scripts/interview.js';
import { decide } from '../../zi-platform/scripts/summary.js';

import { folderOf } from '../../zi-platform/scripts/store.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'zi-platform/scripts/discover.js');
const copy = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part8-'))); fs.cpSync(path.join(ROOT, 'test-projects/shop-api'), d, { recursive: true }); return d; };
const put = (d, f, data) => fs.writeFileSync(path.join(folderOf(d), f), JSON.stringify(data));
const hashes = (d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort().map((f) => f + crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')).join();
const answerAll = (d) => {
  const keys = Object.keys(TOPICS);
  for (let i = 0; i < keys.length; i += 3) add(d, { answers: keys.slice(i, i + 3).map((t) => ({ topic: t, question: `${t}?`, answer: `words on ${t}`, clear: true })) });
  add(d, { products: [], topics: Object.fromEntries(keys.map((t, i) => [t, { status: 'answered', short: `short ${t}`, proof: [{ answer: `A${i + 1}`, quote: 'words' }] }])) });
};
const guard = (d, tool, input) => spawnSync(process.execPath, [path.join(ROOT, 'zi-platform/templates/edit-guard.js')], { input: JSON.stringify({ tool_name: tool, tool_input: input, cwd: d }), encoding: 'utf8' }).status;

test('nothing is read by AI before the owner said yes', () => {
  const d = copy();
  assert.match(go(d).join('\n'), /something is built[\s\S]*Ask for a yes/);
  const r = spawnSync(process.execPath, [SCRIPT, d, '--start', 'existing'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.ok(!fs.existsSync(folderOf(d)));
});

// The three passes (places that agree, timing, outside calls) answer too, and find nothing.
const passed = (d) => { for (const f of fs.readdirSync(path.join(folderOf(d), 'work')).filter((x) => /^pass-\w+-\d+\.txt$/.test(x))) fs.writeFileSync(path.join(folderOf(d), 'work', f.replace('pass-', 'passed-').replace('.txt', '.json')), JSON.stringify({ answered: fs.readFileSync(path.join(folderOf(d), 'work', f), 'utf8').trim().split('\n').map((_, i) => i + 1), problems: [] })); };
test('from start to approval, and the project is not changed', () => {
  const d = copy();
  const before = hashes(d);
  start(d, 'existing', 'yes go');
  const first = go(d).join('\n');
  assert.match(first, /LOOKED[\s\S]*Inventory check[\s\S]*Follow one action[\s\S]*Reader 1[\s\S]*ASK THE OWNER now/);
  answerAll(d);
  put(d, 'work/inventory-check.json', { ways: [{ section: 'apis', how: 'sockets', in_code: 5, in_list: 0, complete: false }] });
  put(d, 'followed.json', { action: 'Pay', steps: [{ name: 'a', file: 'src/routes/checkout.js', line: 1, quote: 'not there' }, { name: 'b', file: 'x', line: 1, quote: 'y' }] });
  put(d, 'work/found-1.json', { read: ['src/routes/checkout.js'], ends: { 'src/routes/checkout.js': fs.readFileSync(path.join(d, 'src/routes/checkout.js'), 'utf8').trim().split('\n').at(-1) }, not_read: [], problems: [{ title: 'Charged before saved', file: 'src/routes/checkout.js', line: 16, quote: 'payments.charge', what_happens: 'x', cause: 'y', harm: 'high' }] });
  passed(d);
  assert.match(go(d).join('\n'), /Follow one action, again[\s\S]*Second check 1[\s\S]*Wait for the agents/);
  put(d, 'followed.json', { action: 'Pay', steps: [{ name: 'Presses Pay', file: 'public/checkout.html', line: 1, quote: fs.readFileSync(path.join(d, 'public/checkout.html'), 'utf8').split('\n')[0] }, { name: 'Card is charged', file: 'src/routes/checkout.js', line: 16, quote: 'payments.charge' }] });
  put(d, 'work/verdict-1.json', [{ id: 'P1', verdict: 'confirmed', reason: 'ok', harm: 'high' }]);
  assert.match(go(d).join('\n'), /PROBLEMS: 1 kept[\s\S]*SORT/);
  add(d, { sorted: true });
  const page = go(d).join('\n');
  assert.match(page, /One action, followed: Pay[\s\S]*1\. Presses Pay[\s\S]*Charged before saved/);
  assert.match(page, /4 APIs \(and about 5 more that the rules missed\)/);
  assert.equal(guard(d, 'Write', { file_path: path.join(d, 'src/server.js') }), 2, 'read only before the yes');
  assert.equal(guard(d, 'Write', { file_path: path.join(folderOf(d), 'approval.json') }), 2, 'no yes by hand');
  assert.equal(guard(d, 'Write', { file_path: path.join(folderOf(d), 'round.json') }), 0);
  decide(d, { yes: false, note: 'wrong budget' });
  assert.match(go(d).join('\n'), /said no before: wrong budget/);
  decide(d, { yes: true, by: 'Ana', said: 'yes' });
  assert.match(go(d).join('\n'), /DONE: approved by Ana/);
  assert.equal(guard(d, 'Write', { file_path: path.join(d, 'src/server.js') }), 0);
  assert.equal(hashes(d), before);
});

test('a change in the code is told; looking again keeps the answers', () => {
  const d = copy();
  start(d, 'existing', 'yes');
  go(d);
  answerAll(d);
  fs.appendFileSync(path.join(d, 'src/server.js'), '\n// new\n');
  assert.match(go(d).join('\n'), /the code changed since the last look/);
  assert.match(go(d, { again: true }).join('\n'), /LOOKED[\s\S]*Reader 1[\s\S]*owner has answered everything/);
});

test('an idea goes straight to the questions', () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part8-')));
  assert.match(go(d).join('\n'), /only an idea/);
  start(d, 'idea');
  assert.doesNotMatch(go(d).join('\n'), /AGENTS/);
  answerAll(d);
  add(d, { sorted: true });
  assert.match(go(d).join('\n'), /Nothing is built yet/);
});

test('nothing is added to the project; results of the first version are copied out, and the old folder stays', () => {
  const d = copy();
  const before = hashes(d);
  start(d, 'existing', 'yes');
  go(d);
  assert.equal(hashes(d), before);
  const e = copy();
  fs.mkdirSync(path.join(e, 'zi-architecture/work'), { recursive: true });
  fs.cpSync(folderOf(d), path.join(e, 'zi-architecture'), { recursive: true });
  assert.match(go(e).join('\n'), /MOVED[\s\S]*Ask the owner before you delete it/);
  assert.ok(fs.existsSync(path.join(folderOf(e), 'discover.json')) && fs.existsSync(path.join(e, 'zi-architecture/discover.json')));
  assert.doesNotMatch(go(e).join('\n'), /MOVED/);
});
