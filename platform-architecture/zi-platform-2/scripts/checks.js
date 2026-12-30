// checks.js: free checking tools, no AI. Which ones run depends on the languages of the project.
//   node checks.js install --said "WORDS"     installs them in ~/.claude/zi-platform-2/tools/checks, after the owner said yes
//   node checks.js no --said "WORDS"          the owner does not want them; not asked again (install still works later)
//   node checks.js PROJECT                    runs them, writes checks.json, prints what was checked and what was not
//
// Each tool earned its place in a test on old versions of 2 public projects with 54 mistakes that were repaired later
// (28 Dec 2026). OSV-Scanner: packages with known security problems, which no reader looks at. ESLint's typed rule for a
// forgotten wait: 10 of 30 reports real, in files no reader had read. Knip: files and packages nobody uses. Semgrep's public
// rules were left out: 2,300 to 3,600 reports a project, none of the 54 mistakes. Together the tools found 1 of the 54:
// they add to the readers, they do not replace them.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { offline } from './connections.js';
import { buildMap } from './inspect_project.js';
import { folderOf, home, makeFolder, readJson, saveFile, saveJson } from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PINNED = path.join(HERE, '..', 'tools', 'checks');
export const toolsDir = () => process.env.ZI_CHECKS || path.join(home(), 'tools', 'checks');
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const last = (t) => (t ?? '').trim().split('\n').filter(Boolean).at(-1)?.slice(0, 200);

// ---------- the programs ----------
// Official releases, each with the fingerprint its makers publish.
const OSV = '2.8.1';
const RUFF = '0.17.8';
const system = `${process.platform}-${process.arch}`;
const PROGRAMS = {
  'osv-scanner': { version: OSV, url: (n) => `https://github.com/google/osv-scanner/releases/download/v${OSV}/osv-scanner_${n}`, for: {
    'darwin-arm64': ['darwin_arm64', '93c32a5854767fe0d99a5065ee082d9d9f62a20499b3dae2d0d7d21e62d84fe5'], 'darwin-x64': ['darwin_amd64', 'a4c9f489224ef5e0696fb7bb4d85bacdf24b668107af0c072f91298d68662c45'],
    'linux-arm64': ['linux_arm64', '883a9bd165b837e92a745ec87d7a307d663420009f553d1a78415a399a7d63fc'], 'linux-x64': ['linux_amd64', '57f5f728d1d2e5fe74c38e9e900d3ce707316b206360cfc3a798eb997d183b1f'] } },
  ruff: { version: RUFF, packed: true, url: (n) => `https://github.com/astral-sh/ruff/releases/download/${RUFF}/ruff-${n}.tar.gz`, for: {
    'darwin-arm64': ['aarch64-apple-darwin', '4a03725c823daa642e533db3a50b8d76b11149626ec39b0bcc1ad4b356704f5b'], 'darwin-x64': ['x86_64-apple-darwin', '5e195932481573e33ff329a081bf115d0f6aa551d81375810e6a23dcdedf6fb4'],
    'linux-arm64': ['aarch64-unknown-linux-gnu', '331d7d3e4a1c2f2faf54336f796c5b77f31befd57fab370b9eeec02b29c46e19'], 'linux-x64': ['x86_64-unknown-linux-gnu', 'eb8f0373b712c82e328f85665d1db98ca3442c7e3a7bf6ba64bc9cbaaf94d5d5'] } },
};
const wanted = () => crypto.createHash('sha256').update(fs.readFileSync(path.join(PINNED, 'package-lock.json'))).update(OSV + RUFF).digest('hex').slice(0, 16);
const program = (name) => { const f = path.join(toolsDir(), 'bin', name); return fs.existsSync(f) ? f : null; };
export const ready = () => json(path.join(toolsDir(), 'installed.json'))?.is === wanted();
const choiceFile = () => path.join(home(), 'checks-choice.json');
export const choice = () => json(choiceFile())?.answer ?? null;
function choose(answer, said) {
  if (!said?.trim()) throw new Error('Only the owner decides this: add --said "THEIR WORDS".');
  saveJson(choiceFile(), { answer, said, when: new Date().toISOString() });
}

async function download(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
export async function install(said) {
  choose('yes', said);
  const dir = toolsDir();
  fs.rmSync(path.join(dir, 'installed.json'), { force: true });
  fs.mkdirSync(path.join(dir, 'bin'), { recursive: true, mode: 0o700 });
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(PINNED, f), path.join(dir, f));
  const r = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`NOT INSTALLED: ${r.error?.code === 'ENOENT' ? 'npm was not found; it comes with Node.js' : last(r.stderr) ?? 'npm stopped'}`);
  const missing = [];
  for (const [name, p] of Object.entries(PROGRAMS)) {
    try {
      if (!p.for[system]) throw new Error(`there is none for ${system}`);
      const [file, print] = p.for[system];
      const data = await download(p.url(file));
      if (crypto.createHash('sha256').update(data).digest('hex') !== print) throw new Error('the file is not the one its makers published');
      const to = path.join(dir, 'bin', name);
      if (p.packed) {
        const pack = path.join(dir, 'bin', `${name}.tar.gz`);
        fs.writeFileSync(pack, data);
        const t = spawnSync('tar', ['xzf', pack, '-C', path.join(dir, 'bin'), '--strip-components', '1', `ruff-${file}/${name}`], { encoding: 'utf8' });
        fs.rmSync(pack);
        if (t.status !== 0) throw new Error(last(t.stderr) ?? 'it could not be unpacked');
      } else fs.writeFileSync(to, data);
      fs.chmodSync(to, 0o755);
    } catch (error) { missing.push(`${name}: ${error.message}`); }
  }
  saveJson(path.join(dir, 'installed.json'), { is: wanted(), when: new Date().toISOString(), missing });
  return { dir, missing };
}

// ---------- running them ----------
// The network is off and the project cannot be written to, where the system can do that.
function run(project, command, args, { cwd = project, env = {}, minutes = 5 } = {}) {
  const [c, ...a] = [...offline(project), command, ...args];
  return spawnSync(c, a, { cwd, encoding: 'utf8', maxBuffer: 1_000_000_000, timeout: minutes * 60_000, env: { ...process.env, NO_COLOR: '1', ...env } });
}
// Knip, Clippy and the project's own TypeScript run code of the project (settings, build scripts). Only behind that lock.
const UNLOCKED = 'it runs code of the project, and this computer cannot lock the project and the network meanwhile';
const locked = (project) => offline(project).length > 0;
const stopped = (r) => (r.error?.code === 'ETIMEDOUT' ? 'it took too long' : r.error?.code === 'ENOENT' ? 'it is not on this computer' : /heap|memory/i.test(r.stderr ?? '') || r.signal ? 'it needed more memory than there is' : last(r.stderr) ?? 'it stopped');
const names = (map, re) => map.files.map((f) => f.path).filter((f) => re.test(f) && !/(^|\/)node_modules\//.test(f));
const folder = (f) => path.posix.dirname(f);
const done = (tool, what, found, why) => ({ tool, what, state: why ? 'partly' : 'checked', ...(why ? { why } : {}), found });
const not = (tool, what, why) => ({ tool, what, state: 'not checked', why, found: 0 });

// Packages with a known security problem. The list of problems is fetched whole and compared here, so nobody learns which
// packages a project uses.
const LOCKS = [[/(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock)$/, 'npm'], [/(^|\/)Cargo\.lock$/, 'crates.io'], [/(^|\/)go\.mod$/, 'Go'], [/(^|\/)(poetry\.lock|uv\.lock|pdm\.lock|Pipfile\.lock|requirements\.txt)$/, 'PyPI'], [/(^|\/)Gemfile\.lock$/, 'RubyGems'], [/(^|\/)composer\.lock$/, 'Packagist'], [/(^|\/)(pom\.xml|gradle\.lockfile)$/, 'Maven'], [/(^|\/)packages\.lock\.json$/, 'NuGet'], [/(^|\/)pubspec\.lock$/, 'Pub'], [/(^|\/)mix\.lock$/, 'Hex']];
const DAYS = 7;
async function listOf(ecosystem) {
  const file = path.join(toolsDir(), 'lists', 'osv-scalibr', ecosystem, 'all.zip');
  const age = fs.existsSync(file) ? (Date.now() - fs.statSync(file).mtimeMs) / 86_400_000 : Infinity;
  if (age <= DAYS) return null;
  try {
    const data = await download(`${process.env.ZI_OSV_LISTS || 'https://osv-vulnerabilities.storage.googleapis.com'}/${ecosystem}/all.zip`);
    saveFile(file, data);
    return null;
  } catch (error) { return age === Infinity ? `the list for ${ecosystem} could not be fetched (${error.cause?.code ?? error.message})` : `the list for ${ecosystem} is ${Math.floor(age)} days old and could not be fetched again`; }
}
const parts = (v) => String(v).replace(/^v/, '').split(/[-+]/)[0].split('.').map((n) => Number(n) || 0);
const newer = (a, b) => { const [x, y] = [parts(a), parts(b)]; for (let i = 0; i < 4; i += 1) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };
export function packagesIn(report, direct, dev) {
  const out = new Map();
  for (const r of report.results ?? []) for (const p of r.packages) {
    const { name, version, ecosystem } = p.package;
    const key = `${ecosystem} ${name} ${version}`;
    const score = Math.max(0, ...(p.groups ?? []).map((g) => Number(g.max_severity) || 0));
    const bad = (p.vulnerabilities ?? []).some((v) => v.id.startsWith('MAL-'));
    // The version that takes all of them away: for each one the first repaired version above ours, and of those the highest.
    const fixed = (p.vulnerabilities ?? []).map((v) => (v.affected ?? []).filter((a) => a.package?.name === name).flatMap((a) => (a.ranges ?? []).flatMap((x) => x.events.map((e) => e.fixed).filter(Boolean))).filter((f) => newer(f, version) > 0).sort(newer)[0] ?? null);
    const names = (p.vulnerabilities ?? []).map((v) => ({ id: v.aliases?.find((a) => a.startsWith('CVE-')) ?? v.id, says: v.summary ?? '' }));
    const old = out.get(key);
    out.set(key, { name, version, kind: ecosystem, level: bad || score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low', ...(bad ? { bad: true } : {}), score, use: direct.has(name) ? 'used directly' : dev.has(name) ? 'only for building' : 'behind another package', fixed: fixed.length && fixed.every(Boolean) ? fixed.sort(newer).at(-1) : null, problems: names, in: [...new Set([...(old?.in ?? []), r.source.path])] });
  }
  const order = { critical: 0, high: 1, medium: 2, low: 3 };
  const use = { 'used directly': 0, 'behind another package': 1, 'only for building': 2 };
  return [...out.values()].sort((a, b) => use[a.use] - use[b.use] || order[a.level] - order[b.level] || b.score - a.score || (a.name < b.name ? -1 : 1));
}
async function unsafePackages(project, map) {
  const what = 'packages with known security problems';
  const locks = map.files.map((f) => f.path).flatMap((f) => { const k = LOCKS.find(([re]) => re.test(f)); return k ? [[f, k[1]]] : []; });
  if (!locks.length) return names(map, /(^|\/)package\.json$/).length ? { tool: not('OSV-Scanner', what, 'there is no lock file, so the exact versions are not known') } : {};
  if (!program('osv-scanner')) return { tool: not('OSV-Scanner', what, 'it is not installed') };
  const trouble = [];
  const none = new Set();
  for (const e of new Set(locks.map(([, k]) => k))) { const w = await listOf(e); if (w) trouble.push(w); if (w?.includes('could not be fetched (')) none.add(e); }
  const listed = locks.filter(([, k]) => !none.has(k));
  if (!listed.length) return { tool: not('OSV-Scanner', what, trouble.join('; ')) };
  const r = run(project, program('osv-scanner'), ['scan', 'source', '--offline', '--format', 'json', ...listed.flatMap(([f]) => ['-L', path.join(project, f)])], { env: { OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: path.join(toolsDir(), 'lists') } });
  let report; try { report = JSON.parse(r.stdout); } catch { return { tool: not('OSV-Scanner', what, [...trouble, stopped(r)].join('; ')) }; }
  const [direct, dev] = [new Set(), new Set()];
  for (const f of names(map, /(^|\/)package\.json$/)) { const j = json(path.join(project, f)); for (const n of Object.keys(j?.dependencies ?? {})) direct.add(n); for (const n of Object.keys(j?.devDependencies ?? {})) dev.add(n); }
  const packages = packagesIn(report, direct, dev).map((p) => ({ ...p, in: p.in.map((f) => path.relative(project, f).split(path.sep).join('/')) }));
  return { packages, tool: done('OSV-Scanner', what, packages.length, trouble.join('; ') || (r.status > 1 ? last(r.stderr) : '')) };
}

const installed = (project, dir) => { for (let d = path.join(project, dir); d.startsWith(project); d = path.dirname(d)) if (fs.existsSync(path.join(d, 'node_modules'))) return true; return false; };
const memory = () => `--max-old-space-size=${Math.max(2000, Math.min(8000, Math.floor(os.totalmem() / 2 ** 20 / 2)))}`;

function forgottenWaits(project, configs) {
  const what = 'forgotten waits and other sure mistakes in TypeScript';
  if (!configs.length) return {};
  const places = new Map();
  const trouble = [];
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-checks-'));
  try {
    for (const c of configs) {
      const out = path.join(temp, 'out.json');
      fs.rmSync(out, { force: true });
      const r = run(project, process.execPath, [memory(), path.join(HERE, 'checks_run.js'), toolsDir(), project, c, out], { env: { TSESTREE_SINGLE_RUN: 'true' }, minutes: 10 });
      const got = json(out);
      if (!got) { trouble.push(`${c}: ${stopped(r)}`); continue; }
      for (const p of got.places) places.set(`${p.file}:${p.line}:${p.rule}`, p);
    }
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  const bare = configs.filter((c) => !installed(project, folder(c)));
  if (bare.length) trouble.push(`the packages are not installed for ${bare.length} of ${configs.length} parts, so waits on them are not seen`);
  const list = [...places.values()].map((p) => ({ ...p, tool: 'ESLint', ...(p.rule === 'no-floating-promises' ? { says: 'Nothing waits for this call: when it fails, nobody notices, and the code goes on as if it worked' } : {}) }));
  return { places: list, tool: trouble.length === configs.length + (bare.length ? 1 : 0) && !list.length ? not('ESLint', what, trouble.join('; ')) : done('ESLint', what, list.length, trouble.slice(0, 4).join('; ')) };
}

// The project's own TypeScript, as its makers run it. An error in another part is counted there.
function types(project, configs) {
  const what = 'values of the wrong type';
  if (!configs.length) return {};
  if (!locked(project)) return { tool: not('TypeScript', what, UNLOCKED) };
  const places = [];
  const trouble = [];
  for (const c of configs) {
    const dir = path.join(project, folder(c));
    let tsc = null; try { tsc = createRequire(path.join(dir, 'x.js')).resolve('typescript/lib/tsc.js'); } catch { /* not installed */ }
    if (!tsc?.startsWith(project + path.sep)) { trouble.push(`${c}: its packages are not installed`); continue; }
    const old = Number(json(path.join(tsc, '../../package.json'))?.version?.split('.')[0]) === 6 ? ['--ignoreDeprecations', '6.0'] : [];
    const r = run(project, process.execPath, [memory(), tsc, ...old, '--noEmit', '--incremental', 'false', '--composite', 'false', '--pretty', 'false', '-p', path.basename(c)], { cwd: dir });
    if (r.error || r.signal) { trouble.push(`${c}: ${stopped(r)}`); continue; }
    const all = [...(r.stdout ?? '').matchAll(/^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/gm)].map((m) => ({ file: path.relative(project, path.resolve(dir, m[1])).split(path.sep).join('/'), line: Number(m[2]), rule: m[3], says: m[4].slice(0, 300), tool: 'TypeScript' }));
    const missing = all.filter((e) => /^TS(2307|2792|7016|5\d\d\d)$/.test(e.rule));
    // Without a package or a built part, hundreds of errors follow that are none.
    if (missing.length) { trouble.push(`${c}: ${missing[0].rule.startsWith('TS5') ? `its settings do not fit (${missing[0].says.slice(0, 80)})` : `${missing.length} imports lead to packages or parts that are not installed or built`}`); continue; }
    places.push(...all.filter((e) => folder(c) === '.' || e.file.startsWith(`${folder(c)}/`)));
  }
  return { types: places, tool: trouble.length === configs.length ? not('TypeScript', what, trouble.slice(0, 3).join('; ')) : done('TypeScript', what, places.length, trouble.slice(0, 4).join('; ')) };
}

// Knip follows imports from the places it knows as a start. A browser, a settings file or a person can start a file too, and
// then Knip calls it unused. So "unused" is said only when nothing we can find starts it; the rest is "not sure", with why.
const LOCKED_FILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock|.*\.(lock|map|snap|svg))$/;
const SAYS = /\.(json[c5]?|ya?ml|toml|html?|sh|bash|css|s[ac]ss|xml|plist)$|(^|\/)([^/]*\.config\.[cm]?[jt]s|Dockerfile|Makefile|Procfile|\.husky\/[^/]+|\.[\w-]+rc(\.[cm]?js)?|webpack[^/]*\.[cm]?js|(build|vite|rollup|esbuild|gulp|manifest)[^/]*\.[cm]?[jt]s)$/;
const BY_HAND = /(^|\/)(scripts?|tools?|bin|hooks|\.claude|\.husky|examples?|e2e|tests?|__tests__)\//;
export function sortUnused(project, map, files, packages) {
  const text = (f) => { try { return fs.statSync(path.join(project, f)).size > 1_000_000 ? '' : fs.readFileSync(path.join(project, f), 'utf8'); } catch { return ''; } };
  const all = map.files.map((f) => f.path);
  const homes = all.filter((f) => /(^|\/)package\.json$/.test(f)).map(folder).sort((a, b) => b.length - a.length);
  const partOf = (f) => homes.find((h) => h === '.' || f.startsWith(`${h}/`)) ?? '.';
  const listed = new Set(files);
  const code = new Map();
  for (const f of map.files) if (f.language && /\.[cm]?[jt]sx?$/.test(f.path)) code.set(partOf(f.path), [...(code.get(partOf(f.path)) ?? []), f.path]);
  // A part of which a large share is "unused": its start was not found, so nothing about it is sure.
  const lost = new Set([...code].filter(([, l]) => { const n = l.filter((f) => listed.has(f)).length; return n >= 3 && n / l.length >= 0.3; }).map(([h]) => h));
  const says = [...new Set([...all.filter((f) => SAYS.test(f) && !LOCKED_FILE.test(f)), '.claude/settings.json', '.claude/settings.local.json'])].map((f) => [f, text(f)]).filter(([, t]) => t);
  const why = new Map();
  for (const f of files) {
    const own = partOf(f) === '.' ? f : f.slice(partOf(f).length + 1);
    const short = own.replace(/\.[^./]+$/, '');
    const names = [path.posix.basename(f), own, ...(short.includes('/') ? [short] : [])];
    const by = says.find(([s, t]) => s !== f && (partOf(s) === partOf(f) || partOf(s) === '.') && names.some((n) => t.includes(n)));
    if (by) why.set(f, `named in ${by[0]}`);
    else if (BY_HAND.test(f) || /^[^/]+\.[cm]?js$/.test(f) || text(f).startsWith('#!')) why.set(f, 'a person or another program can start it');
    else if (lost.has(partOf(f))) why.set(f, 'most of this part was called unused, so the tool did not see how it starts');
  }
  // What a file of unknown use asks for is of unknown use too.
  const uses = new Map(map.files.map((f) => [f.path, (f.imports ?? []).map((i) => i.resolved).filter(Boolean)]));
  for (const todo = [...why.keys()]; todo.length;) { const f = todo.pop(); for (const u of uses.get(f) ?? []) if (listed.has(u) && !why.has(u)) { why.set(u, `used by ${f}`); todo.push(u); } }
  const asked = (name, home) => {
    const inside = (f) => partOf(f) === home || home === '.';
    const by = map.files.find((f) => inside(f.path) && (f.imports ?? []).some((i) => i.spec === name || i.spec?.startsWith(`${name}/`)));
    if (by) return `used by ${by.path}`;
    if (lost.has(home)) return 'the tool did not see how this part starts';
    const cut = (f, t) => { if (!/(^|\/)package\.json$/.test(f)) return t; try { const { dependencies, devDependencies, peerDependencies, optionalDependencies, ...rest } = JSON.parse(t); return JSON.stringify(rest); } catch { return t; } };
    const said = says.find(([f, t]) => inside(f) && cut(f, t).includes(name));
    return said ? `named in ${said[0]}` : null;
  };
  const sorted = packages.map((p) => ({ ...p, why: asked(p.name, folder(p.file)) }));
  return {
    files: files.filter((f) => !why.has(f)), packages: sorted.filter((p) => !p.why).map(({ name, file }) => ({ name, file })),
    not_sure: { files: files.filter((f) => why.has(f)).map((f) => ({ file: f, why: why.get(f) })), packages: sorted.filter((p) => p.why) },
  };
}

function unused(project, map) {
  const what = 'files and packages that nothing uses';
  if (!names(map, /(^|\/)package\.json$/).includes('package.json')) return {};
  if (!installed(project, '.')) return { tool: not('Knip', what, 'the packages of the project are not installed') };
  if (!locked(project)) return { tool: not('Knip', what, UNLOCKED) };
  const r = run(project, process.execPath, [path.join(toolsDir(), 'node_modules/knip/bin/knip.js'), '--reporter', 'json', '--no-exit-code', '--no-progress'], {});
  let report; try { report = JSON.parse(r.stdout); } catch { return { tool: not('Knip', what, stopped(r)) }; }
  const files = report.issues.flatMap((i) => (i.files?.length ? [i.file] : [])).concat(report.files ?? []);
  const packages = report.issues.flatMap((i) => (i.dependencies ?? []).map((d) => ({ name: d.name, file: i.file })));
  const sorted = sortUnused(project, map, files, packages);
  return { unused: sorted, tool: done('Knip', what, sorted.files.length + sorted.packages.length) };
}

const roots = (list) => list.filter((f) => !list.some((g) => g !== f && (folder(g) === '.' || folder(f).startsWith(`${folder(g)}/`))));
function rust(project, map) {
  const what = 'mistakes in Rust';
  const at = roots(names(map, /(^|\/)Cargo\.toml$/));
  if (!at.length) return {};
  if (!locked(project)) return { tool: not('Clippy', what, UNLOCKED) };
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-rust-'));
  const places = [];
  const trouble = [];
  try {
    for (const f of at) {
      const dir = path.join(project, folder(f));
      const r = run(project, 'cargo', ['clippy', '--workspace', '--offline', '--locked', '--message-format', 'json', '--', '-A', 'clippy::all', '-W', 'clippy::correctness', '-W', 'clippy::suspicious'], { cwd: dir, env: { CARGO_TARGET_DIR: target }, minutes: 15 });
      if (r.status !== 0) { trouble.push(`${f}: ${/no matching package|failed to (load|download|get)|--offline|--locked/.test(r.stderr ?? '') ? 'its packages are not on this computer' : /no such command/.test(r.stderr ?? '') ? 'Clippy is not installed' : stopped(r)}`); continue; }
      for (const l of r.stdout.split('\n')) { let m; try { m = JSON.parse(l); } catch { continue; } const s = m.message?.spans?.find((x) => x.is_primary); if (m.reason === 'compiler-message' && s && m.message.code?.code.startsWith('clippy::')) places.push({ file: path.relative(project, path.resolve(dir, s.file_name)).split(path.sep).join('/'), line: s.line_start, rule: m.message.code.code, says: m.message.message, tool: 'Clippy' }); }
    }
  } finally { fs.rmSync(target, { recursive: true, force: true }); }
  return { places, tool: trouble.length === at.length ? not('Clippy', what, trouble.slice(0, 3).join('; ')) : done('Clippy', what, places.length, trouble.join('; ')) };
}

function go(project, map) {
  const what = 'mistakes in Go';
  const at = names(map, /(^|\/)go\.mod$/);
  if (!at.length) return {};
  const places = [];
  const trouble = [];
  for (const f of at) {
    const dir = path.join(project, folder(f));
    const r = run(project, 'go', ['vet', './...'], { cwd: dir, env: { GOFLAGS: '-mod=readonly', GOPROXY: 'off' }, minutes: 10 });
    const found = [...(r.stderr ?? '').matchAll(/^(?:vet: )?(\S+?\.go):(\d+):\d+: (.*)$/gm)].filter((m) => !/no required module|module lookup disabled|could not import|cannot find/.test(m[3]));
    const absent = /module lookup disabled|no required module|cannot find module|is not in std|dial tcp|\[setup failed\]/.test(r.stderr ?? '');
    if (absent || (r.status !== 0 && !found.length)) { trouble.push(`${f}: ${absent ? 'its packages are not on this computer' : stopped(r)}`); continue; }
    for (const m of found) places.push({ file: path.relative(project, path.resolve(dir, m[1])).split(path.sep).join('/'), line: Number(m[2]), rule: 'vet', says: m[3], tool: 'go vet' });
  }
  return { places, tool: trouble.length === at.length ? not('go vet', what, trouble.slice(0, 3).join('; ')) : done('go vet', what, places.length, trouble.join('; ')) };
}

function python(project, map) {
  const what = 'sure mistakes in Python';
  const files = names(map, /\.py$/);
  if (!files.length) return {};
  if (!program('ruff')) return { tool: not('Ruff', what, 'it is not installed') };
  const r = run(project, program('ruff'), ['check', '--isolated', '--no-cache', '--exit-zero', '--output-format', 'json', '--select', 'E9,F63,F7,F82,PLE,B006,B023', '.']);
  let list; try { list = JSON.parse(r.stdout); } catch { return { tool: not('Ruff', what, stopped(r)) }; }
  const places = list.map((x) => ({ file: path.relative(project, x.filename).split(path.sep).join('/'), line: x.location.row, rule: x.code ?? 'syntax', says: x.message, tool: 'Ruff' }));
  return { places, tool: done('Ruff', what, places.length) };
}

// ---------- all of them ----------
const quoteOf = (project, p) => { try { return fs.readFileSync(path.join(project, p.file), 'utf8').split('\n')[p.line - 1].trim().slice(0, 200); } catch { return ''; } };
const PER_AGENT = 40;
export async function check(project, map = buildMap(project)) {
  makeFolder(project);
  const file = path.join(folderOf(project), 'checks.json');
  const configs = names(map, /(^|\/)tsconfig\.json$/);
  const all = [await unsafePackages(project, map), forgottenWaits(project, configs), types(project, configs), unused(project, map), rust(project, map), go(project, map), python(project, map)];
  const tested = new Set(map.files.map((f) => f.path));
  const places = all.flatMap((x) => x.places ?? []).filter((p) => tested.has(p.file)).map((p) => ({ ...p, quote: quoteOf(project, p) }));
  // What the AI said about the same line of an earlier run stays, also what it answered while the tools ran.
  takeVerdicts(project);
  const before = readJson(file);
  const keyOf = (p) => [p.tool, p.rule, p.file, p.quote].join('\0');
  const said = new Map((before?.places ?? []).filter((p) => p.verdict).map((p) => [keyOf(p), p]));
  places.forEach((p) => { p.id = `T${crypto.createHash('sha256').update([keyOf(p), p.line].join('\0')).digest('hex').slice(0, 8)}`; // from the report, so a late answer never lands on another one
    const o = said.get(keyOf(p)); if (o) Object.assign(p, { verdict: o.verdict, harm: o.harm, reason: o.reason }); });
  const result = { when: new Date().toISOString(), tools: all.map((x) => x.tool).filter(Boolean), packages: all.flatMap((x) => x.packages ?? []), places, types: all.flatMap((x) => x.types ?? []), unused: all.find((x) => x.unused)?.unused ?? { files: [], packages: [] } };
  saveJson(file, result);
  toCheck(project, result);
  return result;
}
// The places go to a second AI (agents/problem-checker.md), because two of three such reports are harmless.
function toCheck(project, result) {
  const work = path.join(folderOf(project), 'work');
  fs.mkdirSync(work, { recursive: true });
  for (const f of fs.readdirSync(work)) if (/^tool-(check|verdict)-\d+\.json$/.test(f)) fs.rmSync(path.join(work, f));
  const open = result.places.filter((p) => !p.verdict);
  for (let i = 0; i * PER_AGENT < open.length; i += 1) saveJson(path.join(work, `tool-check-${i + 1}.json`), open.slice(i * PER_AGENT, (i + 1) * PER_AGENT).map((p) => ({ id: p.id, title: p.says, file: p.file, line: p.line, quote: p.quote, found_by: `${p.tool}, rule ${p.rule}. A tool, not a person: many of these are harmless. Say what bad result a user, the owner or the data would get.` })));
}
export function takeVerdicts(project) {
  const work = path.join(folderOf(project), 'work');
  const file = path.join(folderOf(project), 'checks.json');
  const r = readJson(file);
  if (!r) return [];
  const lists = fs.readdirSync(work).map((f) => f.match(/^tool-check-(\d+)\.json$/)?.[1]).filter(Boolean).sort((a, b) => a - b);
  const open = [];
  for (const n of lists) {
    const got = json(path.join(work, `tool-verdict-${n}.json`));
    const by = new Map((Array.isArray(got) ? got : []).map((v) => [v.id, v]));
    const ids = json(path.join(work, `tool-check-${n}.json`)).map((p) => p.id);
    if (!ids.every((id) => ['confirmed', 'partly', 'wrong', 'cannot_tell'].includes(by.get(id)?.verdict))) { open.push(n); continue; }
    for (const p of r.places) if (by.has(p.id)) Object.assign(p, { verdict: by.get(p.id).verdict, harm: by.get(p.id).harm, reason: by.get(p.id).reason });
  }
  saveJson(file, r);
  return open;
}
// What the dashboard shows: a place counts as a problem only after the second AI.
export function checksNow(project) {
  const r = readJson(path.join(folderOf(project), 'checks.json'));
  if (!r) return null;
  const SURE = { confirmed: 'checked', partly: 'partly true', cannot_tell: 'not sure' };
  return { when: r.when, tools: r.tools, packages: r.packages, unused: r.unused, types: r.types.slice(0, 500), types_all: r.types.length, waiting: r.places.filter((p) => !p.verdict).length, harmless: r.places.filter((p) => p.verdict === 'wrong').length,
    problems: r.places.filter((p) => SURE[p.verdict]).map((p) => ({ id: p.id, title: p.says, file: p.file, line: p.line, harm: ['high', 'medium', 'low'].includes(p.harm) ? p.harm : 'low', sure: SURE[p.verdict], what_happens: p.reason ?? '', cause: p.quote, by: p.tool })) };
}
export const words = (r) => {
  const serious = r.packages.filter((p) => ['critical', 'high'].includes(p.level));
  const direct = serious.filter((p) => p.use === 'used directly');
  return [`${r.packages.length} packages have a known security problem; ${serious.length} are serious, and ${direct.length} of those are used directly${direct.length ? `: ${direct.slice(0, 8).map((p) => `${p.name} ${p.version}${p.fixed ? ` (repaired in ${p.fixed})` : ''}`).join(', ')}` : ''}`,
    ...r.tools.map((t) => `${t.tool} (${t.what}): ${t.state}${t.state === 'not checked' ? '' : `, ${t.found} found`}${t.why ? `. ${t.why}` : ''}`),
    ...(r.unused?.not_sure?.files.length || r.unused?.not_sure?.packages.length ? [`not sure if unused: ${r.unused.not_sure.files.length} files and ${r.unused.not_sure.packages.length} packages, because something else can start them. Say that nothing may be deleted from this list`] : [])];
};

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [command, ...rest] = process.argv.slice(2);
  const i = rest.indexOf('--said');
  const said = i < 0 ? '' : rest[i + 1];
  try {
    if (command === 'install') { const r = await install(said); console.log(`INSTALLED in ${r.dir}.${r.missing.length ? ` Not there: ${r.missing.join('; ')}. Tell the owner.` : ''}`); }
    else if (command === 'no') { choose('no', said); console.log('Noted. The free tools are not used and not asked about again.'); }
    else if (!command) throw new Error('Usage: checks.js install --said "WORDS" | no --said "WORDS" | PROJECT');
    else if (!ready()) throw new Error('The free tools are not installed. Ask the owner, then: checks.js install --said "THEIR WORDS"');
    else console.log(words(await check(fs.realpathSync(command))).join('\n'));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
