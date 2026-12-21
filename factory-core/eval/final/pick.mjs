#!/usr/bin/env node
// Picks the final test's project, its merged changes and the Step 0 sample.
//   pick.mjs project <git-url> | items | sample   [--final <dir>]   (the seed comes from frozen.json)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { F, args, die, frozen, gates, git, json, run, save, sha256 } from './common.mjs';

const [command, url] = args;
const { seed } = frozen();
const project = () => json('project.json');
const tracked = (repo) => git(repo, 'ls-files').split('\n').filter(Boolean);
const shuffle = (list, key) => {
  const rank = (x) => sha256(`${seed}:${key(x)}`);
  return list.map((x) => [rank(x), x]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((p) => p[1]);
};
// The plan's "changed code files": code extensions only (so no lockfiles, images, Dockerfiles
// or compose files), minus tests, stories, docs, snapshots, locale data, CI and tool folders.
const isCode = (f) => /\.([cm]?[jt]sx?|vue|svelte|astro|sql|graphql)$/.test(f)
  && !/(^|\/)(__tests?__|__mocks__|__snapshots__|tests?|testing|specs?|e2e|cypress|fixtures|docs?|locales?|translations|i18n\/locales|node_modules|dist|vendor|\.(github|gitlab|circleci|vscode|idea|cursor|devcontainer|agents|claude))\//.test(f)
  && !/[.-](test|spec|integration-spec|e2e|e2e-spec|stories)\.[cm]?[jt]sx?$|\.d\.ts$|\.generated\./.test(f);

const DB = /^(pg|postgres|mysql2?|sqlite3|better-sqlite3|@libsql\/client|mongodb|mongoose|@neondatabase\/serverless|@planetscale\/database)$/;
const ORM = /^(drizzle-orm|typeorm|kysely|sequelize|mongoose|knex|objection|@mikro-orm\/core)$/;
const API = /^(express|fastify|hono|koa|next|@nestjs\/core|@trpc\/server|@apollo\/server|graphql-yoga|@remix-run\/node|@sveltejs\/kit)$/;
const AUTH = /^(next-auth|better-auth|@auth\/.+|passport|@clerk\/.+|lucia|@supabase\/(ssr|auth-.+)|@workos-inc\/.+|jsonwebtoken|jose|@nestjs\/jwt)$/;
const BILLING = /^(stripe|@stripe\/.+|@paddle\/.+|@lemonsqueezy\/.+|@polar-sh\/.+|braintree|@paypal\/.+|chargebee|dodopayments|razorpay)$/;

// Enough of semver for an engines.node range: ^ ~ >= > <= < = and bare or x versions, joined by || .
function satisfies(version, range) {
  const parts = (v) => v.replace(/^v/, '').split('.').map((n) => (/^\d+/.test(n) ? parseInt(n, 10) : null));
  const have = parts(version);
  const compare = (want) => [0, 1, 2].reduce((d, i) => d || (want[i] == null ? 0 : have[i] - want[i]), 0);
  return range.split('||').some((alt) => alt.trim().replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1').split(/\s+/).filter(Boolean).every((c) => {
    const [, op, v] = c.match(/^(>=|<=|>|<|=|\^|~)?v?(.*)$/);
    const want = parts(v);
    const d = compare(want);
    if (op === '^') return d >= 0 && have[0] === want[0];
    if (op === '~') return d >= 0 && have[0] === want[0] && have[1] === (want[1] ?? have[1]);
    return { '>=': d >= 0, '>': d > 0, '<=': d <= 0, '<': d < 0 }[op] ?? d === 0;
  }));
}

function checkProject() {
  const clone = join(F, 'project');
  if (!url) die('usage: pick.mjs project <git-url>');
  if (existsSync(clone)) die(`${clone} already exists; remove it first`);
  const pin = gates().project;
  if (url !== pin.url) die(`${url} is not the pinned project ${pin.url}`);
  mkdirSync(F, { recursive: true });
  execFileSync('git', ['clone', '--quiet', '--', url, clone], { stdio: 'inherit' });
  if (run(clone, 'git', ['rev-parse', '--verify', '--quiet', `${pin.head}^{commit}`]).status !== 0) {
    rmSync(clone, { recursive: true, force: true });
    die(`the pinned head ${pin.head} cannot be found in ${url}`);
  }
  git(clone, 'checkout', '--quiet', '--detach', pin.head);
  const p = { name: url.replace(/\/+$/, '').split('/').pop().replace(/\.git$/, ''), url, clone, head: git(clone, 'rev-parse', 'HEAD') };
  const files = tracked(clone);
  const read = (f) => readFileSync(join(clone, f), 'utf8');
  const deps = [];
  const offRegistry = [];
  const engines = [];
  for (const f of files.filter((x) => /(^|\/)package\.json$/.test(x) && !x.includes('node_modules/'))) {
    const pkg = JSON.parse(read(f));
    const node = pkg.engines?.node;
    if (node && !satisfies(process.version, node)) engines.push({ file: f, required: node, running: process.version });
    for (const [name, spec] of ['dependencies', 'devDependencies', 'optionalDependencies'].flatMap((k) => Object.entries(pkg[k] ?? {}))) {
      deps.push({ name, at: `${f}: ${name}@${spec}` });
      // Allowed: semver ranges, tags, and the workspace:, npm:, catalog: protocols.
      if (!/^(workspace|npm|catalog):/.test(spec) && /[/:]/.test(spec)) offRegistry.push(`${f}: ${name}@${spec}`);
    }
  }
  const dep = (re) => deps.filter((d) => re.test(d.name)).slice(0, 5).map((d) => d.at);
  const some = (list) => (list.length ? list.slice(0, 5) : null);
  const [manager, lock] = [['pnpm', 'pnpm-lock.yaml'], ['yarn', 'yarn.lock'], ['npm', 'package-lock.json']].find(([, l]) => files.includes(l)) ?? [];
  if (lock) {
    for (const line of read(lock).split('\n').filter((l) => /resolved|tarball|resolution|repo:|registry/.test(l))) {
      const urls = line.match(/(git\+[a-z]+|https?|ssh|git):\/\/[^\s"',}]+/g) ?? [];
      if (urls.some((u) => !/^https:\/\/registry\.(npmjs\.org|yarnpkg\.com)\//.test(u))) offRegistry.push(`${lock}: ${line.trim()}`);
    }
  }
  if (files.includes('.npmrc')) {
    for (const line of read('.npmrc').split('\n').filter((l) => /^[^#;]*registry\s*=/.test(l))) {
      if (!/registry\.(npmjs\.org|yarnpkg\.com)/.test(line)) offRegistry.push(`.npmrc: ${line.replace(/\/\/[^@/]*@/, '//')}`);
    }
  }
  const prisma = [...dep(/^(prisma|@prisma\/.+)$/), ...files.filter((f) => f.endsWith('.prisma'))];
  const entitlements = files.filter((f) => isCode(f) && /entitlement|billing|subscription|plan-?limits/i.test(f));
  p.criteria = {
    ts: some(files.filter((f) => /(^|\/)tsconfig[\w.-]*\.json$/.test(f))),
    db: some(dep(DB)),
    orm: some(dep(ORM)),
    api: some([...dep(API), ...files.filter((f) => /(^|\/)(api|routes|routers|trpc)\//.test(f) && isCode(f))]),
    auth: some(dep(AUTH)),
    billing: some([...dep(BILLING), ...entitlements]),
    no_prisma: prisma.length ? null : '0 prisma packages and 0 .prisma files',
    registry_only: lock && !offRegistry.length ? `${manager}: ${lock}, no off-registry source` : null,
  };
  const berry = manager === 'yarn' && (files.includes('.yarnrc.yml') || /"packageManager"\s*:\s*"yarn@([2-9]|\d\d)/.test(read('package.json')));
  p.install = manager ? { manager, berry, lockfile: lock, engine_strict: false } : null;
  p.node_mismatch = engines;
  p.problems = [...offRegistry.slice(0, 10), ...prisma.slice(0, 10)];
  save('project.json', p);
  const failed = Object.keys(p.criteria).filter((k) => !p.criteria[k]);
  if (failed.length) die(`failing criteria: ${failed.join(', ')}\n${p.problems.join('\n')}`);
  console.log(`${p.name} passes; wrote ${join(F, 'project.json')}`);
}

function items() {
  const p = project();
  // 18 months before the head commit, so a rerun gives the same list.
  const since = new Date(git(p.clone, 'show', '-s', '--no-color', '--format=%cI', p.head));
  since.setUTCMonth(since.getUTCMonth() - 18);
  const { code_files_min: min, code_files_max: max } = gates().items;
  // Renames count once, under the new path.
  const log = git(p.clone, 'log', p.head, '--no-color', '--first-parent', '--diff-merges=first-parent', '--find-renames', '--name-only', '--format=%x01%H%x02%P%x02%cI%x02%s');
  const commits = [];
  // Commits an earlier round used are never picked again (rule 6).
  const used = new Set(existsSync(join(F, 'used-commits.json')) ? json('used-commits.json') : []);
  for (const block of log.split('\x01').filter(Boolean)) {
    const [header, ...names] = block.split('\n');
    const [commit, parents, date, subject] = header.split('\x02');
    const files = names.filter((f) => f && isCode(f)).length;
    if (parents && !used.has(commit) && new Date(date) >= since && files >= min && files <= max) commits.push({ commit, base: parents.split(' ')[0], date, files, subject });
  }
  commits.sort((a, b) => (a.commit < b.commit ? -1 : 1));
  save('order.json', { seed, commits: shuffle(commits, (c) => c.commit) });
  console.log(`${commits.length} qualifying commits`);
}

// Drawn after setup, so the maintainer cannot see it, from the tree setup settled.
function sample() {
  if (!existsSync(join(F, 'setup/summary.json')) || json('setup/summary.json').exit === undefined) {
    die('setup/summary.json is missing or provisional: run `run.mjs finalize-setup` first');
  }
  const files = tracked(join(F, 'setup/source')).filter(isCode).sort();
  if (files.length < 20) die(`only ${files.length} code files; 20 are needed`);
  save('sample.json', { seed, files: shuffle(files, (f) => f).slice(0, 20) });
  console.log('20 files sampled');
}

if (command === 'project') checkProject();
else if (command === 'items') items();
else if (command === 'sample') sample();
else die('usage: pick.mjs project <git-url> | items | sample  [--final <dir>]');
