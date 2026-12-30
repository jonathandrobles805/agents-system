// Where the results live: one private folder for each project, outside the project, so nothing is ever added to it.
//   ~/.claude/zi-platform-2/NAME-xxxxxxxx/   (ZI_HOME takes the place of ~/.claude/zi-platform-2)
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const home = () => process.env.ZI_HOME || path.join(os.homedir(), '.claude', 'zi-platform-2');

export function folderOf(project) {
  const real = fs.realpathSync(project);
  return path.join(home(), `${path.basename(real).replace(/[^\w.-]+/g, '-')}-${crypto.createHash('sha256').update(real).digest('hex').slice(0, 8)}`);
}

// Makes the folder, only for this user, and notes which project it belongs to.
export function makeFolder(project) {
  const dir = folderOf(project);
  fs.mkdirSync(path.join(dir, 'work'), { recursive: true, mode: 0o700 });
  // What a stopped run left half-written. One that is an hour old belongs to nobody.
  for (const d of [dir, path.join(dir, 'work')]) for (const f of fs.readdirSync(d)) if (/^\..+\.new$/.test(f) && Date.now() - (fs.statSync(path.join(d, f), { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > 3_600_000) fs.rmSync(path.join(d, f), { force: true });
  const note = path.join(dir, 'project.txt');
  if (!fs.existsSync(note)) saveFile(note, `${fs.realpathSync(project)}\n`);
  return dir;
}

// The one way to save a result: the new text is written beside the file and then takes its place, so a file is whole or it is
// not there, also when the run stops halfway.
export function saveFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const next = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.new`);
  fs.writeFileSync(next, text);
  fs.renameSync(next, file);
}
export const saveJson = (file, data, space = 1) => saveFile(file, `${JSON.stringify(data, null, space)}\n`);

// A lasting result: null when it is not there yet. A broken one stops the run: read as empty, it would be written over.
export function readJson(file) {
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { throw new Error(`${file} cannot be read (${error.message}). It was not changed.`); }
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
