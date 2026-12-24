// What the dashboard's Project tab shows: one file, dashboard.json in the results folder. Everything in it is read from the
// code by scripts, or is a result that was already saved. No AI writes it.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { codeLanguage } from './inspect_project.js';
import { partsOf, readBlocks } from './catalog.js';
import { TEST } from './screens.js';
import { folderOf } from './store.js';

const json = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

// GitHub's CODEOWNERS and Google's OWNERS files, when the project has them.
export function ownersOf(project, files) {
  const rules = [];
  const read = (f) => fs.readFileSync(path.join(project, f), 'utf8').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
  const at = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'].find((f) => files.includes(f));
  if (at) for (const l of read(at)) {
    const [pattern, ...who] = l.split(/\s+/);
    if (!who.length) continue;
    const rooted = pattern.startsWith('/') || pattern.slice(0, -1).includes('/');
    const body = pattern.replace(/^\//, '').replace(/\/$/, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\0').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replaceAll('\0', '.*');
    rules.push([new RegExp(`${rooted ? '^' : '(^|/)'}${body}${pattern.endsWith('/') ? '/' : '(/|$)'}`), who.join(' ')]);
  }
  const folders = files.filter((f) => /(^|\/)OWNERS$/.test(f)).map((f) => [path.posix.dirname(f), read(f).filter((l) => /^[\w.+-]+(@[\w.-]+)?$/.test(l)).join(' ')]).filter(([, w]) => w).sort((a, b) => b[0].length - a[0].length);
  return (file) => rules.findLast(([re]) => re.test(file))?.[1] ?? folders.find(([d]) => d === '.' || file.startsWith(`${d}/`))?.[1] ?? null;
}

// What is on the disk and was not analysed, with the reason, so that no folder is missing without a word. Names only: no
// file is opened. Very big folders of tools are counted, not listed.
const TOOLS = { node_modules: 'installed packages', '.git': 'the history kept by git', '.pnpm-store': 'installed packages', '.yarn': 'files of yarn', '.venv': 'installed packages', venv: 'installed packages', __pycache__: 'files made by Python' };
const BUILT = /^(dist|build|out|target|coverage|\.next|\.nuxt|\.turbo|\.svelte-kit|storybook-static|\.cache)$/;
const LIST_AT_MOST = 3000;
const COUNT_AT_MOST = 50_000;
export function notAnalysed(project, map) {
  const kept = new Set(map.files.map((f) => f.path));
  const above = new Set(map.files.flatMap((f) => f.path.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))));
  const known = new Map((map.coverage?.left_out ?? []).map((l) => [l.path, l.why]));
  const out = [];
  const entries = (dir) => { try { return fs.readdirSync(path.join(project, dir), { withFileTypes: true }); } catch { return []; } };
  const inside = (dir) => {
    const list = [];
    const todo = [dir];
    while (todo.length && list.length <= COUNT_AT_MOST) for (const e of entries(todo.pop())) { const p = `${e.parentPath ? path.relative(project, e.parentPath).split(path.sep).join('/') : dir}/${e.name}`; if (e.isDirectory()) todo.push(p); else list.push(p); }
    return list;
  };
  const walk = (dir) => {
    for (const e of entries(dir)) {
      const p = dir ? `${dir}/${e.name}` : e.name;
      if (e.isSymbolicLink()) out.push({ path: p, role: 'outside', why: 'a shortcut to another place' });
      else if (!e.isDirectory()) { if (!kept.has(p)) out.push({ path: p, role: 'outside', why: known.get(p) ?? 'git ignores it' }); } else if (above.has(p)) walk(p);
      else {
        const why = p === 'zi-architecture' ? 'old results of this skill, not needed any more' : TOOLS[e.name] ?? (BUILT.test(e.name) ? 'built from the source' : known.get(p) ?? 'git ignores it');
        const list = inside(p);
        if (!list.length) continue;
        if (TOOLS[e.name] || list.length > LIST_AT_MOST) out.push({ path: p, role: 'closed', why, count: list.length, ...(list.length > COUNT_AT_MOST ? { more: true } : {}) });
        else for (const f of list) out.push({ path: f, role: 'outside', why });
      }
    }
  };
  walk('');
  return out;
}

const roleOf = (f) => (TEST.test(f) ? 'test' : /\.config\.\w+$|(^|\/)(package(-lock)?\.json|tsconfig[\w.-]*\.json|\.[\w.-]+|[\w-]+\.lock|pnpm-(lock|workspace)\.yaml)$/.test(f) ? 'settings' : codeLanguage(f) ? 'code' : /\.(mdx?|txt|rst)$/i.test(f) ? 'document' : 'other');

export function dashboardData(project, map, inventory, screens) {
  const dir = folderOf(project);
  const names = map.files.map((f) => f.path);
  const index = new Map(names.map((n, i) => [n, i]));
  const owner = ownersOf(project, names);
  const { home, files } = partsOf(project, map);
  const catalog = path.join(dir, 'catalog-info.yaml');
  const blocks = fs.existsSync(catalog) ? readBlocks(fs.readFileSync(catalog, 'utf8')).filter((b) => b.kind === 'Component' && b.from !== undefined && !b.state) : [];
  const typeOf = (b) => b.block.match(/^ {2}type: "([^"]+)"/m)?.[1] ?? 'unknown';
  const parts = [...files.keys()].sort().map((d) => { const b = blocks.find((x) => x.from === d); return { dir: d, name: b?.name ?? d, type: b ? typeOf(b) : 'unknown', owner: b?.owner && b.owner !== 'unknown' ? b.owner : null }; });
  const partAt = new Map(parts.map((p, i) => [p.dir, i]));
  const users = new Map();
  for (const f of map.files) for (const i of f.imports ?? []) if (i.resolved && i.resolved !== f.path) users.set(i.resolved, (users.get(i.resolved) ?? new Set()).add(f.path));
  const status = new Map(screens.map((s) => [s.file, s.status]));
  const problems = json(path.join(dir, 'problems.json'));
  const read = new Set(problems?.read ?? []);
  const left = new Set(problems?.left_out ?? []);
  const rows = map.files.map((f) => {
    const by = [...(users.get(f.path) ?? [])];
    return {
      path: f.path, part: partAt.get(home(f.path)) ?? -1, role: roleOf(f.path), lines: f.lines ?? 0, owner: owner(f.path),
      uses: [...new Set((f.imports ?? []).map((i) => i.resolved).filter((r) => r && r !== f.path && index.has(r)).map((r) => index.get(r)))],
      tests: by.filter((b) => TEST.test(b)).length,
      ...(status.has(f.path) ? { screen: status.get(f.path) } : {}), ...(f.not_read ? { closed: f.not_read } : {}),
      ai: read.has(f.path) ? 'read' : left.has(f.path) ? 'left out' : null,
    };
  });
  const discover = json(path.join(dir, 'discover.json'));
  const drop = new Set((discover?.same_problem ?? []).flatMap(([, ...rest]) => rest));
  const against = new Map((discover?.against_owner ?? []).map((a) => [a.id, a.proof?.[0]?.quote]));
  const git = (...a) => { try { return execFileSync('git', ['-C', project, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
  return {
    version: 1, name: path.basename(fs.realpathSync(project)), root: fs.realpathSync(project), made: new Date().toISOString(), branch: git('rev-parse', '--abbrev-ref', 'HEAD'), commit: git('rev-parse', '--short', 'HEAD'),
    parts, files: [...rows, ...notAnalysed(project, map).map((o) => ({ part: -1, lines: 0, owner: null, uses: [], tests: 0, ai: null, ...o }))],
    left_out: map.coverage?.left_out ?? [],
    problems: (problems?.problems ?? []).filter((p) => !drop.has(p.id)).map((p) => ({ ...p, ...(against.has(p.id) ? { against: against.get(p.id) } : {}) })),
    searched: Boolean(problems),
    counts: Object.fromEntries(inventory.sections.map((s) => [s.id, { title: s.title, n: s.items.length, status: s.status }])),
    screens: screens.length,
  };
}

export function writeDashboardData(project, map, inventory, screens) {
  const file = path.join(folderOf(project), 'dashboard.json');
  fs.writeFileSync(`${file}.new`, JSON.stringify(dashboardData(project, map, inventory, screens)));
  fs.renameSync(`${file}.new`, file);
}
