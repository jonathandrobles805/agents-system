// The catalog of a project in Backstage's format (catalog-info.yaml): one entry for each app, package, group of APIs and
// database, never for each file. Owners are never made up: "unknown" until the owner of the project says who.
// Usage: node catalog.js PROJECT_FOLDER OUTPUT_FILE [--owner NAME=OWNER ...] [--remove NAME ...]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildMap, codeLanguage } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { TEST } from './screens.js';

const { posix } = path;
const PACKAGE_FILE = /(^|\/)(package\.json|pyproject\.toml|go\.mod|Cargo\.toml|composer\.json|Gemfile|pom\.xml|build\.gradle(\.kts)?|pubspec\.yaml|mix\.exs)$/;
const FROM = 'zi-platform/from'; // the folder an entry comes from; it also marks the entries this script made
const STATE = 'zi-platform/state';

// Backstage allows letters, digits, - _ . and 63 characters.
const clean = (name) => name.replace(/^@/, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^[-_.]+/, '').slice(0, 63).replace(/[-_.]+$/, '') || 'part';

export function partsOf(project, map) {
  const code = map.files.filter((f) => codeLanguage(f.path) && !TEST.test(f.path));
  const dirs = [...new Set(map.files.filter((f) => PACKAGE_FILE.test(f.path) && !/(^|\/)(node_modules|examples?|fixtures?|templates?|tests?|__tests__)\//.test(f.path)).map((f) => posix.dirname(f.path)))]
    .filter((d) => d !== '.').sort((a, b) => b.length - a.length);
  const home = (file) => dirs.find((d) => file.startsWith(`${d}/`)) ?? '.';
  const files = new Map();
  for (const f of code) files.set(home(f.path), [...(files.get(home(f.path)) ?? []), f]);
  // The top folder is an entry of its own only when it holds real code, not just settings.
  const loose = (files.get('.') ?? []).filter((f) => f.path.includes('/') && !/^\.|(^|\/)(scripts?|config|docs?|tools?)\//.test(f.path));
  if (files.size > 1 && loose.length < 5) files.delete('.');
  return { files, home };
}

export function makeCatalog(project, map, inventory, name) {
  const { files, home } = partsOf(project, map);
  const items = (id) => inventory.sections.find((s) => s.id === id)?.items ?? [];
  const by = (id) => { const out = new Map(); for (const i of items(id)) if (files.has(home(i.file))) out.set(home(i.file), [...(out.get(home(i.file)) ?? []), i]); return out; };
  const [apis, tables, server] = [by('apis'), by('tables'), by('server')];
  const unread = inventory.sections.find((s) => s.id === 'apis')?.status === 'could not read';
  const system = clean(name);
  const taken = new Set();
  const called = new Map();
  const unique = (wish) => { let n = wish; for (let i = 2; taken.has(n.toLowerCase()); i += 1) n = `${wish.slice(0, 60)}-${i}`; taken.add(n.toLowerCase()); return n; };
  for (const dir of [...files.keys()].sort()) {
    let own = null;
    try { own = JSON.parse(fs.readFileSync(path.join(project, dir, 'package.json'), 'utf8')); } catch { /* another kind of package */ }
    called.set(dir, { name: unique(clean(own?.name ?? (dir === '.' ? name : dir))), json: own });
  }
  const entries = [{ kind: 'System', name: system, description: `The whole project: ${files.size} ${files.size === 1 ? 'part' : 'parts'}`, from: '.', spec: { owner: 'unknown' } }];
  for (const [dir, list] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const { name: id, json } = called.get(dir);
    const uses = (re) => Object.keys({ ...json?.dependencies, ...json?.devDependencies }).some((d) => re.test(d));
    const has = (re) => Object.keys(json?.dependencies ?? {}).some((d) => re.test(d));
    const pages = list.some((f) => /(^|\/)(app|pages|screens|routes|views)\/.*\.(tsx|jsx|vue|svelte)$/.test(f.path)) || map.files.some((f) => home(f.path) === dir && /(^|\/)index\.html$/.test(f.path));
    const type = has(/^(expo|react-native)$/) && pages ? 'mobile-app'
      : has(/^(next|nuxt|@remix-run\/.*|astro|gatsby)$/) || (pages && uses(/^(vite|react-scripts|@vitejs\/.*|@angular\/core)$/)) ? 'website'
        // Something that is started, and that nothing else can load, is a program of its own.
        : apis.has(dir) || (server.has(dir) && !json?.exports) || (json?.scripts?.start && !json.exports && !json.main && !json.bin) || (/(^|\/)(apps|services)\/[^/]+$/.test(dir) && !json?.exports && !json?.bin && !pages) ? 'service'
          : json?.bin ? 'command' : unread && !json ? 'unknown' : 'library';
    const dependsOn = new Set();
    for (const f of list) for (const i of f.imports ?? []) if (i.resolved && called.has(home(i.resolved)) && home(i.resolved) !== dir) dependsOn.add(`component:${called.get(home(i.resolved)).name}`);
    const provides = [];
    if (apis.has(dir)) {
      const all = apis.get(dir);
      const kindOf = (a) => (/GraphQL/.test(a.how ?? '') ? 'graphql' : a.how === 'tRPC' ? 'trpc' : 'http');
      for (const kind of [...new Set(all.map(kindOf))].sort()) {
        const some = all.filter((a) => kindOf(a) === kind);
        const api = unique(`${id.slice(0, 55)}-${kind}`);
        provides.push(api);
        entries.push({ kind: 'API', name: api, description: `${some.length} ${kind} ${some.length === 1 ? 'API' : 'APIs'}`, from: dir, spec: { type: kind, lifecycle: 'unknown', owner: 'unknown', system, definition: `${some.map((a) => `${a.name}  (${a.file}:${a.line})`).sort().join('\n')}\n` } });
      }
    }
    if (tables.has(dir)) {
      for (const how of [...new Set(tables.get(dir).map((t) => t.how ?? 'tables'))].sort()) {
        const n = tables.get(dir).filter((t) => (t.how ?? 'tables') === how).length;
        const db = unique(`${id.slice(0, 40)}-${clean(how).toLowerCase()}-db`);
        dependsOn.add(`resource:${db}`);
        entries.push({ kind: 'Resource', name: db, description: `${n} ${n === 1 ? 'table' : 'tables'}, described with ${how}`, from: dir, spec: { type: 'database', owner: 'unknown', system } });
      }
    }
    entries.push({ kind: 'Component', name: id, description: `${list.length} code ${list.length === 1 ? 'file' : 'files'} in ${dir === '.' ? 'the top folder' : dir}`, from: dir, spec: { type, lifecycle: 'unknown', owner: 'unknown', system, ...(provides.length ? { providesApis: provides } : {}), ...(dependsOn.size ? { dependsOn: [...dependsOn].sort() } : {}) } });
  }
  return entries;
}

// ---------- the file ----------
const text = (s) => JSON.stringify(s); // a JSON string is also a YAML string
const lines = (key, value, pad) => (Array.isArray(value) ? [`${pad}${key}:`, ...value.map((v) => `${pad}  - ${text(v)}`)]
  : value.includes('\n') ? [`${pad}${key}: |`, ...value.trimEnd().split('\n').map((l) => `${pad}  ${l}`)] : [`${pad}${key}: ${text(value)}`]);
const toYaml = (e) => ['apiVersion: backstage.io/v1alpha1', `kind: ${e.kind}`, 'metadata:', `  name: ${text(e.name)}`, `  description: ${text(e.description)}`, '  annotations:', `    ${FROM}: ${text(e.from)}`,
  ...(e.state ? [`    ${STATE}: ${text(e.state)}`] : []), 'spec:', ...Object.entries(e.spec).flatMap(([k, v]) => lines(k, v, '  '))].join('\n');

const scalar = (block, key) => {
  const raw = block.match(new RegExp(`^ +${key.replace('/', '\\/')}:[ \\t]*(.+?)[ \\t]*$`, 'm'))?.[1];
  if (raw === undefined) return undefined;
  if (raw.startsWith('"')) try { return JSON.parse(raw); } catch { return raw; }
  return raw.replace(/^'(.*)'$/, '$1').replace(/\s+#.*$/, '');
};
export const readBlocks = (file) => file.split(/^---[ \t]*$/m).map((b) => b.replace(/^(\s*#[^\n]*\n)+/, '').trim()).filter(Boolean).map((block) => {
  const spec = block.slice(block.search(/^spec:/m)).split(/^ {2}definition:/m)[0];
  return { block, kind: block.match(/^kind:\s*(\w+)/m)?.[1], name: scalar(block, 'name'), from: scalar(block, FROM), state: scalar(block, STATE), owner: scalar(spec, 'owner'), lifecycle: scalar(spec, 'lifecycle') };
});

// The new catalog on top of the old one. What a person decided stays; what is gone from the code is marked, never deleted.
export function updateCatalog(entries, old = '', { owners = {}, remove = [] } = {}) {
  const before = readBlocks(old);
  const id = (e) => `${e.kind}:${e.name}`.toLowerCase();
  const was = new Map(before.filter((b) => b.from !== undefined).map((b) => [id(b), b]));
  const report = { added: [], kept: [], gone: [], removed: [], not_ours: [], no_owner: [] };
  const out = [];
  // The owner of a part owns its APIs and its database too, unless someone says otherwise.
  const known = (e) => owners[e.name] ?? (was.get(id(e))?.owner === 'unknown' ? undefined : was.get(id(e))?.owner);
  const ofPart = new Map(entries.filter((e) => e.kind === 'Component').map((e) => [e.from, known(e)]));
  const wanted = new Map(entries.map((e) => [e, known(e) ?? (e.kind === 'API' || e.kind === 'Resource' ? ofPart.get(e.from) : undefined) ?? 'unknown']));
  for (const e of entries) {
    const b = was.get(id(e));
    was.delete(id(e));
    const spec = { ...e.spec, owner: wanted.get(e) };
    if (e.spec.lifecycle) spec.lifecycle = b?.lifecycle ?? e.spec.lifecycle;
    report[b ? 'kept' : 'added'].push(e.name);
    if (spec.owner === 'unknown' && (e.kind === 'Component' || e.kind === 'System')) report.no_owner.push(e.name);
    out.push(toYaml({ ...e, spec }));
  }
  for (const b of was.values()) {
    if (remove.includes(b.name)) { report.removed.push(b.name); continue; }
    report.gone.push(b.name);
    out.push(b.state ? b.block : b.block.replace(new RegExp(`^( +)${FROM}:.*$`, 'm'), (m, pad) => `${m}\n${pad}${STATE}: "no longer found in the code"`));
  }
  for (const b of before) if (b.from === undefined) { report.not_ours.push(b.name); out.push(b.block); }
  return { file: `# The catalog of this project, in Backstage's format. Owners and lifecycles can be changed here: they are kept.\n${out.join('\n---\n')}\n`, report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [project, target, ...rest] = process.argv.slice(2);
  if (!project || !target) { console.error('Usage: node catalog.js PROJECT_FOLDER OUTPUT_FILE [--owner NAME=OWNER ...] [--remove NAME ...]'); process.exit(1); }
  const owners = {};
  const remove = [];
  for (let i = 0; i < rest.length; i += 2) {
    if (rest[i] === '--owner' && rest[i + 1]?.includes('=')) { const at = rest[i + 1].indexOf('='); owners[rest[i + 1].slice(0, at)] = rest[i + 1].slice(at + 1); } else if (rest[i] === '--remove' && rest[i + 1]) remove.push(rest[i + 1]);
    else { console.error(`Not understood: ${rest[i]} ${rest[i + 1] ?? ''}`); process.exit(1); }
  }
  const map = buildMap(project);
  const inventory = takeInventory(project, map);
  const old = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  const { file, report } = updateCatalog(makeCatalog(project, map, inventory, path.basename(path.resolve(project))), old, { owners, remove });
  fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
  fs.writeFileSync(target, file);
  console.log(`Added ${report.added.length}, kept ${report.kept.length}, no longer in the code ${report.gone.length}, removed ${report.removed.length}, written by someone else ${report.not_ours.length}.`);
  for (const s of inventory.sections.filter((x) => ['apis', 'tables'].includes(x.id) && x.status === 'could not read')) console.log(`Could not read: ${s.title} (${s.why}). They are missing in this catalog.`);
  for (const s of inventory.sections) if (s.partly) console.log(`${s.title}: ${s.partly}.`);
  if (report.gone.length) console.log(`No longer in the code, delete only with a yes: ${report.gone.join(', ')}`);
  if (report.no_owner.length) console.log(`Ask who owns: ${report.no_owner.join(', ')}`);
}
