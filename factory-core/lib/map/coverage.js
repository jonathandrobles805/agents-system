// Gap 2: how well each file was read, and what that means for an answer.
//
// Every tracked file gets ONE read state on its map node:
//   precise     a compiler-grade index covered it (an imported index; none ships yet)
//   syntactic   an extractor ran on it (core's JS/TS/SQL/Prisma/env scanner, or a pack)
//   alias       a symlink to a mapped file of the repo (`link`), read as that file
//   data        JSON, YAML or TOML (configs, specs, locale files): read as text by
//               whoever needs it, never scanned for links of its own
//   text-only   no extractor, but it is valid text, so it can be searched
//   unread      nothing read it; `reason` says why
// Below syntactic always carries a `reason` from READ_REASONS. A syntactic file
// can also be `partial`: flags from PARTIAL_FLAGS say what could not be followed.
//
// A missing link in a file that was not read looks exactly like "no
// dependents". So answers carry a status built from these states, and CI
// fails when code is left unread without a written reason.

import { readFileSync } from 'node:fs';
import { matchesAny } from '../glob.js';
import { configPath, readJson } from '../repo.js';
import { suggestionFor } from './classify.js';
import { CODE_EXT } from './source.js';

export const READ_STATES = ['precise', 'syntactic', 'alias', 'data', 'text-only', 'unread'];
export const stronger = (a, b) => READ_STATES.indexOf(a) < READ_STATES.indexOf(b);
export const belowSyntactic = (state) => state === 'text-only' || state === 'unread';

export const READ_REASONS = [
  'no-extractor-for-language', // nothing reads this language yet
  'too-large', // over the byte cap
  'binary', // a NUL byte in the first 8 KB
  'unreadable', // the file system refused
  'invalid-utf8', // not valid UTF-8 text
  'extractor-error', // an extractor threw on this file
  'ignored-by-pattern', // sections.json "ignore"
  'vendored-proven', // evidence of third-party code (see classify.js)
  'minified', // minified output
  'compiled', // build output (a source-map comment)
  'disabled-by-attribute', // .gitattributes -factory-scan
  'secret-never-read', // real .env files and keys are never opened
  'not-a-regular-file', // a submodule, socket or similar
  'symlink-dir', // a link to a folder: never followed, its files are mapped where they live
];

// Reasons that are already evidence or a person's decision. Code left unread
// for any OTHER reason needs a written `coverage.allow` entry, or CI fails.
export const EXPLAINED_REASONS = new Set([
  'ignored-by-pattern',
  'vendored-proven',
  'minified',
  'compiled',
  'disabled-by-attribute',
  'secret-never-read',
  'symlink-dir',
]);

export const PARTIAL_FLAGS = [
  'dynamic-import', // import(x) / require(x) with a computed path
  'unresolved-import', // a relative import that names no file
  'unresolved-call', // a call whose target could not be named
  'ambiguous-call', // a call that fits too many targets to link
  'unknown-name', // a message or handler name built at runtime
];

// ---------- languages ----------
// A closed table. `code: false` only for formats that cannot hold links the map
// follows (docs, data, styles, assets). An unknown extension counts as code,
// so a new language shows up as unread instead of looking safe. The tables have
// no prototype, so a file named constructor.svg never reads Object.prototype.
const EXT = {
  __proto__: null,
  // core extractor
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  vue: 'vue', svelte: 'svelte', prisma: 'prisma', sql: 'sql',
  // code without an extractor yet
  go: 'go', py: 'python', pyi: 'python', rb: 'ruby', java: 'java', kt: 'kotlin', kts: 'kotlin',
  scala: 'scala', groovy: 'groovy', gradle: 'groovy', rs: 'rust', c: 'c', h: 'c', cc: 'cpp',
  cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', m: 'objective-c', mm: 'objective-c',
  cs: 'csharp', fs: 'fsharp', vb: 'vb', php: 'php', swift: 'swift', dart: 'dart', sol: 'solidity',
  vy: 'vyper', move: 'move', cairo: 'cairo', sh: 'shell', bash: 'shell', zsh: 'shell', fish: 'shell',
  ps1: 'powershell', lua: 'lua', ex: 'elixir', exs: 'elixir', erl: 'erlang', hs: 'haskell',
  clj: 'clojure', cljs: 'clojure', elm: 'elm', zig: 'zig', nim: 'nim', jl: 'julia', r: 'r',
  pl: 'perl', pm: 'perl', proto: 'protobuf', graphql: 'graphql', gql: 'graphql', tf: 'terraform',
  hcl: 'hcl', cue: 'cue', astro: 'astro', ipynb: 'jupyter',
};
const NOT_CODE_EXT = new Set([
  'md', 'mdx', 'markdown', 'txt', 'jsonl', 'ndjson', 'geojson', 'rst', 'adoc', 'json', 'jsonc', 'json5', 'tsbuildinfo', 'yaml', 'yml', 'toml', 'ini',
  'cfg', 'conf', 'xml', 'csv', 'tsv', 'lock', 'log', 'snap', 'html', 'htm', 'css', 'scss', 'sass',
  'less', 'styl', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'avif', 'tif', 'tiff',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp3', 'mp4', 'wav', 'webm', 'ogg', 'mov', 'zip', 'gz',
  'tgz', 'tar', '7z', 'pdf', 'map', 'wasm', 'po', 'pot', 'mo', 'properties', 'env', 'sum',
  'example', 'sample', 'template', 'editorconfig', 'gitignore', 'gitattributes', 'npmrc', 'nvmrc',
  'dockerignore', 'prettierignore', 'eslintignore', 'browserslistrc', 'gitkeep', 'keep', 'pem', 'key',
]);
const DATA_EXT = new Set(['json', 'jsonc', 'json5', 'yaml', 'yml', 'toml']);
const NAMES = { __proto__: null, dockerfile: 'docker', makefile: 'make', gemfile: 'ruby', rakefile: 'ruby', jenkinsfile: 'groovy', vagrantfile: 'ruby', justfile: 'just' };
const DOC_NAMES = /^(license|licence|copying|notice|authors|contributors|changelog|readme|codeowners|owners|procfile|version|go\.mod|go\.sum|go\.work|go\.work\.sum|cargo\.lock)(\..*)?$/;

export function languageOf(file) {
  const name = file.slice(file.lastIndexOf('/') + 1);
  const lower = name.toLowerCase();
  if (/^\.env\.(example|sample|template)$/.test(lower)) return { lang: 'env', code: true, extractor: 'core' };
  if (DOC_NAMES.test(lower) && !EXT[lower.slice(lower.lastIndexOf('.') + 1)]) return { lang: 'text', code: false, extractor: null };
  const named = NAMES[lower.replace(/\..*$/, '')] || (lower.endsWith('.dockerfile') && 'docker');
  if (named) return { lang: named, code: true, extractor: null };
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return { lang: 'unknown', code: true, extractor: null };
  const ext = lower.slice(dot + 1);
  if (dot === 0 && !EXT[ext]) return { lang: 'config', code: false, extractor: null }; // .prettierrc, .yarnrc ...
  if (EXT[ext]) return { lang: EXT[ext], code: true, extractor: CODE_EXT.test(lower) || ext === 'prisma' || ext === 'sql' ? 'core' : null };
  if (DATA_EXT.has(ext)) return { lang: ext, code: false, extractor: 'data' };
  if (NOT_CODE_EXT.has(ext) || /^(eslintrc|prettierrc|babelrc|stylelintrc|swcrc)/.test(ext)) return { lang: ext, code: false, extractor: null };
  return { lang: 'unknown', code: true, extractor: null };
}

// ---------- file content tests (byte limits only, never time limits) ----------
export const MAX_SCAN_BYTES = 1024 * 1024;
export const HEAD_BYTES = 8 * 1024;

export const isBinary = (buf) => buf.subarray(0, HEAD_BYTES).includes(0);

// Decodes UTF-8 or returns null. `partial` allows a cut multi-byte sequence at
// the end (a head read).
export function decodeUtf8(buf, partial = false) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf, { stream: partial });
  } catch {
    return null;
  }
}

// A file's text under the same limits as the core scanners, or null.
export function readText(abs) {
  try {
    const buf = readFileSync(abs);
    return buf.length > MAX_SCAN_BYTES || isBinary(buf) ? null : decodeUtf8(buf);
  } catch {
    return null;
  }
}

// ---------- settings: written reasons for unread code ----------
// factory/map/settings.json:
//   "coverage": { "allow": [{ "paths": ["pkg/**/*.go"], "reason": "checked by go vet" }] }
export function allowRules(settings) {
  const errors = [];
  const raw = settings.coverage?.allow;
  if (raw === undefined) return { rules: [], errors };
  if (!Array.isArray(raw)) return { rules: [], errors: ['settings.json: coverage.allow must be a list of { "paths": [...], "reason": "..." }'] };
  const rules = [];
  raw.forEach((r, i) => {
    const paths = typeof r?.paths === 'string' ? [r.paths] : r?.paths;
    if (!Array.isArray(paths) || !paths.length || !paths.every((p) => typeof p === 'string' && p)) {
      errors.push(`settings.json: coverage.allow[${i}] needs "paths": a list of path patterns`);
      return;
    }
    if (typeof r.reason !== 'string' || !r.reason.trim()) {
      errors.push(`settings.json: coverage.allow[${i}] needs a "reason": why this code may stay unread`);
      return;
    }
    rules.push({ paths, reason: r.reason });
  });
  return { rules, errors };
}

export const allowedBy = (rules, file) => rules.find((r) => matchesAny(file, r.paths));
export const isCode = (file) => languageOf(file).code;
export const reasonText = (n) => (n.reason === 'no-extractor-for-language' ? `${n.reason}: ${n.lang}` : n.reason);
export const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
export const countsRow = () => Object.fromEntries([...READ_STATES, 'partial'].map((s) => [s, 0]));

// ---------- the coverage report (factory/map/coverage.json) ----------
export function buildCoverage(map, ignored, settings) {
  const { rules } = allowRules(settings);
  const totals = countsRow();
  const bySection = {};
  const byLanguage = {};
  const byReason = {};
  const baseline = {};
  for (const [id, n] of Object.entries(map.nodes)) {
    if (n.kind !== 'file') continue;
    const sec = n.section || '(no section)';
    for (const row of [totals, (bySection[sec] ||= countsRow())]) {
      row[n.read]++;
      if (n.partial) row.partial++;
    }
    if (isCode(id)) {
      const lang = (byLanguage[n.lang] ||= {});
      lang[n.read] = (lang[n.read] || 0) + 1;
      // The ratchet: unread code per section that no written allow entry covers.
      if (belowSyntactic(n.read) && !allowedBy(rules, id)) baseline[sec] = (baseline[sec] || 0) + 1;
    }
    if (n.reason) byReason[n.reason] = (byReason[n.reason] || 0) + 1;
  }
  if (ignored.length) byReason['ignored-by-pattern'] = ignored.reduce((s, g) => s + g.count, 0);
  return {
    version: 1,
    totals,
    by_section: sortKeys(bySection),
    by_language: sortKeys(Object.fromEntries(Object.entries(byLanguage).map(([k, v]) => [k, sortKeys(v)]))),
    by_reason: sortKeys(byReason),
    unread_code_by_section: sortKeys(baseline),
    ignored,
  };
}

// Problems `factory map check` fails on: unread code without a reason, a rise
// past the baseline, bad allow entries, packs that failed.
// Code below syntactic with no evidence or written reason behind it.
export function unexplainedCode(map, rules) {
  return Object.entries(map.nodes)
    .filter(([id, n]) => n.kind === 'file' && belowSyntactic(n.read) && isCode(id) && !EXPLAINED_REASONS.has(n.reason) && !allowedBy(rules, id))
    .map(([id, n]) => ({ file: id, section: n.section || '(no section)', why: reasonText(n) }));
}

export function coverageProblems(map, coverage, baseline, settings) {
  const { rules, errors } = allowRules(settings);
  const problems = [...errors];
  const unexplained = Object.groupBy(unexplainedCode(map, rules), (u) => u.section);
  for (const [sec, list] of Object.entries(sortKeys(unexplained))) {
    const counts = {};
    for (const u of list) counts[u.why] = (counts[u.why] || 0) + 1;
    const summary = Object.entries(counts).sort().map(([k, n]) => `${k} ${n}`).join(', ');
    // One line per folder: a folder of scripts or Dockerfiles is one decision.
    const folders = Map.groupBy(list, (u) => u.file.slice(0, u.file.lastIndexOf('/') + 1));
    const line = ([dir, us]) => {
      const why = {};
      for (const u of us) why[u.why] = (why[u.why] || 0) + 1;
      return `\n           ${dir || './'}: ${us.length} file(s): ${us.map((u) => u.file.slice(dir.length)).sort().join(', ')} (${Object.entries(why).sort().map(([k, n]) => `${k} ${n}`).join(', ')})`;
    };
    const shown = [...folders].slice(0, 20).map(line).join('');
    const more = folders.size > 20 ? `\n           ... ${folders.size - 20} more folder(s) (factory map skips --json lists all)` : '';
    problems.push(
      `${sec}: ${list.length} code file(s) not read and no reason written (${summary}).${shown}${more}\n         Add a written reason to factory/map/settings.json: "coverage": { "allow": [{ "paths": ["..."], "reason": "..." }] }`,
    );
  }
  if (baseline) {
    const was = baseline.unread_code_by_section || {};
    const now = coverage.unread_code_by_section;
    for (const sec of Object.keys(now)) {
      if (now[sec] > (was[sec] || 0)) {
        problems.push(`${sec}: unread code rose from ${was[sec] || 0} to ${now[sec]} file(s) since the baseline. Add a written coverage.allow reason, or read the code.`);
      }
    }
  }
  for (const p of map.packs) {
    if (p.status === 'error') problems.push(`pack ${p.id}@${p.version} failed: ${p.error}. Its links are unknown.`);
  }
  return problems;
}

export function coverageFile(root) {
  return configPath(root, 'map', 'coverage.json');
}

// `factory map skips`: every file the map did not scan, with the reason and
// the evidence behind it, plus files scanned under suspicion (a folder name
// alone) with a paste-ready .gitattributes line.
const ev = (s) => s.evidence.map((e) => `${e.rule}: ${e.detail}`).join('; ');

export function listSkips(root, map, reason) {
  const skipped = [];
  const suspect = [];
  for (const [file, n] of Object.entries(map.nodes)) {
    if (n.kind !== 'file') continue;
    if (n.read === 'unread') skipped.push({ file, section: n.section, reason: n.reason, evidence: n.evidence || [] });
    if (n.tags?.includes('suspect-vendored')) suspect.push({ file, section: n.section, evidence: n.evidence || [], suggest: suggestionFor(file) });
  }
  for (const g of readJson(coverageFile(root))?.ignored || []) {
    for (const file of g.files) skipped.push({ file, section: null, reason: 'ignored-by-pattern', evidence: [{ rule: 'sections-ignore', detail: g.pattern }] });
  }
  const keep = (s) => !reason || s.reason === reason;
  const out = skipped.filter(keep).sort((a, b) => (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : a.file < b.file ? -1 : 1));
  const counts = {};
  for (const s of out) counts[s.reason] = (counts[s.reason] || 0) + 1;
  return { counts, skipped: out, suspect: reason ? [] : suspect };
}

export function formatSkips({ counts, skipped, suspect }) {
  const lines = [];
  if (!skipped.length) lines.push('No file was skipped.');
  let current = null;
  for (const s of skipped) {
    if (s.reason !== current) {
      current = s.reason;
      if (lines.length) lines.push('');
      lines.push(`${current} (${counts[current]})`);
    }
    lines.push(`  ${s.file}${s.evidence.length ? '  ' + ev(s) : ''}`);
  }
  if (suspect.length) {
    lines.push('', `Scanned but suspect: a folder name alone, no proof it is third-party (${suspect.length})`);
    for (const s of suspect) lines.push(`  ${s.file}  ${ev(s)}`);
    lines.push('  If a folder really is third-party code, add its line to .gitattributes:');
    for (const line of [...new Set(suspect.map((s) => s.suggest))].sort()) lines.push(`    ${line}`);
  }
  return lines.join('\n');
}
