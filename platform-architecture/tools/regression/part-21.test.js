import test from 'node:test';
import './zi_home.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { finish, prepare, toCheck } from '../../zi-platform/scripts/problems.js';
import { folderOf } from '../../zi-platform/scripts/store.js';
import { FILES_PER_READER, groupsFor, PER_READER, readersFor } from '../../zi-platform/scripts/reading_list.js';

const files = (n, chars) => Array.from({ length: n }, (_, i) => ({ file: `src/f${String(i).padStart(3, '0')}.js`, chars }));

test('a reader gets 12 files and 130,000 characters at most, every file goes to one reader, and the count told to the owner is right', () => {
  const lists = [files(12, 100), files(13, 100), files(169, 2000), [...files(72, 1000), ...files(6, 120_000).map((f) => ({ ...f, file: `z/${f.file}` }))], [{ file: 'a.js', chars: 120_000 }, ...files(23, 1000)]];
  for (const list of lists) {
    const groups = groupsFor(list);
    assert.ok(groups.every((g) => g.length && g.length <= FILES_PER_READER && g.reduce((n, f) => n + f.chars, 0) <= PER_READER), JSON.stringify(groups.map((g) => g.length)));
    assert.deepEqual(groups.flat().map((f) => f.file).sort(), list.map((f) => f.file).sort());
    assert.equal(readersFor(list), groups.length);
  }
});

test('the condition a problem depends on stays with it, and the checker can settle it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part21-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x","dependencies":{"express":"1"}}');
  fs.writeFileSync(path.join(dir, 'get.js'), "const app = require('express')();\napp.get('/a', async (req, res) => {\n  const r = await fetch(req.query.url);\n  res.redirect(req.query.next);\n});\n");
  prepare(dir);
  const put = (file, data) => fs.writeFileSync(path.join(folderOf(dir), 'work', file), JSON.stringify(data));
  const p = (title, line, quote) => ({ title, file: 'get.js', line, quote, what_happens: 'x', cause: 'y', harm: 'medium', holds_if: 'the server can reach a private network' });
  put('found-1.json', { read: ['get.js'], not_read: [], problems: [p('Fetches any address', 3, 'fetch(req.query.url)'), p('Sends the browser anywhere', 4, 'res.redirect(req.query.next)')] });
  toCheck(dir);
  put('verdict-1.json', [{ id: 'P1', verdict: 'confirmed', reason: 'ok', harm: 'medium' }, { id: 'P2', verdict: 'confirmed', reason: 'ok', harm: 'medium', holds_if: '' }]);
  finish(dir);
  const kept = JSON.parse(fs.readFileSync(path.join(folderOf(dir), 'problems.json'), 'utf8')).problems;
  assert.deepEqual(Object.fromEntries(kept.map((x) => [x.id, x.holds_if ?? null])), { P1: 'the server can reach a private network', P2: null });
});

test('two reports of one mistake: one proven without a condition settles it, two conditions are both told', () => {
  const run = (a, b, second = 'confirmed') => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part21-'));
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x","dependencies":{"express":"1"}}');
    fs.writeFileSync(path.join(dir, 'get.js'), "const app = require('express')();\napp.get('/a', async (req, res) => {\n  const r = await fetch(req.query.url);\n});\n");
    prepare(dir);
    const put = (file, data) => fs.writeFileSync(path.join(folderOf(dir), 'work', file), JSON.stringify(data));
    const p = (title, holds_if) => ({ title, file: 'get.js', line: 3, quote: 'fetch(req.query.url)', what_happens: 'x', cause: 'y', harm: 'medium', holds_if });
    put('found-1.json', { read: ['get.js'], not_read: [], problems: [p('Fetches any address', a), p('Reaches private servers', b)] });
    toCheck(dir);
    put('verdict-1.json', [{ id: 'P1', verdict: 'confirmed', reason: 'ok', harm: 'medium' }, { id: 'P2', verdict: second, reason: 'ok', harm: 'medium', same_as: 'P1' }]);
    finish(dir);
    const kept = JSON.parse(fs.readFileSync(path.join(folderOf(dir), 'problems.json'), 'utf8')).problems;
    assert.equal(kept.length, 1);
    return [kept[0].holds_if ?? null, kept[0].sure];
  };
  assert.deepEqual(run('one', undefined), [null, 'checked']);
  assert.deepEqual(run(undefined, 'one'), [null, 'checked']);
  assert.deepEqual(run('one', 'two'), ['one; or: two', 'checked']);
  assert.deepEqual(run('one', undefined, 'partly'), [null, 'partly true']);
  assert.deepEqual(run('one', undefined, 'cannot_tell'), ['one', 'checked']);
});
