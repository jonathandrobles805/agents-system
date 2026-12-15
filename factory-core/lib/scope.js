// Part 7: write permissions.
//
// Rules applied to every write, by code, not by prompts:
//   0. Secrets      - real .env files, keys and certificates are never writable.
//   1. Protected    - the factory's own config (factory/, .claude/, .factory/) is
//                     writable only with --allow-factory (main agent or a person).
//   2. Mapped       - every other file must belong to exactly one section.
//   3. Section limit- with --section, only that section and its sub-sections.
//   4. Job limit    - while .factory/scope.json exists, only the files it lists.
// Each rule is checked on the path as given AND on its real path after
// following symlinks, so a link can't be used to reach another section or to
// leave the repository.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { matchesAny, normalizePath } from './glob.js';
import { classify, isWithin, loadSections } from './sections.js';

export const JOB_SCOPE_FILE = '.factory/scope.json';
const PROTECTED = ['factory/**', '.claude/**', '.factory/**'];

export function readJobScope(root) {
  const p = join(root, JOB_SCOPE_FILE);
  if (!existsSync(p)) return null;
  let s;
  try {
    s = JSON.parse(readFileSync(p, 'utf8'));
  } catch (err) {
    throw new Error(`${JOB_SCOPE_FILE} is not valid JSON: ${err.message}`);
  }
  if (!s || typeof s !== 'object' || !Array.isArray(s.files) || !s.files.every((f) => typeof f === 'string')) {
    throw new Error(`${JOB_SCOPE_FILE} needs "files": a list of paths or patterns`);
  }
  return s;
}

export function toRepoPath(root, filePath) {
  const abs = isAbsolute(filePath) ? filePath : join(root, filePath);
  return normalizePath(relative(root, abs));
}

// True for files that hold secrets. Example env files are fine.
export function isSecretPath(rel) {
  const name = basename(rel).toLowerCase();
  if (name === '.env') return true;
  if (name.startsWith('.env.')) return !/\.(example|sample|template)$/.test(name);
  if (/\.(pem|key)$/.test(name)) return true;
  if (/^id_(rsa|dsa|ecdsa|ed25519)/.test(name)) return true;
  return false;
}

function isProtected(rel) {
  // Case-insensitive, so FACTORY/sections.json on a case-insensitive disk is caught.
  return matchesAny(rel.toLowerCase(), PROTECTED);
}

// Real path of a file that may not exist yet: resolve the deepest existing
// ancestor, then add the rest back.
function realPathOf(abs) {
  let existing = abs;
  const rest = [];
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) break;
    rest.unshift(basename(existing));
    existing = parent;
  }
  let real;
  try {
    real = realpathSync(existing);
  } catch {
    real = existing;
  }
  return rest.length ? join(real, ...rest) : real;
}

const outside = (rel) => rel === '..' || rel.startsWith('../') || isAbsolute(rel);

function checkOne(root, rel, opts, tree, job) {
  if (rel === '' || outside(rel)) return `${rel || '.'} is outside the repository`;
  if (isSecretPath(rel)) return `${rel} holds secrets (env file, key or certificate). No agent may write it; a person must change it by hand.`;
  if (isProtected(rel)) {
    if (!opts.allowFactory) return `${rel} is factory configuration. Only the main agent or a person may change it.`;
    return null; // the main agent may edit the factory's own config
  }
  const { section: owner, problem } = classify(tree, rel);
  if (problem === 'unmapped') return `${rel} belongs to no section. Add it to factory/sections.json before anyone writes it.`;
  if (problem) return `${rel} matches more than one section (${problem.overlap.join(', ')}). Fix factory/sections.json first.`;
  if (opts.section && !isWithin(owner, opts.section)) {
    return `${rel} belongs to section "${owner}"; this agent may only write section "${opts.section}". Send an expansion request to the main agent instead.`;
  }
  if (job && !matchesAny(rel, job.files)) {
    return `${rel} is not in this job's plan (${JOB_SCOPE_FILE}${job.job ? `, job ${job.job}` : ''}). Send an expansion request to the main agent instead.`;
  }
  return null;
}

// Decides whether a write is allowed. Returns { allowed, reason }.
export function checkWrite(root, filePath, { section = null, allowFactory = false } = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) return { allowed: false, reason: 'no file path was given' };
  const realRoot = (() => {
    try {
      return realpathSync(root);
    } catch {
      return resolve(root);
    }
  })();
  const abs = isAbsolute(filePath) ? filePath : join(root, filePath);
  const given = toRepoPath(root, abs);
  const realRel = normalizePath(relative(realRoot, realPathOf(abs)));

  const tree = loadSections(root);
  if (section && !tree.nodes.has(section)) {
    return { allowed: false, reason: `this agent's section "${section}" does not exist in factory/sections.json` };
  }
  const job = readJobScope(root);
  const opts = { section, allowFactory };

  for (const rel of given === realRel ? [given] : [given, realRel]) {
    const why = checkOne(root, rel, opts, tree, job);
    if (why) {
      const via = rel === realRel && given !== realRel ? ` (${given} is a link to ${rel})` : '';
      return { allowed: false, reason: why + via };
    }
  }
  return { allowed: true, reason: '' };
}

// CI side: every file changed since `base` must be in the job's plan.
export function checkDiff(root, base) {
  let out;
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `${base}^{commit}`], { cwd: root, stdio: 'ignore' });
    out = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    throw new Error(`git ref "${base}" was not found (or this is not a git repository). Fetch it first, e.g. git fetch origin <branch>.`);
  }
  const changed = out.split('\n').map((s) => s.trim()).filter(Boolean);
  const job = readJobScope(root);
  const tree = loadSections(root);
  const outsidePlan = job ? changed.filter((f) => f !== JOB_SCOPE_FILE && !matchesAny(f, job.files)) : [];
  const sections = new Set();
  const unmapped = [];
  for (const f of changed) {
    const { section, problem } = classify(tree, f);
    if (section) sections.add(section);
    if (problem === 'unmapped' && existsSync(join(root, f))) unmapped.push(f);
  }
  return { changed, outside: outsidePlan, unmapped, sections: [...sections].sort(), hasJob: Boolean(job) };
}
