// kinds_check.js: counts the sorted files a second time. It shares no code with the sorter: it reads the saved result
// from the disk, and asks git, or the disk itself, for the files. Every file must be there exactly once: in one
// group, on the "not sure" list, or left out with a reason.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const GROUPS = ['UI', 'API', 'Backend', 'Database', 'Security', 'Jobs', 'Outside services', 'Content', 'Settings', 'Tests', 'Documents'];

function listAgain(project) {
  const git = spawnSync('git', ['-C', project, 'ls-files', '-z', '-c', '-o', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 500_000_000 });
  const named = git.status === 0 ? [...new Set(git.stdout.split('\0').filter(Boolean))] : [];
  if (named.length) return named.filter((f) => fs.lstatSync(path.join(project, f), { throwIfNoEntry: false }));
  return fs.readdirSync(project, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => path.relative(project, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
}

/** { files, sorted, not_sure, left_out, wrong: [sentences] }. An empty `wrong` means that nothing is missing and nothing is there twice. */
export function checkKinds(project, saved) {
  const wrong = [];
  let data;
  try { data = JSON.parse(fs.readFileSync(saved, 'utf8')); } catch { return { files: 0, sorted: 0, not_sure: 0, left_out: 0, wrong: ['the saved result cannot be read'] }; }
  const places = new Map();
  for (const [group, files] of Object.entries(data.groups ?? {})) {
    if (!GROUPS.includes(group)) wrong.push(`there is no group called ${group}`);
    for (const f of files) places.set(f, [...(places.get(f) ?? []), group]);
  }
  for (const f of Object.keys(data.not_sure ?? {})) places.set(f, [...(places.get(f) ?? []), 'not sure']);
  const files = listAgain(project);
  const tools = new Set(data.left_out_everywhere ?? []);
  let left = 0;
  for (const f of files) {
    if (places.has(f)) continue;
    if ((data.left_out ?? []).some((l) => f === l.path || f.startsWith(`${l.path}/`)) || f.split('/').slice(0, -1).some((d) => tools.has(d))) left += 1;
    else wrong.push(`${f} is missing`);
  }
  for (const [f, groups] of places) {
    if (groups.length > 1) wrong.push(`${f} is there ${groups.length} times: ${groups.join(' and ')}`);
    if (!fs.existsSync(path.join(project, f))) wrong.push(`${f} is sorted, but it does not exist any more`);
  }
  return { files: files.length, sorted: places.size - Object.keys(data.not_sure ?? {}).length, not_sure: Object.keys(data.not_sure ?? {}).length, left_out: left, wrong };
}
