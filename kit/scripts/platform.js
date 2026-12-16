#!/usr/bin/env node
// The platform rules: what a project is built on, what it needs, and the rules every agent follows (KIT-SPEC 10.15).
//
// docs/platform/PLATFORM.draft.md  written by /zi-platform
// docs/platform/PLATFORM.md        the approved copy; only `kit platform approve` (the owner) writes it
// docs/platform/platform.lock.json its hash and revision, the snapshot it was approved against, and the known debt
// docs/research/briefs/<slug>.md   a research brief; LOCKS.jsonl holds the hash each brief was locked at
//
//   platform.js scan [--json]                     what the repository shows: dependencies, schema, infrastructure
//   platform.js profile                           read-only SQL that counts rows, growth, blanks and duplicates; the owner runs it
//   platform.js reasoning                         checks the explanation that goes with the draft
//   platform.js validate [path]                   check a draft (or the approved file)
//   platform.js approve --by NAME [--accept-debt] the owner's yes: draft -> PLATFORM.md + lock
//   platform.js check                             the approved file is untouched and the code follows its rules
//   platform.js drift [--json]                    what changed since the approval (a report, never a failure)
//   platform.js rules [--json]                    the approved rules and needs
//   platform.js brief-new|brief-check|brief-lock SLUG [--amend "why"]
//   platform.js install-hook                      a git pre-commit hook that runs `check`
// Every command takes --repo R. Exit: 0 ok, 1 check failed or refused, 2 invalid document.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import * as K from './kitlib.js';
import { ArgumentParser } from './args.js';
import { depsAt } from './ci_dep_diff.js';

const DIR = 'docs/platform';
export const DRAFT = `${DIR}/PLATFORM.draft.md`;
export const REASONING = `${DIR}/REASONING.md`;
export const PLATFORM = `${DIR}/PLATFORM.md`;
export const LOCK = `${DIR}/platform.lock.json`;
export const BRIEFS = 'docs/research/briefs';
export const LOCKS = `${BRIEFS}/LOCKS.jsonl`;
/** Written only by this script, behind the owner's approval or a brief lock; hooks refuse any other write. */
export const PROTECTED = [PLATFORM, LOCK, LOCKS];
const NONE_YET = 'no platform rules yet; run /zi-platform';

const problem = (line, rule, message) => ({ line, rule, message });
const read = (p) => fs.readFileSync(p, 'utf8');
const clean = (s) => K.normalize(s).toLowerCase();
const bare = (s) => K.stripChars(s.trim(), '`').trim();
const ids = (s, letter) => [...s.matchAll(new RegExp(`\\b${letter}\\d+\\b`, 'g'))].map((m) => m[0]);
/** A section's bullets, each with its indented continuation lines joined on. */
const bulletsOf = (sec) => {
  const out = [];
  let open = false;
  for (const [n, t] of sec?.lines ?? []) {
    if (t.trimStart().startsWith('- ')) { out.push([n, t]); open = true; }
    else if (open && /^\s+\S/.test(t)) out[out.length - 1][1] += ` ${t.trim()}`;
    else open = false;
  }
  return out;
};
const isNone = (t) => /^-\s*none\.?\s*$/i.test(t.trim());
const exists = (root, rel) => K.isFile(path.join(root, rel));
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** SHA-256 of a document's text: line ends and trailing spaces do not count, so a CRLF checkout has the same hash. */
export function shaOf(text) {
  const norm = text.split(/\r\n|\r|\n/).map((l) => l.trimEnd()).join('\n').trim() + '\n';
  return crypto.createHash('sha256').update(norm).digest('hex');
}

// ---------------------------------------------------------------------------
// The project's files. A credential file is never opened.
// ---------------------------------------------------------------------------

const ENV_EXAMPLE = /(^|\/)\.env\.(example|sample|template)$/;

function secretFile(root) {
  const patterns = K.effectiveSecretPatterns(root);
  return (rel) => !ENV_EXAMPLE.test(rel) && (/(^|\/)\.env[^/]*$/.test(rel) || K.globMatch(rel, patterns) || K.globMatch(path.basename(rel), patterns));
}

/** Tracked and untracked files of the working tree, gitignored ones left out; no symlink, node_modules or credential file. */
export function projectFiles(root) {
  const secret = secretFile(root);
  const out = K.git(['ls-files', '-co', '--exclude-standard', '-z'], root).split('\0').filter(Boolean);
  return [...new Set(out)].filter((f) => {
    if (/(^|\/)node_modules\//.test(f) || secret(f)) return false;
    try {
      return fs.lstatSync(path.join(root, f)).isFile();
    } catch {
      return false; // deleted in the working tree
    }
  }).sort();
}

/** kitlib's globMatch, and `src/**\/x` also matches `src/x`, as everyone who writes it expects. */
const matches = (rel, globs) => K.globMatch(rel, [...globs, ...globs.filter((g) => g.includes('/**/')).map((g) => g.replaceAll('/**/', '/'))]);
const lineAt = (text, index) => text.slice(0, index).split('\n').length;
const lineWith = (text, part) => (text.includes(part) ? lineAt(text, text.indexOf(part)) : 1);

const MANIFESTS = ['package.json', 'pyproject.toml', 'requirements.txt', 'requirements-dev.txt', 'Pipfile', 'go.mod', 'Cargo.toml'];

/** The version package.json asks for, or null when the name is not one of its dependencies. */
function npmVersion(text, name) {
  try {
    const d = JSON.parse(text);
    for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) if (typeof d[k]?.[name] === 'string') return d[k][name];
  } catch {
    // depsAt read nothing from it either
  }
  return null;
}

/** Each manifest folder's dependencies (ci_dep_diff.depsAt), npm aliases (`"db": "npm:pg@8"`) under their real name too. */
function dependencies(root, files) {
  const dirs = new Map();
  for (const f of files) {
    if (!MANIFESTS.includes(path.posix.basename(f))) continue;
    const dir = path.posix.dirname(f);
    if (!dirs.has(dir)) dirs.set(dir, []);
    dirs.get(dir).push(f);
  }
  const out = [];
  for (const [dir, manifests] of dirs) {
    const texts = manifests.map((f) => [f, read(path.join(root, f))]);
    const names = new Set([...depsAt(path.join(root, dir), null)]);
    for (const [f, text] of texts) if (f.endsWith('package.json')) for (const m of text.matchAll(/"npm:(@?[^"@]+)/g)) names.add(m[1]);
    for (const name of names) {
      const [file, text] = texts.find(([, t]) => t.toLowerCase().includes(name.toLowerCase())) ?? texts[0];
      const quoted = text.includes(`"${name}"`) ? `"${name}"` : name;
      const version = file.endsWith('package.json') ? npmVersion(text, name) : null;
      // the dependency's own entry: a script may carry the package's name too ("test": …, "vitest": "vitest run")
      const entry = version === null ? null : K.splitlines(text).findLastIndex((l) => l.includes(`"${name}"`) && l.includes(JSON.stringify(version))) + 1;
      out.push({ name: name.toLowerCase(), file, line: entry || lineWith(text, quoted), version });
    }
  }
  for (const f of files) for (const [re, entry] of OTHER_MANIFESTS) {
    if (!re.test(f)) continue;
    const text = read(path.join(root, f));
    const seen = new Set();
    for (const m of text.matchAll(entry)) {
      const { name, version } = m.groups.group ? { name: `${m.groups.group}:${m.groups.name}`, version: m.groups.version } : m.groups;
      if (seen.has(name) || name.includes('${')) continue;
      seen.add(name);
      out.push({ name: name.toLowerCase(), file: f, line: lineAt(text, m.index), version: version && !version.includes('$') ? version : 'unstated' });
    }
  }
  return out;
}

/** Maven, Gradle and .NET manifests, read entry by entry; a Maven or Gradle package is `group:name`. */
const OTHER_MANIFESTS = [
  [/(?:^|\/)pom\.xml$/, /<dependency>\s*<groupId>(?<group>[^<]+)<\/groupId>\s*<artifactId>(?<name>[^<]+)<\/artifactId>(?:\s*<version>(?<version>[^<]+)<\/version>)?/g],
  [/(?:^|\/)build\.gradle(?:\.kts)?$/, /\b(?:implementation|api|compileOnly|runtimeOnly|testImplementation|annotationProcessor|kapt|ksp)\s*\(?\s*["'](?<group>[\w.-]+):(?<name>[\w.-]+)(?::(?<version>[^"'@]+))?/g],
  [/\.(?:cs|fs|vb)proj$/, /<PackageReference\s+Include="(?<name>[^"]+)"(?:\s+Version="(?<version>[^"]+)")?/g],
];

// ---------------------------------------------------------------------------
// Imports
// ---------------------------------------------------------------------------

const JS = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/;
const IMPORTS = [
  // import 'x' | import a from 'x' | export * from 'x' | import('x') | require('x') | require.resolve('x') | import a = require('x')
  [JS, /\b(?:from\s*|import\s*\(?\s*(?:\/\*[^\n]*?\*\/\s*)*|require(?:\.resolve)?\s*\(\s*)(['"`])([^'"`\n]+)\1/g, (m) => [m[2]]],
  [/\.pyi?$/, /^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import\b|import[ \t]+([^\n#;]+))/gm, (m) => (m[1] ? [m[1]] : m[2].split(',').map((x) => x.trim().split(/\s+/)[0]))],
  [/\.go$/, /^[ \t]*(?:import[ \t]+)?(?:[\w.]+[ \t]+)?"([^"\n]+)"/gm, (m) => [m[1]]],
  [/\.(?:java|kt|kts|scala|groovy)$/, /^[ \t]*import[ \t]+(?:static[ \t]+)?([\w.]+)/gm, (m) => [m[1]]],
  [/\.cs$/, /^[ \t]*(?:global[ \t]+)?using[ \t]+(?:static[ \t]+)?([A-Za-z_][\w.]*)[ \t]*;/gm, (m) => [m[1]]],
  [/\.rs$/, /^[ \t]*(?:pub[ \t]+)?(?:use[ \t]+(?:::)?|extern[ \t]+crate[ \t]+)(\w+)/gm, (m) => [m[1]]],
];

/**
 * Whether an import found at `at` (its opening quote) is only text: in a line comment, an inline block comment, or a
 * string or template that opens and closes on the same line. Judged on that one line and only when certain, because a
 * hidden import is worse than a false report: a string never holds its own quote, so text quoted with the import's
 * own quote mark is not around it, and code inside a template's `${…}` is code.
 */
function isText(src, at) {
  const start = src.lastIndexOf('\n', at - 1) + 1;
  const end = src.indexOf('\n', at) < 0 ? src.length : src.indexOf('\n', at);
  const own = src[at];
  for (let i = start; i < at; i++) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/' && src[i - 1] !== ':') return true;
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0 || e > end) continue; // `image/*` in JSX text opens nothing
      if (e > at) return true;
      i = e + 1;
    } else if ((c === "'" || c === '"' || c === '`') && src[i - 1] !== '\\') {
      let e = i + 1;
      while (e < end && src[e] !== c) e += src[e] === '\\' ? 2 : 1;
      if (e >= end) continue; // an apostrophe in JSX text
      if (e < at) { i = e; continue; }
      if (c === own) return false;
      const before = src.slice(i, at);
      return !(c === '`' && before.lastIndexOf('${') > before.lastIndexOf('}'));
    }
  }
  return false;
}

/** The modules a source file imports, with their lines. Text that is plainly a comment or a string does not count. */
export function importsOf(rel, text) {
  const kind = IMPORTS.find(([ext]) => ext.test(rel));
  if (!kind) return [];
  const js = JS.test(rel);
  // a comment block that starts its line is a comment, whatever it quotes
  const src = js ? text.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, (x) => x.replace(/[^\n]/g, ' ')) : text;
  if (js) return [...src.matchAll(kind[1])].map((m) => ({ name: m[2], at: m.index + m[0].length - 2 - m[2].length }))
    .filter((x) => !isText(src, x.at)).map((x) => ({ name: x.name, line: lineAt(src, x.at) }));
  // the line of the module's name, not of the statement: an `import {` list may span many lines
  return [...src.matchAll(kind[1])].flatMap((m) => kind[2](m).filter(Boolean).map((name) => ({ name, line: lineAt(src, m.index + Math.max(0, m[0].lastIndexOf(name))) })));
}

/** `pg` covers `pg` and `pg/lib/x`; `@aws-sdk/*` covers the scope; Python's `a.b` is part of `a`, Cargo's `a-b` is `a_b`. */
function isPackage(name, pkg) {
  const n = name.toLowerCase().replace(/^node:/, '');
  const p = pkg.toLowerCase().replace(/^node:/, '');
  if (p.includes('*')) return K.fnmatch(n, p);
  return n === p || n.startsWith(`${p}/`) || n.startsWith(`${p}.`) || n === p.replaceAll('-', '_');
}

// ---------------------------------------------------------------------------
// The platform document
// ---------------------------------------------------------------------------

const KINDS = {
  'forbid-dependency': { needs: ['packages'], may: [] },
  'require-dependency': { needs: ['packages'], may: [] },
  'forbid-import': { needs: ['packages'], may: ['except'] },
  'forbid-pattern': { needs: ['pattern', 'in'], may: ['except'] },
  'require-pattern': { needs: ['pattern', 'in'], may: [] },
};
const VERDICTS = ['fits', 'strained', 'does-not-fit', 'unknown'];
const SECTIONS = ['purpose', 'inventory', 'needs', 'fit', 'rules', 'checks', 'open questions'];
/** Hosts whose pages anyone can write: never the strong source a fit verdict rests on. */
const WEAK_HOST = /^https?:\/\/(?:[\w-]+\.)*(?:reddit\.com|quora\.com|stackoverflow\.com|stackexchange\.com|dev\.to|w3schools\.com|geeksforgeeks\.org|wikipedia\.org|x\.com|twitter\.com|youtube\.com)(?:[/:?#]|$)/i;
const NOT_A_PERSON = /^(?:claude|agent|assistant|ai|bot|llm|gpt|chatgpt|codex|copilot|gemini|cursor|subagent|researcher|planner|implementer|reviewer|tester|debugger|retro|spec-critic|system|root|admin|owner|human|user|me|name|your name|unknown|none|test)$|^(?:claude|chatgpt|gpt|codex|copilot|gemini)[\s-]*(?:code|opus|sonnet|haiku|fable|ai|agent|bot|assistant|[\d.]+)/i;
const isPerson = (s) => /\p{L}{2}/u.test(s) && !NOT_A_PERSON.test(s.trim());

/** The tables and checks of a platform document. `lines` as read; comments are stripped here. */
function parsePlatform(lines) {
  const doc = K.stripHtmlComments(lines);
  const sections = K.parseSections(doc);
  const rows = (name) => sections.get(name)?.tableRows() ?? [];
  const needs = rows('needs').map(([line, c]) => ({ line, cells: c.length, id: c[0], need: c[1] ?? '', value: c[2] ?? '', priority: /^\d+$/.test(c[3] ?? '') ? Number(c[3]) : null, source: c[4] ?? '', unknown: K.TAG_UNKNOWN.test(c[4] ?? '') }));
  const rules = rows('rules').map(([line, c]) => ({ line, cells: c.length, id: c[0], rule: c[1] ?? '', why: c[2] ?? '', serves: ids(c[3] ?? '', 'N'), enforced: c[4] ?? '' }));
  const sec = sections.get('checks');
  const fences = sec ? [...sec.text().matchAll(/^```json[ \t]*\n([\s\S]*?)^```[ \t]*$/gm)] : [];
  let checks = null;
  let checksError = fences.length === 1 ? null : `Checks needs exactly one \`\`\`json block, found ${fences.length}`;
  if (!checksError) {
    try {
      checks = JSON.parse(fences[0][1]);
      if (!Array.isArray(checks)) checksError = 'the json block must be an array of checks';
    } catch (e) {
      checksError = `the json block does not parse: ${e.message}`;
    }
  }
  return { doc, sections, rows, needs, rules, checks: checksError ? [] : checks, checksError };
}

/** Why an Evidence or Source cell is not evidence; [] when it is. Allowed: [verified], [measured], [human], [unknown]. */
function evidenceProblems(root, line, cell, { proposals = false } = {}) {
  const out = [];
  const tags = [...cell.matchAll(/\[(verified|measured|human|unknown|inferred|docs|proposed)\b((?:[^\][]|\[[^\][]*\])*)\]/g)];
  if (!tags.length) return [problem(line, 'platform-untagged', 'needs [verified: path:START-END], [measured: command => result], [human: Name YYYY-MM-DD] or [unknown]')];
  for (const m of tags) {
    const [tag, kind] = m;
    if (kind === 'inferred' || kind === 'docs') out.push(problem(line, 'platform-evidence', `${tag}: a fact about this system comes from its code, a measurement or a person, never an inference or a document about others`));
    else if (kind === 'proposed') {
      if (!proposals) out.push(problem(line, 'platform-evidence', `${tag}: only a need may carry a proposal, until the owner decides it`));
      else if (!/^\[proposed:\s*\S.*\]$/.test(tag)) out.push(problem(line, 'platform-evidence', `${tag} must read [proposed: where the number comes from]`));
    } else if (kind === 'measured' && !/^\[measured:\s*\S.*=>\s*\S.*\]$/.test(tag)) out.push(problem(line, 'platform-evidence', `${tag} must read [measured: command => result]`));
    else if (kind === 'human') {
      const h = /^\[human:\s*(.+?)\s+(\d{4}-\d{2}-\d{2})\]$/.exec(tag);
      if (!h || Number.isNaN(Date.parse(h[2]))) out.push(problem(line, 'platform-evidence', `${tag} must read [human: Name YYYY-MM-DD]`));
      else if (!isPerson(h[1])) out.push(problem(line, 'platform-evidence', `'${h[1]}' is not a person; only the human's own answer counts`));
    } else if (kind === 'verified') {
      const v = K.TAG_VERIFIED_LINES.exec(tag);
      if (!v) { out.push(problem(line, 'platform-evidence', `${tag} must read [verified: path:START-END]`)); continue; }
      const rel = v[1];
      const [a, b] = [Number(v[2]), Number(v[3] ?? v[2])];
      const inside = !path.isAbsolute(rel) && !path.posix.normalize(rel).startsWith('..');
      const text = !inside || secretFile(root)(rel) ? null : K.fileLinesAt(root, rel, null);
      if (!text) out.push(problem(line, 'citation-missing-file', `${rel} does not exist, is outside the project or is a credential file`));
      else if (a < 1 || b > text.length || a > b) out.push(problem(line, 'citation-out-of-range', `${rel} has ${text.length} lines; cited ${a}-${b}`));
      else {
        const quote = /^\s*`([^`]{4,})`/.exec(cell.slice(m.index + tag.length));
        if (quote && !K.normalize(text.slice(a - 1, b).join(' ')).includes(K.normalize(quote[1]))) out.push(problem(line, 'citation-snippet-mismatch', `quoted text not found in ${rel}:${a}-${b}`));
      }
    }
  }
  return out;
}

const unfilled = (doc) => doc.flatMap((t, i) => (K.PLACEHOLDER.test(t) ? [problem(i + 1, 'template-placeholder', `unfilled template placeholder: ${K.PLACEHOLDER.exec(t)[0]}`)] : []));
const missingHeader = (doc, names) => {
  const h = K.headerFields(doc);
  return names.filter((n) => !h.get(n.toLowerCase())?.[1]).map((n) => problem(1, 'missing-header', `header field '${n}' missing or empty`));
};
const missingSections = (sections, names) => names.filter((s) => !sections.has(s)).map((s) => problem(1, 'missing-section', `required section '## ${s[0].toUpperCase()}${s.slice(1)}' not found`));

/** Ids are `<letter><n>`, each once. */
function idProblems(rows, letter, rule) {
  const seen = new Set();
  return rows.flatMap(({ line, id }) => {
    if (!new RegExp(`^${letter}\\d+$`).test(id)) return [problem(line, rule, `'${id}' is not an id like ${letter}1`)];
    if (seen.has(id)) return [problem(line, rule, `${id} is used twice`)];
    seen.add(id);
    return [];
  });
}

function checkProblems(line, checks, rules) {
  const out = [];
  const add = (msg) => out.push(problem(line, 'platform-check', msg));
  const list = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x.trim());
  const pkgs = { 'forbid-dependency': new Set(), 'require-dependency': [] };
  checks.forEach((c, i) => {
    const at = `check ${i + 1}`;
    if (!isObject(c)) return add(`${at} is not an object`);
    const rule = rules.find((r) => r.id === c.rule);
    if (!rule) add(`${at} names rule '${c.rule}', which is not in Rules`);
    else if (rule.enforced !== 'script') add(`${at} belongs to ${c.rule}, which Rules says is enforced by '${rule.enforced}'`);
    const kind = Object.hasOwn(KINDS, c.kind) ? KINDS[c.kind] : null;
    if (!kind) return add(`${at} has unknown kind '${c.kind}' (one of ${Object.keys(KINDS).join(', ')})`);
    for (const k of Object.keys(c)) if (!['rule', 'kind', 'message', ...kind.needs, ...kind.may].includes(k)) add(`${at} (${c.kind}) has unknown field '${k}'`);
    for (const k of [...kind.needs, ...kind.may]) {
      if (!Object.hasOwn(c, k)) { if (kind.needs.includes(k)) add(`${at} (${c.kind}) needs '${k}'`); continue; }
      if (k !== 'pattern') { if (!list(c[k])) add(`${at}: '${k}' must be a non-empty list of strings`); continue; }
      try {
        if (typeof c.pattern !== 'string' || !c.pattern) throw new Error('it is empty');
        if (new RegExp(c.pattern, 'm').test('')) throw new Error('it matches empty text, so it matches every file');
      } catch (e) {
        add(`${at}: the pattern is not usable: ${e.message}`);
      }
    }
    if (c.kind === 'forbid-dependency' && list(c.packages)) c.packages.forEach((p) => pkgs[c.kind].add(p.toLowerCase()));
    if (c.kind === 'require-dependency' && list(c.packages)) pkgs[c.kind].push(c.packages);
    return undefined;
  });
  for (const p of pkgs['require-dependency']) if (p.every((x) => pkgs['forbid-dependency'].has(x.toLowerCase()))) add(`${p.join(' or ')} is both required and forbidden`);
  for (const r of rules) if (r.enforced === 'script' && !checks.some((c) => isObject(c) && c.rule === r.id)) out.push(problem(r.line, 'platform-check', `${r.id} says 'script' but no check enforces it; add one, or say 'review'`));
  return out;
}

/** Everything wrong with a platform document. */
export function platformDocProblems(root, lines) {
  const { doc, sections, rows, needs, rules, checks, checksError } = parsePlatform(lines);
  const out = [...unfilled(doc), ...missingHeader(doc, ['Project', 'Date', 'Commit']), ...missingSections(sections, SECTIONS)];
  const add = (line, rule, msg) => out.push(problem(line, rule, msg));
  const start = (name) => sections.get(name)?.start ?? 1;
  const purpose = sections.get('purpose');
  if (purpose && !purpose.text().trim()) add(purpose.start, 'platform-purpose', 'Purpose is empty; say what the platform is for, who uses it and what it must not become');

  const inventory = rows('inventory');
  if (sections.has('inventory') && !inventory.length) add(start('inventory'), 'platform-inventory', 'Inventory has no rows');
  for (const [line, c] of inventory) {
    if (c.length !== 4 || c.some((x) => !x)) add(line, 'platform-inventory', 'a row needs Area, Choice, Version and Evidence (a pipe inside a cell is written \\|)');
    else out.push(...evidenceProblems(root, line, c[3]));
  }

  if (sections.has('needs') && !needs.length) add(start('needs'), 'platform-need', 'Needs has no rows');
  out.push(...idProblems(needs, 'N', 'platform-need'));
  for (const n of needs) {
    if (n.cells !== 5 || !n.need || !n.value) { add(n.line, 'platform-need', 'a row needs Id, Need, Value, Priority and Source'); continue; }
    out.push(...evidenceProblems(root, n.line, n.source, { proposals: true }));
    if (n.unknown !== (n.value.toLowerCase() === 'unknown')) add(n.line, 'platform-need', `${n.id}: the Value 'unknown' and the tag [unknown] go together; a value without evidence is a guess`);
  }
  const order = needs.map((n) => n.priority).sort((a, b) => a - b);
  if (needs.length && !order.every((p, i) => p === i + 1)) add(start('needs'), 'platform-priority', `priorities must be 1 to ${needs.length}, each used once: they say which need wins when two conflict`);

  const fit = rows('fit');
  for (const n of needs) {
    const count = fit.filter(([, c]) => c[0] === n.id).length;
    if (count !== 1) add(start('fit'), 'platform-fit', `${n.id} has ${count} rows in Fit; it needs exactly one`);
  }
  for (const [line, c] of fit) {
    const need = needs.find((n) => n.id === c[0]);
    if (!need) { add(line, 'platform-fit', `'${c[0]}' is not a need`); continue; }
    if (c.length !== 4 || !VERDICTS.includes(c[1]) || !c[2]) { add(line, 'platform-fit', `a row needs Need, Verdict (${VERDICTS.join(' | ')}), Why and Sources`); continue; }
    if (c[1] === 'unknown') continue;
    const bad = c[1] === 'strained' || c[1] === 'does-not-fit';
    // bad news stands on the project's own evidence (no backup, a limit in the code); good news needs the outside view
    if (bad && /\[(?:verified|measured|human)\b/.test(c[3])) { out.push(...evidenceProblems(root, line, c[3].replace(/\[docs:[^\]]*\]/g, ''))); continue; }
    if (need.unknown && !bad) add(line, 'platform-fit', `${need.id} is unknown, so nothing can be said to fit it`);
    const docs = K.TAG_DOCS.exec(c[3]);
    if (!docs || !/^https?:\/\/[^\s/]+\.[^\s]+/.test(docs[1]) || ['latest', 'current', '?'].includes(docs[2].trim().toLowerCase())) add(line, 'platform-fit-source', `${need.id}: a verdict needs a source, [docs: URL @ version-or-date]`);
    else if (WEAK_HOST.test(docs[1])) add(line, 'platform-fit-source', `${need.id}: ${docs[1]} can be edited by anyone; cite the official documentation, a standard, a paper or the vendor's engineering report`);
    if (!/\[system:\s*[^\],]+,\s*https?:\/\/[^\s\]]+\s*\]/.test(c[3])) add(line, 'platform-fit-source', `${need.id}: a verdict needs a real comparable system, [system: Name, URL]`);
  }

  if (sections.has('rules') && !rules.length) add(start('rules'), 'platform-rule', 'Rules has no rows');
  out.push(...idProblems(rules, 'P', 'platform-rule'));
  for (const r of rules) {
    if (r.cells !== 5 || !r.rule || !r.why) { add(r.line, 'platform-rule', 'a row needs Id, Rule, Why, Serves and Enforced by'); continue; }
    if (!['script', 'review'].includes(r.enforced)) add(r.line, 'platform-rule', `${r.id}: Enforced by is 'script' or 'review', not '${r.enforced}'`);
    const served = r.serves.map((id) => needs.find((n) => n.id === id));
    if (!served.length || served.includes(undefined)) add(r.line, 'platform-rule', `${r.id}: Serves must name needs from the Needs table`);
    else if (served.every((n) => n.unknown)) add(r.line, 'platform-rule', `${r.id} serves only unknown needs; answer ${r.serves.join(', ')} first or drop the rule`);
  }
  if (sections.has('checks')) {
    if (checksError) add(start('checks'), 'platform-check', checksError);
    else out.push(...checkProblems(start('checks'), checks, rules));
  }
  const open = sections.get('open questions');
  if (open && !bulletsOf(open).length) add(open.start, 'platform-open', "Open questions needs bullets, or '- none'");
  for (const [line, t] of bulletsOf(open)) if (!isNone(t) && !(K.TAG_UNKNOWN.test(t) && /resolve by:\s*\S/i.test(t))) add(line, 'platform-open', "an open question reads '- U1. … [unknown] Resolve by: …'");
  return out;
}

// ---------------------------------------------------------------------------
// The reasoning behind it, for the person who approves
// ---------------------------------------------------------------------------

const TRAITS = ['Money', 'Sides', 'Source of truth', 'Undo', 'Secrets', 'Trust', 'Shape of load', 'Being offline or late'];
const TOUCHES = ['Users and permissions', 'Screens', 'API', 'Data and migrations', 'Background work', 'Outside services', 'Money', 'Security and privacy', 'Failure and recovery', 'Growth'];
/** Every part of a system, not only its data (references/system-parts.md). */
const PARTS = ['What only this product has', 'Screens and apps', 'Language and runtime', 'Structure of the code', 'API and contracts', 'Sign-in and permissions', 'Main database', 'Specialised storage', 'Cache', 'Background work and messages', 'Files and media', 'Outside services', 'Security and compliance', 'Hosting and releases', 'Monitoring and support', 'Testing', 'Backup and recovery', 'Cost and team'];
const PART_VERDICTS = ['right', 'good for now', 'wrong', 'missing', 'not needed', 'unknown'];
const STAGES = ['prototype', 'live', 'business-critical'];
const CHECKLIST = [
  'The type follows from the traits, not from the name', 'Keeping things as they are was weighed for every decision', 'The simplest option that meets the needs was chosen',
  'Every lasting fact has one source of truth', 'Every action that cannot be undone is checked before it happens', 'Doing the same thing twice does no harm',
  "One user cannot reach another's data", 'A database change can run while people use the system', 'When an outside service fails, the user is told the truth', 'The data can be restored, and somebody has tried it',
];
/** What the owner is shown, and nothing else: one question, one short answer. */
const SHORT = ['What is this project?', 'Is it built well?', 'Is it ready for real customers?', 'What is good?', 'What is bad?', 'Is that serious?', 'What is the proof?', 'What is the fix?', 'What else needs fixing?', 'What must agents follow?', 'What do we not know?', 'What do you need to do?'];
const ANSWERED_BY = ['code', 'measurement', 'owner', 'research', 'nobody yet'];
const DECISION_FIELDS = ['In plain words', 'Serves', 'Options', 'Chosen', 'Why', 'Then', 'Gets worse', 'At 10 times the size', 'To undo it', 'Would change my mind', 'Evidence'];

/** Text without its evidence tags and code marks, for a person. */
const untag = (t) => String(t ?? '').replace(/\s*\[(?:verified|measured|human|docs|unknown|inferred|system|proposed)\b(?:[^\][]|\[[^\][]*\])*\]/g, '').replace(/[`*]/g, '').trim();

/** The `### D1. question` blocks with their fields; a field may go on over indented lines. */
function decisionsOf(sections, twice = () => {}) {
  const decided = new Map();
  let current = null;
  for (const [line, t] of sections.get('decisions')?.lines ?? []) {
    const h = /^###\s+(D\d+)\.\s+(\S.*)$/.exec(t);
    if (h) { if (decided.has(h[1])) twice(line, h[1]); current = { line, question: h[2].trim(), fields: new Map(), last: null }; decided.set(h[1], current); continue; }
    const b = current && /^-\s+([A-Z][^:]*):\s*(.*)$/.exec(t);
    if (b) { current.fields.set(b[1], b[2].trim()); current.last = b[1]; }
    else if (current?.last && /^\s+\S/.test(t)) current.fields.set(current.last, `${current.fields.get(current.last)} ${t.trim()}`);
    else if (t.trim()) current && (current.last = null);
  }
  return decided;
}

/**
 * Whether the reasoning is complete and hangs together with the platform file it explains. It can prove that a second
 * step was written down, that "keep it as it is" was an option and that cited lines exist; not that the thinking is right.
 */
export function reasoningProblems(root, lines, platformLines) {
  const doc = K.stripHtmlComments(lines);
  const sections = K.parseSections(doc);
  const { needs, rules } = parsePlatform(platformLines);
  const out = [...unfilled(doc), ...missingHeader(doc, ['Project', 'Date', 'Commit', 'Product type', 'Stage']),
    ...missingSections(sections, ['Short answers', 'What kind of product this is', 'The system today', 'The system recommended', 'Parts of the system', 'Decisions', 'Challenge', 'Interactions', 'Questions answered', 'Checklist', 'Least sure of'].map((x) => x.toLowerCase()))];
  const add = (line, msg) => out.push(problem(line, 'reasoning', msg));
  const start = (n) => sections.get(n.toLowerCase())?.start ?? 1;
  const rows = (n) => sections.get(n.toLowerCase())?.tableRows() ?? [];
  const cited = (line, cell) => { if (/\[(?:verified|measured|human)\b/.test(cell)) out.push(...evidenceProblems(root, line, cell.replace(/\[(?:docs|inferred|unknown|system)\b[^\]]*\]/g, ''))); };
  // the owner reads this: short, or it will not be read
  const words = (t) => untag(t).split(/\s+/).filter(Boolean).length;
  const brief = (line, what, t, max) => { if (t && words(t) > max) add(line, `${what} has ${words(t)} words; ${max} at most`); };
  const tagged = (cell) => /\[(?:verified|measured|human|docs|unknown|inferred)\b/.test(cell);
  const complete = (section, names, size) => {
    const seen = rows(section);
    for (const n of names) {
      const row = seen.find(([, c]) => c[0] === n);
      if (!row) add(start(section), `${section}: no row for '${n}'`);
      else if (row[1].length !== size || row[1].some((x) => !x)) add(row[0], `${section}: the row '${n}' needs ${size} filled cells (a pipe inside a cell is written \\|)`);
    }
    return seen.filter(([, c]) => c.length === size);
  };

  for (const [line, c] of complete('Short answers', SHORT, 2)) {
    brief(line, `'${c[0]}'`, c[1], 18);
    if (/\[(?:verified|measured|docs|human|inferred)\b|\b[DNP]\d+\b|`/.test(c[1])) add(line, `'${c[0]}': everyday words only, no tags, codes or file names`);
  }
  for (const [line, c] of complete('What kind of product this is', TRAITS, 4)) {
    if (!TRAITS.includes(c[0])) continue;
    if (!tagged(c[2])) add(line, `${c[0]}: say where this was seen, or [unknown]`);
    cited(line, c[2]);
  }
  if (sections.has('what kind of product this is') && !bulletsOf(sections.get('what kind of product this is')).some(([, t]) => /^-\s*not:\s*\S.*\s(?:—|–|-)\s\S/i.test(t.trim()))) add(start('What kind of product this is'), "name the nearest wrong type: '- Not: <type> — <the trait that rules it out>'");

  for (const n of ['The system today', 'The system recommended']) {
    const sec = sections.get(n.toLowerCase());
    if (!sec) continue;
    const text = sec.text();
    const same = n.endsWith('recommended') && /^-\s*same as today:\s*\S/im.test(text);
    if (!same && !/```mermaid\s*\n\s*(?:flowchart|graph|sequenceDiagram|C4\w+)\b[\s\S]*?(?:-->|---|->>|-\.->|==>|Rel\()[\s\S]*?```/.test(text)) add(sec.start, `${n}: draw it in a mermaid block with at least one connection`);
  }

  const decided = decisionsOf(sections, (line, id) => add(line, `${id} is used twice`));
  if (sections.has('decisions') && !decided.size) add(start('Decisions'), "Decisions needs at least one '### D1. <question>' block");
  for (const [id, d] of decided) {
    const f = (n) => d.fields.get(n) ?? '';
    for (const n of DECISION_FIELDS) if (!f(n)) add(d.line, `${id}: '- ${n}:' is missing or empty`);
    const options = f('Options').split(';').map((x) => clean(bare(x))).filter(Boolean);
    if (f('Options') && options.length < 2) add(d.line, `${id}: Options needs two or more, separated by ';'`);
    if (f('Options') && !options.some((x) => /\b(?:as (?:it|they) (?:is|are)|as today|no change|do nothing)\b/.test(x))) add(d.line, `${id}: one option must be keeping things as they are; write it as 'keep … as it is'`);
    brief(d.line, `${id}: In plain words`, f('In plain words'), 35);
    for (const o of f('Options').split(';')) brief(d.line, `${id}: the option '${o.trim().slice(0, 30)}…'`, o, 14);
    for (const t of f('Then').split(/->|→/)) brief(d.line, `${id}: the step '${t.trim().slice(0, 30)}…'`, t, 16);
    if (f('Chosen') && options.length && !options.includes(clean(bare(f('Chosen'))))) add(d.line, `${id}: Chosen must repeat one of the options word for word`);
    if (f('Then') && f('Then').split(/->|→/).filter((x) => x.trim()).length < 3) add(d.line, `${id}: Then stops at the first effect; write the choice -> what it causes -> what that causes next`);
    if (/^(?:none|nothing|n\/a|no downside)\b/i.test(f('Gets worse'))) add(d.line, `${id}: every choice costs something; say what gets worse`);
    for (const n of f('Serves').match(/\bN\d+\b/g) ?? ['?']) if (!needs.some((x) => x.id === n)) add(d.line, `${id}: Serves names ${n === '?' ? 'no need' : n}, which is not in the platform file`);
    if (f('Evidence') && !/\[(?:verified|measured|human|docs)\b/.test(f('Evidence'))) add(d.line, `${id}: Evidence needs something seen: [verified: …], [measured: …], [human: …] or [docs: …]`);
    cited(d.line, f('Evidence'));
    const keeps = /\b(?:as (?:it|they) (?:is|are)|as today|no change|do nothing)\b/.test(clean(f('Chosen')));
    if (f('Chosen') && !keeps && f('Evidence') && !/\[(?:docs|measured|system)\b/.test(f('Evidence'))) add(d.line, `${id}: a change needs proof from outside your own opinion: [docs: …] or [system: …] you opened, or [measured: …]`);
  }
  // a need that is in trouble has a decision about it
  for (const [, c] of K.parseSections(K.stripHtmlComments(platformLines)).get('fit')?.tableRows() ?? []) {
    if (['strained', 'does-not-fit'].includes(c[1]) && ![...decided.values()].some((d) => new RegExp(`\\b${c[0]}\\b`).test(d.fields.get('Serves') ?? ''))) add(start('Decisions'), `${c[0]} is ${c[1]} in the platform file, but no decision serves it`);
  }
  const stage = /^(.+?)\s*(?:->|→)\s*(.+)$/.exec(K.headerFields(doc).get('stage')?.[1] ?? '');
  if (K.headerFields(doc).has('stage') && !(stage && STAGES.includes(clean(stage[1])) && STAGES.includes(clean(stage[2])))) add(K.headerFields(doc).get('stage')[0], `Stage reads '<today> -> <what it must reach>', each one of: ${STAGES.join(', ')}`);
  for (const [line, c] of complete('Parts of the system', PARTS, 6)) {
    if (!PARTS.includes(c[0])) continue;
    const v = c[3].toLowerCase();
    if (!PART_VERDICTS.includes(v)) { add(line, `${c[0]}: Verdict is ${PART_VERDICTS.join(' | ')}`); continue; }
    const ids = c[4].match(/\bD\d+\b/g) ?? [];
    for (const id of ids) if (!decided.has(id)) add(line, `${c[0]}: ${id} is not a decision here`);
    if ((v === 'wrong' || v === 'missing') && !ids.length) add(line, `${c[0]} is ${v}: name the decision that answers it (D1) under Best fit`);
    if (v === 'right' && !/\[(?:verified|measured|human|docs)\b/.test(c[5])) add(line, `${c[0]}: 'right' needs something seen, not an opinion`);
    if (!tagged(c[5])) add(line, `${c[0]}: Evidence needs a tag, or [unknown]`);
    cited(line, c[5]);
  }
  const objections = rows('Challenge');
  if (sections.has('challenge') && objections.length < 3) add(start('Challenge'), 'Challenge needs at least three objections from somebody who did not write the design');
  for (const [line, c] of objections) if (c.length !== 4 || c.some((x) => !x) || !['another agent', 'owner', 'same agent'].includes(c[1].toLowerCase()) || !['changed', 'kept', 'open'].includes(c[3].toLowerCase())) add(line, 'a row needs Objection, Raised by (another agent | owner | same agent), Answer and Result (changed | kept | open)');
  for (const [line, c] of complete('Interactions', TOUCHES, 4)) for (const id of c[3].match(/\b[DP]\d+\b/g) ?? []) if (!decided.has(id) && !rules.some((r) => r.id === id)) add(line, `${c[0]}: ${id} is neither a decision here nor a platform rule`);

  const asked = rows('Questions answered');
  if (sections.has('questions answered') && !asked.length) add(start('Questions answered'), 'Questions answered has no rows');
  for (const [line, c] of asked) {
    if (c.length !== 4 || !c[0] || !c[1] || !ANSWERED_BY.includes(c[2].toLowerCase())) { add(line, `a row needs Question, Answer, Answered by (${ANSWERED_BY.join(' | ')}) and Evidence`); continue; }
    if (c[2].toLowerCase() !== 'nobody yet' && !tagged(c[3])) add(line, 'an answer needs its evidence tag');
    if (c[2].toLowerCase() === 'owner' && !/\[human:/.test(c[3])) add(line, "the owner's answer carries [human: Name YYYY-MM-DD]");
    cited(line, c[3]);
  }
  for (const [line, c] of complete('Checklist', CHECKLIST, 3)) {
    if (!CHECKLIST.includes(c[0])) continue;
    if (!['yes', 'no', 'unknown', 'n/a'].includes(c[1].toLowerCase())) add(line, `'${c[0]}': Result is yes, no, unknown or n/a`);
    else if (c[1].toLowerCase() === 'yes' && !/\[(?:verified|measured|human|docs)\b|\bD\d+\b/.test(c[2])) add(line, `'${c[0]}': a yes needs proof, an evidence tag or a decision (D1)`);
    cited(line, c[2]);
  }
  const unsure = sections.get('least sure of');
  if (unsure && !bulletsOf(unsure).length) add(unsure.start, 'say what you are least sure of; there is always something');
  return out;
}

// ---------------------------------------------------------------------------
// The approved platform
// ---------------------------------------------------------------------------

function readLock(root) {
  if (!exists(root, LOCK)) return null;
  try {
    const lock = JSON.parse(read(path.join(root, LOCK)));
    return isObject(lock) ? lock : {};
  } catch {
    return {};
  }
}

/** Why the approved file and its lock cannot be trusted; [] when they can, or when there is no platform yet. */
export function integrityProblems(root) {
  const [doc, lock] = [exists(root, PLATFORM), readLock(root)];
  if (!doc && !lock) return [];
  if (!doc) return [`${LOCK} exists but ${PLATFORM} is missing; restore it from git`];
  if (!lock) return [`${PLATFORM} has no ${LOCK}: it was not written by kit platform approve`];
  const out = [];
  if (lock.version !== 1 || !Number.isInteger(lock.revision) || lock.revision < 1 || !isPerson(String(lock.approved_by ?? '')) || !isObject(lock.baseline) || !isObject(lock.snapshot)) out.push(`${LOCK} is not a lock kit platform approve wrote; restore it from git`);
  else if (Object.values(lock.baseline).some((n) => !Number.isInteger(n) || n < 1)) out.push(`${LOCK}: baseline counts must be whole numbers above zero`);
  if (lock.sha256 !== shaOf(read(path.join(root, PLATFORM)))) out.push(`${PLATFORM} is not the approved text (its hash differs from ${LOCK}); restore it, or change it through /zi-platform`);
  return out;
}

/** The approved platform, or null when the project has none. With `problems`, its rules must not be trusted. */
export function approved(root) {
  if (!exists(root, PLATFORM) && !exists(root, LOCK)) return null;
  const problems = integrityProblems(root);
  const lock = readLock(root) ?? {};
  const lines = exists(root, PLATFORM) ? K.readLines(path.join(root, PLATFORM)) : [];
  const { rules, needs, checks, checksError } = parsePlatform(lines);
  if (checksError && !problems.length) problems.push(`${PLATFORM}: ${checksError}`);
  const sha = String(lock.sha256 ?? '');
  return { revision: lock.revision ?? 0, sha, sha8: sha.slice(0, 8), rules, needs: [...needs].sort((a, b) => a.priority - b.priority), checks: checks.filter(isObject), lock, problems };
}
const stamp = (p) => `r${p.revision} ${p.sha8}`;

/** Every place the code breaks a check, known debt included. Each hit's key (`P1|path|detail`) has no line number. */
function hits(root, checks) {
  const files = projectFiles(root);
  const texts = new Map();
  const text = (f) => {
    if (!texts.has(f)) texts.set(f, fs.statSync(path.join(root, f)).size > 4 * 1024 * 1024 ? '' : read(path.join(root, f)));
    return texts.get(f);
  };
  // the platform's own files and the research quote what they forbid
  const own = (f) => f.startsWith(`${DIR}/`) || f.startsWith('docs/research/');
  let deps = null;
  const allDeps = () => (deps ??= dependencies(root, files));
  const out = [];
  for (const c of checks) {
    const hit = (file, line, detail) => out.push({ rule: c.rule, file, line, detail, message: c.message ?? null });
    const any = (name) => c.packages.some((p) => isPackage(name, p));
    if (c.kind === 'forbid-dependency') for (const d of allDeps()) { if (any(d.name)) hit(d.file, d.line, `depends on ${d.name}`); }
    if (c.kind === 'require-dependency' && !allDeps().some((d) => any(d.name))) hit('(dependencies)', 1, `depends on none of ${c.packages.join(', ')}`);
    if (c.kind === 'forbid-import') {
      for (const f of files) {
        if (!IMPORTS.some(([ext]) => ext.test(f)) || matches(f, c.except ?? [])) continue;
        for (const i of importsOf(f, text(f))) if (any(i.name)) hit(f, i.line, `imports ${i.name}`);
      }
    }
    if (c.kind === 'forbid-pattern') {
      for (const f of files) {
        if (own(f) || !matches(f, c.in) || matches(f, c.except ?? [])) continue;
        for (const m of text(f).matchAll(new RegExp(c.pattern, 'gm'))) hit(f, lineAt(text(f), m.index), `matches /${c.pattern}/`);
      }
    }
    if (c.kind === 'require-pattern') {
      const targets = files.filter((f) => !own(f) && matches(f, c.in));
      if (!targets.length) hit(c.in.join(', '), 1, 'no file matches, so the required pattern is nowhere');
      for (const f of targets) if (!new RegExp(c.pattern, 'm').test(text(f))) hit(f, 1, `lacks /${c.pattern}/`);
    }
  }
  return out;
}
export const keyOf = (h) => `${h.rule}|${h.file}|${h.detail}`;
const countHits = (found) => found.reduce((m, h) => ({ ...m, [keyOf(h)]: (m[keyOf(h)] ?? 0) + 1 }), {});

/** Split hits into known debt (up to the baseline's count per key) and violations; `fixed` are keys now below it. */
function against(found, baseline) {
  const used = {};
  const [violations, debt] = [[], []];
  for (const h of found) {
    const k = keyOf(h);
    used[k] = (used[k] ?? 0) + 1;
    (used[k] <= (baseline[k] ?? 0) ? debt : violations).push(h);
  }
  return { violations, debt, fixed: Object.keys(baseline).filter((k) => (used[k] ?? 0) < baseline[k]) };
}

/** The code against the approved checks. A file renamed with its debt counts as new. */
export function checkCode(root) {
  const p = approved(root);
  if (!p || p.problems.length) return { violations: [], debt: [], fixed: [] };
  return against(hits(root, p.checks), p.lock.baseline);
}
/** How often each piece of debt stood at a commit, read in a throwaway worktree. */
export function debtAt(root, ref) {
  const p = approved(root);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-platform-'));
  try {
    K.git(['worktree', 'add', '--quiet', '--detach', '--force', dir, ref], root);
    return countHits(hits(dir, p.checks));
  } finally {
    try { K.git(['worktree', 'remove', '--force', dir], root); } catch { fs.rmSync(dir, { recursive: true, force: true }); }
  }
}
export const showHit = (h) => `${h.rule}: ${h.file}:${h.line} ${h.detail}${h.message ? ` (${h.message})` : ''}`;

/** Checks whose `in` globs match no file: they pass by looking at nothing, so the owner is told. */
function idleChecks(root, checks) {
  const files = projectFiles(root);
  return checks.filter((c) => c.kind === 'forbid-pattern' && !files.some((f) => matches(f, c.in))).map((c) => `${c.rule}: forbid-pattern looks in ${c.in.join(', ')}, where there is no file yet`);
}

// ---------------------------------------------------------------------------
// Research briefs
// ---------------------------------------------------------------------------

const SLOTS = ['System', 'Change', 'Options', 'Compared with', 'Outcome', 'Out of scope'];
const BRIEF_SECTIONS = ['purpose', 'question', 'objectives', 'priorities', 'rules in scope', 'questions', 'search plan'];
const EMPTY_VALUE = /^(?:|-|—|\?+|tbd|todo|any|anything|everything|various|n\/a|none|etc\.?)$/i;
const COMMON = new Set(('a an and any are as at be best better but by can do does for from get good has have how if in into is it its more most must new no not of on ' +
  'or our out so than that the their them then there these they this to up us use used uses using vs was we what when where which while who why will with would you your ' +
  'one two all each other should could docs guide official documentation example examples http https www com org html').split(' '));
/** The words that carry meaning, plural and verb `s` dropped. */
const wordsOf = (s) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !COMMON.has(w)).map((w) => (w.length > 3 ? w.replace(/(?<!s)s$/, '') : w)));
/** A word in common; `migrate` and `migration` (the same first five letters) count as one. */
const share = (a, b) => [...a].some((w) => b.has(w) || (w.length >= 5 && [...b].some((x) => x.startsWith(w.slice(0, 5)))));

/** Hash of a brief without its Amendments, which only record why the hash changed. */
export function briefSha(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const section = K.parseSections(lines).get('amendments');
  return shaOf((section ? [...lines.slice(0, section.start - 1), ...lines.slice(section.start + section.lines.length)] : lines).join('\n'));
}

export function readLocks(root, slug = null) {
  const p = path.join(root, LOCKS);
  if (!K.isFile(p)) return [];
  const entries = K.readLines(p).filter((l) => l.trim()).map((l) => {
    try {
      const e = JSON.parse(l);
      return isObject(e) ? e : {};
    } catch {
      return {};
    }
  });
  return slug === null ? entries : entries.filter((e) => e.slug === slug);
}

/** The state of a brief against its locks: { sha, locked, why }. `why` says what is wrong when it is not the locked text. */
function briefState(root, slug) {
  const p = path.join(root, BRIEFS, `${slug}.md`);
  if (!K.isFile(p)) return { sha: null, locked: false, why: `${BRIEFS}/${slug}.md does not exist; write it with kit platform brief-new ${slug}` };
  const sha = briefSha(read(p));
  const locks = readLocks(root, slug);
  if (!locks.length) return { sha, locked: false, why: `brief '${slug}' is not locked; run kit platform brief-lock ${slug} before searching` };
  if (locks.some((e, i) => e.previous !== (i ? locks[i - 1].sha : null) || (i && !e.reason))) return { sha, locked: false, why: `${LOCKS} was edited: the locks of '${slug}' do not follow each other` };
  if (locks.at(-1).sha !== sha) return { sha, locked: false, why: `brief '${slug}' changed after it was locked; restore it, or record why with kit platform brief-lock ${slug} --amend "<reason>"` };
  return { sha, locked: true, why: null };
}

/** The sub-questions of a brief: Map id -> { line, question, objectives }. */
function briefQuestions(sections) {
  return new Map((sections.get('questions')?.tableRows() ?? []).map(([line, c]) => [c[0], { line, id: c[0], question: c[1] ?? '', objectives: ids(c[2] ?? '', 'O'), cells: c.length }]));
}

/** Everything wrong with a research brief. [] when no platform is approved: there is nothing to hold it to. */
export function briefProblems(root, lines, slug, base = 'HEAD') {
  const doc = K.stripHtmlComments(lines);
  const p = answersTo(root, K.headerFields(doc), base);
  if (!p) return [];
  if (p.problems.length) return p.problems.map((m) => problem(1, 'platform-integrity', m));
  const sections = K.parseSections(doc);
  const out = [...unfilled(doc), ...missingHeader(doc, ['Slug', 'Date', 'Platform', 'Type']), ...missingSections(sections, BRIEF_SECTIONS)];
  const add = (line, rule, msg) => out.push(problem(line, rule, msg));
  const start = (name) => sections.get(name)?.start ?? 1;
  const header = K.headerFields(doc);
  const field = (n) => header.get(n)?.[1] ?? '';
  const type = field('type').toLowerCase();
  if (field('slug') && field('slug') !== slug) add(header.get('slug')[0], 'brief-slug', `Slug is '${field('slug')}' but the file is ${slug}.md`);
  if (field('platform') && field('platform') !== stamp(p)) add(header.get('platform')[0], 'brief-platform', `Platform is '${field('platform')}'; the approved rules are ${stamp(p)}. Re-read them before searching`);
  if (type && !['choice', 'fact', 'how'].includes(type)) add(header.get('type')[0], 'brief-type', 'Type is choice, fact or how');
  if (sections.has('purpose') && !sections.get('purpose').text().trim()) add(start('purpose'), 'brief-purpose', 'Purpose is empty; say what the platform needs this research for');

  const slots = new Map((sections.get('question')?.tableRows() ?? []).map(([line, c]) => [c[0], [line, c[1] ?? '']]));
  for (const s of SLOTS) {
    const [line, value] = slots.get(s) ?? [start('question'), null];
    if (value === null) add(line, 'brief-slot', `the Question table has no '${s}' row`);
    else if (/^n\/a:\s*\S/i.test(value)) {
      if (!['Options', 'Compared with'].includes(s) || !['fact', 'how'].includes(type)) add(line, 'brief-slot', `'${s}' cannot be n/a${['Options', 'Compared with'].includes(s) ? ' when the Type is choice' : ''}`);
    } else if (EMPTY_VALUE.test(value)) add(line, 'brief-slot', `'${s}' is '${value}'; say exactly what`);
  }

  const objectives = bulletsOf(sections.get('objectives')).map(([line, t]) => {
    const m = /^-\s*(O\d+)\.?\s+(.*)$/.exec(t.trim());
    return { line, id: m?.[1] ?? t.trim().slice(2, 12), text: m?.[2] ?? '' };
  });
  if (sections.has('objectives') && !objectives.length) add(start('objectives'), 'brief-objective', 'Objectives has no bullets');
  out.push(...idProblems(objectives, 'O', 'brief-objective'));
  for (const o of objectives) if (!/\S.*\bdecided when:\s*\S/i.test(o.text)) add(o.line, 'brief-objective', `${o.id} must say what settles it, before any result is seen: '… Decided when: …'`);

  const ranked = bulletsOf(sections.get('priorities')).map(([line, t]) => [line, /^-\s*(N\d+)\s*\((\d+)\)\s*:/.exec(t.trim())]);
  if (sections.has('priorities') && !ranked.length) add(start('priorities'), 'brief-priority', 'Priorities names no need of the platform');
  let last = 0;
  for (const [line, m] of ranked) {
    const need = m && p.needs.find((n) => n.id === m[1]);
    if (!need || need.priority !== Number(m[2])) add(line, 'brief-priority', `a priority reads '- N2 (1): …' with a need of the platform and its priority there${need ? ` (${need.id} is ${need.priority})` : ''}`);
    else if (need.priority <= last) add(line, 'brief-priority', `${need.id} is out of order; list the needs in the platform's order`);
    else last = need.priority;
  }

  const scope = new Map(bulletsOf(sections.get('rules in scope')).map(([line, t]) => [/^-\s*(P\d+)\b/.exec(t.trim())?.[1] ?? `line ${line}`, [line, t.trim().replace(/^-\s*P\d+\s*[:.]?\s*/, '')]]));
  for (const r of p.rules) {
    if (!scope.has(r.id)) add(start('rules in scope'), 'brief-rules', `${r.id} is missing; every approved rule is in scope`);
    else if (clean(scope.get(r.id)[1]) !== clean(r.rule)) add(scope.get(r.id)[0], 'brief-rules', `${r.id} is not the approved text: ${r.rule}`);
  }
  for (const [id, [line]] of scope) if (!p.rules.some((r) => r.id === id)) add(line, 'brief-rules', `'${id}' is not an approved rule`);

  const questions = briefQuestions(sections);
  if (sections.has('questions') && !questions.size) add(start('questions'), 'brief-question', 'Questions has no rows');
  out.push(...idProblems((sections.get('questions')?.tableRows() ?? []).map(([line, c]) => ({ line, id: c[0] })), 'Q', 'brief-question'));
  for (const q of questions.values()) {
    if (q.cells !== 3 || (q.question.match(/\?/g) ?? []).length !== 1 || !q.question.endsWith('?')) add(q.line, 'brief-question', `${q.id} must be one question: one question mark, at the end`);
    if (q.objectives.length < 1) add(q.line, 'brief-question', `${q.id} serves no objective; drop it or name the objective`);
    if (q.objectives.length > 2) add(q.line, 'brief-question', `${q.id} is too broad: it serves ${q.objectives.length} objectives; split it`);
    for (const o of q.objectives) if (!objectives.some((x) => x.id === o)) add(q.line, 'brief-question', `${q.id} names ${o}, which is not an objective`);
  }
  for (const o of objectives) if (questions.size && ![...questions.values()].some((q) => q.objectives.includes(o.id))) add(o.line, 'brief-question', `no question covers ${o.id}; the questions are too narrow`);

  const slotWords = wordsOf([...slots].filter(([s]) => s !== 'Out of scope').map(([, [, v]]) => v.replace(/^n\/a:.*/i, '')).join(' '));
  const plan = sections.get('search plan')?.tableRows() ?? [];
  out.push(...idProblems(plan.map(([line, c]) => ({ line, id: c[0] })), 'S', 'brief-search'));
  for (const [line, c] of plan) {
    const targets = ids(c[2] ?? '', 'Q');
    if (c.length !== 3 || !c[1] || !targets.length || targets.some((q) => !questions.has(q))) { add(line, 'brief-search', 'a row needs an id, a query or source, and questions from the Questions table'); continue; }
    for (const q of targets) if (!share(wordsOf(c[1]), slotWords) && !share(wordsOf(c[1]), wordsOf(questions.get(q).question))) add(line, 'brief-search', `'${c[1]}' shares no word with ${q} or the Question table; it searches for something else`);
  }
  for (const q of questions.keys()) if (!plan.some(([, c]) => ids(c[2] ?? '', 'Q').includes(q))) add(start('search plan'), 'brief-search', `nothing in the search plan answers ${q}`);
  return out;
}

// ---------------------------------------------------------------------------
// Research files and decision records
// ---------------------------------------------------------------------------

const forbidden = (p) => p.checks.filter((c) => c.kind === 'forbid-dependency').flatMap((c) => c.packages.map((name) => ({ name, rule: c.rule })));

/** A package named as a whole word in ordinary text: `pg-boss on Postgres` names pg-boss, not pg. */
const mentions = (text, name) => !name.includes('*') && new RegExp(`(?<![\\w@/.-])${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\w/-])`, 'i').test(text);

/** The lock at a commit; null when there was none. */
function lockAt(root, ref) {
  try {
    const lines = K.fileLinesAt(root, LOCK, ref);
    return lines ? JSON.parse(lines.join('\n')) : null;
  } catch {
    return null;
  }
}

/**
 * The platform a brief or research file answers to: the approved one, or, when the approval is part of this very change
 * (`base`: HEAD for uncommitted work, the merge base in CI) and the file was finished under the rules before it, those
 * rules; null when there were none. The fit check behind revision n is done under n-1, or under no rules at all, so the
 * pull request that brings revision n must be able to carry it.
 */
function answersTo(root, header, base) {
  const p = approved(root);
  if (!p || p.problems.length || !base) return p;
  const was = lockAt(root, base);
  if (was && was.sha256 === p.lock.sha256 && was.revision === p.revision) return p;
  const found = header.get('platform')?.[1] ?? '';
  if (!was) return found ? p : null;
  const sha = String(was.sha256 ?? '');
  const then = { revision: was.revision, sha8: sha.slice(0, 8) };
  if (found !== stamp(then)) return p;
  const { rules, needs, checks } = parsePlatform(K.fileLinesAt(root, PLATFORM, base) ?? []);
  return { ...then, sha, rules, needs, checks: checks.filter(isObject), lock: was, problems: [] };
}

/** What an approved platform adds to a research file (validate_docs checks the rest). */
export function researchProblems(root, lines, base = 'HEAD') {
  const doc = K.stripHtmlComments(lines);
  const header = K.headerFields(doc);
  const p = answersTo(root, header, base);
  if (!p) return [];
  if (p.problems.length) return p.problems.map((m) => problem(1, 'platform-integrity', m));
  const sections = K.parseSections(doc);
  const out = [];
  const add = (line, rule, msg) => out.push(problem(line, rule, msg));
  const [pl, platform] = header.get('platform') ?? [1, ''];
  if (platform !== stamp(p)) add(pl, 'research-platform', `header needs '- Platform: ${stamp(p)}' (the approved rules); found '${platform || 'nothing'}'`);
  const [bl, ref] = header.get('brief') ?? [1, ''];
  const m = /^([a-z0-9][a-z0-9-]*)\s+([0-9a-f]{12})\s+(Q\d+)$/.exec(ref);
  if (!m) add(bl, 'research-brief', `header needs '- Brief: <brief-slug> <sha12> <Q id>'; the question is fixed in a locked brief before the search`);
  else {
    const state = briefState(root, m[1]);
    if (!state.locked) add(bl, 'research-brief', state.why);
    else if (state.sha.slice(0, 12) !== m[2]) add(bl, 'research-brief', `the research was done for brief ${m[2]}; '${m[1]}' is now ${state.sha.slice(0, 12)}`);
    if (state.sha) {
      const briefLines = K.stripHtmlComments(K.readLines(path.join(root, BRIEFS, `${m[1]}.md`)));
      const q = briefQuestions(K.parseSections(briefLines)).get(m[3]);
      const [ql, asked] = header.get('question') ?? [1, ''];
      if (!q) add(bl, 'research-brief', `brief '${m[1]}' has no ${m[3]}`);
      else if (clean(asked) !== clean(q.question)) add(ql, 'research-question', `the question is not ${m[3]} of the brief: ${q.question}`);
      const bp = K.headerFields(briefLines).get('platform')?.[1];
      if (bp !== stamp(p)) add(bl, 'research-brief', `brief '${m[1]}' was written for platform ${bp}; the rules are now ${stamp(p)}`);
    }
  }

  const fit = sections.get('platform fit');
  if (!fit) return [...out, problem(1, 'missing-section', "required section '## Platform fit' not found")];
  const rows = fit.tableRows();
  const bullets = bulletsOf(fit).map(([line, t]) => [line, t.trim().slice(2).trim()]);
  const none = bullets.filter(([, t]) => /^none\b/i.test(t));
  if (rows.length ? none.length : none.length !== 1 || !/^none:\s*\S/i.test(none[0][1])) add(fit.start, 'fit-options', "list the options in the table, or write '- none: <why there are no options>'");
  const within = new Set();
  for (const [line, c] of rows) {
    if (c.length !== 4 || !c[0] || !c[3] || !['within', 'breaks'].includes(c[2])) { add(line, 'fit-row', 'a row needs Option, Rules checked, Verdict (within | breaks) and Why'); continue; }
    const named = [...new Set(ids(c[1], 'P'))];
    const bad = ids(`${c[1]} ${c[3]}`, 'P').filter((id) => !p.rules.some((r) => r.id === id));
    if (bad.length) add(line, 'fit-row', `${[...new Set(bad)].join(', ')}: no such approved rule`);
    if (c[2] === 'breaks') {
      if (!ids(`${c[1]} ${c[3]}`, 'P').length) add(line, 'fit-row', `'${c[0]}' breaks which rule? Name its P id`);
      continue;
    }
    const unchecked = /^all$/i.test(c[1]) ? [] : p.rules.filter((r) => !named.includes(r.id)).map((r) => r.id);
    if (unchecked.length) add(line, 'fit-row', `'${c[0]}' is called within, but ${unchecked.join(', ')} ${unchecked.length === 1 ? 'was' : 'were'} not checked (list every rule, or 'all')`);
    const names = [bare(c[0]), ...[...c[0].matchAll(/`([^`]+)`/g)].map((x) => x[1])].map((x) => x.replace(/(?<=.)@[^/]*$/, ''));
    const hit = forbidden(p).find((f) => names.some((n) => isPackage(n, f.name)) || mentions(c[0], f.name));
    if (hit) add(line, 'fit-row', `'${c[0]}' is called within, but ${hit.rule} forbids ${hit.name}; if the option does not use it, name the option without it`);
    else within.add(clean(bare(c[0])));
  }
  const adopt = bullets.filter(([, t]) => /^adopt:/i.test(t));
  if (adopt.length !== 1) add(fit.start, 'fit-adopt', "Platform fit needs one '- Adopt: <option | none>'");
  else {
    // `- Adopt: none — P2 stands in the way`: a reason may follow the choice
    const said = adopt[0][1].slice(6);
    const choices = [said, said.split(/\s+(?:—|–|--?)\s+|[;,.:(]\s*/)[0], said.split(/\s+(?:—|–|--?)\s+/)[0]].map((x) => clean(bare(x)));
    if (!choices.some((x) => x === 'none' || within.has(x))) add(adopt[0][0], 'fit-adopt', `'${bare(adopt[0][1].slice(6))}' is not an option within the platform rules; an option that breaks a rule is reported, never adopted`);
  }
  return out;
}

export function isDecisionRecord(root, relPath) {
  const name = path.posix.basename(relPath);
  return relPath.startsWith(`${K.decisionsRoot(root)}/`) && name.endsWith('.md') && !/^(?:readme|index|template)\.md$/i.test(name);
}

/** What an approved platform asks of a decision record: the rules it follows, and none broken. */
export function decisionProblems(root, lines) {
  const p = approved(root);
  if (!p) return [];
  if (p.problems.length) return p.problems.map((m) => problem(1, 'platform-integrity', m));
  const sections = K.parseSections(K.stripHtmlComments(lines));
  const sec = sections.get('platform rules');
  const out = [];
  const add = (line, rule, msg) => out.push(problem(line, rule, msg));
  if (!sec) add(1, 'missing-section', "required section '## Platform rules' not found: list each rule the decision follows");
  else {
    const bullets = bulletsOf(sec).map(([line, t]) => [line, t.trim().slice(2).trim()]);
    if (!bullets.length) add(sec.start, 'decision-rules', "list '- P1: follows — how', or '- none: <reason>'");
    const seen = new Set();
    for (const [line, t] of bullets) {
      if (/^none\b/i.test(t)) {
        if (/^none: no platform rule applied when this was written$/i.test(t)) add(line, 'decision-rules', 'this is the template\'s own line; list each rule the decision touches, or say why none does');
        else if (!/^none:\s*\S/i.test(t) || bullets.length > 1) add(line, 'decision-rules', "'- none: <reason>' stands alone and gives its reason");
        continue;
      }
      const m = /^(P\d+)\s*:\s*(follows|breaks)\b\s*(?:—|–|-|:)?\s*(.*)$/i.exec(t);
      if (!m) { add(line, 'decision-rules', `'${t}' must read '- P1: follows — how'`); continue; }
      if (!p.rules.some((r) => r.id === m[1])) add(line, 'decision-rules', `${m[1]} is not an approved rule`);
      if (seen.has(m[1])) add(line, 'decision-rules', `${m[1]} is listed twice`);
      seen.add(m[1]);
      if (m[2].toLowerCase() === 'breaks') add(line, 'decision-breaks-rule', `a decision cannot break ${m[1]}; change the rule first through /zi-platform`);
      else if (!m[3]) add(line, 'decision-rules', `${m[1]}: say how the decision follows it`);
    }
  }
  for (const [line, t] of sections.get('new dependencies')?.bullets() ?? []) {
    const name = /^\s*-\s*`?(@?[^\s`@]+)/.exec(t)?.[1] ?? '';
    const hit = name && forbidden(p).find((f) => isPackage(name, f.name));
    if (hit) add(line, 'decision-breaks-rule', `${hit.rule} forbids ${hit.name}; change the rule first through /zi-platform`);
  }
  return out;
}

/** The research template with the platform's header lines and section, when the project has an approved platform. */
export function researchTemplate(root, text) {
  const p = approved(root);
  if (!p || p.problems.length) return text;
  const lines = text.split('\n');
  const at = lines.findLastIndex((l, i) => /^- [A-Z][A-Za-z ]*:/.test(l) && i < lines.findIndex((x) => x.startsWith('## ')));
  lines.splice(at + 1, 0, `- Platform: ${stamp(p)}`, '- Brief: {{brief-slug}} {{brief-sha12}} {{Q1}}');
  const before = lines.findIndex((l) => l === '## Confidence');
  lines.splice(before < 0 ? lines.length : before, 0,
    '## Platform fit', '',
    '<!-- Every option found, checked against every approved rule (kit platform rules). The verdict is one word; for `breaks`, Why names the rule. It is only',
    '     reported. Adopt names an option that is `within`, or none. No options? Replace the table with `- none: <why>`. -->', '',
    '| Option | Rules checked | Verdict | Why |', '|---|---|---|---|',
    `| {{option}} | ${p.rules.map((r) => r.id).join(', ')} | {{within or breaks}} | {{why, with finding ids}} |`, '',
    '- Adopt: {{option or none}}', '');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Scan, snapshot, drift
// ---------------------------------------------------------------------------

const AREAS = [
  ['orm', /^(?:prisma|@prisma\/client|drizzle-orm|typeorm|sequelize|mikro-orm|@mikro-orm\/core|knex|kysely|mongoose|sqlalchemy|django-orm|diesel|sea-orm|gorm\.io\/gorm)$/],
  ['database driver', /^(?:pg|postgres|mysql2?|mongodb|better-sqlite3|sqlite3|psycopg2?(?:-binary)?|asyncpg|pymongo|pymysql|sqlx|@neondatabase\/serverless|@planetscale\/database|@supabase\/supabase-js|github\.com\/(?:lib\/pq|jackc\/pgx.*))$/],
  ['framework', /^org\.springframework(?:\.boot)?:spring-(?:boot|webmvc|webflux).*$|^io\.quarkus:.*$|^io\.micronaut:.*$|^microsoft\.aspnetcore.*$/],
  ['orm', /^org\.hibernate.*$|^org\.springframework\.boot:spring-boot-starter-data-jpa$|^microsoft\.entityframeworkcore.*$/],
  ['queue', /^org\.apache\.kafka:.*$|^org\.springframework\.kafka:.*$|^com\.rabbitmq:.*$/],
  ['database driver', /^org\.postgresql:postgresql$|^com\.mysql:.*$|^com\.datastax.*$|^org\.mongodb:.*$|^npgsql.*$/],
  ['cache', /^(?:redis|ioredis|@upstash\/redis|memcached|keyv)$/],
  ['queue', /^(?:bullmq|bull|bee-queue|pg-boss|amqplib|kafkajs|inngest|@trigger\.dev\/sdk|@temporalio\/client|celery|rq|dramatiq|@aws-sdk\/client-sqs)$/],
  ['auth', /^(?:next-auth|@auth\/core|better-auth|lucia|passport|@clerk\/.*|@auth0\/.*|jsonwebtoken|jose|firebase-admin|@supabase\/ssr|authlib)$/],
  ['framework', /^(?:next|react|vue|nuxt|svelte|@sveltejs\/kit|astro|express|fastify|hono|koa|@nestjs\/core|django|flask|fastapi|axum|actix-web)$/],
  ['validation', /^(?:zod|joi|yup|valibot|ajv|pydantic)$/],
  ['payments', /^(?:stripe|@stripe\/.*|braintree|@paddle\/.*)$/],
  ['storage', /^(?:@aws-sdk\/client-s3|@google-cloud\/storage|@azure\/storage-blob|boto3)$/],
  ['email', /^(?:resend|nodemailer|@sendgrid\/mail|postmark)$/],
  ['observability', /^(?:@sentry\/.*|sentry-sdk|pino|winston|@opentelemetry\/.*|dd-trace)$/],
  ['tests', /^(?:vitest|jest|mocha|@playwright\/test|cypress|pytest)$/],
];
const areaOf = (name) => AREAS.find(([, re]) => re.test(name))?.[0] ?? null;

// ---------------------------------------------------------------------------
// Tables, from a Prisma schema or from SQL migrations (Drizzle, Kysely, golang-migrate, Flyway, hand-written)
// ---------------------------------------------------------------------------

const unquote = (s) => s.split('.').at(-1).replace(/["`[\]]/g, '');
const NAME = '(?:["`[]?[\\w$]+["`\\]]?\\.)?["`[]?[\\w$]+["`\\]]?';

/** Split on commas outside parentheses and quotes. */
function topLevel(s) {
  const out = [''];
  let depth = 0;
  let q = null;
  for (const c of s) {
    if (q) { if (c === q) q = null; } else if (c === "'" || c === '"' || c === '`') q = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    if (c === ',' && !depth && !q) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

function sqlColumn(def) {
  const m = new RegExp(`^(${NAME})\\s+(.+)$`, 's').exec(def);
  if (!m || /^(?:constraint|primary|unique|foreign|check|key|index|exclude|fulltext|like)$/i.test(m[1])) return null;
  return { name: unquote(m[1]), type: (/^[\w ."]+/.exec(m[2])?.[0] ?? '').replaceAll('"', '').toLowerCase().split(/\s+(?:primary|not|null|default|unique|references|check|constraint|generated|collate)\b/)[0].trim(), nullable: !/\bnot\s+null\b|\bprimary\s+key\b|\bas\s+identity\b|^\w*serial\b/i.test(m[2]), unique: /\bunique\b|\bprimary\s+key\b/i.test(m[2]) };
}

/** Replays CREATE, ALTER and DROP TABLE over the migrations in file order. Functions and other statements are skipped. */
function sqlTables(root, files) {
  const tables = new Map();
  let ups = files.filter((f) => /\.sql$/.test(f) && /(?:^|\/)(?:migrations?|migrate|drizzle)\//.test(f) && !/(?:\.down\.sql|\/down\.sql|\.undo\.sql)$/i.test(f) && !/^U\d/.test(path.posix.basename(f)));
  // no migrations folder: a project may keep its whole schema in plain .sql files
  if (!ups.length) ups = files.filter((f) => /\.sql$/.test(f) && !/(?:^|\/)(?:tests?|fixtures?|seeds?|demo|upgrade)\//.test(f));
  for (const f of ups) {
    const raw = read(path.join(root, f)).split(/^--\s*(?:\+goose Down|migrate:down)\b.*$/im)[0];
    const sql = raw.replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, (x) => x.replace(/[^\n]/g, ' ')).replace(/--.*$/gm, (x) => ' '.repeat(x.length)).replace(/\/\*[\s\S]*?\*\//g, (x) => x.replace(/[^\n]/g, ' '));
    for (const m of sql.matchAll(/[^;]+/g)) {
      const text = m[0];
      const at = lineAt(sql, m.index + text.search(/\S|$/));
      let x = new RegExp(`^\\s*create\\s+(?:unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?(${NAME})\\s*\\(([\\s\\S]*)\\)`, 'i').exec(text);
      if (x) {
        const t = { name: unquote(x[1]), file: f, line: at, columns: [] };
        const defs = topLevel(x[2]);
        t.columns = defs.map(sqlColumn).filter(Boolean);
        for (const d of defs) { const u = /(?:unique|primary\s+key)\s*(?:nulls\s+not\s+distinct\s*)?\(\s*(["`\w]+)\s*\)/i.exec(d); const c = u && t.columns.find((y) => y.name === unquote(u[1])); if (c) c.unique = true; }
        if (!tables.has(t.name)) tables.set(t.name, t);
        continue;
      }
      x = new RegExp(`^\\s*drop\\s+table\\s+(?:if\\s+exists\\s+)?(${NAME})`, 'i').exec(text);
      if (x) { tables.delete(unquote(x[1])); continue; }
      x = new RegExp(`^\\s*create\\s+unique\\s+index\\s[\\s\\S]*?\\son\\s+(${NAME})[^(]*\\(\\s*(["\`\\w]+)\\s*\\)\\s*$`, 'i').exec(text);
      if (x) { const c = tables.get(unquote(x[1]))?.columns.find((y) => y.name === unquote(x[2])); if (c) c.unique = true; continue; }
      x = new RegExp(`^\\s*alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?(${NAME})\\s+([\\s\\S]*)$`, 'i').exec(text);
      const t = x && tables.get(unquote(x[1]));
      if (!t) continue;
      for (const a of topLevel(x[2])) {
        const col = (re) => { const y = new RegExp(re, 'i').exec(a); return y && t.columns.find((c) => c.name === unquote(y[1])); };
        const add = /^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?([\s\S]+)$/i.exec(a);
        const renamed = new RegExp(`^rename\\s+to\\s+(${NAME})`, 'i').exec(a);
        const renamedColumn = new RegExp(`^rename\\s+(?:column\\s+)?(${NAME})\\s+to\\s+(${NAME})`, 'i').exec(a);
        if (renamed) { tables.delete(t.name); t.name = unquote(renamed[1]); tables.set(t.name, t); }
        else if (renamedColumn) { const c = t.columns.find((y) => y.name === unquote(renamedColumn[1])); if (c) c.name = unquote(renamedColumn[2]); }
        else if (add) {
          const c = sqlColumn(add[1]);
          const u = /\bunique\s*\(\s*(["`\w]+)\s*\)/i.exec(add[1]);
          if (c) t.columns.push(c);
          else if (u) { const k = t.columns.find((y) => y.name === unquote(u[1])); if (k) k.unique = true; }
        } else if (/^drop\s+(?!constraint)/i.test(a)) { const c = col(`^drop\\s+(?:column\\s+)?(?:if\\s+exists\\s+)?(${NAME})`); if (c) t.columns.splice(t.columns.indexOf(c), 1); }
        else if (/set\s+not\s+null/i.test(a)) { const c = col(`^alter\\s+(?:column\\s+)?(${NAME})`); if (c) c.nullable = false; }
        else if (/drop\s+not\s+null/i.test(a)) { const c = col(`^alter\\s+(?:column\\s+)?(${NAME})`); if (c) c.nullable = true; }
      }
    }
  }
  return [...tables.values()];
}

function prismaTables(root, files) {
  const texts = files.filter((f) => f.endsWith('.prisma')).map((f) => [f, read(path.join(root, f))]);
  const models = texts.flatMap(([f, t]) => [...t.matchAll(/^model\s+(\w+)\s*\{([^}]*)\}/gm)].map((m) => [f, t, m]));
  const names = new Set(models.map(([, , m]) => m[1]));
  return models.map(([file, t, m]) => ({
    name: /@@map\(\s*(?:name:\s*)?"([^"]+)"/.exec(m[2])?.[1] ?? m[1], file, line: lineAt(t, m.index),
    columns: [...m[2].matchAll(/^[ \t]*(\w+)[ \t]+(\w+)(\[\])?(\?)?(.*)$/gm)].filter((c) => !names.has(c[2]) && !c[3])
      .map((c) => ({ name: /@map\(\s*(?:name:\s*)?"([^"]+)"/.exec(c[5])?.[1] ?? c[1], type: c[2].toLowerCase(), nullable: Boolean(c[4]), unique: /@(?:id|unique)\b/.test(c[5]) })),
  }));
}
/** A Prisma schema says it all; its SQL migrations are generated from it. */
export const tablesOf = (root, files) => (files.some((f) => f.endsWith('.prisma')) ? prismaTables(root, files) : sqlTables(root, files));

const ENGINES = [[/^(?:postgres(?:ql)?|pg|cockroachdb|@neondatabase\/serverless|@vercel\/postgres|psycopg2?(?:-binary)?|asyncpg|npgsql.*|org\.postgresql:.*|.*\/(?:pq|pgx.*))$/, 'postgresql'], [/^(?:mysql2?|mariadb|planetscale|pymysql|@planetscale\/database|singlestore)$/, 'mysql'], [/^(?:sqlite3?|better-sqlite3|turso|libsql|@libsql\/client)$/, 'sqlite']];
const engineOf = (name) => ENGINES.find(([re]) => re.test(name))?.[1] ?? null;

/** Columns where two equal values usually mean one thing recorded twice; unique ones too, since `A@x.com` and `a@x.com` differ to the database. */
const MAYBE_SAME = /(?:^|_)(?:e?mail|phone|slug|sku|code|username|handle|domain|hostname|vat|iban|external_?id|reference|number)(?:_|$)|[a-z](?:Email|Phone|Slug|Sku|Code|ExternalId|Number)$/;

/** SQL that reads nothing but counts. It is printed, never run here: the owner decides where it runs. */
export function profileSql(root, engine, tables) {
  const q = (n) => (engine === 'mysql' ? `\`${n}\`` : `"${n}"`);
  const since = (days) => (engine === 'mysql' ? `now() - interval ${days} day` : `now() - interval '${days} days'`);
  const out = [
    '-- Data profile for /zi-platform. Every statement only counts; no value from a row is shown.',
    '-- Run it yourself, best on a replica or at a quiet hour: each query reads a whole table once.',
    '-- If the database uses row level security, use a role that may read every row, or the counts are too low.',
  ];
  if (engine === 'postgresql') {
    out.push('BEGIN TRANSACTION READ ONLY;', "SET LOCAL statement_timeout = '60s';", '', '-- Size of each table, from the catalog (an estimate, instant)',
      "SELECT relname AS \"table\", reltuples::bigint AS \"rows (estimate)\", pg_size_pretty(pg_total_relation_size(c.oid)) AS size FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') ORDER BY pg_total_relation_size(c.oid) DESC;", '');
  } else if (engine === 'mysql') out.push('START TRANSACTION READ ONLY;', 'SET SESSION MAX_EXECUTION_TIME = 60000;', '');
  for (const t of tables) {
    const has = (re) => t.columns.find((c) => re.test(c.name) && /date|time/.test(c.type))?.name;
    const created = engine === 'sqlite' ? null : has(/^(?:created|inserted|occurred|received|submitted)(?:_?at|_?on)?$/i);
    const same = t.columns.filter((c) => MAYBE_SAME.test(c.name) && /char|text|string|citext/.test(c.type));
    const cols = ['count(*) AS "rows"'];
    if (created) for (const d of [30, 365]) cols.push(`count(CASE WHEN ${q(created)} > ${since(d)} THEN 1 END) AS ${q(`new in ${d} days`)}`);
    for (const c of t.columns.filter((x) => x.nullable)) cols.push(`count(*) - count(${q(c.name)}) AS ${q(`${c.name}: empty`)}`);
    for (const c of same) cols.push(`count(${q(c.name)}) - count(DISTINCT lower(trim(${q(c.name)}))) AS ${q(`${c.name}: repeated`)}`);
    out.push(`-- ${t.name} (${t.file}:${t.line})`, `SELECT '${t.name}' AS ${q('table')}, ${cols.join(',\n  ')}\nFROM ${q(t.name)};`, '');
  }
  if (engine !== 'sqlite') out.push('ROLLBACK;');
  return out.join('\n');
}

function profile(root) {
  const files = projectFiles(root);
  const tables = tablesOf(root, files);
  if (!tables.length) return refuse('no tables found in a .prisma file or in SQL migrations; write the counts by hand from the schema');
  const engine = engineOf(scan(root).inventory.find((i) => i.area === 'database')?.choice ?? '');
  if (!engine) return refuse('the database is not PostgreSQL, MySQL or SQLite, or the repository does not say which; write the counts by hand from the schema');
  // rows kept in another store are not in these tables, so the counts would mislead without a word about it
  const other = [...new Set(dependencies(root, files).map((d) => /^(?:@clickhouse\/client|clickhouse|mongodb|mongoose|@elastic\/elasticsearch|cassandra-driver|@aws-sdk\/client-dynamodb)$/.exec(d.name)?.[0]).filter(Boolean))];
  return say(`${other.length ? `-- NOT COVERED: this project also uses ${other.join(', ')}. Data kept there needs its own counts.\n` : ''}${profileSql(root, engine, tables)}`);
}

/** What the repository itself shows. Facts with their file and line; nothing inferred, no credential file opened. */
export function scan(root) {
  const files = projectFiles(root);
  const text = (f) => read(path.join(root, f));
  const deps = {};
  const inventory = [];
  for (const d of dependencies(root, files)) {
    const line = K.splitlines(text(d.file))[d.line - 1] ?? '';
    const version = d.version ?? /"\s*:\s*"([^"]+)"/.exec(line)?.[1] ?? /([<>=~^!]=?\s*[\d.]+|v?\d+(?:\.\d+)+)/.exec(line)?.[1] ?? 'unstated';
    (deps[d.file] ??= {})[d.name] = version;
    const area = areaOf(d.name);
    if (area) inventory.push({ area, choice: d.name, version, evidence: `[verified: ${d.file}:${d.line}]` });
  }
  const models = {};
  for (const f of files.filter((x) => x.endsWith('.prisma'))) {
    const t = text(f);
    const source = /^\s*datasource\s+\w+\s*\{[^}]*?\bprovider\s*=\s*"([^"]+)"/m.exec(t);
    if (source) {
      const line = lineAt(t, source.index + source[0].length);
      inventory.push({ area: 'database', choice: source[1], version: 'unstated', evidence: `[verified: ${f}:${line}]` });
    }
    for (const m of t.matchAll(/^(model|enum)\s+(\w+)\s*\{([^}]*)\}/gm)) {
      models[m[2]] = { kind: m[1], file: f, line: lineAt(t, m.index), fields: m[3].split('\n').map((l) => K.normalize(l.replace(/\/\/.*/, ''))).filter((l) => l && !l.startsWith('@@')).length, sha: shaOf(K.normalize(m[3])).slice(0, 12) };
    }
  }
  if (!Object.keys(models).length) for (const t of sqlTables(root, files)) models[t.name] = { kind: 'table', file: t.file, line: t.line, fields: t.columns.length, sha: shaOf(JSON.stringify(t.columns)).slice(0, 12) };
  if (!inventory.some((i) => i.area === 'database')) {
    for (const f of files.filter((x) => /(?:^|\/)drizzle\.config\.[cm]?[jt]s$/.test(x))) {
      const t = text(f);
      const m = /\bdialect:\s*["'](\w+)["']/.exec(t);
      if (m) inventory.push({ area: 'database', choice: m[1], version: 'unstated', evidence: `[verified: ${f}:${lineAt(t, m.index)}]` });
    }
    const driver = inventory.find((i) => i.area === 'database driver' && engineOf(i.choice));
    if (driver && !inventory.some((i) => i.area === 'database')) inventory.push({ area: 'database', choice: engineOf(driver.choice), version: 'unstated', evidence: driver.evidence });
  }
  const infrastructure = {};
  const infra = (f, t, raw, index, area) => {
    const name = raw.replace(/\$\{\w+:?-([^}]*)\}/g, '$1'); // `${IMAGE:-app:1}` runs app:1 unless told otherwise
    (infrastructure[f] ??= []).push(name);
    if (area) {
      const [, choice, version] = /^(.*?)(?::([^:/]+))?$/.exec(name);
      inventory.push({ area, choice, version: version ?? 'unstated', evidence: `[verified: ${f}:${lineAt(t, index)}]` });
    }
  };
  for (const f of files) {
    const base = path.posix.basename(f);
    if (/^(?:docker-)?compose[\w.-]*\.ya?ml$/.test(base)) { const t = text(f); for (const m of t.matchAll(/^[ \t]*image:[ \t]*["']?([^\s"'#]+)/gm)) infra(f, t, m[1], m.index, 'service'); }
    else if (/^(?:.*\.)?Dockerfile(?:\..*)?$/.test(base)) {
      const t = text(f);
      const stages = new Set([...t.matchAll(/^FROM[ \t].*[ \t]AS[ \t]+(\S+)/gim)].map((m) => m[1].toLowerCase())); // `FROM build` names a stage, not an image
      for (const m of t.matchAll(/^FROM[ \t]+(?:--\S+[ \t]+)?(\S+)/gim)) if (!stages.has(m[1].toLowerCase())) infra(f, t, m[1], m.index, 'base image');
    }
    else if (f.endsWith('.tf')) { const t = text(f); for (const m of t.matchAll(/^resource\s+"([^"]+)"\s+"([^"]+)"/gm)) infra(f, t, `${m[1]}.${m[2]}`, m.index); }
    else if (/^\.github\/workflows\/.*\.ya?ml$/.test(f)) { infrastructure[f] ??= []; const t = text(f); for (const m of t.matchAll(/^[ \t]*image:[ \t]*["']?([^\s"'#]+)/gm)) if (!infrastructure[f].includes(m[1])) infra(f, t, m[1], m.index, 'CI service'); }
    else if ( /^(?:vercel\.json|netlify\.toml|fly\.toml|render\.yaml|railway\.(?:json|toml)|serverless\.ya?ml|wrangler\.(?:toml|jsonc?)|firebase\.json|Procfile)$/.test(base) || f === 'supabase/config.toml') infrastructure[f] ??= [];
  }
  const env = files.filter((f) => ENV_EXAMPLE.test(f)).flatMap((f) => [...text(f).matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w*)=/gm)].map((m) => m[1]));
  const decisions = files.filter((f) => isDecisionRecord(root, f) || /(?:^|\/)(?:adrs?|decisions)\/(?!(?:readme|index|template)\.md$)[^/]+\.md$/i.test(f));
  const source = {};
  for (const f of files) { const ext = path.posix.extname(f); if (IMPORTS.some(([re]) => re.test(f))) source[ext] = (source[ext] ?? 0) + 1; }
  return { inventory, dependencies: deps, models, infrastructure, env_names: [...new Set(env)].sort(), decisions, migrations: files.filter((f) => /(?:^|\/)migrations?\/.*\.(?:sql|py|[jt]s)$/.test(f)).length, source_files: source };
}

/** The part of a scan the lock keeps, to compare with later. */
const LANGUAGES = { TypeScript: /\.(?:[cm]?ts|tsx)$/, JavaScript: /\.(?:[cm]?js|jsx)$/, Java: /\.java$/, Kotlin: /\.kts?$/, Python: /\.py$/, Go: /\.go$/, Rust: /\.rs$/, 'C#': /\.cs$/, 'C or C++': /\.(?:c|cc|cpp|h|hpp)$/, Ruby: /\.rb$/, PHP: /\.php$/, Swift: /\.swift$/, Solidity: /\.sol$/, Scala: /\.scala$/, Elixir: /\.exs?$/, Dart: /\.dart$/ };
const languages = (root) => {
  const files = projectFiles(root);
  return Object.entries(LANGUAGES).map(([n, re]) => [n, files.filter((f) => re.test(f)).length]).filter(([, c]) => c).sort((a, b) => b[1] - a[1]);
};

/** Packages the scan has no name for, by how many files import them: often the part that matters most. */
function widelyUsed(root, files) {
  const known = new Set(dependencies(root, files).filter((d) => !areaOf(d.name)).map((d) => d.name));
  const count = {};
  for (const f of files) {
    if (!IMPORTS.some(([ext]) => ext.test(f)) || fs.statSync(path.join(root, f)).size > 1024 * 1024) continue;
    const seen = new Set(importsOf(f, read(path.join(root, f))).map((i) => i.name.toLowerCase().split('/').slice(0, i.name.startsWith('@') ? 2 : 1).join('/')));
    for (const n of seen) if (known.has(n)) count[n] = (count[n] ?? 0) + 1;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 12);
}
const snapshotOf = (s) => ({ dependencies: s.dependencies, models: Object.fromEntries(Object.entries(s.models).map(([n, m]) => [n, m.sha])), infrastructure: s.infrastructure, env_names: s.env_names });

/** What differs between the approved snapshot and the repository now: [{ area, change, item, from, to }]. */
export function drift(root, p = approved(root)) {
  const [before, now] = [p.lock.snapshot ?? {}, snapshotOf(scan(root))];
  const out = [];
  const compare = (area, a = {}, b = {}) => {
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const [from, to] = [a[k] ?? null, b[k] ?? null];
      if (from !== to) out.push({ area, change: from === null ? 'added' : to === null ? 'removed' : 'changed', item: k, from, to });
    }
  };
  const flat = (o, value) => Object.fromEntries(Object.entries(o ?? {}).flatMap(([file, v]) => value(file, v)));
  const deps = (o) => flat(o, (file, v) => Object.entries(v).map(([n, ver]) => [`${n} (${file})`, ver]));
  const infra = (o) => flat(o, (file, v) => [[file, 'present'], ...v.map((x) => [`${x} (${file})`, 'present'])]);
  compare('dependency', deps(before.dependencies), deps(now.dependencies));
  compare('schema', before.models, now.models);
  compare('infrastructure', infra(before.infrastructure), infra(now.infrastructure));
  compare('environment', Object.fromEntries((before.env_names ?? []).map((n) => [n, 'present'])), Object.fromEntries(now.env_names.map((n) => [n, 'present'])));
  // a second choice in an area that already had one is the change most likely to need a rule
  const had = new Map(Object.values(before.dependencies ?? {}).flatMap((v) => Object.keys(v)).filter(areaOf).map((n) => [areaOf(n), n]));
  for (const d of out) if (d.area === 'dependency' && d.change === 'added') { const a = areaOf(d.item.split(' ')[0]); if (had.has(a)) d.note = `a second ${a} next to ${had.get(a)}`; }
  return out;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

const say = (s) => { process.stdout.write(s + '\n'); return 0; };
const refuse = (msgs, code = 1) => { for (const m of [msgs].flat()) process.stderr.write(`platform: ${m}\n`); return code; };
const show = (file, list) => list.map((x) => `${file}:${x.line}: ${x.rule}: ${x.message}`);
const write = (root, rel, text) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(`${p}.${process.pid}.tmp`, text);
  fs.renameSync(`${p}.${process.pid}.tmp`, p);
};

/**
 * The lock a new approval follows: the default branch's where this branch left it, so two approvals in one pull request
 * are one revision for CI; the working copy's when no base can be read.
 */
function previousLock(root) {
  const base = K.resolvableBase(root, K.loadKitJson(root).default_branch ?? 'main') ?? K.resolvableBase(root, 'master');
  if (base) {
    try {
      const at = K.git(['merge-base', base, 'HEAD'], root).trim();
      const lines = K.fileLinesAt(root, LOCK, at);
      return lines ? JSON.parse(lines.join('\n')) : null;
    } catch {
      // no common history or an unreadable lock there: fall through
    }
  }
  return readLock(root);
}

function approve(root, by, acceptDebt) {
  const name = String(by ?? '').trim();
  if (!name) return refuse('--by <name> is required: the person who approves the rules');
  if (!isPerson(name)) return refuse(`'${name}' is not a person; only the owner approves platform rules`);
  if (K.findLane(root) || /^(?:wt|spec)\//.test(branchOf(root))) return refuse('platform rules are never approved inside a lane; run this in the main checkout');
  if (!exists(root, DRAFT)) return refuse(`${DRAFT} does not exist; write it with /zi-platform`);
  const old = exists(root, LOCK) ? integrityProblems(root) : [];
  if (old.length) return refuse(old);
  const text = read(path.join(root, DRAFT));
  const problems = platformDocProblems(root, K.splitlines(text));
  if (problems.length) return refuse([...show(DRAFT, problems), `${problems.length} problem(s); nothing approved`], 2);
  if (/^proposed/i.test(K.headerFields(K.splitlines(text)).get('priorities')?.[1] ?? '')) return refuse(`the order of the needs is still a proposal; agree it with the owner, then set '- Priorities: confirmed by <name>' in ${DRAFT}`);
  if (!exists(root, REASONING)) return refuse(`${REASONING} does not exist: nobody approves rules without seeing the thinking behind them. Write it with /zi-platform, then check it with: kit platform reasoning --repo .`);
  const gaps = reasoningProblems(root, K.readLines(path.join(root, REASONING)), K.splitlines(text));
  if (gaps.length) return refuse([...show(REASONING, gaps), `${gaps.length} problem(s) in the reasoning; nothing approved`], 2);
  const outside = (K.parseSections(K.stripHtmlComments(K.readLines(path.join(root, REASONING)))).get('challenge')?.tableRows() ?? []).filter(([, c]) => c[1]?.toLowerCase() !== 'same agent').length;
  if (outside < 3) return refuse('only the author has questioned this design; an agent that did not write it (or you) must raise at least three objections first');
  const { checks, rules, needs } = parsePlatform(K.splitlines(text));
  const open = needs.filter((n) => /\[proposed\b/.test(n.source)).map((n) => n.id);
  if (open.length) return refuse(`${open.join(', ')}: the value is still an agent's proposal; the owner accepts or changes it, and the source becomes [human: Name YYYY-MM-DD]`);
  const found = hits(root, checks);
  const { violations } = against(found, readLock(root)?.baseline ?? {});
  if (violations.length && !acceptDebt) return refuse([...violations.map(showHit), `the code already breaks these rules in ${violations.length} place(s); fix them, or record them as known debt with --accept-debt`]);
  const prev = previousLock(root);
  const body = text.split(/\r\n|\r|\n/).map((l) => l.trimEnd()).join('\n').trim() + '\n';
  const lock = {
    version: 1, revision: (prev?.revision ?? 0) + 1, sha256: shaOf(body), previous_sha256: prev?.sha256 ?? null, approved_by: name, approved_at: K.isoSeconds(),
    commit: headOf(root), snapshot: snapshotOf(scan(root)), baseline: countHits(found),
  };
  write(root, PLATFORM, body);
  write(root, LOCK, JSON.stringify(lock, null, 2) + '\n');
  fs.rmSync(path.join(root, DRAFT));
  for (const w of idleChecks(root, checks)) say(`warning: ${w}`);
  return say(`platform: revision ${lock.revision} approved by ${name}: ${rules.length} rule(s), ${rules.filter((r) => r.enforced === 'script').length} checked by script, ${found.length} known debt. Commit ${PLATFORM} and ${LOCK}.`);
}
const gitText = (args, root) => { try { return K.git(args, root).trim(); } catch { return ''; } };
const branchOf = (root) => gitText(['rev-parse', '--abbrev-ref', 'HEAD'], root);
const headOf = (root) => gitText(['rev-parse', '--short', 'HEAD'], root) || null;

function check(root) {
  const p = approved(root);
  if (!p) return say(`platform: ${NONE_YET}`);
  if (p.problems.length) return refuse(p.problems);
  const { violations, debt, fixed } = checkCode(root);
  if (violations.length) return refuse([...violations.map(showHit), `${violations.length} violation(s) of the approved rules (revision ${p.revision}). Fix the code; only the owner changes a rule, through /zi-platform.`]);
  for (const w of idleChecks(root, p.checks)) say(`warning: ${w}`);
  const review = p.rules.filter((r) => r.enforced === 'review').map((r) => r.id);
  return say(`platform: ok at revision ${p.revision}${debt.length ? `; ${debt.length} known debt` : ''}${fixed.length ? `; ${fixed.length} debt fixed since approval` : ''}${review.length ? `; not checked by a script, for the reviewer: ${review.join(', ')}` : ''}`);
}

function showDrift(root, json) {
  const p = approved(root);
  if (!p) return say(json ? '[]' : `platform: ${NONE_YET}`);
  const list = drift(root, p);
  if (json) return say(JSON.stringify(list, null, 2));
  for (const m of p.problems) say(`broken: ${m}`);
  for (const d of list) say(`${d.change.padEnd(7)} ${d.area}: ${d.item}${d.change === 'changed' ? ` ${d.from} -> ${d.to}` : ''}${d.note ? `  (${d.note})` : ''}`);
  return say(`platform: ${list.length} change(s) since revision ${p.revision}, approved ${p.lock.approved_at} by ${p.lock.approved_by}`);
}

function showRules(root, json) {
  const p = approved(root);
  if (!p) return say(json ? 'null' : `platform: ${NONE_YET}`);
  if (p.problems.length) return refuse(p.problems);
  const needs = p.needs.map(({ id, need, value, priority, unknown }) => ({ id, need, value, priority, unknown }));
  const rules = p.rules.map(({ id, rule, why, serves, enforced }) => ({ id, rule, why, serves, enforced }));
  if (json) return say(JSON.stringify({ revision: p.revision, sha8: p.sha8, platform: stamp(p), needs, rules }, null, 2));
  say(`Platform: ${stamp(p)}\n\nNeeds, most important first:`);
  for (const n of needs) say(`${n.priority}. ${n.id} ${n.need}: ${n.value}`);
  say('\nRules:');
  for (const r of rules) say(`${r.id} ${r.rule}  (why: ${r.why}; serves ${r.serves.join(', ')}; ${r.enforced})`);
  return 0;
}

function brief(root, cmd, slug, amend) {
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug)) return refuse(`'${slug}' is not a slug (lowercase letters, digits and -)`);
  const p = approved(root);
  if (!p) return refuse(NONE_YET);
  if (p.problems.length) return refuse(p.problems);
  const rel = `${BRIEFS}/${slug}.md`;
  const file = path.join(root, rel);
  if (cmd === 'brief-new') {
    const values = { slug, date: K.isoSeconds().slice(0, 10), platform: stamp(p), priorities: p.needs.map((n) => `- ${n.id} (${n.priority}): ${n.need}: ${n.value}`).join('\n'), rules: p.rules.map((r) => `- ${r.id}: ${r.rule}`).join('\n') };
    if (K.isFile(file)) {
      const old = read(file);
      const lines = K.splitlines(old);
      const was = K.headerFields(lines).get('platform');
      if (!was || was[1] === values.platform) return refuse(`${rel} exists and is at the current rules`);
      lines[was[0] - 1] = `- Platform: ${values.platform}`;
      for (const [name, body] of [['rules in scope', values.rules], ['priorities', values.priorities]]) { // the later section first
        const sec = K.parseSections(lines).get(name);
        if (sec) lines.splice(sec.start, sec.lines.length, '', ...body.split('\n'), '');
      }
      write(root, rel, lines.join('\n') + '\n');
      return say(`platform: ${rel} now names ${values.platform}, with its needs and rules. Check that the question still stands, then lock it${readLocks(root, slug).length ? ' with --amend "<why>"' : ''}`);
    }
    const t = read(path.join(K.KIT_DIR, 'templates', 'brief.md'));
    write(root, rel, t.replace(/\{\{(\w+)\}\}/g, (m, k) => values[k] ?? m));
    return say(`platform: wrote ${rel}; fill it, then kit platform brief-lock ${slug}`);
  }
  if (!K.isFile(file)) return refuse(`${rel} does not exist; start with kit platform brief-new ${slug}`);
  const text = read(file);
  const problems = briefProblems(root, K.splitlines(text), slug, null); // a brief is locked under the rules of today
  if (problems.length) return refuse([...show(rel, problems), `${problems.length} problem(s)`], 2);
  const sha = briefSha(text);
  const locks = readLocks(root, slug);
  if (cmd === 'brief-check') {
    const state = briefState(root, slug);
    return locks.length && !state.locked ? refuse(state.why) : say(`platform: ${rel} is valid; ${state.locked ? `locked at ${sha.slice(0, 12)}` : 'not locked yet'}`);
  }
  const last = locks.at(-1);
  if (last?.sha === sha) return say(`platform: ${slug} is already locked at ${sha.slice(0, 12)}`);
  const reason = String(amend ?? '').trim();
  if (last && !reason) return refuse(`${slug} is locked at ${last.sha.slice(0, 12)} and its text changed; a question never changes silently: --amend "<why>"`);
  const at = K.isoSeconds();
  if (last) {
    const row = `| ${at.slice(0, 10)} | ${K.normalize(reason).replaceAll('|', '\\|')} | ${last.sha.slice(0, 12)} | ${sha.slice(0, 12)} |`;
    const body = text.trimEnd();
    const sec = K.parseSections(K.splitlines(body)).get('amendments');
    const lines = K.splitlines(body);
    if (!sec) lines.push('', '## Amendments', '', '| Date | Reason | From | To |', '|---|---|---|---|', row);
    else {
      const lastRow = sec.lines.findLast(([, t]) => t.trim().startsWith('|'));
      if (lastRow) lines.splice(lastRow[0], 0, row);
      else lines.splice(sec.start, 0, '', '| Date | Reason | From | To |', '|---|---|---|---|', row);
    }
    write(root, rel, lines.join('\n') + '\n');
  }
  fs.appendFileSync(path.join(root, LOCKS), JSON.stringify({ slug, sha, at, reason: last ? reason : null, previous: last?.sha ?? null }) + '\n');
  return say(`platform: ${slug} locked at ${sha.slice(0, 12)}${last ? ` (was ${last.sha.slice(0, 12)})` : ''}; research files name it as '- Brief: ${slug} ${sha.slice(0, 12)} <Q id>'`);
}

const HOOK = `#!/bin/sh
# agent-kit: the code must follow docs/platform/PLATFORM.md (kit platform check)
command -v kit >/dev/null 2>&1 || { echo "pre-commit: 'kit' is not on PATH; run the kit's install.sh" >&2; exit 1; }
exec kit platform check --repo "$(git rev-parse --show-toplevel)"
`;

function installHook(root) {
  const hook = path.resolve(root, K.git(['rev-parse', '--git-path', 'hooks/pre-commit'], root).trim());
  const managed = gitText(['config', 'core.hooksPath'], root); // husky and the like own that folder
  if (fs.existsSync(hook) && read(hook).includes('kit platform check')) return say(`platform: ${hook} already runs the check`);
  if (managed || fs.existsSync(hook)) return say(`platform: ${managed ? `git hooks are managed in ${managed}` : `${hook} exists`}; left alone. Add this line to the pre-commit hook:\n  kit platform check --repo .`);
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, HOOK, { mode: 0o755 });
  return say(`platform: wrote ${hook}`);
}

export function main(argv = process.argv.slice(2)) {
  const ap = new ArgumentParser({ prog: 'platform.js', description: 'The approved platform rules: scan, validate, approve, check, drift, rules, research briefs.' });
  const sub = ap.addSubparsers({ dest: 'cmd', required: true });
  const cmd = (name) => sub.addParser(name).addArgument('--repo', { default: '.' });
  cmd('profile');
  cmd('reasoning');
  for (const name of ['scan', 'drift', 'rules']) cmd(name).addArgument('--json', { action: 'store_true' });
  cmd('validate').addArgument('path', { nargs: '?' });
  cmd('approve').addArgument('--by').addArgument('--accept-debt', { action: 'store_true' });
  cmd('check');
  for (const name of ['brief-new', 'brief-check']) cmd(name).addArgument('slug');
  cmd('brief-lock').addArgument('slug').addArgument('--amend');
  cmd('install-hook');
  const a = ap.parseArgs(argv);
  const root = K.repoRoot(K.realResolve(a.repo));
  if (a.cmd === 'scan') {
    const s = { ...scan(root), widely_used: Object.fromEntries(widelyUsed(root, projectFiles(root))) };
    if (a.json) return say(JSON.stringify(s, null, 2));
    for (const i of s.inventory) say(`| ${i.area} | ${i.choice} | ${i.version} | ${i.evidence} |`);
    const langs = languages(root);
    if (langs.length) say(`languages, by files: ${langs.map(([n, c]) => `${n} ${c}`).join(', ')}`);
    if (Object.keys(s.widely_used).length) say(`widely used, and not recognised: ${Object.entries(s.widely_used).map(([n, c]) => `${n} (${c} files)`).join(', ')}`);
    return say(`platform: ${Object.values(s.dependencies).reduce((n, d) => n + Object.keys(d).length, 0)} dependencies in ${Object.keys(s.dependencies).length} manifest(s), ${Object.keys(s.models).length} schema model(s), ${s.migrations} migration file(s), ${Object.keys(s.infrastructure).length} infrastructure file(s), ${s.decisions.length} decision record(s), ${s.env_names.length} documented environment variable(s)`);
  }
  if (a.cmd === 'profile') return profile(root);
  if (a.cmd === 'reasoning') {
    const about = exists(root, DRAFT) ? DRAFT : PLATFORM;
    for (const f of [REASONING, about]) if (!exists(root, f)) return refuse(`${f} does not exist`);
    const gaps = reasoningProblems(root, K.readLines(path.join(root, REASONING)), K.readLines(path.join(root, about)));
    if (gaps.length) return refuse([...show(REASONING, gaps), `${gaps.length} problem(s)`], 2);
    const answers = K.parseSections(K.stripHtmlComments(K.readLines(path.join(root, REASONING)))).get('short answers').tableRows();
    say(['| Question | Answer |', '|---|---|', ...answers.map(([, c]) => `| **${c[0]}** | ${c[1]} |`)].join('\n'));
    return say(`platform: ${REASONING} is complete and matches ${about}. Show the owner only the table above.`);
  }
  if (a.cmd === 'validate') {
    const rel = a.path ?? (exists(root, DRAFT) ? DRAFT : PLATFORM);
    const file = path.resolve(root, rel);
    if (!K.isFile(file)) return a.path ? refuse(`${rel} does not exist`) : say(`platform: ${NONE_YET}`);
    const lines = K.readLines(file);
    const problems = platformDocProblems(root, lines);
    if (problems.length) return refuse([...show(rel, problems), `${problems.length} problem(s)`], 2);
    for (const w of idleChecks(root, parsePlatform(lines).checks)) say(`warning: ${w}`);
    // what the code breaks already: the owner sees it before approving, and decides to fix it or accept it
    const broken = against(hits(root, parsePlatform(lines).checks), readLock(root)?.baseline ?? {}).violations;
    for (const h of broken) say(`already broken: ${showHit(h)}`);
    const fromCode = parsePlatform(lines).needs.filter((n) => /\[verified:/.test(n.source) && !/\[(?:human|measured|proposed)\b/.test(n.source)).map((n) => n.id);
    if (fromCode.length) say(`for the owner to confirm: ${fromCode.join(', ')} rest only on files, which show what was built, not what is needed`);
    return say(`platform: ${rel} is valid${broken.length ? `; the code breaks its rules in ${broken.length} place(s)` : ''}`);
  }
  if (a.cmd === 'approve') return approve(root, a.by, a.accept_debt);
  if (a.cmd === 'check') return check(root);
  if (a.cmd === 'drift') return showDrift(root, a.json);
  if (a.cmd === 'rules') return showRules(root, a.json);
  if (a.cmd === 'install-hook') return installHook(root);
  if (a.cmd?.startsWith('brief-')) return brief(root, a.cmd, a.slug, a.amend);
  return refuse(ap.usage(), 2);
}

if (K.isMain(import.meta.url)) process.exitCode = main();
export { hits, parsePlatform };
