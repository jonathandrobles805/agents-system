// Part 7: write permissions.
//
// Two independent limits, both enforced by code, not by prompts:
//   1. Section limit  - an agent may only write files in its own section
//                       (and anything below it, once sub-sections exist).
//   2. Job limit      - while a job runs, only the files its plan lists may be
//                       written. The plan writes .factory/scope.json.
// The factory's own config (factory/, .claude/, .factory/) is never writable
// by a section agent.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { matchesAny, normalizePath } from './glob.js';
import { classify, isWithin, loadSections } from './sections.js';

export const JOB_SCOPE_FILE = '.factory/scope.json';
const PROTECTED = ['factory/**', '.claude/**', '.factory/**'];

export function readJobScope(root) {
  const p = join(root, JOB_SCOPE_FILE);
  if (!existsSync(p)) return null;
  const s = JSON.parse(readFileSync(p, 'utf8'));
  if (!Array.isArray(s.files)) throw new Error(`${JOB_SCOPE_FILE} needs "files": a list of paths or patterns`);
  return s;
}

export function toRepoPath(root, filePath) {
  const abs = isAbsolute(filePath) ? filePath : join(root, filePath);
  return normalizePath(relative(root, abs));
}

// Decides whether a write is allowed. Returns { allowed, reason }.
export function checkWrite(root, filePath, { section = null, allowFactory = false } = {}) {
  const rel = toRepoPath(root, filePath);
  if (rel.startsWith('..')) return { allowed: false, reason: `${filePath} is outside the repository` };

  if (!allowFactory && matchesAny(rel, PROTECTED)) {
    return { allowed: false, reason: `${rel} is factory configuration. Only the main agent or a person may change it.` };
  }

  if (section) {
    const tree = loadSections(root);
    if (!tree.nodes.has(section)) return { allowed: false, reason: `this agent's section "${section}" does not exist in factory/sections.json` };
    const { section: owner, problem } = classify(tree, rel);
    if (problem === 'unmapped') {
      return { allowed: false, reason: `${rel} belongs to no section. Add it to factory/sections.json before anyone writes it.` };
    }
    if (problem) return { allowed: false, reason: `${rel} matches more than one section (${problem.overlap.join(', ')}). Fix factory/sections.json first.` };
    if (!isWithin(owner, section)) {
      return {
        allowed: false,
        reason: `${rel} belongs to section "${owner}"; this agent may only write section "${section}". Send an expansion request to the main agent instead.`,
      };
    }
  }

  const job = readJobScope(root);
  if (job && !matchesAny(rel, job.files)) {
    return {
      allowed: false,
      reason: `${rel} is not in this job's plan (${JOB_SCOPE_FILE}${job.job ? `, job ${job.job}` : ''}). Send an expansion request to the main agent instead.`,
    };
  }
  return { allowed: true, reason: '' };
}

// CI side: every file changed since `base` must be in the job's plan.
export function checkDiff(root, base) {
  const out = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { cwd: root, encoding: 'utf8' });
  const changed = out.split('\n').map((s) => s.trim()).filter(Boolean);
  const job = readJobScope(root);
  const tree = loadSections(root);
  const outside = job ? changed.filter((f) => f !== JOB_SCOPE_FILE && !matchesAny(f, job.files)) : [];
  const sections = new Set();
  const unmapped = [];
  for (const f of changed) {
    const { section, problem } = classify(tree, f);
    if (section) sections.add(section);
    if (problem === 'unmapped' && existsSync(join(root, f))) unmapped.push(f);
  }
  return { changed, outside, unmapped, sections: [...sections].sort(), hasJob: Boolean(job) };
}
