// Entry points: the separately running parts of an extension or Electron app,
// and the source files each one runs. A manifest names built files
// (`sw.js`, `popup.html`); each is traced to source through bundler entries
// (webpack `entry`, vite/rollup `input`, HtmlWebpackPlugin chunks), copied
// folders (CopyPlugin `from`), html <script> tags and importScripts(). A hop
// that cannot be followed is reported unresolved.

import { posix } from 'node:path';
import { callArgs, objectFields } from './names.js';

// `manifest.json`, `manifest.chrome.json`, or any JSON in a `manifest/` folder
// (`app/manifest/v3/_base.json`, merged at build time with its sibling overlays).
const MANIFEST = /(^|\/)manifest[^/]*\.json$|(^|\/)manifests?\/(?:[^/]+\/)*[^/]+\.json$/;
const CONFIG = /(^|\/)(?:webpack|vite|rollup)[\w.-]*\.[cm]?[jt]s$/;
const LIT = /(['"`])([^'"`\n]+)\1/g;

// Manifests (with manifest_version), then the overlays beside them: other
// JSON in the same folder that adds entries (`chrome.json` with a side panel).
export function manifests(ctx, overlays = false) {
  const found = [];
  for (const f of ctx.files) {
    if (!MANIFEST.test(f) || ctx.isTest?.(f)) continue;
    try {
      const text = ctx.read(f);
      const json = text && JSON.parse(text);
      if (json && typeof json === 'object') found.push({ file: f, text, json });
    } catch {
      // not JSON: not a manifest
    }
  }
  const out = found.filter((m) => m.json.manifest_version);
  const dirs = new Set(out.map((m) => posix.dirname(m.file)));
  return overlays ? [...out, ...found.filter((m) => !m.json.manifest_version && dirs.has(posix.dirname(m.file)))] : out;
}

// Built names each manifest declares: [{ runtime, name, at }].
function declared(m) {
  const list = [];
  const at = (name) => `${m.file}:${m.text.slice(0, Math.max(0, m.text.indexOf(JSON.stringify(name)))).split('\n').length}`;
  const add = (runtime, name) => {
    if (typeof name !== 'string' || /[*?]/.test(name) || !/\.(?:[cm]?[jt]sx?|html?)$/.test(name)) return;
    list.push({ runtime, name: name.replace(/^\.?\//, ''), at: at(name) });
  };
  const j = m.json;
  add('background', j.background?.service_worker);
  for (const s of j.background?.scripts || []) add('background', s);
  add('background', j.background?.page);
  for (const k of ['action', 'browser_action', 'page_action']) add('popup', j[k]?.default_popup);
  add('options', j.options_page);
  add('options', j.options_ui?.page);
  add('devtools', j.devtools_page);
  add('sidepanel', j.side_panel?.default_path);
  for (const c of j.content_scripts || []) for (const s of c.js || []) add('content', s);
  for (const w of j.web_accessible_resources || []) for (const r of typeof w === 'string' ? [w] : w.resources || []) add('web-accessible', r);
  return list;
}

// Literal bundler facts: entry name -> sources, html file -> { template, chunks }, copied folders.
function bundlers(S, files, has) {
  const entries = new Map();
  const html = new Map();
  const copies = [];
  const path = (config, lit) => {
    const clean = lit.replace(/^\.\//, '');
    const dir = posix.dirname(config);
    return [clean, posix.normalize(posix.join(dir, clean)), posix.normalize(posix.join(dir, '..', clean))].find(has);
  };
  const lastLit = (text) => [...text.matchAll(LIT)].at(-1)?.[2];
  for (const config of files.filter((f) => CONFIG.test(f))) {
    const s = S.src(config);
    for (const m of s.code.matchAll(/\b(?:entry|input)\s*:\s*\{/g)) {
      const open = m.index + m[0].length - 1;
      for (const f of objectFields(s.code.slice(open)) || []) {
        if (!f.key || !f.value) continue;
        const lit = /\bimport\s*:\s*[^,}]*?(['"`])([^'"`]+)\1/.exec(f.value)?.[2] ?? lastLit(f.value);
        const src = lit && path(config, lit);
        if (src) entries.set(f.key, [...(entries.get(f.key) || []), { file: src, at: `${config}:${s.lineOf(open + 1 + f.offset)}` }]);
      }
    }
    for (const m of s.code.matchAll(/\bnew\s+HtmlWebpackPlugin\s*\(\s*\{/g)) {
      const open = m.index + m[0].length - 1;
      const fields = new Map((objectFields(s.code.slice(open)) || []).map((f) => [f.key, f.value || '']));
      const filename = /^(['"`])([^'"`]+)\1$/.exec((fields.get('filename') || '').trim())?.[2];
      if (!filename) continue;
      const template = /^(['"`])([^'"`]+)\1$/.exec((fields.get('template') || '').trim())?.[2];
      html.set(filename.replace(/^\.?\//, ''), {
        template: template && path(config, template),
        chunks: [...(fields.get('chunks') || '').matchAll(LIT)].map((c) => c[2]),
        at: `${config}:${s.lineOf(m.index)}`,
      });
    }
    for (const m of s.code.matchAll(/\bnew\s+CopyPlugin\s*\(/g)) {
      const { args } = callArgs(s.code, m.index + m[0].length - 1);
      for (const f of (args[0]?.text || '').matchAll(/\bfrom\s*:\s*([^,}\n]+)/g)) {
        const lit = lastLit(f[1]);
        const dir = lit && [lit.replace(/^\.\//, ''), posix.join(posix.dirname(config), '..', lit)].map((d) => posix.normalize(d)).find((d) => files.some((x) => x.startsWith(d + '/')));
        if (dir) copies.push(dir);
      }
    }
  }
  return { entries, html, copies };
}

// { entries: [{ id, runtime, name }], declares, runs, unresolved, runtimeOf(file) }.
export function findEntries(ctx, S, files, importsOf) {
  const fileSet = new Set(ctx.files);
  const has = (f) => fileSet.has(f);
  const B = bundlers(S, files, has);
  const entries = new Map();
  const declares = [];
  const runs = [];
  const unresolved = [];
  const roots = []; // [{ file, at }] per declaration
  for (const m of manifests(ctx, true)) for (const d of declared(m)) roots.push({ ...d, from: m.file, base: posix.dirname(m.file) });
  // Pages by file name, for a built page named only by its name (`popup.html`
  // built from `app/html/ui/popup.html`).
  const pages = new Map();
  for (const f of ctx.files) if (/\.html?$/.test(f) && !ctx.isTest(f)) (pages.get(posix.basename(f)) || pages.set(posix.basename(f), []).get(posix.basename(f))).push(f);
  for (const f of files) {
    const s = S.src(f);
    if (!s.code.includes('createDocument')) continue;
    for (const m of s.code.matchAll(/\boffscreen\.createDocument\s*\(\s*\{[^}]*?\burl\s*:\s*(['"])([^'"]+)\1/g)) {
      roots.push({ runtime: 'offscreen', name: m[2].replace(/^\.?\//, ''), at: `${f}:${s.lineOf(m.index)}`, from: f, base: '' });
    }
  }

  const trace = (entry, name, base, at, depth, seen) => {
    const found = [];
    const h = B.html.get(name);
    if (h) {
      if (h.template) found.push({ file: h.template, at: h.at });
      for (const c of h.chunks) for (const e of B.entries.get(c) || []) found.push(e);
    }
    const stem = name.replace(/\.[cm]?js$/, '');
    if (stem !== name) for (const e of B.entries.get(posix.basename(stem)) || []) found.push(e);
    for (const dir of B.copies) if (has(`${dir}/${name}`)) found.push({ file: `${dir}/${name}`, at });
    // The name as written, from the folder it is declared in or any folder above
    // (`scripts/x.js` next to `app/manifest/v3/`), also as TypeScript source.
    const names = [name, ...(/\.js$/.test(name) ? [name.replace(/\.js$/, '.ts')] : [])];
    for (let dir = base; ; dir = posix.dirname(dir)) {
      for (const n of names) {
        const f = posix.normalize(posix.join(dir, n));
        if (has(f) && !found.some((x) => x.file === f)) found.push({ file: f, at });
      }
      if (dir === '.' || dir === '' || dir === '/') break;
    }
    if (!found.length && /\.html?$/.test(name)) {
      const same = pages.get(posix.basename(name)) || [];
      if (same.length > 1) {
        unresolved.push({ from: at.replace(/:\d+$/, ''), at, detail: `entry ${name}: ${same.length} files have that name (${same.slice(0, 3).join(', ')}), none chosen` });
        return true;
      }
      if (same.length) found.push({ file: same[0], at });
    }
    if (!found.length) return false;
    for (const { file, at: hop } of found) {
      if (seen.has(file)) continue;
      seen.add(file);
      runs.push({ file, entry, at: hop });
      if (depth > 4) continue;
      const text = /\.html?$/.test(file) ? ctx.read(file) : S.src(file)?.code;
      if (!text) continue;
      const lineAt = (i) => `${file}:${text.slice(0, i).split('\n').length}`;
      if (/\.html?$/.test(file)) {
        // Template includes (`<%~ include("html/partials/body.html") %>`) are part of the page.
        for (const m of text.matchAll(/\binclude\s*\(\s*["']([^"']+\.html?)["']/g)) {
          if (!trace(entry, m[1], posix.dirname(file), lineAt(m.index), depth + 1, seen)) unresolved.push({ from: file, at: lineAt(m.index), detail: `include ${m[1]}: no such file` });
        }
        for (const m of text.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
          const local = posix.normalize(posix.join(posix.dirname(file), m[1]));
          if (has(local)) trace(entry, local, '', lineAt(m.index), depth + 1, seen);
          else if (!trace(entry, m[1].replace(/^\.?\//, ''), base, lineAt(m.index), depth + 1, seen)) unresolved.push({ from: file, at: lineAt(m.index), detail: `script ${m[1]}: no source file or bundler entry found` });
        }
      } else {
        for (const m of text.matchAll(/\bimportScripts\s*\(([^)]*)\)/g)) {
          for (const l of m[1].matchAll(LIT)) {
            if (!trace(entry, l[2].replace(/^\.?\//, ''), base, lineAt(m.index), depth + 1, seen)) unresolved.push({ from: file, at: lineAt(m.index), detail: `importScripts ${l[2]}: no source file or bundler entry found` });
          }
        }
      }
    }
    return true;
  };
  for (const r of roots) {
    const id = `entry:${r.runtime}:${r.name}`;
    entries.set(id, { id, runtime: r.runtime, name: r.name });
    declares.push({ from: r.from, entry: id, at: r.at });
    if (!trace(id, r.name, r.base, r.at, 0, new Set())) unresolved.push({ from: r.from, at: r.at, detail: `entry ${r.name}: no source file or bundler entry found` });
  }

  // Which runtimes each file runs in: everything an entry's sources import.
  const runtimes = new Map();
  for (const e of entries.values()) {
    const queue = runs.filter((r) => r.entry === e.id).map((r) => r.file);
    const seen = new Set(queue);
    while (queue.length) {
      const f = queue.shift();
      if (!runtimes.has(f)) runtimes.set(f, new Set());
      runtimes.get(f).add(e.runtime);
      for (const t of importsOf(f)) if (!seen.has(t)) seen.add(t) && queue.push(t);
    }
  }
  return { entries: [...entries.values()], declares, runs, unresolved, runtimeOf: (f) => runtimes.get(f) };
}
