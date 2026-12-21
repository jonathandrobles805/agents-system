// Shared by pick.mjs, run.mjs and plant.mjs: paths, git, and the freeze check (rule 1).
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const args = process.argv.slice(2);
const at = args.indexOf('--final');
export const F = resolve((at < 0 ? undefined : args.splice(at, 2)[1]) ?? '/home/claude/final');
export const HERE = dirname(fileURLToPath(import.meta.url));
export const CHECKOUT = resolve(HERE, '../../..');
export const die = (msg) => { console.error(msg); process.exit(1); };
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
export const json = (...p) => JSON.parse(readFileSync(join(F, ...p), 'utf8'));
export const save = (name, data) => writeFileSync(join(F, name), JSON.stringify(data, null, 2) + '\n');
export const git = (cwd, ...a) => execFileSync('git', ['-c', 'color.ui=false', '-c', 'core.quotePath=false', ...a],
  { cwd, encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
export const run = (cwd, cmd, a) => spawnSync(cmd, a, { cwd, encoding: 'utf8', maxBuffer: 1 << 29 });
export const dirty = () => git(CHECKOUT, 'status', '--porcelain', '--', 'factory-core', 'kit');

// The scorer defines the hashes, so the scripts cannot drift.
export function hashes() {
  const h = run(CHECKOUT, process.execPath, [join(HERE, 'score.mjs'), '--hashes']);
  if (h.status !== 0) die(`score.mjs --hashes failed\n${h.stderr}`);
  const { gates_sha256, scorer_sha256, prompts_sha256 } = JSON.parse(h.stdout);
  if (![gates_sha256, scorer_sha256, prompts_sha256].every(Boolean)) die('score.mjs --hashes is missing a hash');
  return { gates_sha256, scorer_sha256, prompts_sha256 };
}

export function frozen() {
  if (!existsSync(join(F, 'frozen.json'))) die('frozen.json is missing: run `run.mjs freeze` first');
  const f = json('frozen.json');
  if (f.code_commit !== git(CHECKOUT, 'rev-parse', 'HEAD')) die('the checkout commit differs from frozen.json');
  for (const [key, value] of Object.entries(hashes())) if (f[key] !== value) die(`${key} differs from frozen.json`);
  if (dirty()) die(`factory-core or kit changed since the freeze:\n${dirty()}`);
  return f;
}
