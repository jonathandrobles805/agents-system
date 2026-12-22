// Evidence `factory init` reads from the repository, as claims
// { path, section, tier, evidence: [{ file, line, note }] } for the ladder:
//   tier 1  declared architecture: Backstage catalog-info.yaml spec.type, Structurizr
//           !docs/!adrs, dependency-cruiser and ArchUnit layers named after a section
//   tier 2  units from build manifests, placed by what they depend on
//   tier 3  CODEOWNERS team names, and a team's other folders
// plus .gitattributes linguist-documentation and the import pass (tier 4).
// A file outside what a reader understands is listed as unread with the
// reason; nothing is guessed from it.

import { posix } from 'node:path';
import { matchesAny, globToRegex } from '../glob.js';
import { findImports } from '../map/extract.js';
import { stripComments, lineIndex, CODE_EXT } from '../map/source.js';
import { parseYamlDocuments, parseToml, Unread } from './formats.js';
import { SECTION_ORDER, FRONTEND_FILE, isTestFile, cmp, parentsOf } from './ladder.js';

const dirOf = (f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '');
const tidy = (p) => p.replace(/^\.\//, '').replace(/\/$/, '');
const join = (a, b) => posix.normalize(a ? `${a}/${b}` : b).replace(/\/$/, '').replace(/^\.\/?$/, '').replace(/^\.\//, '');

function lineOfText(text, needle) {
  const i = text ? text.indexOf(needle) : -1;
  return i === -1 ? null : text.slice(0, i).split('\n').length;
}

// The parsed text, or null with the file listed as unread.
function parsed(unread, file, parse, text) {
  try {
    return parse(text);
  } catch (err) {
    unread.push(err instanceof Unread ? { file, line: err.line, reason: err.reason } : { file, line: null, reason: err.message.split('\n')[0] });
    return null;
  }
}

function json(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Unread(null, `not valid JSON (${err.message.split('\n')[0]})`);
  }
}

// ---------- what a dependency says about a layer ----------
// Checked in key order: a docs site also depends on react, a full-stack app
// also depends on an ORM, a server also depends on an auth library.
// Exact names, or a prefix ending in "/" (a scope or a Go module path).
const LAYERS = {
  knowledge: ['@docusaurus/', 'docusaurus', 'vitepress', 'vuepress', '@vuepress/', 'nextra', 'nextra-theme-docs', '@astrojs/starlight', 'docsify', 'mkdocs', 'mkdocs-material', 'sphinx', 'furo', 'sphinx-rtd-theme'],
  ui: ['react', 'react-dom', 'next', 'vue', 'nuxt', 'svelte', '@sveltejs/kit', 'solid-js', '@angular/core', 'preact', 'react-native', 'expo', '@remix-run/react', 'astro', 'lit', 'ember-source', 'mobx-react', 'yew', 'leptos', 'dioxus'],
  backend: [
    'express', 'fastify', 'koa', '@nestjs/core', 'hono', '@hapi/hapi', 'restify', '@apollo/server', 'apollo-server', 'graphql-yoga', '@trpc/server', '@medusajs/framework', '@medusajs/medusa', 'bullmq', 'bull',
    'django', 'fastapi', 'flask', 'starlette', 'celery', 'djangorestframework', 'tornado', 'sanic',
    'axum', 'actix-web', 'rocket', 'warp', 'tonic',
    'github.com/gin-gonic/gin', 'github.com/labstack/echo', 'github.com/gofiber/fiber', 'github.com/go-chi/chi', 'github.com/gorilla/mux', 'google.golang.org/grpc',
    'spring-boot-starter-web', 'spring-boot-starter-webflux', 'quarkus-resteasy', 'micronaut-http-server-netty',
  ],
  // ORMs and migration tools; plain database drivers say too little.
  data: ['prisma', '@prisma/client', 'typeorm', 'sequelize', 'mongoose', 'knex', 'drizzle-orm', 'kysely', '@mikro-orm/core', 'sqlalchemy', 'alembic', 'peewee', 'diesel', 'sea-orm', 'sqlx', 'gorm.io/gorm', 'spring-boot-starter-data-jpa', 'hibernate-core', 'flyway-core', 'liquibase-core'],
  security: ['passport', 'next-auth', '@auth/core', 'oidc-provider', 'authlib', 'spring-boot-starter-security'],
};
// Weaker: what else a package depends on, then what its scripts run (proposed).
const PACKAGE_DEPS = {
  quality: ['@playwright/test', 'playwright', 'cypress', 'puppeteer'],
  backend: ['stripe', '@paddle/', '@lemonsqueezy/', 'braintree', 'nodemailer'],
  ui: ['@radix-ui/', '@base-ui/', '@mui/', '@chakra-ui/', 'antd', 'lucide-react', 'i18next', '@formatjs/', 'intl-messageformat'],
  platform: ['pino', 'winston', 'bunyan', 'convict', '@tsconfig/', 'eslint', 'prettier'],
};
const SCRIPT_BINS = { quality: ['playwright', 'cypress'], data: ['prisma', 'drizzle-kit'], ui: ['next', 'vite', 'astro', 'storybook', 'expo'], knowledge: ['docusaurus', 'mintlify', 'vitepress'] };
const AUTH_LIBS = ['next-auth', '@auth/', 'better-auth', 'lucia', 'jose', 'bcrypt', 'bcryptjs', '@casl/', 'iron-session'];
const PAYMENT_LIBS = ['stripe', '@stripe/', '@paddle/', '@lemonsqueezy/', 'braintree'];
// Code that defines or enforces auth: it exports a guard, middleware, procedure or action client that
// rejects a request, or it verifies a session, key or token. Code that only uses such a client does not.
const GUARD = /\bexport\s+(?:async\s+)?(?:const|let|function)\s+\w*(?:guard|middleware|procedure|actionclient)\b/i;
const REJECTS = /\bunauthori[sz]ed\b|\bforbidden\b|\b40[13]\b/i;
const VERIFIES = /\bverify\w*(?:session|key|token|jwt|password)|\bbearer\w*\s*\(|\bjwtVerify\s*\(/i;
// A check of a plan, license, entitlement or subscription is billing logic (a plain read such as getPlan is not).
const PLAN_CHECK = /\b(?:has|is|check|require|assert|can|ensure)\w*(?:plan|licen[cs]e|entitle|subscri|tier)\w*\s*\(/i;
const AUTH_TABLE = /\b(?:model|pgTable|sqliteTable|mysqlTable|create\s+table)\s*\(?\s*["'`]?(?:sessions?|accounts?|verifications?|verification_?tokens?|credentials?|authenticators?)\b/i;
const ROUTER_LIBS = ['@trpc/server', 'hono', 'express'];
// Client-side libraries: a data.ts or queries.ts that imports one runs in the browser.
const CLIENT_LIBS = ['react', 'react-dom', 'vue', 'svelte', 'solid-js', 'preact', '@tanstack/', 'swr'];

function matches(dep, list) {
  return list.some((n) => (n.endsWith('/') ? dep.startsWith(n) : dep === n || dep.startsWith(n + '/')));
}
// The first section of a table (in key order) one of the names matches.
function hitIn(names, table) {
  for (const s of Object.keys(table)) {
    const name = names.find((d) => matches(d, table[s]));
    if (name) return { section: s, dep: name };
  }
  return null;
}

// Every section of a table the names match, in key order, with the first name for each.
function hitsIn(names, table) {
  return Object.keys(table).flatMap((s) => {
    const name = names.find((d) => matches(d, table[s]));
    return name ? [{ section: s, dep: name }] : [];
  });
}

// A unit whose runtime (else development) dependencies point at two or more
// layers: each layer is weighted by how many of the unit's files import one of
// its packages. A winner with at least twice the runner-up's files is proposed;
// otherwise every layer that is imported is proposed and the ladder lists the conflict.
function mixedLayers(u, codeOf, importsOf) {
  for (const [list, dev] of [[u.deps, false], [u.devDeps, true]]) {
    const hits = hitsIn(list, LAYERS);
    if (!hits.length) continue;
    // A docs framework is configured, not imported: its site stays knowledge, as before.
    if (hits.length === 1 || hits[0].section === 'knowledge') return null;
    const files = codeOf(u.root);
    for (const h of hits) h.n = files.filter((f) => importsOf(f).some((im) => matches(im.spec, LAYERS[h.section]))).length;
    const ranked = [...hits].sort((a, b) => b.n - a.n);
    const also = (h) => hits.filter((o) => o !== h).map((o) => `${o.dep} (${o.n})`).join(', ');
    const note = (h) => `${h.n} of ${files.length} files import ${h.section} packages such as ${h.dep}; it also ${dev ? 'develops with' : 'depends on'} ${also(h)}`;
    if (ranked[0].n > 0 && ranked[0].n >= 2 * ranked[1].n) return [{ ...ranked[0], dev, note: note(ranked[0]) }];
    return ranked.filter((h) => h.n > 0 || h === ranked[0]).map((h) => ({ ...h, dev, note: note(h) }));
  }
  return null;
}

// Runtime dependencies first, then development ones (bundled apps keep
// everything there).
function layerFromDeps(deps, devDeps, table) {
  for (const [list, dev] of [[deps, false], [devDeps, true]]) {
    const hit = hitIn(list, table);
    if (hit) return { ...hit, dev };
  }
  return null;
}

// ---------- units: folders a build manifest declares ----------
// npm / yarn / pnpm / lerna workspaces (and every package.json one folder
// below the root), Nx project.json, Cargo workspaces, go.work and go.mod,
// pyproject.toml (uv workspaces, PEP 621 and Poetry), Maven <modules>,
// Gradle settings with literal include(...).
export function findUnits(files, read) {
  const fileSet = new Set(files);
  const dirs = new Set(files.flatMap(parentsOf));
  const units = new Map();
  const unread = [];
  const add = (u) => {
    if (!u.root) return; // the repository root holds everything: not a unit
    const prev = units.get(u.root);
    if (!prev) {
      units.set(u.root, { ...u, kinds: [u.kind], manifests: [u.manifest] });
      return;
    }
    prev.kinds = [...new Set([...prev.kinds, u.kind])];
    prev.manifests = [...new Set([...prev.manifests, u.manifest])];
    prev.name = prev.name || u.name;
    prev.deps = [...new Set([...prev.deps, ...u.deps])];
    prev.devDeps = [...new Set([...prev.devDeps, ...u.devDeps])];
  };
  const ctx = { files, fileSet, dirs, read, add, unread };
  for (const reader of [readNpm, readNx, readCargo, readGo, readPython, readMaven, readGradle]) reader(ctx);
  return { units: [...units.values()].sort((a, b) => cmp(a.root, b.root)), unread };
}

const readJson = (ctx, file) => parsed(ctx.unread, file, json, ctx.read(file));

// ---------- npm, yarn, pnpm, lerna ----------
function readNpm(ctx) {
  const include = [];
  const exclude = [];
  const pushPattern = (p) => {
    if (typeof p !== 'string') return;
    if (p.startsWith('!')) exclude.push(tidy(p.slice(1)));
    else include.push(tidy(p));
  };
  const rootPkg = ctx.fileSet.has('package.json') ? readJson(ctx, 'package.json') : null;
  const ws = rootPkg?.workspaces;
  if (Array.isArray(ws)) ws.forEach(pushPattern);
  else if (ws && Array.isArray(ws.packages)) ws.packages.forEach(pushPattern);
  if (ctx.fileSet.has('pnpm-workspace.yaml')) {
    const y = parsed(ctx.unread, 'pnpm-workspace.yaml', parseYamlDocuments, ctx.read('pnpm-workspace.yaml') || '')?.[0];
    if (y && Array.isArray(y.packages)) y.packages.forEach(pushPattern);
  }
  if (ctx.fileSet.has('lerna.json')) {
    const lerna = readJson(ctx, 'lerna.json');
    if (lerna && Array.isArray(lerna.packages)) lerna.packages.forEach(pushPattern);
  }
  for (const f of ctx.files) {
    if (!f.endsWith('/package.json')) continue;
    const dir = dirOf(f);
    const member = include.length ? matchesAny(dir, include) && !matchesAny(dir, exclude) : matchesAny(dir, ['packages/*', 'apps/*']);
    // A package.json one folder below the root is a unit too, declared or not
    // (a docs site or a client kept outside the workspace list).
    if (!member && dir.includes('/')) continue;
    const pkg = readJson(ctx, f);
    if (!pkg || typeof pkg !== 'object') continue;
    ctx.add({
      root: dir,
      kind: 'npm',
      name: typeof pkg.name === 'string' ? pkg.name : null,
      deps: Object.keys({ ...(pkg.dependencies || {}), ...(pkg.peerDependencies || {}) }).sort(),
      devDeps: Object.keys(pkg.devDependencies || {}).sort(),
      scripts: Object.values(pkg.scripts || {}).filter((v) => typeof v === 'string'),
      manifest: f,
    });
  }
}

// ---------- Nx ----------
function readNx(ctx) {
  for (const f of ctx.files) {
    if (!f.endsWith('/project.json')) continue;
    const p = readJson(ctx, f);
    if (!p || typeof p !== 'object') continue;
    ctx.add({ root: dirOf(f), kind: 'nx', name: typeof p.name === 'string' ? p.name : null, deps: [], devDeps: [], manifest: f });
  }
}

// ---------- Cargo ----------
function cargoDeps(t) {
  const deps = Object.keys({ ...(t.dependencies || {}), ...(t['build-dependencies'] || {}) }).sort();
  const devDeps = Object.keys(t['dev-dependencies'] || {}).sort();
  const paths = [];
  for (const table of [t.dependencies, t['dev-dependencies'], t['build-dependencies']]) {
    for (const v of Object.values(table || {})) if (v && typeof v === 'object' && typeof v.path === 'string') paths.push(v.path);
  }
  return { deps, devDeps, paths };
}

function readCargo(ctx) {
  if (!ctx.fileSet.has('Cargo.toml')) return;
  const ws = parsed(ctx.unread, 'Cargo.toml', parseToml, ctx.read('Cargo.toml') || '')?.workspace;
  if (!ws) return;
  const bad = [...(ws.members || []), ...(ws.exclude || [])].find((p) => typeof p !== 'string' || /[\[\]{}]/.test(p));
  if (bad !== undefined) {
    ctx.unread.push({ file: 'Cargo.toml', line: lineOfText(ctx.read('Cargo.toml'), String(bad)), reason: `workspace pattern "${bad}" uses syntax that is not read` });
    return;
  }
  const members = (ws.members || []).map(tidy);
  const exclude = (ws.exclude || []).map(tidy);
  const excluded = (d) => exclude.some((e) => d === e || d.startsWith(e + '/') || matchesAny(d, [e]));
  const queue = ctx.files
    .filter((f) => f.endsWith('/Cargo.toml'))
    .map(dirOf)
    .filter((d) => matchesAny(d, members) && !excluded(d));
  const seen = new Set();
  while (queue.length) {
    const dir = queue.shift();
    if (seen.has(dir)) continue;
    seen.add(dir);
    const file = `${dir}/Cargo.toml`;
    const t = parsed(ctx.unread, file, parseToml, ctx.read(file) || '');
    if (!t) continue;
    const { deps, devDeps, paths } = cargoDeps(t);
    ctx.add({ root: dir, kind: 'cargo', name: t.package?.name || null, deps, devDeps, manifest: file });
    // Path dependencies inside the workspace are members too.
    for (const p of paths) {
      const d = join(dir, p);
      if (!d.startsWith('..') && ctx.fileSet.has(`${d}/Cargo.toml`) && !excluded(d)) queue.push(d);
    }
  }
}

// ---------- Go ----------
function readGoMod(ctx, file) {
  const text = ctx.read(file) || '';
  const name = /^module\s+(\S+)/m.exec(text)?.[1] || null;
  const deps = [];
  let inRequire = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^require\s*\($/.test(line)) {
      inRequire = true;
      continue;
    }
    if (inRequire && line === ')') {
      inRequire = false;
      continue;
    }
    const m = inRequire ? /^(\S+)\s+\S+/.exec(line) : /^require\s+(\S+)\s+\S+/.exec(line);
    if (m && !/\/\/\s*indirect/.test(line)) deps.push(m[1]);
  }
  return { name, deps: deps.sort() };
}

function readGo(ctx) {
  const declared = new Set();
  if (ctx.fileSet.has('go.work')) {
    const text = ctx.read('go.work') || '';
    let inUse = false;
    let inOther = false;
    text.split('\n').forEach((raw, idx) => {
      const line = raw.replace(/\/\/.*$/, '').trim();
      if (!line) return;
      if (inUse) {
        if (line === ')') inUse = false;
        else declared.add({ path: line.replace(/^"|"$/g, ''), line: idx + 1 });
        return;
      }
      if (inOther) {
        if (line === ')') inOther = false;
        return;
      }
      if (/^use\s*\($/.test(line)) inUse = true;
      else if (/^use\s+/.test(line)) declared.add({ path: line.replace(/^use\s+/, '').replace(/^"|"$/g, ''), line: idx + 1 });
      else if (/^(replace|godebug)\s*\($/.test(line)) inOther = true;
      else if (!/^(go|toolchain|replace|godebug)\s/.test(line)) ctx.unread.push({ file: 'go.work', line: idx + 1, reason: `directive "${line.split(/\s/)[0]}" is not read` });
    });
  }
  for (const { path, line } of declared) {
    const dir = join('', path);
    if (dir && !ctx.fileSet.has(`${dir}/go.mod`)) ctx.unread.push({ file: 'go.work', line, reason: `"use ${path}" names a folder without go.mod` });
  }
  // Every go.mod is a module boundary, listed in go.work or not.
  for (const f of ctx.files) {
    if (!f.endsWith('/go.mod')) continue;
    const dir = dirOf(f);
    if (dir.split('/').some((p) => p === 'testdata' || p === 'vendor')) continue;
    const { name, deps } = readGoMod(ctx, f);
    ctx.add({ root: dir, kind: 'go', name, deps, devDeps: [], manifest: f });
  }
}

// ---------- Python ----------
function pyDeps(t) {
  const deps = [];
  for (const d of t.project?.dependencies || []) {
    const m = typeof d === 'string' ? /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(d) : null;
    if (m) deps.push(m[1].toLowerCase().replace(/_/g, '-'));
  }
  for (const k of Object.keys(t.tool?.poetry?.dependencies || {})) if (k !== 'python') deps.push(k.toLowerCase());
  return [...new Set(deps)].sort();
}

function readPython(ctx) {
  const top = ctx.fileSet.has('pyproject.toml') ? parsed(ctx.unread, 'pyproject.toml', parseToml, ctx.read('pyproject.toml') || '') : null;
  const ws = top?.tool?.uv?.workspace;
  const members = (ws?.members || []).map(tidy);
  const exclude = (ws?.exclude || []).map(tidy);
  // uv requires a pyproject.toml in every member, so only folders with one count.
  for (const f of ctx.files) {
    if (!f.endsWith('/pyproject.toml')) continue;
    const dir = dirOf(f);
    if ((!matchesAny(dir, members) && dir.includes('/')) || matchesAny(dir, exclude)) continue;
    const t = parsed(ctx.unread, f, parseToml, ctx.read(f) || '');
    if (!t) continue;
    ctx.add({ root: dir, kind: 'python', name: t.project?.name || t.tool?.poetry?.name || null, deps: pyDeps(t), devDeps: [], manifest: f });
  }
  // A root pyproject.toml describes the project's own package: the folder
  // named after the project (or src/<name>) with an __init__.py is its unit.
  const name = top?.project?.name || top?.tool?.poetry?.name;
  if (!name) return;
  const pkg = name.toLowerCase().replace(/[-.]/g, '_');
  const root = [pkg, `src/${pkg}`].find((d) => ctx.fileSet.has(`${d}/__init__.py`));
  if (root) ctx.add({ root, kind: 'python', name, deps: pyDeps(top), devDeps: [], manifest: 'pyproject.toml' });
}

// ---------- Maven ----------
function stripXml(text) {
  return text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

function readMaven(ctx) {
  if (!ctx.fileSet.has('pom.xml')) return;
  const queue = [''];
  const seen = new Set();
  while (queue.length) {
    const dir = queue.shift();
    if (seen.has(dir)) continue;
    seen.add(dir);
    const file = dir ? `${dir}/pom.xml` : 'pom.xml';
    const text = stripXml(ctx.read(file) || '');
    const profiles = /<profiles>[\s\S]*?<\/profiles>/.exec(text);
    if (profiles && /<module>/.test(profiles[0])) {
      ctx.unread.push({ file, line: lineOfText(text, '<profiles>'), reason: 'modules inside <profiles> depend on the build profile and are not read' });
    }
    const body = text.replace(/<profiles>[\s\S]*?<\/profiles>/g, '');
    const modules = /<modules>([\s\S]*?)<\/modules>/.exec(body);
    for (const m of modules ? modules[1].matchAll(/<module>\s*([^<]+?)\s*<\/module>/g) : []) {
      const rel = m[1];
      if (rel.includes('${')) {
        ctx.unread.push({ file, line: lineOfText(text, m[0]), reason: `module "${rel}" uses a property and is not read` });
        continue;
      }
      const d = join(dir, rel.replace(/\/?pom\.xml$/, ''));
      if (!ctx.fileSet.has(`${d}/pom.xml`)) {
        ctx.unread.push({ file, line: lineOfText(text, m[0]), reason: `module "${rel}" has no pom.xml` });
        continue;
      }
      queue.push(d);
    }
    if (!dir) continue;
    const own = body
      .replace(/<parent>[\s\S]*?<\/parent>/g, '')
      .replace(/<dependencyManagement>[\s\S]*?<\/dependencyManagement>/g, '')
      .replace(/<build>[\s\S]*?<\/build>/g, '');
    const deps = [];
    const depsBlock = /<dependencies>([\s\S]*?)<\/dependencies>/.exec(own);
    for (const d of depsBlock ? depsBlock[1].matchAll(/<dependency>([\s\S]*?)<\/dependency>/g) : []) {
      const a = /<artifactId>\s*([^<]+?)\s*<\/artifactId>/.exec(d[1]);
      if (a) deps.push(a[1]);
    }
    const name = /<artifactId>\s*([^<]+?)\s*<\/artifactId>/.exec(own.replace(/<dependencies>[\s\S]*?<\/dependencies>/g, ''))?.[1] || null;
    ctx.add({ root: dir, kind: 'maven', name, deps: [...new Set(deps)].sort(), devDeps: [], manifest: file });
  }
}

// ---------- Gradle ----------
// Settings scripts are code. Only literal include("a", ":b:c") calls are read.
// A settings file that builds the list with code (loops, file walks, computed
// project folders) is listed as unread, and none of its units are guessed.
const DYNAMIC = /\b(for\s*\(|forEach|\.each\b|eachDir|listFiles|fileTree|walk(TopDown)?\b|\.list\(\)|projectDir\s*=|File\s*\(|file\s*\(|rootDir\.|\.filter\s*\{|\.map\s*\{)/;

function readGradle(ctx) {
  const file = ['settings.gradle.kts', 'settings.gradle'].find((f) => ctx.fileSet.has(f));
  if (!file) return;
  const text = ctx.read(file) || '';
  const code = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, '');
  const lines = code.split('\n');
  const dyn = lines.findIndex((l) => DYNAMIC.test(l));
  if (dyn !== -1) {
    ctx.unread.push({ file, line: dyn + 1, reason: `the project list is built by code ("${lines[dyn].trim().slice(0, 60)}"); its units were not read` });
    return;
  }
  const projects = [];
  for (const [idx, l] of lines.entries()) {
    const m = /^\s*include\b\s*\(?(.*?)\)?\s*$/.exec(l);
    if (!m) continue;
    const args = m[1].split(',').map((a) => a.trim()).filter(Boolean);
    if (!args.length || args.some((a) => !/^(['"])[^'"$]+\1$/.test(a))) {
      ctx.unread.push({ file, line: idx + 1, reason: `include(...) with arguments that are not plain strings; its units were not read` });
      return;
    }
    for (const a of args) projects.push({ path: a.slice(1, -1), line: idx + 1 });
  }
  for (const { path } of projects) {
    const dir = path.replace(/^:/, '').split(':').join('/');
    if (!ctx.dirs.has(dir)) continue;
    const build = [`${dir}/build.gradle.kts`, `${dir}/build.gradle`].find((f) => ctx.fileSet.has(f));
    const deps = [];
    if (build) {
      for (const m of (ctx.read(build) || '').matchAll(/\b(?:implementation|api|compileOnly|runtimeOnly|compile)\s*\(?\s*['"]([^'":]+):([^'":]+)(?::[^'"]*)?['"]/g)) deps.push(m[2]);
    }
    ctx.add({ root: dir, kind: 'gradle', name: path, deps: [...new Set(deps)].sort(), devDeps: [], manifest: build || file });
  }
}

// ---------- declared architecture ----------
const BACKSTAGE_TYPES = { website: 'ui', service: 'backend', documentation: 'knowledge', docs: 'knowledge' };

function findDeclared(files, read, dirs) {
  const ctx = { dirs, claims: [], unread: [] };
  for (const f of files) {
    const b = f.slice(f.lastIndexOf('/') + 1);
    const reader =
      b === 'catalog-info.yaml' || b === 'catalog-info.yml' ? readBackstage
      : b.endsWith('.dsl') ? readStructurizr
      : b === '.dependency-cruiser.json' ? readDepCruiser
      : /arch/i.test(b) && /\.(java|kt)$/.test(b) ? readArchUnit
      : null;
    if (reader) reader(f, read(f) || '', ctx);
    else if (/^\.dependency-cruiser\.[cm]?js$/.test(b)) ctx.unread.push({ file: f, line: null, reason: 'a JavaScript config is not run; use .dependency-cruiser.json to have its layers read' });
  }
  return ctx;
}

function readBackstage(file, text, { dirs, claims, unread }) {
  const docs = parsed(unread, file, parseYamlDocuments, text);
  const folder = dirOf(file);
  for (const doc of docs || []) {
    if (!doc || typeof doc !== 'object') continue;
    const kind = String(doc.kind || '').toLowerCase();
    if (kind === 'location') {
      unread.push({ file, line: lineOfText(text, 'kind: Location'), reason: 'Location targets are not followed' });
      continue;
    }
    if (kind !== 'component') continue;
    const type = String(doc.spec?.type || '').toLowerCase();
    const section = BACKSTAGE_TYPES[type];
    const name = doc.metadata?.name || '';
    if (section && folder) {
      claims.push({
        path: folder,
        section,
        evidence: [{ file, line: lineOfText(text, `type: ${doc.spec.type}`) ?? lineOfText(text, 'type:'), note: `Backstage component "${name}" has spec.type ${type}` }],
      });
    }
    const ref = doc.metadata?.annotations?.['backstage.io/techdocs-ref'];
    const m = typeof ref === 'string' ? /^dir:(.+)$/.exec(ref) : null;
    if (m) {
      const docsDir = join(folder, m[1].trim());
      if (docsDir && docsDir !== folder && dirs.has(docsDir)) {
        claims.push({ path: docsDir, section: 'knowledge', evidence: [{ file, line: lineOfText(text, 'techdocs-ref'), note: `TechDocs source of "${name}"` }] });
      }
    }
  }
}

function readStructurizr(file, text, { dirs, claims }) {
  text.split('\n').forEach((raw, idx) => {
    const m = /^\s*!(docs|adrs)\s+("([^"]+)"|(\S+))/.exec(raw);
    if (!m) return;
    const p = join(dirOf(file), m[3] || m[4]);
    if (p && dirs.has(p)) claims.push({ path: p, section: 'knowledge', evidence: [{ file, line: idx + 1, note: `Structurizr !${m[1]}` }] });
  });
}

// "^src/ui" or "^src/ui/" or "^src/ui(/|$)" -> "src/ui". Anything else is not a plain folder.
function literalFolder(re) {
  const m = /^\^((?:[A-Za-z0-9_-]|\\\.|\\\/|\/)+?)(?:\/|\(\/\|\$\)|\$)?$/.exec(re);
  return m ? m[1].replace(/\\\./g, '.').replace(/\\\//g, '/') : null;
}

function readDepCruiser(file, text, { dirs, claims, unread }) {
  const cfg = parsed(unread, file, json, text);
  if (!cfg) return;
  const seen = new Set();
  for (const rule of [...(cfg.forbidden || []), ...(cfg.allowed || []), ...(cfg.required || [])]) {
    for (const side of [rule?.from, rule?.to, rule?.module]) {
      const paths = side?.path === undefined ? [] : Array.isArray(side.path) ? side.path : [side.path];
      for (const p of paths) {
        if (typeof p !== 'string') continue;
        const folder = literalFolder(p);
        if (!folder || !dirs.has(folder)) continue;
        const layer = folder.split('/').pop().toLowerCase();
        if (!SECTION_ORDER.includes(layer) || seen.has(folder)) continue;
        seen.add(folder);
        claims.push({ path: folder, section: layer, evidence: [{ file, line: lineOfText(text, JSON.stringify(p).slice(1, -1)), note: `dependency-cruiser layer "${layer}"` }] });
      }
    }
  }
}

function readArchUnit(file, text, { dirs, claims }) {
  for (const m of text.matchAll(/\blayer\(\s*"([^"]+)"\s*\)\s*\.definedBy\(([^)]*)\)/g)) {
    const layer = m[1].toLowerCase();
    if (!SECTION_ORDER.includes(layer)) continue;
    const line = text.slice(0, m.index).split('\n').length;
    for (const s of m[2].matchAll(/"([^"]+)"/g)) {
      const pkg = s[1];
      const anyDepth = pkg.startsWith('..');
      const path = pkg.replace(/^\.\./, '').replace(/\.\.$/, '').replace(/\.$/, '').split('.').filter(Boolean).join('/');
      if (!path) continue;
      for (const d of [...dirs].sort()) {
        const rootMatch = /^(?:(.*)\/)?src\/main\/(java|kotlin)\/(.*)$/.exec(d);
        if (!rootMatch) continue;
        const rel = rootMatch[3];
        if (anyDepth ? rel === path || rel.endsWith('/' + path) : rel === path) {
          claims.push({ path: d, section: layer, evidence: [{ file, line, note: `ArchUnit layer "${m[1]}" defined by ${pkg}` }] });
        }
      }
    }
  }
}

// ---------- CODEOWNERS ----------
// Read as GitHub reads it: the first of .github/CODEOWNERS, CODEOWNERS and
// docs/CODEOWNERS; the last matching line wins; no "!" negation, no "[ ]".

// gitignore-style pattern -> glob.js pattern.
function gitPatternToGlob(pattern) {
  let p = pattern;
  const dir = p.endsWith('/');
  if (dir) p = p.slice(0, -1);
  const anchored = p.startsWith('/') || p.slice(0, -1).includes('/');
  p = p.replace(/^\//, '');
  if (p === '*' || p === '**') return '**';
  return (anchored ? p : `**/${p}`) + (dir ? '/**' : '');
}

function readCodeowners(fileSet, read) {
  const file = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'].find((f) => fileSet.has(f));
  if (!file) return null;
  const rules = [];
  const unread = [];
  (read(file) || '').split(/\r?\n/).forEach((raw, idx) => {
    const line = idx + 1;
    const text = raw.replace(/(^|\s)#.*$/, '').trim();
    if (!text) return;
    const [pattern, ...owners] = text.split(/\s+/);
    let reason = null;
    if (/\\ /.test(text)) reason = 'escaped spaces in a path are not read';
    else if (pattern.startsWith('!')) reason = `"!" negation is not supported by CODEOWNERS; GitHub ignores this line ("${pattern}")`;
    else if (/[\[\]]/.test(pattern)) reason = `"[ ]" ranges are not supported by CODEOWNERS; GitHub ignores this line ("${pattern}")`;
    else {
      const bad = owners.find((o) => !/^@[\w.-]+(\/[\w.-]+)?$/.test(o) && !/^[^@\s]+@[^@\s]+$/.test(o));
      if (bad) reason = `"${bad}" is not a user, team or email`;
    }
    if (reason) {
      unread.push({ file, line, reason });
      return;
    }
    const glob = gitPatternToGlob(pattern);
    // "docs/*" owns the files directly in docs/ only (GitHub's documented rule).
    const globs = glob.endsWith('/**') || glob === '**' || glob.endsWith('/*') ? [glob] : [glob, `${glob}/**`];
    rules.push({ pattern, globs: globs.map(globToRegex), owners, line });
  });
  return { file, rules, unread };
}

// The rule that owns a whole folder: the last one matching any file directly
// in it. File-type rules ("*.js") never match the probe, so never claim one.
function folderRule(rules, folder) {
  const probe = `${folder}/\u0001`;
  let hit = null;
  for (const r of rules) if (r.globs.some((g) => g.test(probe))) hit = r;
  return hit;
}

// Folders a rule names directly ("/apps/web/", "docs/", "/src/api/**").
function namedFolders(rules, dirs) {
  const out = new Set();
  for (const r of rules) {
    const p = r.pattern.replace(/\/\*\*?$/, '').replace(/\/$/, '');
    if (!p || /[*?]/.test(p)) continue;
    const clean = p.replace(/^\//, '');
    if (p.includes('/')) {
      if (dirs.has(clean)) out.add(clean);
    } else for (const d of dirs) if (d === clean || d.endsWith('/' + clean)) out.add(d);
  }
  return [...out].sort();
}

const OWNER_TOKENS = {
  knowledge: ['docs', 'doc', 'documentation', 'writers', 'techwriters'],
  ui: ['frontend', 'front', 'fe', 'ui', 'ux', 'web', 'design'],
  backend: ['backend', 'be', 'server'],
  platform: ['platform', 'sre', 'devops', 'infra', 'infrastructure', 'ops', 'ci', 'build', 'release', 'tooling'],
  security: ['security', 'sec', 'appsec'],
  quality: ['qa', 'test', 'testing', 'quality'],
  data: ['data', 'dba', 'database', 'db'],
  api: ['api'],
};

// The section team names point at ("@acme/docs-team" -> knowledge), or null
// when they name none or disagree.
function sectionFromOwners(owners) {
  const found = new Set();
  for (const o of owners) {
    const tokens = o.toLowerCase().replace(/^@/, '').split(/[^a-z0-9]+/);
    const hits = Object.keys(OWNER_TOKENS).filter((s) => tokens.some((t) => OWNER_TOKENS[s].includes(t)));
    if (hits.length > 1) return null;
    if (hits.length) found.add(hits[0]);
  }
  return found.size === 1 ? [...found][0] : null;
}

// Tier 3 claims. With placedAt (where the first pass put each folder), a
// team whose folders placed by tiers 0-2 are at least 80% in one section
// proposes that section for its other folders.
export function ownerClaims(owners, dirs, placedAt) {
  if (!owners) return [];
  const claims = [];
  const direct = new Set();
  const teams = new Map();
  for (const folder of namedFolders(owners.rules, dirs)) {
    const rule = folderRule(owners.rules, folder);
    if (!rule || !rule.owners.length) continue;
    const ev = { file: owners.file, line: rule.line, note: `CODEOWNERS ${rule.owners.join(' ')}` };
    const s = sectionFromOwners(rule.owners);
    if (s) {
      claims.push({ path: folder, section: s, tier: 3, evidence: [ev] });
      direct.add(folder);
    }
    for (const o of rule.owners) (teams.get(o) || teams.set(o, []).get(o)).push({ folder, ev });
  }
  if (!placedAt) return claims;
  const firm = (folder) => (placedAt(folder)?.tier <= 2 ? placedAt(folder) : null);
  for (const [, list] of [...teams].sort((a, b) => cmp(a[0], b[0]))) {
    const placed = list.map((x) => firm(x.folder)).filter(Boolean);
    if (placed.length < 2) continue;
    const counts = {};
    for (const p of placed) counts[p.section] = (counts[p.section] || 0) + 1;
    const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]))[0];
    if (n * 5 < placed.length * 4) continue;
    for (const x of list) {
      if (direct.has(x.folder) || firm(x.folder)) continue;
      claims.push({ path: x.folder, section: best, tier: 3, evidence: [{ ...x.ev, note: `${x.ev.note}: ${n} of ${placed.length} of this team's placed folders are ${best}` }] });
    }
  }
  return claims;
}

// ---------- .gitattributes linguist-documentation ----------
function readGitattributes(text) {
  const docTrue = [];
  const unread = [];
  text.split(/\r?\n/).forEach((raw, idx) => {
    const [pattern, ...attrs] = raw.trim().split(/\s+/);
    if (!pattern || pattern.startsWith('#')) return;
    const on = attrs.some((a) => a === 'linguist-documentation' || a === 'linguist-documentation=true');
    const off = attrs.some((a) => a === '-linguist-documentation' || a === 'linguist-documentation=false');
    if (!on && !off) return;
    if (off || /[\[\]\\"]/.test(pattern) || pattern.startsWith('!')) {
      unread.push({ file: '.gitattributes', line: idx + 1, reason: off ? 'linguist-documentation=false is not read' : `pattern "${pattern}" uses syntax that is not read` });
    } else docTrue.push({ glob: gitPatternToGlob(pattern), line: idx + 1, file: '.gitattributes' });
  });
  return { docTrue, unread };
}

// ---------- the import pass ----------
// The packages a code file imports and its "use server" directive, read from
// the top of the file (imports are at the top). Cached per file.
function createFileReader(read) {
  const cache = new Map();
  const bare = (spec) => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
  return (file) => {
    if (!cache.has(file)) {
      const code = CODE_EXT.test(file) && !isTestFile(file) ? stripComments((read(file) || '').slice(0, 16384)) : '';
      const found = findImports(code, lineIndex(code));
      const imports = found.filter((im) => !im.spec.startsWith('.')).map((im) => ({ spec: bare(im.spec), line: im.line }));
      cache.set(file, {
        imports,
        useServer: /^\s*['"]use server['"]/.test(code),
        authWords: /auth|session|token/i.test(code),
        enforcesAuth: (GUARD.test(code) && REJECTS.test(code)) || VERIFIES.test(code),
        checksPlan: PLAN_CHECK.test(code),
      });
    }
    return cache.get(file);
  };
}

// What one file is, highest first: inside an auth folder, a route handler or
// router, an env schema, server-only code, auth code. Frontend files are left
// out: a component that calls the auth client is still UI.
const FILE_RULES = [
  // Every file of an auth folder is auth code, whatever it imports (lib/oauth/server.ts imports hono).
  { section: 'security', libs: [], test: (f) => /(^|\/)oauth\/|(^|\/)lib\/auth[^/]*\//.test(f), note: 'auth folder' },
  { section: 'api', libs: ROUTER_LIBS, test: (f) => /(^|\/)app\/(.+\/)?route\.[cm]?[jt]s$|(^|\/)pages\/api\/|(^|\/)routers?\/index\.[cm]?[jt]s$|(^|\/)(trpc|graphql|api)\/context\.[cm]?[jt]s$/.test(f), note: 'route handler or router' },
  // An env schema is configuration; its path word "env" proposes the secrets tag.
  { section: 'platform', libs: ['@t3-oss/'], test: (f) => /(^|\/)env(\.[a-z]+)?\.[cm]?[jt]s$/.test(f), note: 'env schema' },
  { section: 'backend', libs: [], test: (f, x, ui) => x.useServer || (!ui && /\.(server|service)\.[cm]?[jt]s$|(^|\/)server\/|(^|\/)(actions|data|mutations|queries|loaders?|services?)\.[cm]?[jt]s$/.test(f)), note: 'server-only file' },
  // A middleware or proxy is auth only when its code names auth, a session or a token: an i18n-only one is not.
  { section: 'security', libs: AUTH_LIBS, test: (f, x) => /(^|\/)ability\.[cm]?[jt]s$|(^|\/)lib\/auth[^/]*|(^|\/)oauth\//.test(f) || (x.authWords && /(^|\/)(middleware|proxy)\.[cm]?[jt]s$/.test(f)), note: 'auth file' },
];

// Top-level folders a root config file points into ("./biome-plugins/x.grit"
// in biome.json): tool files, for a folder with no other evidence.
function configRefs(files, read) {
  const configs = files.filter((f) => !f.includes('/') && /\.(json|jsonc|ya?ml|toml)$|\.config\.[cm]?[jt]s$/.test(f));
  const out = new Map();
  for (const d of [...new Set(files.filter((f) => f.includes('/')).map((f) => f.split('/')[0]))].sort(cmp)) {
    const re = new RegExp(`(^|[^\\w.-])(\\./)?${d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`, 'm');
    for (const c of configs) {
      const m = re.exec(read(c) || '');
      if (m) {
        out.set(d, { file: c, line: lineOfText(read(c), m[0]), note: `a root config file points into it (${c})` });
        break;
      }
    }
  }
  return out;
}

// Everything above, read once.
export function gatherEvidence(files, read) {
  const fileSet = new Set(files);
  const { units, unread: unitUnread } = findUnits(files, read);
  const dirs = new Set(files.flatMap(parentsOf));
  const declared = findDeclared(files, read, dirs);
  const owners = readCodeowners(fileSet, read);
  const attrs = readGitattributes(fileSet.has('.gitattributes') ? read('.gitattributes') || '' : '');
  const unitClaims = [];
  const facts = createFileReader(read);
  // A unit's code files, without those of a unit nested inside it.
  const codeOf = (root) => files.filter((f) => f.startsWith(`${root}/`) && CODE_EXT.test(f) && !isTestFile(f) && !units.some((o) => o.root.length > root.length && f.startsWith(`${o.root}/`)));
  for (const u of units) {
    const mixed = mixedLayers(u, codeOf, (f) => facts(f).imports);
    if (mixed) {
      for (const h of mixed) {
        const manifest = u.manifests.find((m) => lineOfText(read(m), h.dep) !== null) || u.manifests[0];
        const text = read(manifest);
        unitClaims.push({ path: u.root, section: h.section, tier: 3, evidence: [{ file: manifest, line: lineOfText(text, `"${h.dep}"`) ?? lineOfText(text, h.dep), note: h.note }] });
      }
      continue;
    }
    const strong = layerFromDeps(u.deps, u.devDeps, LAYERS);
    const scripts = hitIn((u.scripts || []).flatMap((s) => s.split(/[\s;&|()]+/)), SCRIPT_BINS);
    const hit = strong || layerFromDeps(u.deps, u.devDeps, PACKAGE_DEPS) || (scripts && { ...scripts, script: true });
    if (!hit) continue;
    const manifest = u.manifests.find((m) => lineOfText(read(m), hit.dep) !== null) || u.manifests[0];
    const text = read(manifest);
    unitClaims.push({
      path: u.root,
      section: hit.section,
      tier: strong ? 2 : 4,
      evidence: [{ file: manifest, line: lineOfText(text, `"${hit.dep}"`) ?? lineOfText(text, hit.dep), note: `${hit.script ? 'a script runs' : hit.dev ? 'develops with' : 'depends on'} ${hit.dep}` }],
    });
  }
  const importOf = (f) => {
    const imports = facts(f).imports;
    const hit = hitIn(imports.map((im) => im.spec), LAYERS);
    return hit && { section: hit.section, spec: hit.dep, line: imports.find((im) => im.spec === hit.dep).line };
  };
  // Path rules look below `base`, the folder that placed the file: "server/" above it says nothing more.
  const fileSection = (f, base = '') => {
    if (FRONTEND_FILE.test(f)) return null;
    const x = facts(f);
    const ui = x.imports.some((i) => matches(i.spec, CLIENT_LIBS)) && !x.imports.some((i) => i.spec === 'server-only');
    const rel = base ? f.slice(base.length + 1) : f;
    for (const r of FILE_RULES) {
      const im = x.imports.find((i) => matches(i.spec, r.libs));
      if (im) return { section: r.section, evidence: [{ file: f, line: im.line, note: `imports ${im.spec}` }] };
      if (r.test(rel, x, ui)) return { section: r.section, evidence: [{ file: f, note: x.useServer && r.section === 'backend' ? '"use server"' : r.note }] };
    }
    return null;
  };
  // Risk from what a file says, as [tag, kind, what]. A billing package is a workspace package that depends on a payment SDK.
  const billing = [...PAYMENT_LIBS, ...units.filter((u) => u.name && u.deps.some((d) => matches(d, PAYMENT_LIBS))).map((u) => u.name)];
  const riskOf = (f) => {
    const x = facts(f);
    return [
      ...x.imports.filter((i) => matches(i.spec, billing)).map((i) => ['payments', 'imports', i.spec]),
      ...(x.enforcesAuth ? [['auth', 'content', 'defines or enforces auth']] : []),
      ...(x.checksPlan ? [['payments', 'content', 'checks a plan or license']] : []),
      ...(/\.(prisma|sql)$/.test(f) && AUTH_TABLE.test(read(f) || '') ? [['auth', 'content', 'declares auth tables']] : []),
    ];
  };
  return {
    dirs,
    units,
    owners,
    claims: [...declared.claims.map((c) => ({ ...c, tier: 1 })), ...unitClaims],
    docTrue: attrs.docTrue,
    importOf,
    fileSection,
    riskOf,
    configRefs: configRefs(files, read),
    unread: [...unitUnread, ...declared.unread, ...(owners?.unread || []), ...attrs.unread].sort((a, b) => cmp(a.file, b.file) || (a.line || 0) - (b.line || 0) || cmp(a.reason, b.reason)),
  };
}
