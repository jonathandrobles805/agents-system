// What the dashboard's Project tab shows: one file, dashboard.json in the results folder. Everything in it is read from the
// code by scripts, or is a result that was already saved. No AI writes it.
import { purposes } from './purposes.js';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { codeLanguage } from './inspect_project.js';
import { KINDS } from './kinds.js';
import { partsOf, readBlocks } from './catalog.js';
import { TEST } from './screens.js';
import { statuses } from './reading_plan.js';
import { folderOf, readJson, saveFile } from './store.js';
import { answersOf, withAnswers } from './actions.js';
import { checksNow } from './checks.js';
import { checkCode, loadGuard } from './check_proof.js';
import { unclear } from './links_reading.js';
import { connect, joined } from './connections.js';

// The languages that names.js reads.
const READ_BY_NAMES = /^(ruby|php|go|rust|csharp|java|kotlin|scala|swift|dart|elixir|c|cpp)$/;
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
  // Another repository that is linked here (a submodule) is an empty folder until someone downloads it.
  let linked = [];
  try { linked = [...fs.readFileSync(path.join(project, '.gitmodules'), 'utf8').matchAll(/^\s*path\s*=\s*(.+?)\s*$/gm)].map((m) => m[1]); } catch { /* none */ }
  const locked = new Set();
  const entries = (dir) => { try { return fs.readdirSync(path.join(project, dir), { withFileTypes: true }); } catch { locked.add(dir); return []; } };
  const inside = (dir) => {
    const list = [];
    const todo = [dir];
    while (todo.length && list.length <= COUNT_AT_MOST) for (const e of entries(todo.pop())) { const p = `${e.parentPath ? path.relative(project, e.parentPath).split(path.sep).join('/') : dir}/${e.name}`; if (e.isDirectory()) todo.push(p); else list.push(p); }
    return list;
  };
  const noFiles = (p) => out.push({ path: p, role: 'closed', why: locked.has(p) ? 'this computer does not let us open it' : linked.some((l) => l === p || l.startsWith(`${p}/`)) ? 'another repository, linked here and not downloaded' : 'an empty folder', count: 0 });
  const empties = (dir) => { for (const e of entries(dir)) if (e.isDirectory()) { const p = `${dir}/${e.name}`; if (inside(p).length) empties(p); else noFiles(p); } };
  const walk = (dir) => {
    for (const e of entries(dir)) {
      const p = dir ? `${dir}/${e.name}` : e.name;
      if (e.isSymbolicLink()) out.push({ path: p, role: 'outside', why: 'a shortcut to another place' });
      else if (!e.isDirectory()) { if (!kept.has(p)) out.push({ path: p, role: 'outside', why: known.get(p) ?? 'git ignores it' }); } else if (above.has(p)) walk(p);
      else {
        const why = p === 'zi-architecture' ? 'old results of this skill, not needed any more' : TOOLS[e.name] ?? (BUILT.test(e.name) ? 'built from the source' : known.get(p) ?? 'git ignores it');
        const list = inside(p);
        if (!list.length) { noFiles(p); continue; }
        if (TOOLS[e.name] || list.length > LIST_AT_MOST) out.push({ path: p, role: 'closed', why, count: list.length, ...(list.length > COUNT_AT_MOST ? { more: true } : {}) });
        else { for (const f of list) out.push({ path: f, role: 'outside', why }); empties(p); }
      }
    }
  };
  walk('');
  return out;
}

// Is everything here, and only once? The disk is listed a second time by another tool (find), and git is asked too. Git
// alone is not enough: it does not name what the project ignores, nor empty folders. Null: no such tool on this computer.
export function completeness(project, shown) {
  const closed = shown.filter((f) => f.role === 'closed').map((f) => f.path);
  const skip = closed.flatMap((c, i) => [...(i ? ['-o'] : []), '-path', `./${c.replace(/[\\*?[\]]/g, '\\$&')}`]);
  const list = (...kind) => {
    const r = spawnSync('find', ['.', ...(skip.length ? ['(', ...skip, ')', '-prune', '-o'] : []), ...kind, '-print0'], { cwd: project, encoding: 'utf8', maxBuffer: 1_000_000_000 });
    return r.error || r.stdout === null ? null : r.stdout.split('\0').filter((p) => p && p !== '.').map((p) => p.slice(2).normalize('NFC'));
  };
  const files = list('!', '-type', 'd');
  const folders = list('-type', 'd');
  if (!files || !folders) return null;
  const count = new Map();
  for (const f of shown) { const p = f.path.normalize('NFC'); count.set(p, (count.get(p) ?? 0) + 1); }
  const above = new Set([...count.keys()].flatMap((f) => f.split('/').map((_, i, a) => a.slice(0, i + 1).join('/'))));
  const git = spawnSync('git', ['-C', project, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 500_000_000 });
  const tracked = git.status === 0 ? git.stdout.split('\0').filter(Boolean) : [];
  return {
    files: files.length, folders: folders.length + closed.length,
    missing: [...files.filter((f) => !count.has(f)), ...folders.filter((f) => !above.has(f))],
    twice: [...count].filter(([, n]) => n > 1).map(([f]) => f),
    deleted: tracked.filter((f) => !above.has(f.normalize('NFC')) && !closed.some((c) => f.startsWith(`${c}/`)) && !fs.existsSync(path.join(project, f))),
  };
}

// Kinds of files that need no explaining. Any other kind is named to the owner instead of being passed over.
const KNOWN = /\.(png|jpe?g|gif|svg|webp|avif|ico|icns|bmp|tiff?|psd|ai|fig|sketch|heic|woff2?|ttf|otf|eot|mp[34]|m4[av]|mov|webm|wav|ogg|pdf|docx?|xlsx?|pptx?|csv|tsv|zip|gz|tgz|tar|7z|jar|css|s[ac]ss|less|styl|html?|xml|xsd|xslt?|json[c5l]?|ya?ml|toml|ini|cfg|conf|config|properties|env|lock|sum|mod|txt|md|mdx|rst|adoc|po|pot|mo|strings|arb|snap|map|patch|diff|log|sh|bash|zsh|fish|bat|cmd|ps1|sql|prisma|graphqls?|gql|proto|ejs|hbs|mustache|pug|njk|liquid|j2|tmpl|tpl|twig|blade|erb|plist|entitlements|pbxproj|xc\w+|storyboard|xib|gradle|pro|keystore|jks|pem|crt|cer|key|pub|wasm|so|dylib|dll|exe|bin|db|sqlite3?|tf|tfvars|hcl|nix|mk|cmake|service|webmanifest|har|http|cast|gitkeep|keep|example|sample|template|dist|local|bak|orig)$/i;
export function unknownKinds(files) {
  const kinds = new Map();
  for (const f of files) {
    if (roleOf(f) !== 'other' || KNOWN.test(f)) continue;
    const kind = path.posix.extname(f) || path.posix.basename(f);
    if (!path.posix.extname(f) && /^(\..+|[A-Z][A-Z_-]+|Dockerfile|Makefile|Procfile|Caddyfile|Jenkinsfile|Brewfile|Vagrantfile|Justfile|justfile)$/.test(kind)) continue;
    kinds.set(kind, [...(kinds.get(kind) ?? []), f]);
  }
  return [...kinds].map(([kind, list]) => ({ kind, n: list.length, files: list })).sort((a, b) => b.n - a.n);
}

// The buttons and their APIs, with what the AI added. An answer without its line in the code is not used.
export function actionsNow(dir, project) {
  const r = json(path.join(dir, 'actions.json'));
  if (!r) return null;
  const guard = loadGuard(project);
  return withAnswers(r, answersOf(project), (x) => Boolean(x?.evidence) && !checkCode(project, { label: 'x', evidence: x.evidence }, new Map(), guard));
}
function actionsOf(dir, project) {
  const r = actionsNow(dir, project);
  if (!r) return null;
  return {
    totals: r.totals, count_differs: r.count_differs, not_followed: r.not_followed, checked: r.checked,
    unused: r.apis.filter((a) => !a.reached).map(({ name, file, line }) => ({ name, file, line })),
    list: r.actions.map((a) => ({ file: a.file, line: a.line, event: a.event, element: a.element ?? null, label: a.label ?? null, result: a.result, goes: a.goes, ...(a.no_copy ? { no_copy: true } : {}), ...(a.by_ai ? { by_ai: true } : {}),
      links: a.links.map((l) => ({ to: l.to, api: l.api, call: l.call, result: l.result, why: l.why, when: l.when, ...(l.reload ? { reload: true } : {}), steps: l.steps.map((s) => ({ name: s.name, file: s.file, line: s.line, by: s.by })), ...(l.ai ? { ai: l.ai } : {}) })),
      gaps: a.gaps.slice(0, 5).map((g) => ({ file: g.file, line: g.line, why: g.why, ...(g.ai ? { ai: g.ai } : {}) })) })),
  };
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
  const problems = readJson(path.join(dir, 'problems.json'));
  const reading = statuses(project, map);
  const sorted = readJson(path.join(dir, 'kinds.json')); // the groups of kinds.js, with the reason for each file
  const kinds = Object.fromEntries(Object.entries(sorted?.groups ?? {}).flatMap(([k, files]) => files.map((f) => [f, k])));
  for (const f of Object.keys(sorted?.not_sure ?? {})) kinds[f] = 'Not sure';
  const code = readJson(path.join(dir, 'code-links.json')); // which code uses which table, and which screen calls which address
  const parts3 = readJson(path.join(dir, 'features.json')); // the files by feature
  const drawings = readJson(path.join(dir, 'diagrams.json')); // step 4: C4 and UML
  const known = purposes(project, map, inventory, screens);
  const rows = map.files.map((f) => {
    const by = [...(users.get(f.path) ?? [])];
    return {
      path: f.path, part: partAt.get(home(f.path)) ?? -1, role: roleOf(f.path), lines: f.lines ?? 0, owner: owner(f.path),
      uses: [...new Set((f.imports ?? []).map((i) => i.resolved).filter((r) => r && r !== f.path && index.has(r)).map((r) => index.get(r)))],
      tests: by.filter((b) => TEST.test(b)).length,
      ...(known.has(f.path) ? { what: known.get(f.path).what, what_by: known.get(f.path).by } : {}),
      ...(status.has(f.path) ? { screen: status.get(f.path) } : {}), ...(f.not_read ? { closed: f.not_read } : {}),
      ...(kinds[f.path] ? { kind: kinds[f.path], kind_why: sorted.why[f.path], ...(sorted.by[f.path] ? { kind_by: sorted.by[f.path] } : {}), ...(sorted.not_sure[f.path] ? { kind_maybe: sorted.not_sure[f.path].suggest } : {}) } : {}),
      ai: reading.get(f.path)?.status ?? null, ...(reading.has(f.path) ? { ai_why: reading.get(f.path).why } : {}),
    };
  });
  const checks = checksNow(project);
  const discover = json(path.join(dir, 'discover.json'));
  const drop = new Set((discover?.same_problem ?? []).flatMap(([, ...rest]) => rest));
  const against = new Map((discover?.against_owner ?? []).map((a) => [a.id, a.proof?.[0]?.quote]));
  const scip = connect(project, map);
  const links = joined(map, scip?.failed ? null : scip);
  const git = (...a) => { try { return execFileSync('git', ['-C', project, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
  // Links of languages whose imports are not read (Ruby, PHP, Go, Rust, C# and others), pages, and what sends a request on.
  for (const l of code?.files ?? []) if (index.has(l.file) && index.has(l.to)) { const row = rows[index.get(l.file)], to = index.get(l.to); if (l.sure === 'best guess') { if (!row.uses.includes(to)) (row.maybe ??= []).push(to); } else if (!row.uses.includes(to)) row.uses.push(to); }
  for (const l of links.also) if (!rows[index.get(l.from)].uses.includes(index.get(l.to))) (rows[index.get(l.from)].also ??= []).push(index.get(l.to));
  const all = [...rows, ...notAnalysed(project, map).map((o) => ({ part: -1, lines: 0, owner: null, uses: [], tests: 0, ai: null, ...o }))];
  return {
    version: 1, name: path.basename(fs.realpathSync(project)), root: fs.realpathSync(project), made: new Date().toISOString(), branch: git('rev-parse', '--abbrev-ref', 'HEAD'), commit: git('rev-parse', '--short', 'HEAD'),
    ...(sorted ? { kinds: KINDS } : {}),
    parts, files: all, check: completeness(project, all), unknown: unknownKinds(names),
    links: { scip: scip ? scip.failed ? `failed: ${scip.failed}` : scip.version : null, read: scip?.read?.length ?? 0, not_read: scip?.not_read ?? [], imports: links.imports, compared: links.compared, confirmed: links.confirmed, also: links.also.length, nowhere: links.nowhere, unread: Object.fromEntries(Object.entries(map.coverage?.links_not_read ?? {}).filter(([k]) => !code || !READ_BY_NAMES.test(k))) },
    problems: [...(problems?.problems ?? []).filter((p) => !drop.has(p.id)).map((p) => ({ ...p, ...(p.holds_if ? { what_happens: `${p.what_happens} Only if: ${p.holds_if}` } : {}), ...(against.has(p.id) ? { against: against.get(p.id) } : {}) })), ...(checks?.problems ?? [])],
    ...(parts3 ? { features: parts3.features.map((f) => ({ name: f.name, ...(f.who ? { who: f.who } : {}), ...(f.what ? { what: f.what } : {}), ways: f.ways.map((id) => parts3.ways.find((w) => w.id === id)).filter(Boolean).map((w) => ({ kind: w.kind, name: w.name, file: w.file })), tables: f.tables.map((t) => t.table), files: f.files.filter((x) => index.has(x.file)).map((x) => ({ file: x.file, in: x.in, ...(x.by ? { from: x.by.file, line: x.by.line, how: x.by.how, ...(x.by.part ? { part: x.by.part } : {}) } : {}) })), ...(f.together ? { together: f.together.filter((x) => index.has(x.file)) } : {}) })), ...(parts3.together ? { together: Object.fromEntries(Object.entries(parts3.together).filter(([f]) => index.has(f)).map(([f, l]) => [f, l.filter((x) => index.has(x.file))])) } : {}), ...(parts3.history ? { history: parts3.history } : {}), feature_open: Object.entries(parts3.not_sure).filter(([f]) => index.has(f)).map(([file, x]) => ({ file, ...x })), features_named: parts3.named } : {}),
    ...(drawings ? { diagrams: { c4: drawings.c4, uml: drawings.uml } } : {}),
    // A link to a file that is gone since is left out; the count says how many.
    ...(code ? { tables: code.tables, table_uses: code.uses.filter((u) => index.has(u.file)).map(({ words, ...u }) => u), calls: code.calls.filter((x) => index.has(x.file) && index.has(x.to)), links_open: unclear(project, code).filter((x) => index.has(x.file)).map(({ what, file, line, name, options, why }) => ({ what, file, line, name, options: options.map((o) => o.to), ...(why ? { why } : {}) })), links_gone: [...code.uses, ...code.calls].filter((x) => !index.has(x.file) || (x.to && !index.has(x.to))).length } : {}),
    checks: checks ? { ...checks, problems: checks.problems.length } : null, searched: Boolean(problems), actions: actionsOf(dir, project),
    counts: Object.fromEntries(inventory.sections.map((s) => [s.id, { title: s.title, n: s.items.length, status: s.status }])),
    screens: screens.length,
  };
}

export function writeDashboardData(project, map, inventory, screens) {
  const file = path.join(folderOf(project), 'dashboard.json');
  const data = dashboardData(project, map, inventory, screens);
  saveFile(file, JSON.stringify(data));
  return data;
}
