#!/usr/bin/env node
// Picks the final test's project, its merged changes and the Step 0 sample.
//   pick.mjs project <git-url> | items --seed <n> | sample --seed <n>   [--final <dir>]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : undefined);
const F = resolve(opt('--final') ?? '/home/claude/final');
const seed = opt('--seed');
const [command, url] = args;
const die = (msg) => { console.error(msg); process.exit(1); };
const git = (cwd, ...a) => execFileSync('git', ['-c', 'core.quotePath=false', ...a], { cwd, encoding: 'utf8', maxBuffer: 1 << 29 }).trimEnd();
const save = (name, data) => writeFileSync(join(F, name), JSON.stringify(data, null, 2) + '\n');
const project = () => JSON.parse(readFileSync(join(F, 'project.json'), 'utf8'));
const tracked = (p) => git(p.clone, 'ls-tree', '-r', '--name-only', p.head).split('\n').filter(Boolean);
const shuffle = (list, key) => {
  const rank = (x) => createHash('sha256').update(`${seed}:${key(x)}`).digest('hex');
  return list.map((x) => [rank(x), x]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((p) => p[1]);
};
const isCode = (f) => /\.([cm]?[jt]sx?|vue|svelte|astro|sql|graphql)$/.test(f)
  && !/(^|\/)(__tests__|__mocks__|tests?|e2e|cypress|fixtures|docs?|locales|translations|node_modules|dist|vendor)\//.test(f)
  && !/\.(test|spec|e2e|stories)\.[cm]?[jt]sx?$|\.d\.ts$|\.generated\./.test(f);

const DB = /^(pg|postgres|mysql2?|sqlite3|better-sqlite3|@libsql\/client|mongodb|mongoose|@neondatabase\/serverless|@planetscale\/database)$/;
const ORM = /^(drizzle-orm|typeorm|kysely|sequelize|mongoose|knex|objection|@mikro-orm\/core)$/;
const API = /^(express|fastify|hono|koa|next|@nestjs\/core|@trpc\/server|@apollo\/server|graphql-yoga|@remix-run\/node|@sveltejs\/kit)$/;
const AUTH = /^(next-auth|better-auth|@auth\/.+|passport|@clerk\/.+|lucia|@supabase\/(ssr|auth-.+)|@workos-inc\/.+|jsonwebtoken|jose|@nestjs\/jwt)$/;
const BILLING = /^(stripe|@stripe\/.+|@paddle\/.+|@lemonsqueezy\/.+|@polar-sh\/.+|braintree|@paypal\/.+|chargebee|dodopayments|razorpay)$/;

function checkProject() {
  const clone = join(F, 'project');
  if (!url) die('usage: pick.mjs project <git-url>');
  if (existsSync(clone)) die(`${clone} already exists; remove it first`);
  mkdirSync(F, { recursive: true });
  execFileSync('git', ['clone', '--quiet', '--', url, clone], { stdio: 'inherit' });
  const p = { name: url.replace(/\/+$/, '').split('/').pop().replace(/\.git$/, ''), url, clone, head: git(clone, 'rev-parse', 'HEAD') };
  const files = tracked(p);
  const read = (f) => readFileSync(join(clone, f), 'utf8');
  const deps = [];
  const offRegistry = [];
  for (const f of files.filter((x) => /(^|\/)package\.json$/.test(x) && !x.includes('node_modules/'))) {
    const pkg = JSON.parse(read(f));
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
  p.install = manager ? { manager, berry, lockfile: lock } : null;
  p.problems = [...offRegistry.slice(0, 10), ...prisma.slice(0, 10)];
  save('project.json', p);
  const failed = Object.keys(p.criteria).filter((k) => !p.criteria[k]);
  if (failed.length) die(`failing criteria: ${failed.join(', ')}\n${p.problems.join('\n')}`);
  console.log(`${p.name} passes; wrote ${join(F, 'project.json')}`);
}

function items() {
  const p = project();
  // 18 months before the head commit, so a rerun gives the same list.
  const since = new Date(git(p.clone, 'show', '-s', '--format=%cI', p.head));
  since.setUTCMonth(since.getUTCMonth() - 18);
  const log = git(p.clone, 'log', p.head, '--first-parent', '--diff-merges=first-parent', '--no-renames', '--name-only', '--format=%x01%H%x02%P%x02%cI%x02%s');
  const commits = [];
  for (const block of log.split('\x01').filter(Boolean)) {
    const [header, ...names] = block.split('\n');
    const [commit, parents, date, subject] = header.split('\x02');
    const files = names.filter((f) => f && isCode(f)).length;
    if (parents && new Date(date) >= since && files >= 2) commits.push({ commit, base: parents.split(' ')[0], date, files, subject });
  }
  commits.sort((a, b) => (a.commit < b.commit ? -1 : 1));
  save('order.json', { seed, commits: shuffle(commits, (c) => c.commit) });
  console.log(`${commits.length} qualifying commits`);
}

function sample() {
  const files = tracked(project()).filter(isCode).sort();
  if (files.length < 20) die(`only ${files.length} code files; 20 are needed`);
  save('sample.json', { seed, files: shuffle(files, (f) => f).slice(0, 20) });
  console.log('20 files sampled');
}

if (command === 'project') checkProject();
else if (command === 'items' || command === 'sample') {
  if (seed === undefined) die(`${command} needs --seed <n>`);
  ({ items, sample })[command]();
} else die('usage: pick.mjs project <git-url> | items --seed <n> | sample --seed <n>  [--final <dir>]');
