// connections.js: which file uses which, exactly, with SCIP next to our own reading of the imports.
//   node connections.js install --said "WORDS"     installs SCIP in ~/.claude/zi-platform/tools, after the owner said yes
//   node connections.js no --said "WORDS"          the owner does not want it; it is not asked again (install still works later)
//   node connections.js PROJECT                    what is connected, and what could not be read
//
// The two find different things. Our reading sees every import line, in any file, and says which lead nowhere. SCIP, with
// TypeScript's own checker, sees who uses what behind an index file or an object. Together nothing either one sees is lost.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildMap } from './inspect_project.js';
import { folderOf, home, makeFolder } from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PINNED = path.join(HERE, '..', 'tools');
export const toolsDir = () => process.env.ZI_SCIP || path.join(home(), 'tools');
export const indexOf = (project) => path.join(folderOf(project), 'work', 'index.scip');
const versionIn = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'node_modules/@sourcegraph/scip-typescript/package.json'), 'utf8')).version; } catch { return null; } };
const pinned = () => JSON.parse(fs.readFileSync(path.join(PINNED, 'package.json'), 'utf8')).dependencies['@sourcegraph/scip-typescript'];
export const ready = () => versionIn(toolsDir()) === pinned();
const choiceFile = () => path.join(home(), 'tools-choice.json');
export function choice() { try { return JSON.parse(fs.readFileSync(choiceFile(), 'utf8')).answer; } catch { return null; } }
function choose(answer, said) {
  if (!said?.trim()) throw new Error('Only the owner decides this: add --said "THEIR WORDS".');
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(choiceFile(), `${JSON.stringify({ answer, said, when: new Date().toISOString() }, null, 1)}\n`);
}

// What to ask the owner before the first look, or null when nothing is to be asked. A yes from before does not end it: the tool
// can be deleted or be an old version later. Only a no does.
export function askFor(files) {
  if (ready() || choice() === 'no' || process.env.ZI_SCIP || !files.some((f) => /\.([cm]?[jt]sx?|svelte)$/.test(f))) return null;
  const old = versionIn(toolsDir());
  return old ? `SCIP is outdated: ${old} is installed, ${pinned()} is needed` : choice() === 'yes' ? 'SCIP was allowed before, but it is missing now' : 'SCIP is not installed';
}

// Two files, one that uses the other: does the tool that was just installed find the link?
function works() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-try-'));
  try {
    const task = path.join(d, 'task.json');
    fs.writeFileSync(path.join(d, 'a.ts'), "import { b } from './b';\nexport const a = b;\n");
    fs.writeFileSync(path.join(d, 'b.ts'), 'export const b = 1;\n');
    fs.writeFileSync(task, JSON.stringify({ tools: toolsDir(), project: fs.realpathSync(d), files: ['a.ts', 'b.ts'], configs: [], own: {}, index: path.join(d, 'i.scip'), out: path.join(d, 'o.json') }));
    const [command, ...args] = [...offline(), process.execPath, path.join(HERE, 'scip_run.js'), task];
    const r = spawnSync(command, args, { encoding: 'utf8', cwd: d });
    if (r.status !== 0) return (r.stderr || r.error?.message || 'it stopped').trim().slice(-300);
    return JSON.parse(fs.readFileSync(path.join(d, 'o.json'), 'utf8')).links.some((l) => l.from === 'a.ts' && l.to === 'b.ts') ? null : 'it ran, but did not find a link that is there';
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}

// Exactly the versions in tools/package-lock.json, each checked by npm against its fingerprint; no install scripts are run.
// It is tried once before it counts as installed; what does not work is taken away again.
export function install(said) {
  choose('yes', said);
  const dir = toolsDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(PINNED, f), path.join(dir, f));
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir, encoding: 'utf8', shell: process.platform === 'win32' });
  const wrong = r.error?.code === 'ENOENT' ? 'npm was not found; it comes with Node.js' : r.status !== 0 || !ready() ? (r.stderr || r.error?.message || 'npm stopped').trim().slice(-400) : works();
  if (!wrong) return dir;
  fs.rmSync(path.join(dir, 'node_modules'), { recursive: true, force: true });
  throw new Error(`NOT INSTALLED. Show the owner this error, and ask: try again, or go on without SCIP? ${wrong}`);
}

// The network is off while a tool reads the project, and with `locked` the project cannot be written to, where the system can
// do that.
export function offline(locked) {
  if (process.platform === 'linux') {
    const lock = locked ? ['sh', '-c', 'mount --bind "$0" "$0" && mount -o remount,ro,bind "$0" && cd "$PWD" && exec "$@"', locked] : [];
    if (spawnSync('unshare', ['-rnm', ...lock, 'true']).status === 0) return ['unshare', '-rnm', ...lock];
  }
  const rule = ['sandbox-exec', '-p', `(version 1)(allow default)(deny network*)${locked ? `(deny file-write* (subpath ${JSON.stringify(locked)}))` : ''}`];
  if (process.platform === 'darwin' && spawnSync(rule[0], [...rule.slice(1), '/usr/bin/true']).status === 0) return rule;
  return [];
}

const depth = (f) => f.split('/').length;
export function connect(project, map = buildMap(project)) {
  if (!ready()) return null;
  const files = map.files.filter((f) => /\.([cm]?[jt]sx?|svelte)$/.test(f.path) && !f.not_read).map((f) => f.path);
  if (!files.length) return null;
  const configs = map.files.map((f) => f.path).filter((f) => /(^|\/)[tj]sconfig[\w.-]*\.json$/.test(f))
    .sort((a, b) => depth(b) - depth(a) || Number(!/sconfig\.json$/.test(a)) - Number(!/sconfig\.json$/.test(b)) || (a < b ? -1 : 1));
  const own = {};
  for (const f of map.files) for (const i of f.imports ?? []) if (i.package && i.resolved) own[i.spec] = i.resolved;
  const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(HERE, 'scip_run.js'))).update(pinned());
  for (const f of [...files, ...configs]) h.update(f).update('\0').update(fs.readFileSync(path.join(project, f)));
  // What a build makes and git ignores can hold short names too, and installed packages change what SCIP can see.
  for (const d of new Set(configs.map((f) => path.posix.dirname(f)))) for (const f of ['.wxt/tsconfig.json', '.nuxt/tsconfig.json', '.svelte-kit/tsconfig.json', 'node_modules']) { const x = path.join(project, d, f); if (fs.existsSync(x)) h.update(`${d}/${f}`).update(f.endsWith('.json') ? fs.readFileSync(x) : ''); }
  const code = h.digest('hex');
  makeFolder(project);
  const saved = path.join(folderOf(project), 'connections.json');
  try { const old = JSON.parse(fs.readFileSync(saved, 'utf8')); if (old.code === code && fs.existsSync(indexOf(project))) return old; } catch { /* first time */ }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-scip-'));
  try {
    const [task, out] = [path.join(temp, 'task.json'), path.join(temp, 'out.json')];
    fs.writeFileSync(task, JSON.stringify({ tools: toolsDir(), project, files, configs, own, index: path.join(temp, 'index.scip'), out }));
    const memory = Math.max(2000, Math.min(8000, Math.floor(os.totalmem() / 2 ** 20 / 2)));
    const [command, ...args] = [...offline(), process.execPath, `--max-old-space-size=${memory}`, path.join(HERE, 'scip_run.js'), task];
    const r = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1_000_000_000, cwd: temp });
    if (r.status !== 0 || !fs.existsSync(out)) return { failed: (r.stderr || r.error?.message || r.signal || 'it stopped').trim().split('\n').find((l) => /rror|memory/.test(l))?.slice(0, 200) ?? 'it stopped' };
    fs.copyFileSync(path.join(temp, 'index.scip'), indexOf(project));
    const result = { code, version: pinned(), ...JSON.parse(fs.readFileSync(out, 'utf8')) };
    fs.writeFileSync(`${saved}.new`, JSON.stringify(result));
    fs.renameSync(`${saved}.new`, saved);
    return result;
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

// Our links and SCIP's, side by side. `also`: found only by SCIP. `nowhere`: an import of a file that is not in the project.
export function joined(map, scip) {
  const here = new Set(map.files.map((f) => f.path));
  const ours = new Set(map.files.flatMap((f) => (f.imports ?? []).filter((i) => i.resolved && i.resolved !== f.path).map((i) => `${f.path}\0${i.resolved}`)));
  const read = new Set(scip?.read ?? []);
  const theirs = new Set((scip?.links ?? []).map((l) => `${l.from}\0${l.to}`));
  const both = [...ours].filter((k) => { const [a, b] = k.split('\0'); return read.has(a) && read.has(b); });
  return {
    also: (scip?.links ?? []).filter((l) => here.has(l.from) && here.has(l.to) && !ours.has(`${l.from}\0${l.to}`)),
    nowhere: map.files.flatMap((f) => (f.imports ?? []).filter((i) => i.resolved === null).map((i) => ({ file: f.path, line: i.line, to: i.spec }))),
    imports: ours.size, compared: both.length, confirmed: both.filter((k) => theirs.has(k)).length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [what, ...rest] = process.argv.slice(2);
  const said = rest[0] === '--said' ? rest[1] : undefined;
  try {
    if (what === 'install') console.log(`INSTALLED and tried: SCIP ${pinned()} is in ${install(said)}. Run discover.js again.`);
    else if (what === 'no') { choose('no', said); console.log('Noted. The links are read by our own script only.'); } else if (what) {
      const project = fs.realpathSync(what);
      const map = buildMap(project);
      const scip = connect(project, map);
      const j = joined(map, scip);
      console.log(JSON.stringify({ scip: scip ? scip.failed ?? `read ${scip.read.length} files` : 'not installed', not_read: scip?.not_read ?? [], imports: j.imports, compared: j.compared, confirmed: j.confirmed, more_found_by_scip: j.also.length, lead_nowhere: j.nowhere.length, notes: scip?.notes ?? [] }, null, 1));
    } else throw new Error('Usage: connections.js install|no --said "WORDS", or connections.js PROJECT');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
