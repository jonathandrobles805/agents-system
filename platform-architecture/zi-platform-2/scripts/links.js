// links.js: finds which file uses which, for JavaScript, TypeScript and Python. Used by inspect_project.js; no commands.

import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';

const { posix } = path;
const BUILTINS = new Set(builtinModules);
export const JS_EXTENSIONS = ['.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.mts', '.cts'];

export const lineOf = (text, index) => text.slice(0, index).split('\n').length;

function packageName(spec) {
  if (spec.startsWith('node:') || BUILTINS.has(spec.split('/')[0])) return null;
  return spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
}

function candidatesFor(name) {
  const base = name.replace(/\?[\w&=,.-]*$/, ''); // './x.toml?raw': how to load it, not a part of the name
  const out = [base, ...JS_EXTENSIONS.map((e) => base + e), ...JS_EXTENSIONS.map((e) => posix.join(base, `index${e}`))];
  // TypeScript code imports './x.js' when the file on disk is './x.ts'.
  const m = base.match(/^(.*)\.(m|c)?jsx?$/);
  if (m) out.push(`${m[1]}.ts`, `${m[1]}.tsx`, `${m[1]}.mts`, `${m[1]}.cts`);
  out.push(`${base}.d.ts`);
  return out;
}

// The script of a page component (.vue, .svelte, .astro); everything else is made blank, so line numbers stay the same.
export function scriptOf(file, text) {
  const parts = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => [m.index + m[0].indexOf('>') + 1, m[1].length]);
  const front = file.endsWith('.astro') && text.match(/^\s*---\n([\s\S]*?)\n---/);
  if (front) parts.push([front[0].indexOf('---') + 3, front[1].length + 1]);
  let out = text.replace(/[^\n]/g, ' ');
  for (const [at, n] of parts) out = out.slice(0, at) + text.slice(at, at + n) + out.slice(at + n);
  return out;
}

export const resolveJs = (from, spec, files) => candidatesFor(posix.join(posix.dirname(from), spec)).find((c) => files.has(c)) ?? null;

// tsconfig files allow comments and trailing commas. Strings are skipped, so "**/*.ts" is not read as a comment.
function stripJsonComments(text) {
  const { code } = readable(text, false);
  return code.replace(/,(\s*[}\]])/g, '$1');
}

// How names lead to files: the short names in tsconfig.json or jsconfig.json, and the repository's own packages.
export function makeResolver(project, files) {
  const read = (file, clean = (t) => t) => {
    if (!files.has(file)) return null;
    try {
      return JSON.parse(clean(fs.readFileSync(path.join(project, file), 'utf8').replace(/^\uFEFF/, '')));
    } catch {
      console.error(`${file} could not be read; the names it defines are not used.`);
      return null;
    }
  };
  const find = (base) => candidatesFor(base).find((c) => files.has(c)) ?? null;
  const manifests = new Map();
  const own = new Map();
  for (const file of files) {
    if (posix.basename(file) !== 'package.json') continue;
    const json = read(file);
    if (!json) continue;
    manifests.set(posix.dirname(file), json);
    if (json.name) own.set(json.name, { dir: posix.dirname(file), json });
  }

  // Every path a value in "exports" or "imports" can lead to: a text, a list, or conditions such as { types, default }.
  const targets = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(targets) : []);
  // "main": "dist/index.js" is a built file that is not in the repository. Its source is normally in src/ or beside it.
  const source = (dir, target) => {
    const at = posix.join(dir, target);
    const inside = posix.relative(dir, at);
    const unbuilt = inside.replace(/^(dist|build|lib|out|es|esm|cjs)\//, '').replace(/\.d\.ts$|\.[cm]?[jt]sx?$/, '');
    return find(at) ?? (unbuilt === inside ? null : find(posix.join(dir, 'src', unbuilt)) ?? find(posix.join(dir, unbuilt)));
  };
  const fromTable = (table, key, dir) => {
    for (const [pattern, value] of Object.entries(table)) {
      const star = pattern.indexOf('*');
      const [head, tail] = star < 0 ? [pattern, ''] : [pattern.slice(0, star), pattern.slice(star + 1)];
      if (star < 0 ? key !== pattern : !(key.startsWith(head) && key.endsWith(tail) && key.length >= head.length + tail.length)) continue;
      const middle = star < 0 ? '' : key.slice(head.length, key.length - tail.length);
      for (const t of targets(value)) {
        const found = source(dir, t.replaceAll('*', middle));
        if (found) return found;
      }
    }
    return null;
  };
  const ownPackage = (spec) => {
    const name = packageName(spec);
    const pkg = name && own.get(name);
    if (!pkg) return null;
    const { dir, json } = pkg;
    const rest = spec.slice(name.length + 1);
    if (json.exports) {
      const single = typeof json.exports === 'string' || !Object.keys(json.exports)[0]?.startsWith('.');
      const found = fromTable(single ? { '.': json.exports } : json.exports, rest ? `./${rest}` : '.', dir);
      if (found) return found;
    }
    if (rest) return find(posix.join(dir, rest)) ?? find(posix.join(dir, 'src', rest));
    for (const entry of [json.source, json.main, json.module, json.types]) {
      const found = typeof entry === 'string' ? source(dir, entry) : null;
      if (found) return found;
    }
    return find(posix.join(dir, 'index')) ?? find(posix.join(dir, 'src', 'index'));
  };

  // The short names of one config, then those it takes over from "extends" and "references". Its own names come first.
  const load = (file, seen = new Set()) => {
    if (seen.has(file)) return [];
    seen.add(file);
    const json = read(file, stripJsonComments);
    if (!json) return [];
    const dir = posix.dirname(file);
    const options = json.compilerOptions ?? {};
    const base = posix.join(dir, options.baseUrl ?? '.');
    const names = Object.entries(options.paths ?? {}).map(([pattern, to]) => ({ prefix: pattern.replace(/\*$/, ''), wildcard: pattern.endsWith('*'), targets: to.map((t) => posix.join(base, t.replace(/\*$/, ''))) }));
    if (options.baseUrl) names.push({ prefix: '', wildcard: true, targets: [base] });
    for (const other of [...[json.extends ?? []].flat(), ...(json.references ?? []).map((x) => x.path)]) {
      if (typeof other !== 'string') continue;
      const pkg = packageName(other);
      const at = other.startsWith('.') ? posix.join(dir, other) : own.has(pkg) ? posix.join(own.get(pkg).dir, other.slice(pkg.length + 1)) : null;
      const found = at && [at, `${at}.json`, posix.join(at, 'tsconfig.json')].find((c) => files.has(c));
      if (found) names.push(...load(found, seen));
    }
    return names;
  };
  const configs = new Map();
  const namesFor = (dir) => {
    if (configs.has(dir)) return configs.get(dir);
    const file = ['tsconfig.json', 'jsconfig.json'].map((n) => posix.join(dir, n)).find((f) => files.has(f));
    const names = file ? load(file) : dir === '.' ? [] : namesFor(posix.dirname(dir));
    configs.set(dir, names);
    return names;
  };
  const manifestFor = (dir) => (manifests.has(dir) ? dir : dir === '.' ? null : manifestFor(posix.dirname(dir)));

  // A file; null when the name should lead to a file here but does not; undefined when it is not a name of this project.
  const resolve = (from, spec) => {
    const dir = posix.dirname(from);
    if (spec.startsWith('#')) {
      const at = manifestFor(dir);
      const table = at === null ? null : manifests.get(at).imports;
      if (table) return fromTable(table, spec, at);
    }
    let known = false;
    for (const n of namesFor(dir)) {
      if (n.wildcard ? !spec.startsWith(n.prefix) : spec !== n.prefix) continue;
      for (const target of n.targets) {
        const found = find(posix.join(target, n.wildcard ? spec.slice(n.prefix.length) : ''));
        if (found) return found;
      }
      if (n.prefix) known = true;
    }
    return ownPackage(spec) ?? (known && !own.has(packageName(spec)) ? null : undefined);
  };
  resolve.isOwn = (name) => own.has(name);
  return resolve;
}

// The same text with comments made blank, and a mark for each place that is inside a text (a string), so that an import
// written in a comment or a text is not taken for a real one. Positions and line numbers stay the same.
export function readable(text, python) {
  const out = text.split('');
  const inText = new Uint8Array(text.length);
  const skip = (from, closing) => { // the place where `closing` starts, passing over escaped characters
    let k = from;
    while (k < text.length && !text.startsWith(closing, k)) k += text[k] === '\\' ? 2 : 1;
    return Math.min(k, text.length);
  };
  const comment = (from, to) => {
    const end = to < 0 ? text.length : to;
    for (let k = from; k < end; k += 1) if (out[k] !== '\n') out[k] = ' ';
    return end;
  };
  const open = []; // for each `${` that is open: how many { inside it are open
  const template = (from) => { // from just after a ` or the } that closes ${
    let k = from;
    while (k < text.length && text[k] !== '`' && !text.startsWith('${', k)) k += text[k] === '\\' ? 2 : 1;
    inText.fill(1, from, k);
    if (text[k] !== '$') return k + 1;
    open.push(0);
    return k + 2;
  };
  let last = ''; // the last character that is not a space: tells a division from a regular expression
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const triple = python && (ch === '"' || ch === "'") && text.startsWith(ch.repeat(3), i);
    if (python ? ch === '#' : text.startsWith('//', i)) i = comment(i, text.indexOf('\n', i));
    else if (!python && text.startsWith('/*', i)) i = comment(i, text.indexOf('*/', i + 2) < 0 ? -1 : text.indexOf('*/', i + 2) + 2);
    else if (triple) {
      const end = skip(i + 3, ch.repeat(3));
      inText.fill(1, i + 1, end);
      i = end + 3;
    } else if (ch === '"' || ch === "'") {
      let end = i + 1;
      while (end < text.length && text[end] !== ch && text[end] !== '\n') end += text[end] === '\\' ? 2 : 1;
      // An apostrophe in the words of a page (Don't) has no partner on its line and opens nothing.
      const closed = text[end] === ch;
      if (closed) inText.fill(1, i + 1, end);
      i = closed ? end + 1 : i + 1;
      last = ch;
    } else if (!python && ch === '`') {
      i = template(i + 1);
      last = ch;
    } else if (!python && ch === '/' && /^$|[(,=:[!&|?{};+*%~^>-]/.test(last)) {
      let end = i + 1;
      let set = false;
      while (end < text.length && text[end] !== '\n' && (set || text[end] !== '/')) {
        if (text[end] === '[') set = true;
        else if (text[end] === ']') set = false;
        end += text[end] === '\\' ? 2 : 1;
      }
      const closed = text[end] === '/';
      if (closed) inText.fill(1, i, end);
      i = closed ? end + 1 : i + 1;
      last = ch;
    } else if (open.length && ch === '}' && open.at(-1) === 0) {
      open.pop();
      i = template(i + 1);
      last = '`';
    } else {
      if (open.length && ch === '{') open[open.length - 1] += 1;
      if (open.length && ch === '}') open[open.length - 1] -= 1;
      if (!/\s/.test(ch)) last = ch;
      i += 1;
    }
  }
  return { code: out.join(''), inText };
}

const JS_IMPORT = /(?<![.\w$])(?:import\b\s*(?:[^'"`;()]*?\bfrom\s*)?|export\s+(?:type\s+)?(?:\*(?:\s*as\s+[\w$]+)?|\{[^}]*\})\s*from\s*|require\s*\(\s*|import\s*\(\s*)['"]([^'"\n]+)['"]/g;

export function jsImports(file, text, files, resolve) {
  const found = [];
  const { code, inText } = readable(text, false);
  for (const m of code.matchAll(JS_IMPORT)) {
    if (inText[m.index]) continue;
    const spec = m[1];
    const item = { spec, line: lineOf(text, m.index) };
    if (spec.startsWith('.')) item.resolved = resolveJs(file, spec, files);
    else {
      const to = resolve(file, spec);
      const pkg = packageName(spec);
      if (to !== undefined) item.resolved = to;
      // An own package that was linked keeps its name, so the package list still shows it as used.
      if (pkg && to !== null && (to === undefined || resolve.isOwn(pkg))) item.package = pkg;
    }
    found.push(item);
  }
  return found;
}

// Folders Python imports from: the top of the project, and any folder that holds packages without being one (such as src/).
export function pythonRoots(files) {
  const roots = new Set(['.']);
  for (const f of files) {
    if (posix.basename(f) !== '__init__.py') continue;
    const above = posix.dirname(posix.dirname(f));
    if (!files.has(posix.join(above, '__init__.py'))) roots.add(above);
  }
  return [...roots].sort((a, b) => b.length - a.length);
}

const PY_IMPORT = /^[ \t]*(?:from[ \t]+([.\w]+)[ \t]+import[ \t]*(\([^)]*\)|(?:[^\n\\]|\\\r?\n)*)|import[ \t]+((?:[^\n\\]|\\\r?\n)*))/gm;

export function pyImports(file, text, files, roots) {
  const found = [];
  const { code, inText } = readable(text, true);
  const moduleAt = (base) => [`${base}.py`, posix.join(base, '__init__.py')].find((c) => files.has(c)) ?? null;
  const from = roots.filter((r) => r === '.' || file.startsWith(`${r}/`));
  for (const m of code.matchAll(PY_IMPORT)) {
    if (inText[m.index + m[0].search(/\S/)]) continue;
    const line = lineOf(text, m.index);
    const names = (m[2] ?? m[3]).replace(/[()\\]/g, ' ').split(';')[0].split(',').map((n) => n.trim().split(/\s+as\s+/)[0]).filter((n) => /^[\w.*]+$/.test(n));
    const absolute = (name) => from.map((r) => posix.join(r, name.replaceAll('.', '/')));
    if (m[3] !== undefined) {
      for (const spec of names) {
        const base = absolute(spec).find(moduleAt);
        found.push({ spec, line, ...(base ? { resolved: moduleAt(base) } : { package: spec.split('.')[0] }) });
      }
      continue;
    }
    const spec = m[1];
    const up = spec.match(/^\.*/)[0].length;
    const bases = up ? [posix.join(posix.dirname(file), '../'.repeat(up - 1), spec.slice(up).replaceAll('.', '/'))] : absolute(spec);
    const base = bases.find((b) => moduleAt(b) || names.some((n) => moduleAt(posix.join(b, n))));
    if (!base) {
      found.push({ spec, line, ...(up ? { resolved: null } : { package: spec.split('.')[0] }) });
      continue;
    }
    // "from shop import orders" uses shop/orders.py when that file exists. Any other name comes from the package itself.
    const modules = names.map((n) => moduleAt(posix.join(base, n)));
    for (const resolved of new Set(modules.filter(Boolean))) found.push({ spec, line, resolved });
    if (!names.length || modules.includes(null)) found.push({ spec, line, resolved: moduleAt(base) });
  }
  return found;
}
