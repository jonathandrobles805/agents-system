// Resolving imports the way Node and TypeScript do in real projects, not only
// "./relative" paths:
//   - workspace packages imported by name ("@acme/core/accounts/x")
//     using each package.json's "exports" map, or its folders when it has none
//   - "#subpath" imports from the importing package's "imports" map
//   - TypeScript "paths" from any tsconfig*.json (scoped to its folder)
//   - aliases from sections.json, and webpack/vite/rollup resolve.alias objects
//     whose values fold to a path (path.resolve(__dirname, 'src'), Vite's '/src')
//   - platform variants: "./storage" also links storage.web.ts, storage.electron.ts, ...
//   - Vite query suffixes ("./shader.frag?raw", "?url", "?worker") name the file before "?"
// Every resolver returns a LIST of files, because one import can point at
// several real files (one per platform or build condition).

import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { importTable, matchParen, pathFolder, repoPath, splitArgs } from './extract.js';
import { stripComments } from './source.js';

const EXT = ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte', '.json'];
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|json)$/;

// Strict JSON first (package.json must be strict). Only if that fails, read it
// as JSONC (tsconfig allows comments and trailing commas), stripping comments
// OUTSIDE strings only: "src/icons/*/*.tsx" inside a string is not a comment.
export function stripJsonc(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

function readJsonLoose(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    try {
      return JSON.parse(stripJsonc(text));
    } catch {
      return null;
    }
  }
}

// All string targets inside an exports/imports value, whatever the conditions.
export function targetsOf(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(targetsOf);
  if (value && typeof value === 'object') return Object.values(value).flatMap(targetsOf);
  return [];
}

// Match "subpath" against a map whose keys may contain one "*".
function matchMap(map, subpath) {
  if (!map || typeof map !== 'object') return [];
  if (map[subpath] !== undefined) return targetsOf(map[subpath]);
  let best = null;
  for (const key of Object.keys(map)) {
    const star = key.indexOf('*');
    if (star === -1) continue;
    const pre = key.slice(0, star);
    const post = key.slice(star + 1);
    if (subpath.startsWith(pre) && subpath.endsWith(post) && subpath.length >= pre.length + post.length) {
      if (!best || pre.length > best.pre.length) best = { key, pre, post };
    }
  }
  if (!best) return [];
  const middle = subpath.slice(best.pre.length, subpath.length - best.post.length);
  return targetsOf(map[best.key]).map((t) => t.split('*').join(middle));
}

// Platform and build variants, as used by bundlers and React Native:
// store.web.ts, store.electron.ts, index.native.tsx. Only these words count, so
// auth.service.ts or auth.controller.ts are never treated as variants of auth.
export const DEFAULT_PLATFORM_VARIANTS = [
  'web', 'browser', 'electron', 'renderer', 'node', 'server', 'client', 'worker',
  'native', 'ios', 'android', 'mobile', 'desktop', 'api', 'dom', 'edge', 'deno', 'bun',
];

export function createResolver(root, files, aliases = {}, platformVariants = DEFAULT_PLATFORM_VARIANTS) {
  const platformWords = new Set(platformVariants);
  const fileSet = new Set(files);

  // Variant index: "src/a/storage" -> ["src/a/storage.web.ts", "src/a/storage.electron.ts"]
  const variants = new Map();
  for (const f of files) {
    if (!CODE.test(f)) continue;
    const noExt = f.replace(/\.[^./]+$/, '');
    const m = /^(.*)\.([A-Za-z][\w-]*)$/.exec(noExt);
    if (m && platformWords.has(m[2])) {
      if (!variants.has(m[1])) variants.set(m[1], []);
      variants.get(m[1]).push(f);
    }
  }

  // Exact file for a path without extension, plus its platform variants.
  const files_for = (base) => {
    const out = new Set();
    const clean = posix.normalize(base).replace(/^\.\//, '').replace(/\/+$/, '');
    if (fileSet.has(clean)) out.add(clean);
    const stem = clean.replace(/\.(?:[cm]?[jt]sx?)$/, '');
    for (const ext of EXT) if (fileSet.has(stem + ext)) out.add(stem + ext);
    for (const v of variants.get(stem) || []) out.add(v);
    if (!out.size) {
      for (const ext of EXT) if (fileSet.has(`${stem}/index${ext}`)) out.add(`${stem}/index${ext}`);
      for (const v of variants.get(`${stem}/index`) || []) out.add(v);
    }
    // A target in a build folder (dist/, lib/ output) often mirrors src/.
    if (!out.size && /(^|\/)(dist|build|lib)\//.test(stem)) {
      return files_for(stem.replace(/(^|\/)(dist|build|lib)\//, '$1src/'));
    }
    return [...out];
  };

  // Packages: every package.json with a name.
  const packages = [];
  for (const f of files) {
    if (!f.endsWith('package.json')) continue;
    const pj = readJsonLoose(join(root, f));
    if (!pj) continue;
    const dir = f === 'package.json' ? '' : f.slice(0, -'/package.json'.length);
    packages.push({ dir, name: pj.name || null, exports: pj.exports, imports: pj.imports });
  }
  packages.sort((a, b) => b.dir.length - a.dir.length);
  const byName = new Map(packages.filter((p) => p.name).map((p) => [p.name, p]));
  const ownerPackage = (file) => packages.find((p) => p.dir === '' || file.startsWith(p.dir + '/'));

  const join2 = (dir, p) => (dir ? posix.join(dir, p) : posix.normalize(p));

  // TypeScript paths, scoped to the tsconfig's folder, with what it inherits
  // through "extends" (a relative file or a workspace package; one outside the
  // repository adds nothing). A later config overrides baseUrl and paths; paths
  // resolve from baseUrl, else from the folder of the config that set them.
  const configs = new Map(); // file -> { base, pathsDir, paths }
  const extendsFile = (from, spec) => {
    let p = spec.startsWith('.') ? posix.join(posix.dirname(from), spec) : null;
    if (!p) {
      const pkg = [...byName.values()].find((k) => spec === k.name || spec.startsWith(k.name + '/'));
      if (!pkg) return null;
      p = join2(pkg.dir, spec.slice(pkg.name.length + 1) || 'tsconfig.json');
    }
    return [p, `${p}.json`].find((c) => fileSet.has(c)) || null;
  };
  const tsconfig = (f) => {
    if (configs.has(f)) return configs.get(f);
    configs.set(f, {}); // a cycle adds nothing
    const cfg = readJsonLoose(join(root, f)) || {};
    const dir = posix.dirname(f) === '.' ? '' : posix.dirname(f);
    const out = {};
    for (const e of [cfg.extends].flat()) if (typeof e === 'string') Object.assign(out, tsconfig(extendsFile(f, e) || f));
    const co = cfg.compilerOptions || {};
    if (typeof co.baseUrl === 'string') out.base = join2(dir, co.baseUrl);
    if (co.paths) Object.assign(out, { paths: co.paths, pathsDir: dir });
    configs.set(f, out);
    return out;
  };
  const tsPaths = [];
  for (const f of files) {
    if (!/(^|\/)tsconfig[^/]*\.json$/.test(f)) continue;
    const { paths, base, pathsDir } = tsconfig(f);
    const dir = posix.dirname(f) === '.' ? '' : posix.dirname(f);
    if (paths) tsPaths.push({ dir, base: base ?? pathsDir, paths });
  }
  tsPaths.sort((a, b) => b.dir.length - a.dir.length);

  // Bundler aliases, scoped to the config's folder like tsconfig paths. A key
  // ending in $ matches only itself.
  const bundlerAliases = [];
  for (const f of files) {
    if (!/(?:^|\/)(?:webpack|vite|vitest|rollup)\b[^/]*\.[cm]?[jt]s$/.test(f)) continue;
    let code;
    try {
      code = stripComments(readFileSync(join(root, f), 'utf8'));
    } catch {
      continue;
    }
    const dir = posix.dirname(f) === '.' ? '' : posix.dirname(f);
    const fold = pathFolder(code, f, importTable(code), () => []);
    for (const m of code.matchAll(/\balias\s*:\s*\{/g)) {
      const open = m.index + m[0].length - 1;
      for (const { text } of splitArgs(code, open, matchParen(code, open))) {
        const e = /^(['"]?)([^'":\s]+)\1\s*:([\s\S]+)$/.exec(text);
        const v = e && fold(e[3]);
        if (typeof v !== 'string') continue;
        const target = repoPath(v) ?? (/vite/.test(posix.basename(f)) && v.startsWith('/') ? join2(dir, v.slice(1)) : null);
        if (target !== null) bundlerAliases.push({ dir, key: e[2].replace(/\$$/, ''), exact: e[2].endsWith('$'), target, from: f });
      }
    }
  }
  bundlerAliases.sort((a, b) => b.dir.length - a.dir.length || b.key.length - a.key.length);

  return function resolve(fromFile, query) {
    const spec = query.replace(/\?.*$/, '');
    // SvelteKit writes ./$types into .svelte-kit/ (svelte-kit sync): it is never
    // in the repository, so it stays unresolved, with the reason.
    if (spec === './$types') return Object.assign([], { reason: 'generated by SvelteKit into .svelte-kit/types (not in the repository)' });

    // 1. relative
    if (spec.startsWith('.')) return files_for(posix.join(posix.dirname(fromFile), spec));

    // 2. "#subpath" from the importing package
    if (spec.startsWith('#')) {
      const pkg = ownerPackage(fromFile);
      const hits = matchMap(pkg?.imports, spec).flatMap((t) => files_for(join2(pkg.dir, t)));
      if (hits.length) return [...new Set(hits)];
    }

    // 3. sections.json aliases
    for (const [prefix, target] of Object.entries(aliases)) {
      if (spec.startsWith(prefix)) {
        const hits = files_for(target + spec.slice(prefix.length));
        if (hits.length) return hits;
      }
    }

    for (const a of bundlerAliases) {
      if ((a.dir && !fromFile.startsWith(a.dir + '/')) || (spec !== a.key && (a.exact || !spec.startsWith(a.key + '/')))) continue;
      const hits = files_for(a.target + spec.slice(a.key.length));
      return hits.length ? hits : Object.assign([], { reason: `alias ${a.key} in ${a.from} names no file for this path` });
    }

    // 4. TypeScript paths (closest tsconfig that covers the importing file)
    for (const t of tsPaths) {
      if (t.dir && !fromFile.startsWith(t.dir + '/')) continue;
      const hits = matchMap(t.paths, spec).flatMap((p) => files_for(join2(t.base, p)));
      if (hits.length) return [...new Set(hits)];
    }

    // 5. workspace package by name
    const parts = spec.split('/');
    const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
    const pkg = byName.get(name);
    if (pkg) {
      const rest = spec.slice(name.length);
      const subpath = rest ? '.' + rest : '.';
      let hits = [];
      if (pkg.exports !== undefined) {
        const map = typeof pkg.exports === 'string' || Array.isArray(pkg.exports) || !Object.keys(pkg.exports).some((k) => k.startsWith('.'))
          ? { '.': pkg.exports }
          : pkg.exports;
        hits = matchMap(map, subpath).flatMap((t) => files_for(join2(pkg.dir, t)));
      }
      if (!hits.length) {
        const r = subpath === '.' ? 'index' : subpath.slice(2);
        hits = [...files_for(join2(pkg.dir, r)), ...files_for(join2(pkg.dir, 'src/' + r))];
      }
      if (hits.length) return [...new Set(hits)];
      return Object.assign([], { reason: `no file in workspace package ${name} matches this path` });
    }
    return [];
  };
}

// Jest-style manual mocks: dir/__mocks__/name.ts stands in for dir/name.ts.
export function mockTargets(files) {
  const fileSet = new Set(files);
  const pairs = [];
  for (const f of files) {
    const m = /^(.*?)(?:^|\/)__mocks__\/(.+)\.[^./]+$/.exec(f);
    if (!m) continue;
    const dir = f.slice(0, f.indexOf('__mocks__/'));
    const stem = dir + m[2];
    for (const ext of EXT) if (fileSet.has(stem + ext) && stem + ext !== f) pairs.push([f, stem + ext]);
  }
  return pairs;
}
