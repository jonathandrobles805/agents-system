// Reading the target repository: its root, its files, and its config.

import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { matchesAny, normalizePath } from './glob.js';

export const CONFIG_DIR = 'factory';

// Folders never worth scanning, whatever sections.json says.
const ALWAYS_SKIP = ['.git', 'node_modules', '.factory'];

export function findRoot(start = process.cwd()) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: start,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return resolve(start);
  }
}

export function isGitRepo(root) {
  try {
    execFileSync('git', ['rev-parse', '--git-dir'], { cwd: root, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// Every file in the repo: tracked plus untracked-but-not-ignored when it is a
// git repo, otherwise a plain walk. `ignore` patterns from sections.json apply.
export function listFiles(root, ignore = []) {
  let files;
  if (isGitRepo(root)) {
    const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
    // lstat: a dangling symlink is still a file of the repo (the map gives it a node).
    files = out.split('\0').filter(Boolean).filter((f) => lstatSync(join(root, f), { throwIfNoEntry: false }));
  } else {
    files = [];
    const walk = (dir) => {
      for (const name of readdirSync(join(root, dir))) {
        if (ALWAYS_SKIP.includes(name)) continue;
        const rel = dir ? `${dir}/${name}` : name;
        if (lstatSync(join(root, rel)).isDirectory()) walk(rel); // never into a linked folder
        else files.push(rel);
      }
    };
    walk('');
  }
  return files
    .map(normalizePath)
    .filter((f) => !ALWAYS_SKIP.some((s) => f === s || f.startsWith(s + '/')))
    .filter((f) => !(ignore.length && matchesAny(f, ignore)))
    .sort();
}

export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return undefined;
    throw new Error(`${path} is not valid JSON: ${err.message}`);
  }
}

export function configPath(root, ...parts) {
  return join(root, CONFIG_DIR, ...parts);
}
