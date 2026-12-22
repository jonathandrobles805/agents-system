// Outcome test for /zi-map: `factory setup` on pinned real public repos (test/outcome-repos.json),
// read from local snapshots only (scripts/fetch-outcome-repos.sh), never from the network.
// OUTCOME_CACHE=<dir> names the snapshots; without them the repo is skipped, or fails if OUTCOME_REQUIRED=1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { matchesAny } from '../lib/glob.js';
import { CLI, PKG, git, tempDir } from './helpers.js';

const started = Date.now();
const { repos } = JSON.parse(readFileSync(join(PKG, 'test/outcome-repos.json'), 'utf8'));
const cache = process.env.OUTCOME_CACHE;

// Fixed commit dates: the two copies of a repo must be identical inputs.
process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = '2026-01-01T00:00:00Z';

function prepare(snapshot) {
  const root = tempDir('outcome-');
  cpSync(snapshot, root, { recursive: true, verbatimSymlinks: true });
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'add', '-A', '-f'); // -f: the snapshot holds only tracked files, some matched by .gitignore
  git(root, 'commit', '-q', '-m', 'snapshot');
  return root;
}

function factory(root, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  assert.ifError(r.error);
  return { code: r.status, out: r.stdout + r.stderr, stdout: r.stdout };
}

const readJsonIn = (root, path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const filesUnder = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => relative(dir, join(e.parentPath, e.name))).sort();
const sample = (list) => `${list.length}, e.g. ${list.slice(0, 3).join(', ')}`;

// The path patterns a review item speaks for: its "paths", else what its id (or, with no id, its text) names.
function itemPatterns(item) {
  if (item.paths) return item.paths;
  const named = item.id ? /^(?:place|root|conflict):(.+)$/.exec(item.id)?.[1] : /^needs a section: (\S+)/.exec(item.text)?.[1];
  if (!named) return [];
  if (named === './') return ['*'];
  if (named.endsWith('/')) return [`${named}**`];
  return item.id?.startsWith('conflict:') ? [`${named}/**`] : [named];
}
const covers = (item, file) => matchesAny(file, itemPatterns(item));
const proposesData = (item) => /^proposed: data: |^conflict: .* -> data /.test(item.text);

for (const repo of repos) {
  const snapshot = cache && join(cache, `${repo.name}-${repo.sha}`);
  const missing = !snapshot || !existsSync(snapshot);
  const skip = missing && process.env.OUTCOME_REQUIRED !== '1' && `no snapshot of ${repo.name}: run scripts/fetch-outcome-repos.sh and set OUTCOME_CACHE`;

  test(`outcome: ${repo.name}`, { skip }, async (t) => {
    assert.ok(!missing, `no snapshot of ${repo.name}: OUTCOME_CACHE=${cache ?? '(unset)'}`);
    const root = prepare(snapshot);
    const run = factory(root, 'setup', '--json');
    const result = JSON.parse(run.stdout);
    const sections = factory(root, 'sections').out;
    const ran = () => {
      assert.equal(result.failed, undefined, `setup failed at "${result.failed}": ${result.error}`);
      assert.match(sections, /\d+ error\(s\)|belong to exactly one section/, `factory sections did not run: ${sections.slice(0, 300)}`);
    };

    await t.test('exit code is 0 or 3', () => assert.ok([0, 3].includes(run.code), `exit ${run.code}: ${result.error}`));

    await t.test('no file is silently unowned', () => {
      ran();
      const unowned = [...sections.matchAll(/^error:\s+(.+): belongs to no section$/gm)].map((m) => m[1]);
      const silent = unowned.filter((f) => !result.review.some((i) => covers(i, f)));
      assert.ok(!silent.length, `unowned and in no review item: ${sample(silent)}`);
    });

    await t.test('no overlapping sections', () => {
      ran();
      const overlaps = sections.split('\n').filter((l) => l.includes(': matches more than one section ('));
      assert.ok(!overlaps.length, `overlaps: ${sample(overlaps)}`);
    });

    await t.test('first review list is 20 items or fewer', () => {
      ran();
      assert.ok(result.review.length <= 20, `review list has ${result.review.length} items`);
    });

    await t.test('migrations are filed as data', () => {
      ran();
      const files = git(root, 'ls-files', '-z', '--', repo.migrations).split('\0').filter(Boolean);
      assert.ok(files.length, `no files under ${repo.migrations}`);
      const data = readJsonIn(root, 'factory/sections.json').sections.data?.paths ?? [];
      const notData = files.filter((f) => !matchesAny(f, data) && !result.review.some((i) => proposesData(i) && covers(i, f)));
      const rules = readdirSync(join(root, 'factory/cards')).flatMap((c) => readJsonIn(root, `factory/cards/${c}`).risk ?? []);
      const tagged = rules.filter((r) => r.tags.includes('migrations'));
      const untagged = files.filter((f) => !tagged.some((r) => matchesAny(f, r.paths)));
      assert.ok(!notData.length, `of ${files.length} migration files, not data: ${sample(notData)}; no migrations tag: ${untagged.length}`);
      assert.ok(!untagged.length, `no migrations risk tag: ${sample(untagged)}`);
    });

    await t.test('output is deterministic', () => {
      ran();
      const again = prepare(snapshot);
      factory(again, 'setup', '--json');
      const [a, b] = [join(root, 'factory'), join(again, 'factory')];
      assert.deepEqual(filesUnder(b), filesUnder(a), 'the two runs wrote different files');
      const differ = filesUnder(a).filter((f) => !readFileSync(join(a, f)).equals(readFileSync(join(b, f))));
      assert.ok(!differ.length, `files differ between two runs: ${differ.join(', ')}`);
    });
  });
}

test('the whole file runs in under 5 minutes', () => {
  const seconds = (Date.now() - started) / 1000;
  assert.ok(seconds < 300, `took ${seconds.toFixed(0)} s`);
});
