// screens.js: lists every screen of a project and says which app uses it. Used by the picture; no commands, no AI.
//
// A screen is a page a framework opens by its address, a component whose name ends in Screen or Page, or a component in a
// folder named screens, pages, views or scenes. "Used" means an app reaches it by following imports, name by name.

import fs from 'node:fs';
import path from 'node:path';
import { codeLanguage } from './inspect_project.js';
import { lineOf, readable } from './links.js';

const { posix } = path;
const JS = /\.[cm]?[jt]sx?$/;
const PREVIEW = /(^|\/)(stories|\.storybook)\/|\.(stories|story)\.[^/]+$/;
export const TEST = /(^|\/)(__tests__|__mocks__|tests?|e2e|stories|\.storybook)\/|\.(test|spec|stories|story|e2e|cy|mock)\.[^/]+$/;
const NAMED = /^[A-Z]\w*(Screen|Page|Scene)$/;
const FOLDER = /(^|\/)(screens|pages|views|scenes)\//;
// Files Next.js opens by itself that are not pages.
const NEXT_SPECIAL = /(^|\/)app\/(.*\/)?(layout|loading|error|not-found|global-error|template|default)\.[jt]sx?$/;
// MapScreen.web.tsx and MapScreen.ios.tsx are versions of MapScreen.tsx.
const plain = (file) => file.replace(/\.(web|native|ios|android)(?=\.[^.]+$)/, '');
const stem = (file) => posix.basename(plain(file)).replace(/\.[^.]+$/, '');

// What one file takes in and gives out, by name. `types` are left out: a type never shows a screen.
function readNames(text) {
  const { code, inText } = readable(text, false);
  const real = (pattern) => [...code.matchAll(pattern)].filter((m) => !inText[m.index]);
  const list = (inside) => inside.split(',').map((x) => x.trim()).filter((x) => x && !x.startsWith('type ')).map((x) => x.split(/\s+as\s+/)).map(([a, b]) => [a, b ?? a]);
  const out = { imports: [], reexports: new Map(), stars: [], locals: new Map(), uses: code };
  const binding = new Map(); // local name -> what it was imported as
  for (const m of real(/\bimport\s+(?!type\s+[\w{*])([^'"`;()]*?)\s*\bfrom\s*['"]([^'"\n]+)['"]/g)) {
    const [, clause, spec] = m;
    const star = clause.match(/\*\s*as\s+([\w$]+)/);
    const braces = clause.match(/\{([^}]*)\}/);
    const main = clause.replace(/\{[^}]*\}/, '').replace(/\*\s*as\s+[\w$]+/, '').replace(/,/g, '').trim();
    if (main) binding.set(main, { spec, name: 'default' });
    for (const [name, as] of list(braces?.[1] ?? '')) binding.set(as, { spec, name });
    if (star) {
      // import * as UI: only the names that are really asked for, UI.HomeScreen, or all of them when it is passed on whole.
      const names = [...code.matchAll(new RegExp(`\\b${star[1].replace(/\$/g, '\\$')}\\.([\\w$]+)`, 'g'))].map((x) => x[1]);
      const whole = [...code.matchAll(new RegExp(`\\b${star[1].replace(/\$/g, '\\$')}\\b(?!\\s*\\.)`, 'g'))].length > 1;
      for (const name of whole ? ['*'] : new Set(names)) out.imports.push({ spec, name });
    }
  }
  for (const m of real(/\bimport\s*['"]([^'"\n]+)['"]/g)) out.imports.push({ spec: m[1], name: null });
  for (const m of real(/(?<![.\w$])(?:import|require)\s*\(\s*['"]([^'"\n]+)['"]\s*,?\s*\)/g)) {
    // import('./x').then((m) => m.HomeScreen) asks for one name.
    const after = code.slice(m.index + m[0].length, m.index + m[0].length + 300);
    const then = after.match(/^\s*\)?\s*\.then\(\s*(?:async\s*)?(?:\(\s*([\w$]+)[^)]*\)|([\w$]+))\s*=>([^;]*)/);
    const then2 = after.match(/^\s*\.then\(\s*\(?\s*\{([^}]*)\}\s*\)?\s*=>/);
    const names = then ? [...then[3].matchAll(new RegExp(`\\b${then[1] ?? then[2]}\\.([\\w$]+)`, 'g'))].map((x) => x[1]) : then2 ? then2[1].split(',').map((x) => x.split(':')[0].trim()).filter(Boolean) : [];
    for (const name of names.length ? names : ['*']) out.imports.push({ spec: m[1], name });
  }
  for (const m of real(/\bexport\s*\*\s*(?:as\s+([\w$]+)\s*)?from\s*['"]([^'"\n]+)['"]/g)) {
    if (m[1]) out.reexports.set(m[1], { spec: m[2], name: '*' });
    else out.stars.push(m[2]);
  }
  for (const m of real(/\bexport\s*\{([^}]*)\}\s*from\s*['"]([^'"\n]+)['"]/g)) for (const [name, as] of list(m[1])) out.reexports.set(as, { spec: m[2], name });
  for (const m of real(/\bexport\s*\{([^}]*)\}(?!\s*from)/g)) {
    for (const [name, as] of list(m[1])) {
      const from = binding.get(name);
      // Imported only to be passed on: that does not use it.
      const seen = [...code.matchAll(new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))].filter((x) => !inText[x.index]).length;
      if (from && seen <= 2) { out.reexports.set(as, from); binding.delete(name); } else out.locals.set(as, { local: name, at: m.index });
    }
  }
  for (const m of real(/\bexport\s+(default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\s*\*?|class|const|let|var)\s+([\w$]+)/g)) out.locals.set(m[1] ? 'default' : m[2], { local: m[2], at: m.index + m[0].length });
  for (const m of real(/\bexport\s+default\s+(?!(?:async\s+)?function\b|class\b)/g)) {
    // export default Home, or wrapped: export default memo(Home), observer(Home)
    const word = code.slice(m.index + m[0].length).match(/^(?:[\w$.]+\s*\(\s*)*([A-Za-z_$][\w$]*)/)?.[1];
    out.locals.set('default', { local: word ?? 'default', at: m.index });
  }
  for (const m of real(/\bexport\s+default\s+(?:async\s+)?(?:function|class)\s*[({]/g)) out.locals.set('default', { local: 'default', at: m.index });
  for (const { spec, name } of binding.values()) out.imports.push({ spec, name });
  return out;
}

// The line where a component is written, not where it is exported.
function definedAt(code, local, fallback) {
  const m = code.match(new RegExp(`(?:function\\s*\\*?|class|const|let|var)\\s+${local.replace(/\$/g, '\\$')}(?![\\w$])`));
  return m ? m.index + m[0].length - local.length : fallback;
}

// The address of a page, when the framework of its package opens it by its place in the folders.
function addressOf(file, has, names) {
  const at = (folder) => file.match(new RegExp(`(?:^|/)(?:src/)?${folder}/(.*)\\.[^.]+$`))?.[1];
  const clean = (p) => `/${p.split('/').filter((x) => x && !/^\(.*\)$/.test(x) && x !== 'index').join('/')}`;
  const shows = names?.locals.has('default') || names?.reexports.has('default');
  if (has('next')) {
    if (/(^|\/)app\/(.*\/)?page\.(jsx?|tsx?|mdx)$/.test(file)) return clean(posix.dirname(at('app')).replace(/^\.$/, ''));
    const page = at('pages');
    if (page && shows && !/(^|\/)(_app|_document|_error|_middleware)$/.test(page) && !page.startsWith('api/')) return clean(page);
  }
  if (has('expo-router') && shows) {
    const page = at('app');
    if (page && !/(^|\/)(_layout|\+[\w-]+)$/.test(page)) return clean(page);
  }
  if ((has('@react-router/dev') || has('@remix-run/react') || has('@remix-run/dev')) && shows) {
    const page = at('app/routes');
    if (page && !/(^|\/)(_layout|layout)$/.test(page)) return page;
  }
  if (names?.uses.includes('createFileRoute(') && at('routes')) return clean(at('routes'));
  if (/(^|\/)routes\/(.*\/)?\+page\.svelte$/.test(file)) return clean(posix.dirname(at('routes')).replace(/^\.$/, ''));
  if (has('nuxt') && file.endsWith('.vue') && at('pages')) return clean(at('pages'));
  if (has('astro') && /\.(astro|mdx?)$/.test(file) && at('pages')) return clean(at('pages'));
  return null;
}

export function findScreens(project, map) {
  const notes = [];
  const read = (f) => fs.readFileSync(path.join(project, f), 'utf8');
  const entries = new Map(map.files.map((f) => [f.path, f]));
  const files = map.files.filter((f) => JS.test(f.path) && f.imports && !f.path.endsWith('.d.ts')).map((f) => f.path);
  const names = new Map(files.map((f) => [f, readNames(read(f))]));
  const to = new Map(files.map((f) => [f, new Map(entries.get(f).imports.filter((i) => i.resolved).map((i) => [i.spec, i.resolved]))]));

  const versions = new Map();
  for (const f of files) versions.set(plain(f), [...(versions.get(plain(f)) ?? []), f]);

  // The name of the screen a file in a screens folder holds, or null when it is a part of one: Login/Notice.tsx beside Login/index.tsx.
  const folderScreen = (file) => {
    const inside = file.match(/^(?:.*\/)?(?:screens|pages|views|scenes)\/(.*)$/)?.[1];
    if (!inside || /(^|\/)(components?|parts|hooks|utils?|lib|ui)\//.test(inside)) return null;
    const dir = posix.dirname(file);
    const own = posix.basename(dir);
    if (stem(file) === 'index') return inside.includes('/') ? own : null;
    if (!inside.includes('/') || stem(file) === own) return stem(file);
    const whole = ['index', own].some((n) => ['.tsx', '.jsx', '.js', '.ts'].some((e) => versions.has(`${dir}/${n}${e}`)));
    return whole ? null : stem(file);
  };

  // ---------- packages and apps ----------
  const packages = ['', ...(map.own_packages ?? [])].filter((d) => entries.has(posix.join(d, 'package.json'))).sort((a, b) => b.length - a.length);
  const manifest = new Map(packages.map((d) => {
    try { return [d, JSON.parse(read(posix.join(d, 'package.json')))]; } catch { return [d, {}]; }
  }));
  const packageOf = (file) => packages.find((d) => !d || file.startsWith(`${d}/`)) ?? '';
  const rootDeps = manifest.get('') ?? {};
  const has = (file) => (name) => [manifest.get(packageOf(file)) ?? {}, rootDeps].some((m) => m.dependencies?.[name] || m.devDependencies?.[name]);
  const usedByOther = new Set(files.filter((f) => !TEST.test(f)).flatMap((f) => [...to.get(f).values()].filter((t) => packageOf(t) !== packageOf(f)).map(packageOf)));

  // ---------- the screens ----------
  const screens = [];
  const roots = new Set();
  const addressed = (map.files.some((f) => /\.(vue|svelte|astro)$/.test(f.path)) ? map.files.map((f) => f.path) : files);
  for (const file of addressed) {
    if (TEST.test(file)) continue;
    const n = names.get(file);
    const address = addressOf(file, has(file), n);
    if (address !== null) {
      const d = n?.locals.get('default');
      screens.push({ name: address, file, line: d ? lineOf(read(file), definedAt(n.uses, d.local, d.at)) : 1, kind: 'opened by its address', status: 'used', used_by: [packageOf(file) || 'the app'] });
      roots.add(file);
      continue;
    }
    if (has(file)('next') && NEXT_SPECIAL.test(file)) {
      roots.add(file);
      continue;
    }
    if (!n || !/\.[jt]sx$|\.[cm]?js$/.test(file) || (plain(file) !== file && versions.has(plain(file)) && versions.get(plain(file)).includes(plain(file)))) continue;
    const seen = new Set();
    for (const [as, { local, at }] of n.locals) {
      const name = local !== 'default' ? local : stem(file) === 'index' ? posix.basename(posix.dirname(file)) : stem(file);
      const held = folderScreen(file);
      const inFolder = held !== null && (as === 'default' || name === held) && /^[A-Z]/.test(name);
      if (seen.has(name) || !(NAMED.test(name) || inFolder) || name === name.toUpperCase()) continue;
      seen.add(name);
      screens.push({ name, file, line: lineOf(read(file), definedAt(n.uses, local, at)), kind: 'component', exported: [...n.locals].filter(([, l]) => l.local === local).map(([k]) => k), local });
    }
  }
  // Languages whose links are not read: the screen is listed, its use is unknown.
  for (const { path: file } of map.files) {
    if (JS.test(file) || TEST.test(file) || roots.has(file) || !codeLanguage(file)) continue;
    const name = stem(file);
    const native = /\.(swift|kt|java|dart)$/.test(file) && /([a-z]|^)(Screen|Page|View|Activity|_screen|_page)$/.test(name);
    if (native || (/\.(vue|svelte|astro)$/.test(file) && (FOLDER.test(file) || NAMED.test(name)))) screens.push({ name, file, line: 1, kind: 'by its name', status: 'unknown', used_by: [] });
  }

  // ---------- where each app starts ----------
  const screenFiles = new Set(screens.map((s) => s.file));
  const imported = new Set(files.filter((f) => !TEST.test(f)).flatMap((f) => [...to.get(f).values()]));
  const code = files.filter((f) => !TEST.test(f));
  const hasCode = packages.filter((d) => code.some((f) => packageOf(f) === d));
  const isApp = (d) => {
    const m = manifest.get(d) ?? {};
    if (/(^|\/)apps?\//.test(`${d}/`) || hasCode.length === 1) return true;
    return !usedByOther.has(d) && !(m.main || m.module || m.exports);
  };
  const apps = hasCode.filter(isApp);
  // A project with small tools beside it: the top folder is the app, also when a tool imports from it.
  if (hasCode.includes('') && !apps.includes('') && screens.some((x) => packageOf(x.file) === '')) apps.push('');
  if (!packages.length) apps.push('');
  const starts = new Map(apps.map((d) => [d, code.filter((f) => packageOf(f) === d && (roots.has(f)
    // A file nothing imports starts something, unless it is itself a screen or an unused component.
    || (!imported.has(f) && !screenFiles.has(f) && (!/^[A-Z]/.test(posix.basename(f)) || /^(App|Root|Main)\b/.test(stem(f))))))]));

  // ---------- follow the imports, name by name ----------
  const everOpened = new Set();
  const follow = (from) => {
    const reached = new Set();
    const opened = new Set();
    const work = from.map((f) => [f, '*']);
    const gives = (file, name, seen = new Set()) => {
      const n = names.get(file);
      if (!n || seen.has(file)) return false;
      seen.add(file);
      return n.locals.has(name) || n.reexports.has(name) || (name !== 'default' && n.stars.some((s) => gives(to.get(file).get(s), name, seen)));
    };
    while (work.length) {
      const [file, name] = work.pop();
      const n = names.get(file);
      const key = `${file}\0${name}`;
      if (!n || reached.has(key)) continue;
      reached.add(key);
      const go = (spec, wanted) => { const t = to.get(file).get(spec); if (t) work.push([t, wanted]); };
      if (!opened.has(file)) {
        opened.add(file);
        everOpened.add(file);
        for (const v of versions.get(plain(file))) if (v !== file) work.push([v, name]);
        for (const i of n.imports) go(i.spec, i.name);
      }
      if (name === '*') {
        for (const k of n.locals.keys()) reached.add(`${file}\0${k}`);
        for (const r of n.reexports.values()) go(r.spec, r.name);
        for (const s of n.stars) go(s, '*');
      } else if (name && n.reexports.has(name)) go(n.reexports.get(name).spec, n.reexports.get(name).name);
      else if (name && !n.locals.has(name)) for (const s of n.stars) if (gives(to.get(file).get(s), name)) go(s, name);
    }
    // A screen also counts when another part of its own file, which is open, shows it.
    return (s) => s.exported.some((k) => reached.has(`${s.file}\0${k}`)) || (opened.has(s.file) && new RegExp(`<${s.local.replace(/\$/g, '\\$')}[\\s/>]`).test(names.get(s.file).uses) && [...names.get(s.file).locals.keys()].some((k) => !s.exported.includes(k) && reached.has(`${s.file}\0${k}`)));
  };
  // The component a page shows is that page, not a second screen.
  const shown = new Set([...roots].flatMap((f) => (names.get(f)?.imports ?? []).map((i) => `${to.get(f).get(i.spec)}\0${i.name}`)));
  for (let k = screens.length - 1; k >= 0; k -= 1) if (screens[k].exported?.some((x) => shown.has(`${screens[k].file}\0${x}`))) screens.splice(k, 1);
  const reach = [...starts].filter(([, list]) => list.length).map(([d, list]) => [d || 'the app', follow(list)]);
  // Which files a person can meet: here a file with a component that nothing imports starts nothing, unless a page address, a
  // name such as main.tsx, or a settings file says so.
  everOpened.clear();
  const settings = map.files.filter((f) => !f.not_read && /(^|\/)(package\.json|manifest[^/]*\.json|[^/]*\.config\.\w+|[^/]*\.html?)$/.test(f.path)).map((f) => read(f.path)).join('\n');
  const alone = (f) => /\.[jt]sx$/.test(f) && !roots.has(f) && !imported.has(f) && (names.get(f).locals.size || names.get(f).reexports.size)
    && !/^(main|index|app|_app|_document|page|root|entry.*|client|server|popup|options|background|content.*|side-?panel|renderer|preload|layout|template|loading|error|global-error|not-found|default|providers?)$/i.test(stem(f)) && !settings.includes(`/${posix.basename(f)}`);
  follow([...starts.values()].flat().filter((f) => !alone(f)));
  const opened = reach.length ? new Set(everOpened) : null;
  const inTests = follow(files.filter((f) => TEST.test(f) && !PREVIEW.test(f)));
  const inPreviews = follow(files.filter((f) => PREVIEW.test(f)));
  for (const s of screens.filter((x) => x.kind === 'component')) {
    s.used_by = reach.filter(([, uses]) => uses(s)).map(([d]) => d);
    s.status = s.used_by.length ? 'used' : !reach.length ? 'unknown' : inTests(s) ? 'tests only' : inPreviews(s) ? 'previews only' : 'not used';
    delete s.exported;
    delete s.local;
  }
  if (!reach.length && screens.some((s) => s.status === 'unknown' && s.kind === 'component')) notes.push('No app was found that starts these screens, so it is unknown which are used.');
  const unread = screens.filter((s) => s.kind === 'by its name').length;
  if (unread) notes.push(`${unread} screens are in a language whose links are not read, so it is unknown if they are used.`);
  const templates = map.files.filter((f) => /(^|\/)(templates|views)\/.*\.(html?|erb|jinja2?|twig|ejs|hbs|pug|cshtml|blade\.php)$/.test(f.path)).length;
  if (templates) notes.push(`${templates} page templates (such as .html files) are not followed, so screens made with them are not in this list.`);
  if (!screens.length && !templates) notes.push('No screen was recognized. That can mean there are none, or that this kind of project is not known yet.');
  screens.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const counts = { used: 0, 'not used': 0, 'tests only': 0, 'previews only': 0, unknown: 0 };
  for (const s of screens) counts[s.status] += 1;
  return { screens, counts, apps: reach.map(([d]) => d), notes, opened }; // opened: every file an app reaches from where it starts
}
