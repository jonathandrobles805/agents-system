// Where the results live: one private folder for each project, outside the project, so nothing is ever added to it.
//   ~/.claude/zi-platform/NAME-xxxxxxxx/   (ZI_HOME takes the place of ~/.claude/zi-platform)
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const home = () => process.env.ZI_HOME || path.join(os.homedir(), '.claude', 'zi-platform');

export function folderOf(project) {
  const real = fs.realpathSync(project);
  return path.join(home(), `${path.basename(real).replace(/[^\w.-]+/g, '-')}-${crypto.createHash('sha256').update(real).digest('hex').slice(0, 8)}`);
}

// Makes the folder, only for this user, and notes which project it belongs to.
export function makeFolder(project) {
  const dir = folderOf(project);
  fs.mkdirSync(path.join(dir, 'work'), { recursive: true, mode: 0o700 });
  const note = path.join(dir, 'project.txt');
  if (!fs.existsSync(note)) fs.writeFileSync(note, `${fs.realpathSync(project)}\n`);
  return dir;
}

// The first version wrote zi-architecture/ inside the project. Its results are copied once; the old folder is not touched.
export function moveIn(project) {
  const old = path.join(project, 'zi-architecture');
  const dir = folderOf(project);
  if (!fs.existsSync(path.join(old, 'discover.json')) || fs.existsSync(path.join(dir, 'discover.json'))) return null;
  makeFolder(project);
  fs.cpSync(old, dir, { recursive: true, filter: (f) => path.basename(f) !== '.gitignore' });
  return old;
}
