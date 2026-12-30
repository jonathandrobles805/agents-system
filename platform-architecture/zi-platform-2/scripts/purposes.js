// purposes.js: one line for every file, saying what it is for. An AI writes the line for a file it read. For the others the
// script says only what it can see (a test, a screen, the APIs in it), and it says nothing when it cannot see it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { codeLanguage } from './inspect_project.js';
import { TEST } from './screens.js';
import { folderOf, readJson, saveJson } from './store.js';

const at = (project) => path.join(folderOf(project), 'purposes.json');
const print = (project, file) => { try { return crypto.createHash('sha256').update(fs.readFileSync(path.join(project, file))).digest('hex').slice(0, 16); } catch { return null; } };
const one = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);

// What an agent wrote: { "src/a.ts": "one sentence" }. Only files that are in the project are kept.
// prints: the code as the agent got it. A line about code that changed since then is not current.
export function keepPurposes(project, said, prints = {}) {
  const all = readJson(at(project)) ?? {};
  for (const [file, text] of Object.entries(said ?? {})) {
    const now = path.isAbsolute(file) || file.split(/[\\/]/).includes('..') ? null : print(project, file);
    if (now && one(text)) all[file] = { is: one(text), print: prints[file] ?? now };
  }
  saveJson(at(project), all);
}

const KINDS = [
  [/\.(png|jpe?g|gif|webp|ico|svg|avif)$/i, 'A picture'], [/\.(woff2?|ttf|otf|eot)$/i, 'A font'], [/\.(mp4|webm|mov|mp3|wav)$/i, 'Sound or video'],
  [/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|[\w-]+\.lock)$/, 'The exact versions of the packages'],
  [/(^|\/)package\.json$/, 'The packages and commands of a part'], [/(^|\/)tsconfig[\w.-]*\.json$/, 'Settings for TypeScript'],
  [/(^|\/)LICEN[CS]E[\w.]*$/i, 'The licence'], [/(^|\/)\.(gitignore|dockerignore|npmignore)$/, 'What is left out of git or of a build'],
];
const some = (list) => `${list.slice(0, 4).join(', ')}${list.length > 4 ? ` and ${list.length - 4} more` : ''}`;

// file -> { what, by: 'AI' | 'script' }. A file with no entry has no description, and that is counted.
export function purposes(project, map, inventory, screens) {
  const said = readJson(at(project)) ?? {};
  const names = (id) => {
    const out = new Map();
    for (const i of inventory.sections.find((s) => s.id === id)?.items ?? []) out.set(i.file, [...(out.get(i.file) ?? []), i.name]);
    return out;
  };
  const [apis, tables] = [names('apis'), names('tables')];
  const screen = new Map(screens.map((s) => [s.file, s.name]));
  const out = new Map();
  for (const { path: f } of map.files) {
    if (said[f] && said[f].print === print(project, f)) { out.set(f, { what: said[f].is, by: 'AI' }); continue; }
    let what = null;
    if (TEST.test(f)) what = 'A test';
    else if (screen.has(f)) what = `The screen ${screen.get(f)}`;
    else if (apis.has(f)) what = `Answers ${some(apis.get(f))}`;
    else if (tables.has(f)) what = `Defines the tables ${some(tables.get(f))}`;
    else what = KINDS.find(([re]) => re.test(f))?.[1] ?? null;
    if (!what && /\.mdx?$/i.test(f)) { try { const title = fs.readFileSync(path.join(project, f), 'utf8').match(/^#\s+(.+)$/m)?.[1]; if (title) what = `A document: ${one(title)}`; } catch { /* not opened */ } }
    if (what) out.set(f, { what, by: 'script' });
  }
  return out;
}

export const undescribed = (map, known) => map.files.filter((f) => codeLanguage(f.path) && !f.not_read && !known.has(f.path)).map((f) => f.path);
