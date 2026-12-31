#!/usr/bin/env node
// inspect_project.js: reads a project without changing it. Makes the project map and runs the five scans of Phase 1.
//
//   node inspect_project.js map         write architecture/map.json: every file, its imports and exports, the packages
//   node inspect_project.js scan        write architecture/scan.json: the five scans, each item with a file and line
//   node inspect_project.js check-map   compare map.json with the files on disk
//
// Every command takes --project DIR (default: the current folder).
// Read only: it writes nothing outside architecture/. It records names, files and line numbers, never the text of a
// line, so a secret in the code cannot be copied into the output. From .env files it keeps variable names only.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { parseEnv } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JS_EXTENSIONS, jsImports, lineOf, makeResolver, pyImports, pythonRoots, resolveJs, scriptOf } from './links.js';

// Folders skipped wherever they are: installed packages and version control.
export const ALWAYS_SKIP = new Set(['.git', 'node_modules', '__pycache__']);
// Folders skipped only at the project root, where they hold build output or tools. Deeper down, a folder with one of
// these names can be real code (for example src/build/), so it is read.
const ROOT_SKIP = new Set(['.claude', 'dist', 'build', 'coverage', '.next', '.nuxt', 'vendor', '.venv', 'venv', 'target', '.turbo', '.cache']);
// Lines this long on average, or .min. in the name, is generated or minified code. It is listed but never read or cited.
const MINIFIED_AVERAGE = 400;
// Files bigger than this are data or bundles, not code a person wrote; they are listed but not read.
const MAX_READ_BYTES = 1_000_000;
// A file of code this large is still often written by a person, and the AI reads it in pieces. What a build made is told
// by its long lines, not by its size.
const MAX_CODE_BYTES = 8_000_000;
const readLimit = (file) => (/\.([cm]?[jt]sx?|py|go|rs|rb|java|kt|php|cs|swift|dart|scala|c|cc|cpp|h|hpp|vue|svelte)$/i.test(file) ? MAX_CODE_BYTES : MAX_READ_BYTES);
const LANGUAGES = {
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascript',
  '.ts': 'typescript', '.tsx': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.py': 'python', '.go': 'go', '.rs': 'rust', '.rb': 'ruby',
  '.java': 'java', '.kt': 'kotlin', '.php': 'php', '.cs': 'csharp', '.swift': 'swift',
  '.sql': 'sql', '.prisma': 'prisma', '.html': 'html', '.vue': 'vue', '.svelte': 'svelte',
  '.json': 'json', '.yml': 'yaml', '.yaml': 'yaml', '.toml': 'toml', '.md': 'markdown',
};
const DB_LIBRARIES = {
  'better-sqlite3': 'SQLite', sqlite3: 'SQLite', pg: 'PostgreSQL', postgres: 'PostgreSQL', mysql: 'MySQL', mysql2: 'MySQL',
  mongodb: 'MongoDB', mongoose: 'MongoDB', redis: 'Redis', ioredis: 'Redis', '@prisma/client': 'Prisma', prisma: 'Prisma',
  typeorm: 'TypeORM', sequelize: 'Sequelize', knex: 'Knex', 'drizzle-orm': 'Drizzle', sqlalchemy: 'SQLAlchemy',
  psycopg2: 'PostgreSQL', psycopg: 'PostgreSQL', pymongo: 'MongoDB', django: 'Django ORM',
};
const AUTH_LIBRARIES = new Set(['bcrypt', 'bcryptjs', 'argon2', 'jsonwebtoken', 'jose', 'express-session', 'cookie-session', 'passport', 'next-auth', '@auth/core', 'passlib', 'flask_login', 'flask-login', 'werkzeug']);
const HOSTING_FILES = {
  Dockerfile: 'container', 'docker-compose.yml': 'compose', 'docker-compose.yaml': 'compose', 'compose.yml': 'compose',
  'fly.toml': 'Fly.io', 'vercel.json': 'Vercel', 'netlify.toml': 'Netlify', Procfile: 'Procfile', 'render.yaml': 'Render',
  'app.yaml': 'App Engine', 'serverless.yml': 'Serverless', 'railway.json': 'Railway',
};

// ---------- reading the project ----------

const toPosix = (p) => p.split(path.sep).join('/');
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

// Folders that tools fill with built files. Beside a package.json they are never source, even when they are committed.
const BUILT = new Set(['dist', 'storybook-static', 'coverage', '.next', '.nuxt', '.turbo', '.svelte-kit']);

const SKILL_OUTPUT = ['.state', 'data', 'map.json', 'scan.json', 'today.json'];

// Why a folder is not read, or null when it is.
function whyLeftOut(dir, name, depth, siblings) {
  const full = path.join(dir, name);
  // A project can have its own architecture/ folder. It is the skill's only when it holds a file or folder the skill makes.
  if (name === 'architecture' && depth === 0) return SKILL_OUTPUT.some((f) => fs.existsSync(path.join(full, f))) ? 'the output of this skill' : null;
  if (name === 'zi-architecture' && depth === 0) return 'the output of this skill';
  if (depth === 0 && name === '.claude') return 'settings of the Claude tool, and copies of the project it works in (worktrees)';
  if (depth === 0 && ROOT_SKIP.has(name)) return `${name} at the top of a project holds built files or the files of a tool, not source`;
  if (BUILT.has(name) && siblings.has('package.json')) return 'built files, made from the source';
  const link = path.join(full, '.git');
  if (fs.existsSync(link) && fs.statSync(link).isFile() && /worktrees\//.test(fs.readFileSync(link, 'utf8'))) return 'a second copy of this repository (a git worktree)';
  return null;
}

// Every file git would keep, or null when git cannot say. What a project tells git to ignore is not its source.
function gitFiles(project) {
  const r = spawnSync('git', ['-C', project, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 500_000_000 });
  const list = r.status === 0 ? r.stdout.split('\0').filter(Boolean) : [];
  if (!list.length) return null;
  const kept = new Set(list);
  // A submodule is one entry in git's list; everything in it belongs to the project.
  const modules = list.filter((f) => fs.existsSync(path.join(project, f, '.git'))).map((f) => `${f.replace(/\/$/, '')}/`);
  // An environment file is ignored on purpose, and its values must still be watched for.
  return (f) => kept.has(f) || isEnvFile(f) || modules.some((m) => f.startsWith(m));
}

export function listFiles(project, leftOut = []) {
  const out = [];
  const walk = (dir, depth = 0) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      console.error(`Cannot read ${dir}: ${error.code}. It is left out of the map.`);
      return;
    }
    const siblings = new Set(entries.map((e) => e.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        leftOut.push({ path: toPosix(path.relative(project, full)), files: 0, why: 'a shortcut to another place' });
        continue;
      }
      if (entry.isDirectory()) {
        if (ALWAYS_SKIP.has(entry.name)) continue;
        const why = whyLeftOut(dir, entry.name, depth, siblings);
        if (why) leftOut.push({ path: toPosix(path.relative(project, full)), files: countFiles(full), why });
        else walk(full, depth + 1);
      } else if (entry.isFile()) out.push(toPosix(path.relative(project, full)));
    }
  };
  walk(project);
  const keep = gitFiles(project);
  if (!keep) return out.sort();
  const ignored = out.filter((f) => !keep(f));
  if (ignored.length) leftOut.push({ path: 'ignored by git', files: ignored.length, why: 'the project tells git to ignore them' });
  return out.filter(keep).sort();
}

function readText(project, file) {
  const full = path.join(project, file);
  const stat = fs.statSync(full);
  if (stat.size > readLimit(file)) return null;
  const buffer = fs.readFileSync(full);
  if (buffer.includes(0)) return null;
  return buffer.toString('utf8');
}

// Minified code is long lines almost everywhere. One long line in a file a person wrote (test data, a picture written
// as text) does not make it minified, so only the name or the average says so.
function isMinified(file, text) {
  return /\.min\.[^./]+$/.test(file) || text.length / text.split('\n').length > MINIFIED_AVERAGE;
}

// Why readText gave nothing: a file of text that is too large is a gap to tell about; a picture or a program is not.
function whyNotOpened(project, file) {
  const full = path.join(project, file);
  if (fs.statSync(full).size <= readLimit(file)) return 'binary: not text';
  const start = Buffer.alloc(8000);
  const fd = fs.openSync(full, 'r');
  try { return start.subarray(0, fs.readSync(fd, start, 0, start.length, 0)).includes(0) ? 'binary: not text' : `text larger than ${readLimit(file) / 1_000_000} MB: not read`; } finally { fs.closeSync(fd); }
}

// ---------- gitleaks ----------

export function findGitleaks() {
  for (const candidate of [process.env.ZI_GITLEAKS, 'gitleaks'].filter(Boolean)) {
    const r = spawnSync(candidate, ['version'], { encoding: 'utf8' });
    if (r.status === 0) return candidate;
  }
  return null;
}

export const GITLEAKS_MISSING = 'gitleaks is not installed, so secrets cannot be found and withheld. Install it (macOS: brew install gitleaks; other systems: https://github.com/gitleaks/gitleaks/releases), or set ZI_GITLEAKS to its path, then run the map again.';

// Runs gitleaks on a folder and returns each finding's file and line. Reports are redacted, so no secret is copied.
export function runGitleaks(folder) {
  const bin = findGitleaks();
  if (!bin) throw new Error(GITLEAKS_MISSING);
  const report = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-gitleaks-')), 'report.json');
  const base = ['--no-banner', '--redact', '--report-format', 'json', '--report-path', report, '--exit-code', '0'];
  let r = spawnSync(bin, ['dir', folder, ...base], { encoding: 'utf8', maxBuffer: 50_000_000 });
  if (r.status !== 0 && /unknown command/.test(`${r.stderr}${r.stdout}`)) r = spawnSync(bin, ['detect', '--no-git', '--source', folder, ...base], { encoding: 'utf8', maxBuffer: 50_000_000 });
  if (r.status !== 0) throw new Error(`gitleaks failed: ${(r.stderr || r.stdout).trim().split('\n').pop()}`);
  const found = JSON.parse(fs.readFileSync(report, 'utf8') || '[]');
  fs.rmSync(path.dirname(report), { recursive: true, force: true });
  return found.map((f) => ({ file: toPosix(path.relative(folder, path.resolve(folder, f.File))), line: f.StartLine, end: f.EndLine ?? f.StartLine, rule: f.RuleID }));
}

// Every name an environment file goes by: .env, .env.production.local, .envrc, app.env.
export const isEnvFile = (file) => /(^|\/)(\.env(\.[\w.-]+)?|\.envrc|[\w.-]+\.env)$/.test(file);

// Template env files (.env.example, .env.sample, .env.template, .env.dist) are committed documentation, not secret
// stores: they are read and cited like any other file, and their placeholder values are not scanned as secrets.
// A real secret pasted into one is still caught by gitleaks and by the map's per-line withholding.
export const isEnvTemplate = (file) => /(^|\/)\.env\.(example|sample|template|dist)$/.test(file);

// Node's own dotenv parser: quotes, comments after values and values over several lines are read correctly.
export function readEnv(project, file) {
  try {
    return parseEnv(fs.readFileSync(path.join(project, file), 'utf8'));
  } catch {
    return {};
  }
}

function jsExports(text) {
  const names = new Set();
  const obj = text.match(/module\.exports\s*=\s*\{([^}]*)\}/);
  if (obj) obj[1].split(',').map((s) => s.split(':')[0].trim()).filter((s) => /^\w+$/.test(s)).forEach((n) => names.add(n));
  const single = text.match(/module\.exports\s*=\s*(\w+)\s*;?/);
  if (single && !obj) names.add(single[1]);
  for (const m of text.matchAll(/\bexports\.(\w+)\s*=/g)) names.add(m[1]);
  for (const m of text.matchAll(/\bexport\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+(\w+)/g)) names.add(m[1]);
  for (const m of text.matchAll(/\bexport\s*\{([^}]*)\}/g)) m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean).forEach((n) => names.add(n));
  if (/\bexport\s+default\b/.test(text)) names.add('default');
  return [...names].sort();
}

const pyExports = (text) => [...text.matchAll(/^(?:def|class|async def)\s+([A-Za-z]\w*)/gm)].map((m) => m[1]).sort();

function readPackages(project, files) {
  const packages = [];
  const add = (name, version, file, line, ecosystem) => packages.push({ name, version, file, line, ecosystem });
  for (const file of files) {
    const base = path.posix.basename(file);
    if (!['package.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'Cargo.toml'].includes(base)) continue;
    const text = readText(project, file);
    if (text === null) continue;
    const lines = text.split('\n');
    if (base === 'package.json') {
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        console.error(`${file} is not valid JSON; its packages are left out.`);
        continue;
      }
      for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
        // Look inside the group's own block: the name also appears in scripts ("test": "vitest run") and other groups.
        const start = lines.findIndex((l) => new RegExp(`^\\s*"${group}"\\s*:`).test(l));
        for (const [name, version] of Object.entries(json[group] ?? {})) {
          const key = new RegExp(`^\\s*"${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"\\s*:`);
          const at = lines.findIndex((l, i) => i > start && key.test(l));
          const line = at + 1;
          add(name, String(version), file, line || 1, group === 'dependencies' ? 'npm' : `npm ${group}`);
        }
      }
    } else if (base === 'requirements.txt') {
      lines.forEach((l, i) => {
        const m = l.match(/^\s*([A-Za-z][\w.-]*)\s*([=<>~!].*)?$/);
        if (m && !l.trim().startsWith('#')) add(m[1], (m[2] ?? '').trim(), file, i + 1, 'pip');
      });
    } else if (base === 'pyproject.toml') {
      lines.forEach((l, i) => {
        const m = l.match(/^\s*"([A-Za-z][\w.-]*)\s*([^"]*)"/);
        if (m) add(m[1], m[2].trim(), file, i + 1, 'pip');
      });
    } else if (base === 'go.mod') {
      lines.forEach((l, i) => {
        const m = l.match(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]+\/\S+)\s+(v\S+)/);
        if (m) add(m[1], m[2], file, i + 1, 'go');
      });
    } else if (base === 'Cargo.toml') {
      let inDeps = false;
      lines.forEach((l, i) => {
        if (/^\s*\[/.test(l)) inDeps = /^\s*\[(dev-)?dependencies\]/.test(l);
        const m = inDeps && l.match(/^\s*([A-Za-z0-9_-]+)\s*=\s*"?([^"\n]*)/);
        if (m) add(m[1], m[2].trim(), file, i + 1, 'cargo');
      });
    }
  }
  return packages;
}

// ---------- coverage: every file is accounted for ----------

// The one list of what counts as code, used by the coverage and the picture.
const CODE = {
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascript', '.ts': 'typescript', '.tsx': 'typescript',
  '.mts': 'typescript', '.cts': 'typescript', '.py': 'python', '.java': 'java', '.kt': 'kotlin', '.kts': 'kotlin', '.scala': 'scala',
  '.go': 'go', '.rs': 'rust', '.rb': 'ruby', '.php': 'php', '.cs': 'csharp', '.swift': 'swift', '.dart': 'dart', '.ex': 'elixir', '.exs': 'elixir',
  '.vue': 'vue', '.svelte': 'svelte', '.astro': 'astro', '.c': 'c', '.h': 'c', '.cc': 'cpp', '.cpp': 'cpp', '.hpp': 'cpp',
};
export const codeLanguage = (file) => CODE[path.posix.extname(file)] ?? null;
// Package lists the scanner has no reader for. Without this, a Maven project would be reported as having 0 packages.
const PACKAGES_NOT_READ = /(^|\/)(pom\.xml|build\.gradle(\.kts)?|Gemfile|composer\.json|Pipfile|setup\.py|mix\.exs|Package\.swift|pubspec\.yaml|[^/]+\.csproj|requirements[^/]+\.txt|requirements\/[^/]+\.txt)$/;

function countFiles(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) n += ALWAYS_SKIP.has(e.name) ? 0 : countFiles(path.join(dir, e.name));
    else if (e.isFile()) n += 1;
  }
  return n;
}

function buildCoverage(project, entries, leftOut) {
  const add = (o, key) => { o[key] = (o[key] ?? 0) + 1; };
  const c = { total: 0, links_read: {}, links_not_read: {}, not_code: 0, not_opened: {}, left_out: leftOut.filter((l) => l.why !== 'the output of this skill').sort((a, b) => b.files - a.files), packages_not_read: [], own_package_links_not_followed: 0 };
  const own = new Set();
  for (const e of entries) {
    const language = codeLanguage(e.path);
    if (e.not_read) add(c.not_opened, e.not_read);
    else if (!language) c.not_code += 1;
    else add(e.imports ? c.links_read : c.links_not_read, language);
    if (PACKAGES_NOT_READ.test(e.path)) c.packages_not_read.push(e.path);
    if (path.posix.basename(e.path) === 'package.json') {
      try {
        own.add(JSON.parse(fs.readFileSync(path.join(project, e.path), 'utf8')).name);
      } catch { /* readPackages already reports a package.json that is not valid */ }
    }
  }
  for (const e of entries) for (const i of e.imports ?? []) if (i.package && !i.resolved && own.has(i.package)) c.own_package_links_not_followed += 1;
  c.total = entries.length + c.left_out.reduce((n, l) => n + l.files, 0);
  return c;
}

// The coverage in plain sentences, used by the map command and the picture.
export function coverageLines(c) {
  const list = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join(', ');
  const left = c.left_out.reduce((n, l) => n + l.files, 0);
  const lines = [`${c.total - left} files belong to the project${left ? ` (${left} more were left out)` : ''}. Code files whose links were read: ${list(c.links_read) || 'none'}.`];
  if (Object.keys(c.links_not_read).length) lines.push(`LINKS NOT READ in ${list(c.links_not_read)}. How these files connect is unknown.`);
  if (c.own_package_links_not_followed) lines.push(`${c.own_package_links_not_followed} links between this repository's own packages are not followed yet, so connections are missing.`);
  if (c.packages_not_read.length) lines.push(`PACKAGES NOT READ in ${c.packages_not_read.length} files, such as ${c.packages_not_read.slice(0, 3).join(', ')}.`);
  if (c.left_out.length) lines.push(`Left out: ${c.left_out.slice(0, 5).map((l) => `${l.path} (${l.files}, ${l.why})`).join('; ')}${c.left_out.length > 5 ? `; and ${c.left_out.length - 5} more folders or shortcuts` : ''}.`);
  for (const [why, n] of Object.entries(c.not_opened)) lines.push(`${n} files not opened: ${why}.`);
  lines.push(`${c.not_code} other files are not code (documents, settings, images).`);
  return lines;
}

// ---------- the map ----------

export function buildMap(project) {
  const leftOut = [];
  const fileList = listFiles(project, leftOut);
  const files = new Set(fileList);
  const resolve = makeResolver(project, files);
  const roots = pythonRoots(files);
  // Every line gitleaks flags is withheld: never quoted, shown to the Verifier or citable as evidence.
  // gitleaks reports in a different order on each run (it scans in parallel), so the lines are sorted: the same
  // project must always give the same map, or step 1.2 could never confirm it.
  const withheld = runGitleaks(project)
    .flatMap((f) => Array.from({ length: f.end - f.line + 1 }, (_, i) => ({ file: f.file, line: f.line + i, rule: f.rule })))
    .sort((x, y) => x.file.localeCompare(y.file) || x.line - y.line || x.rule.localeCompare(y.rule))
    .filter((w, i, all) => i === 0 || w.file !== all[i - 1].file || w.line !== all[i - 1].line || w.rule !== all[i - 1].rule);
  const entries = [];
  for (const file of fileList) {
    const ext = path.posix.extname(file);
    const entry = { path: file, language: LANGUAGES[ext] ?? (path.posix.basename(file) === 'Dockerfile' ? 'docker' : 'other') };
    if (isEnvFile(file) && !isEnvTemplate(file)) {
      entry.language = 'env';
      const text = readText(project, file) ?? '';
      entry.secret_names = Object.keys(readEnv(project, file));
      entry.not_read = 'environment file: names only, never values';
      entries.push(entry);
      continue;
    }
    const text = readText(project, file);
    if (text === null) {
      entry.not_read = whyNotOpened(project, file);
      entries.push(entry);
      continue;
    }
    entry.lines = text.split('\n').length;
    if (isMinified(file, text)) {
      entry.not_read = 'minified or generated: listed, never read or cited';
      entries.push(entry);
      continue;
    }
    if (JS_EXTENSIONS.includes(ext)) {
      entry.imports = jsImports(file, text, files, resolve);
      entry.exports = jsExports(text);
    } else if (['.vue', '.svelte', '.astro'].includes(ext)) {
      entry.imports = jsImports(file, scriptOf(file, text), files, resolve);
    } else if (ext === '.py') {
      entry.imports = pyImports(file, text, files, roots);
      entry.exports = pyExports(text);
    } else if (ext === '.html') {
      entry.imports = [...text.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map((m) => ({ spec: m[1], line: lineOf(text, m.index) }));
    }
    entries.push(entry);
  }
  const packages = readPackages(project, fileList);
  const importedBy = new Map();
  for (const entry of entries) {
    for (const imp of entry.imports ?? []) {
      if (imp.package) importedBy.set(imp.package, [...(importedBy.get(imp.package) ?? []), `${entry.path}:${imp.line}`]);
    }
  }
  for (const pkg of packages) {
    if (pkg.ecosystem.startsWith('npm')) {
      pkg.imported_by = importedBy.get(pkg.name) ?? [];
      // "Not found in imports" is all the scan can say. A package can still be used by a config file, a script or a
      // generated client, so whether it is really unused is a claim for the Reader and the Verifier.
      pkg.imported = pkg.imported_by.length > 0;
    } else {
      pkg.imported = null;
      pkg.note = 'Not checked: package and import names can differ in this ecosystem.';
    }
  }
  return {
    about: 'Made by inspect_project.js. Read only: names, files and line numbers. .env files list variable names, never values.',
    made_at: new Date().toISOString(),
    file_count: entries.length,
    files_hash: sha(fileList.join('\n')),
    files: entries,
    packages,
    withheld,
    coverage: buildCoverage(project, entries, leftOut),
    own_packages: entries.filter((e) => path.posix.basename(e.path) === 'package.json' && e.path !== 'package.json').map((e) => path.posix.dirname(e.path)),
    not_found_in_imports: packages.filter((p) => p.imported === false).map((p) => p.name),
    unknown_imports: entries.flatMap((e) => (e.imports ?? []).filter((i) => i.resolved === null).map((i) => `${e.path}:${i.line} ${i.spec}`)),
  };
}

export function checkMap(project) {
  if (!findGitleaks()) return [GITLEAKS_MISSING];
  const mapFile = path.join(project, 'architecture', 'map.json');
  if (!fs.existsSync(mapFile)) return ['architecture/map.json does not exist. Run: inspect_project.js map'];
  const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
  const onDisk = listFiles(project);
  const inMap = (map.files ?? []).map((f) => f.path);
  const problems = [];
  const disk = new Set(onDisk);
  const mapped = new Set(inMap);
  for (const f of onDisk) if (!mapped.has(f)) problems.push(`The map leaves out ${f}. Run: inspect_project.js map`);
  for (const f of inMap) if (!disk.has(f)) problems.push(`The map lists ${f}, which does not exist. Run: inspect_project.js map`);
  for (const entry of map.files ?? []) {
    for (const imp of entry.imports ?? []) if (imp.resolved && !disk.has(imp.resolved)) problems.push(`${entry.path}:${imp.line} imports ${imp.resolved}, which does not exist.`);
  }
  if (map.file_count !== inMap.length) problems.push(`map.json says ${map.file_count} files but lists ${inMap.length}.`);
  if (problems.length) return problems;
  // The map is rebuilt and compared, so a hand-written or edited map cannot pass.
  let fresh;
  try {
    fresh = buildMap(project);
  } catch (error) {
    return [error.message];
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (!same(fresh.files, map.files)) problems.push('map.json does not match the project: its imports, exports or file details differ. Run: inspect_project.js map');
  if (!same(fresh.packages, map.packages)) problems.push('map.json does not match the project: its packages differ. Run: inspect_project.js map');
  if (!same(fresh.withheld, map.withheld)) problems.push('map.json does not match the project: the withheld secret lines differ. Run: inspect_project.js map');
  return problems;
}

// ---------- the five scans ----------

function sourceFiles(map) {
  return map.files.filter((f) => ['javascript', 'typescript', 'python'].includes(f.language) && !f.not_read && !isTest(f.path));
}

const isTest = (file) => /(^|\/)(tests?|__tests__|spec)\//.test(file) || /\.(test|spec)\.\w+$/.test(file) || /(^|\/)test_\w+\.py$/.test(file);

function eachMatch(project, files, pattern, make) {
  const items = [];
  for (const f of files) {
    const text = readText(project, f.path);
    if (text === null) continue;
    for (const m of text.matchAll(pattern)) {
      const item = make(m, f);
      if (item) items.push({ ...item, file: f.path, line: lineOf(text, m.index) });
    }
  }
  return items;
}

function scanPackages(project, map) {
  const items = map.packages.map((p) => ({ kind: 'package', name: p.name, version: p.version, imported: p.imported, file: p.file, line: p.line }));
  // How the project starts: the "main" field and the start script of each package.json.
  for (const f of map.files.filter((x) => path.posix.basename(x.path) === 'package.json')) {
    const text = readText(project, f.path) ?? '';
    for (const m of text.matchAll(/"(main|start)"\s*:\s*"/g)) items.push({ kind: 'entry', name: `package.json ${m[1]}`, file: f.path, line: lineOf(text, m.index) });
  }
  const languages = {};
  for (const f of map.files) languages[f.language] = (languages[f.language] ?? 0) + 1;
  return { searched: ['package.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'Cargo.toml', 'every file type'], languages, items };
}

function scanDatabase(project, map) {
  const items = [];
  for (const f of map.files) {
    for (const imp of f.imports ?? []) {
      if (imp.package && DB_LIBRARIES[imp.package]) items.push({ kind: 'engine', name: DB_LIBRARIES[imp.package], library: imp.package, file: f.path, line: imp.line });
    }
  }
  const sql = map.files.filter((f) => f.language === 'sql');
  items.push(...eachMatch(project, sql, /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?(\w+)["`]?\s*\(([\s\S]*?)\);/gi, (m) => ({
    kind: 'table',
    name: m[1],
    fields: m[2].split('\n').map((l) => l.trim().match(/^["`]?(\w+)["`]?\s+\w/)?.[1]).filter((n) => n && !/^(PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|CHECK|KEY|INDEX)$/i.test(n)),
  })));
  const prisma = map.files.filter((f) => f.language === 'prisma');
  items.push(...eachMatch(project, prisma, /^model\s+(\w+)\s*\{/gm, (m) => ({ kind: 'table', name: m[1] })));
  const code = sourceFiles(map);
  items.push(...eachMatch(project, code, /mongoose\.model\(\s*['"](\w+)['"]/g, (m) => ({ kind: 'collection', name: m[1] })));
  items.push(...eachMatch(project, code, /__tablename__\s*=\s*['"](\w+)['"]/g, (m) => ({ kind: 'table', name: m[1] })));
  items.push(...eachMatch(project, code, /^class\s+(\w+)\((?:models\.Model|Base|db\.Model)\)/gm, (m) => ({ kind: 'table', name: m[1] })));
  return { searched: ['database libraries in imports', 'CREATE TABLE in .sql files', 'Prisma models', 'Mongoose, SQLAlchemy and Django models'], items };
}

function mountPrefixes(project, map) {
  // app.use('/prefix', name), where name = require('./file') or import name from './file'
  const prefixes = new Map();
  for (const f of sourceFiles(map)) {
    const text = readText(project, f.path);
    if (text === null) continue;
    const vars = new Map();
    for (const m of text.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*require\(\s*['"](\.[^'"]+)['"]\s*\)|import\s+(\w+)\s+from\s+['"](\.[^'"]+)['"]/g)) {
      const name = m[1] ?? m[3];
      const imp = (f.imports ?? []).find((i) => i.spec === (m[2] ?? m[4]));
      if (imp?.resolved) vars.set(name, imp.resolved);
    }
    for (const m of text.matchAll(/\.use\(\s*['"]([^'"]+)['"]\s*,\s*(\w+)\s*\)/g)) {
      const target = vars.get(m[2]);
      if (target) prefixes.set(target, [...(prefixes.get(target) ?? []), m[1]]);
    }
  }
  return prefixes;
}

function scanScreensAndApis(project, map) {
  const items = [];
  const prefixes = mountPrefixes(project, map);
  const code = sourceFiles(map);
  for (const route of eachMatch(project, code, /\b(app|router|server)\.(get|post|put|patch|delete|all)\(\s*['"]([^'"]+)['"]/g, (m) => ({ method: m[2].toUpperCase(), route: m[3] }))) {
    const bases = prefixes.get(route.file) ?? [''];
    for (const base of bases) {
      const full = `${base.replace(/\/$/, '')}${route.route === '/' && base ? '' : route.route}` || '/';
      items.push({ kind: 'api', name: `${route.method} ${full}`, file: route.file, line: route.line });
    }
  }
  items.push(...eachMatch(project, code, /@\w+\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/g, (m) => ({ kind: 'api', name: `${m[1] === 'route' ? 'ANY' : m[1].toUpperCase()} ${m[2]}` })));
  for (const f of map.files) {
    const p = f.path;
    if (/(^|\/)(pages\/api|app\/.*\/route\.(js|ts))/.test(p) || /(^|\/)app\/(.*\/)?route\.(js|ts)$/.test(p)) items.push({ kind: 'api', name: p, file: p, line: 1 });
    else if (f.language === 'html' || /(^|\/)pages\/.*\.(jsx|tsx|js|ts|vue|svelte)$/.test(p) || /(^|\/)app\/(.*\/)?page\.(jsx|tsx|js|ts)$/.test(p)) items.push({ kind: 'screen', name: p, file: p, line: 1 });
  }
  const callers = map.files.filter((f) => ['javascript', 'typescript', 'html', 'vue', 'svelte'].includes(f.language) && !isTest(f.path));
  items.push(...eachMatch(project, callers, /\b(?:fetch|axios(?:\.(get|post|put|patch|delete))?)\(\s*['"`](\/[^'"`]*)['"`]/g, (m) => ({ kind: 'call', name: `${m[1] ? m[1].toUpperCase() : 'FETCH'} ${m[2]}` })));
  return { searched: ['Express-style routes and mounts', 'Flask and FastAPI routes', 'Next.js pages and API routes', 'HTML screens', 'fetch and axios calls'], items };
}

function scanLogin(project, map) {
  const items = [];
  const code = sourceFiles(map);
  for (const f of map.files) {
    for (const imp of f.imports ?? []) if (imp.package && AUTH_LIBRARIES.has(imp.package)) items.push({ kind: 'auth-library', name: imp.package, file: f.path, line: imp.line });
  }
  items.push(...eachMatch(project, code, /\.(?:post|get)\(\s*['"]([^'"]*(?:login|signin|sign-in|logout|register|signup)[^'"]*)['"]/gi, (m) => ({ kind: 'login-route', name: m[1] })));
  items.push(...eachMatch(project, code, /\bpassword\w*\s*(?:!==|===|!=|==)|(?:!==|===|!=|==)\s*\w*password\b/gi, () => ({ kind: 'password-compare', name: 'password compared with an equality operator' })));
  items.push(...eachMatch(project, code, /\b(?:scrypt|pbkdf2|bcrypt|argon2|hashpw|check_password|generate_password_hash)\w*\s*\(/gi, (m) => ({ kind: 'password-hashing', name: m[0].replace(/\s*\($/, '') })));
  items.push(...eachMatch(project, code, /\b(?:req|request)\.headers\[\s*['"]([^'"]+)['"]\s*\]|\bget\(\s*['"](x-[^'"]+)['"]\s*\)/g, (m) => ({ kind: 'header-read', name: m[1] ?? m[2] })));
  items.push(...eachMatch(project, code, /\b(isAdmin|is_admin|role|roles|permissions?)\b(?=[^\n]*(?:===|!==|==|!=|includes|\bin\b))/g, (m) => ({ kind: 'role-check', name: m[1] })));
  items.push(...eachMatch(project, code, /\b(?:req|request)\.(?:session|user)\b/g, () => ({ kind: 'session-use', name: 'request session or user' })));
  return { searched: ['login libraries', 'login and sign-up routes', 'password comparisons', 'password hashing', 'headers read from requests', 'role checks', 'session use'], items };
}

function scanHostingAndTests(project, map) {
  const items = [];
  for (const f of map.files) {
    const base = path.posix.basename(f.path);
    if (HOSTING_FILES[base]) {
      const text = readText(project, f.path) ?? '';
      const from = text.match(/^FROM\s+(\S+)/m);
      items.push({ kind: 'hosting', name: from ? `${HOSTING_FILES[base]} from ${from[1]}` : HOSTING_FILES[base], file: f.path, line: from ? lineOf(text, from.index) : 1 });
    }
    if (/^\.github\/workflows\/.+\.ya?ml$/.test(f.path)) items.push({ kind: 'ci', name: base, file: f.path, line: 1 });
    if (f.secret_names) f.secret_names.forEach((name, i) => items.push({ kind: 'env-name', name, file: f.path, line: i + 1 }));
  }
  items.push(...eachMatch(project, sourceFiles(map), /process\.env\.([A-Z_][A-Z0-9_]*)|os\.environ(?:\.get)?[[(]\s*['"]([A-Z_][A-Z0-9_]*)['"]/g, (m) => ({ kind: 'env-use', name: m[1] ?? m[2] })));
  const tests = map.files.filter((f) => isTest(f.path));
  const tested = new Set();
  for (const t of tests) {
    items.push({ kind: 'test-file', name: t.path, file: t.path, line: 1 });
    for (const imp of t.imports ?? []) if (imp.resolved) tested.add(imp.resolved);
    const text = readText(project, t.path) ?? '';
    for (const m of text.matchAll(/require\(\s*['"](\.[^'"]+)['"]/g)) {
      const resolved = resolveJs(t.path, m[1], new Set(map.files.map((x) => x.path)));
      if (resolved) tested.add(resolved);
    }
  }
  // One summary, not one item per file: on a large project the list ran to thousands of items.
  const untested = sourceFiles(map).filter((f) => !f.not_read && !tested.has(f.path)).map((f) => f.path);
  if (untested.length) items.push({ kind: 'untested-summary', name: `${untested.length} source files are not imported by any test file`, file: untested[0], line: 1, sample: untested.slice(0, 20) });
  return { searched: ['Dockerfile, compose and platform files', 'CI workflows', '.env variable names (never values)', 'environment variables read by the code', 'test files and what they import'], items };
}

// ---------- the discovery catalog ----------

// The signals live in references/discovery-catalog.md, one JSON block per category, so the catalog is their only source.
// Hits per category are capped: the first ones are enough to show a category is present, and the count is kept.
const MAX_CATALOG_HITS = 40;

export function loadCatalog() {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'references', 'discovery-catalog.md');
  const text = fs.readFileSync(file, 'utf8');
  const blocks = [...text.matchAll(/```json\n(\{[^\n]*"id"[^\n]*\})\n```/g)].map((m) => JSON.parse(m[1]));
  if (blocks.length === 0) throw new Error('references/discovery-catalog.md has no signal blocks');
  return blocks;
}

function scanCatalog(project, map) {
  const out = {};
  const readable = map.files.filter((f) => !f.not_read && f.language !== 'env' && f.lines !== undefined);
  const texts = new Map();
  const textOf = (f) => {
    if (!texts.has(f)) texts.set(f, (readText(project, f) ?? '').split('\n'));
    return texts.get(f);
  };
  for (const cat of loadCatalog()) {
    const hits = [];
    let total = 0;
    const push = (hit) => {
      total += 1;
      if (hits.length < MAX_CATALOG_HITS) hits.push(hit);
    };
    const fileRes = cat.files.map((r) => new RegExp(r));
    for (const f of map.files) for (const re of fileRes) if (re.test(f.path)) { push({ signal: `file ${re.source}`, file: f.path, line: 1 }); break; }
    const contentRes = cat.content.map((r) => new RegExp(r, 'i'));
    if (contentRes.length) {
      for (const f of readable) {
        const lines = textOf(f.path);
        lines.forEach((l, i) => { for (const re of contentRes) if (re.test(l)) { push({ signal: `code ${re.source}`, file: f.path, line: i + 1 }); break; } });
      }
    }
    for (const pkg of map.packages) {
      if (cat.packages.some((n) => (n.endsWith('/') ? pkg.name.startsWith(n) : pkg.name === n))) push({ signal: `package ${pkg.name}`, file: pkg.file, line: pkg.line });
    }
    out[cat.id] = { searched: `files: ${cat.files.length} patterns; code: ${cat.content.length} patterns; packages: ${cat.packages.join(', ') || 'none'}`, total, hits };
  }
  return out;
}

export function buildScan(project, map) {
  return {
    about: 'Made by inspect_project.js. Each item names a file and line; the text of the line is not copied.',
    made_at: new Date().toISOString(),
    map_files_hash: map.files_hash,
    files_and_packages: scanPackages(project, map),
    database: scanDatabase(project, map),
    screens_and_apis: scanScreensAndApis(project, map),
    login_and_roles: scanLogin(project, map),
    hosting_and_tests: scanHostingAndTests(project, map),
    catalog: scanCatalog(project, map),
  };
}

export const SCAN_SECTIONS = ['files_and_packages', 'database', 'screens_and_apis', 'login_and_roles', 'hosting_and_tests'];

export function checkScan(project) {
  const arch = path.join(project, 'architecture');
  const scanFile = path.join(arch, 'scan.json');
  if (!fs.existsSync(scanFile)) return ['architecture/scan.json does not exist. Run: inspect_project.js scan'];
  const scan = JSON.parse(fs.readFileSync(scanFile, 'utf8'));
  const map = JSON.parse(fs.readFileSync(path.join(arch, 'map.json'), 'utf8'));
  const problems = [];
  if (scan.map_files_hash !== map.files_hash) problems.push('scan.json was made from an older map. Run: inspect_project.js scan');
  const expected = loadCatalog().map((c) => c.id);
  for (const id of expected) if (!scan.catalog?.[id]) problems.push(`scan.json: the catalog category "${id}" was not scanned. Run: inspect_project.js scan`);
  for (const [id, c] of Object.entries(scan.catalog ?? {})) {
    for (const h of c.hits ?? []) if (!fs.existsSync(path.join(project, h.file))) problems.push(`scan.json catalog ${id}: ${h.file} does not exist.`);
  }
  for (const section of SCAN_SECTIONS) {
    if (!scan[section] || !Array.isArray(scan[section].items) || !Array.isArray(scan[section].searched)) {
      problems.push(`scan.json: the "${section}" scan is missing. Run: inspect_project.js scan`);
      continue;
    }
    for (const item of scan[section].items) {
      const full = path.join(project, item.file ?? '');
      if (!item.file || !fs.existsSync(full)) problems.push(`scan.json ${section}: ${item.name} points to ${item.file}, which does not exist.`);
      else {
        const lines = (readText(project, item.file) ?? '').split('\n').length;
        if (!Number.isInteger(item.line) || item.line < 1 || item.line > lines) problems.push(`scan.json ${section}: ${item.name} points to line ${item.line} of ${item.file}, which has ${lines} lines.`);
      }
    }
  }
  return problems;
}

// ---------- command line ----------

function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--project');
  const project = path.resolve(at >= 0 ? argv[at + 1] : process.cwd());
  const command = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--project');
  const arch = path.join(project, 'architecture');
  if (command === 'map') {
    let map;
    try {
      map = buildMap(project);
    } catch (error) {
      console.log(error.message);
      return 1;
    }
    write(path.join(arch, 'map.json'), map);
    console.log(`Map written: ${map.file_count} files, ${map.packages.length} packages, ${map.withheld.length} secret lines withheld.`);
    coverageLines(map.coverage).forEach((l) => console.log(l));
    if (map.not_found_in_imports.length) console.log(`Not found in imports (may still be used by config, scripts or generated code): ${map.not_found_in_imports.join(', ')}`);
    if (map.unknown_imports.length) console.log(`Imports that could not be resolved, so where they lead is unknown: ${map.unknown_imports.length}`);
    return 0;
  }
  if (command === 'scan') {
    const mapFile = path.join(arch, 'map.json');
    if (!fs.existsSync(mapFile)) {
      console.log('Make the map first: inspect_project.js map');
      return 1;
    }
    const scan = buildScan(project, JSON.parse(fs.readFileSync(mapFile, 'utf8')));
    write(path.join(arch, 'scan.json'), scan);
    for (const s of SCAN_SECTIONS) console.log(`${s.replaceAll('_', ' ')}: ${scan[s].items.length} items`);
    console.log(`catalog: ${Object.entries(scan.catalog).map(([id, c]) => `${id} ${c.total}`).join(', ')}`);
    return 0;
  }
  if (command === 'check-map') {
    const problems = checkMap(project);
    problems.forEach((x) => console.log(`FAIL  ${x}`));
    console.log(problems.length ? `${problems.length} problems.` : 'The map matches the files on disk.');
    return problems.length ? 1 : 0;
  }
  console.log('Commands: map, scan, check-map. Add --project DIR to read another folder.');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
