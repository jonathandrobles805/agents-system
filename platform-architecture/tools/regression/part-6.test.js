// Layer 4: the interview. Run: node --test tools/regression/part-6.test.js
import test from 'node:test';
import './zi_home.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { add, check, next, read, shown, start, TOPICS } from '../../zi-platform/scripts/interview.js';
import { buildMap } from '../../zi-platform/scripts/inspect_project.js';

import { folderOf } from '../../zi-platform/scripts/store.js';

const make = (kind = 'existing') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part6-'));
  if (kind === 'existing') {
    fs.writeFileSync(path.join(dir, 'README.md'), 'Stores everything in PostgreSQL.\n');
    fs.writeFileSync(path.join(dir, 'db.js'), "const Database = require('better-sqlite3');\n");
    fs.writeFileSync(path.join(dir, 'schema.sql'), 'CREATE TABLE users (\n  email TEXT\n);\n');
    fs.writeFileSync(path.join(dir, '.env'), 'STRIPE_KEY=sk_planted_123456\n');
  }
  start(dir, kind);
  return dir;
};
const said = (topic, answer, more = {}) => ({ topic, question: `About ${topic}?`, answer, clear: true, ...more });
const filled = (dir) => {
  const keys = Object.keys(TOPICS);
  for (let i = 0; i < keys.length; i += 3) add(dir, { answers: keys.slice(i, i + 3).map((t) => said(t, `my words on ${t}`)) });
  add(dir, { products: [], topics: Object.fromEntries(keys.map((t, i) => [t, { status: 'answered', short: 'x', proof: [{ answer: `A${i + 1}`, quote: `my words on ${t}` }] }])) });
  return dir;
};

test('a full interview passes, and nothing else in the project changes', () => {
  const dir = make();
  const before = fs.readdirSync(dir).sort();
  filled(dir);
  assert.deepEqual(check(dir), []);
  assert.deepEqual(fs.readdirSync(dir).sort(), before);
  assert.ok(!buildMap(dir).files.some((f) => f.path.startsWith('zi-architecture')), 'our own folder is never read as the project');
});

test('four questions in one message are refused, and starting again never wipes the answers', () => {
  const dir = make();
  assert.throws(() => add(dir, { answers: Object.keys(TOPICS).slice(0, 4).map((t) => said(t, 'x')) }), /at most three/i);
  assert.throws(() => start(dir, 'idea'), /Already started/);
});

test('an unclear answer is asked again once, then it is unknown', () => {
  const dir = filled(make());
  add(dir, { answers: [said('must_feel_instant', 'fast', { clear: false, why: 'no number' })] });
  assert.equal(next(read(dir))[0].kind, 'unclear');
  add(dir, { answers: [said('must_feel_instant', 'no idea', { clear: false, why: 'not known', follow_up_of: 'A8' })] });
  assert.equal(next(read(dir)).length, 0);
  assert.throws(() => add(dir, { answers: [said('must_feel_instant', 'x', { follow_up_of: 'A9' })] }), /already asked again/);
  add(dir, { topics: { must_feel_instant: { status: 'answered', short: 'Fast', proof: [{ answer: 'A9', quote: 'no idea' }] } } });
  assert.match(check(dir).join(), /not clear/);
});

test('words the owner never said, a README as proof, and a secret are refused', () => {
  const dir = filled(make());
  add(dir, { facts: [{ text: 'Uses PostgreSQL', proof: [{ file: 'README.md', line: 1, quote: 'PostgreSQL' }] }, { text: 'Big', proof: [{ answer: 'A1', quote: 'a million users' }] }], wishes: [{ text: 'sk_planted_123456', proof: [{ answer: 'A1', quote: 'my words' }] }] });
  const p = check(dir).join('\n');
  assert.match(p, /only a document says so/);
  assert.match(p, /does not contain "a million users"/);
  assert.match(p, /secret value from \.env/);
});

test('an open conflict is asked, and only proof settles it', () => {
  const dir = filled(make());
  const conflict = { text: 'Which database', sides: [{ says: 'PostgreSQL', proof: [{ file: 'README.md', line: 1, quote: 'PostgreSQL' }] }, { says: 'SQLite', proof: [{ file: 'db.js', line: 1, quote: 'better-sqlite3' }] }] };
  add(dir, { conflicts: [{ ...conflict, status: 'open' }] });
  assert.match(check(dir).join(), /Still to ask: Two sides disagree/);
  add(dir, { conflicts: [{ ...conflict, status: 'settled' }] });
  assert.match(check(dir).join(), /how it was settled: no proof/);
  add(dir, { conflicts: [{ ...conflict, status: 'settled', settled_by: [{ file: 'db.js', line: 1, quote: 'better-sqlite3' }] }] });
  assert.deepEqual(check(dir), []);
});

test('an idea has no facts from code', () => {
  const dir = filled(make('idea'));
  assert.deepEqual(check(dir), []);
  add(dir, { facts: [{ text: 'Uses Next.js', proof: [{ file: 'package.json', line: 1, quote: 'next' }] }] });
  assert.match(check(dir).join(), /nothing is built/);
});

test('what the code shows comes with the question', () => {
  assert.match(shown(make()).private_data.join(), /email \(schema\.sql:2\)/);
});

test('a topic that is half known says which half is missing', () => {
  const dir = filled(make());
  const half = { status: 'partly', short: '150 dollars a month', proof: [{ answer: 'A7', quote: 'my words' }] };
  add(dir, { topics: { budget_laws_and_what_must_stay: half } });
  assert.match(check(dir).join(), /which part is not known/);
  add(dir, { topics: { budget_laws_and_what_must_stay: { ...half, missing: 'which laws apply' } } });
  assert.deepEqual(check(dir), []);
});

test('"I do not know" is accepted the first time', () => {
  const dir = filled(make());
  add(dir, { answers: [said('private_data', 'I have not thought about that.', { clear: false, not_known: true })] });
  assert.equal(next(read(dir)).length, 0);
});

test('the questions still come when the code cannot be read', () => {
  const r = spawnSync(process.execPath, [path.resolve(import.meta.dirname, '../../zi-platform/scripts/interview.js'), 'next', make()], { encoding: 'utf8', env: { ...process.env, ZI_GITLEAKS: '/nowhere/gitleaks', PATH: '' } });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /could not be listed[\s\S]*1\. \[main_jobs\]/);
});
