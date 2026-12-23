// `factory locate <goal.md>`: Step 3 of docs/plans/factory-locate-plan.md. A
// script, not an agent: the goal's targets, one `factory impact` and the
// symbols the goal changes give every connected file one class and the lines
// a builder reads, so the same goal always gives the same list.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, relative } from 'node:path';
import { impact, indexMap, isTest } from './impact.js';
import { ARROW, MAP_ID } from './intake/check.js';
import { parseChange } from './intake/facts.js';
import { migrationDirs } from './init/ladder.js';
import { readMap } from './map/build.js';
import { belowSyntactic, languageOf, readText } from './map/coverage.js';
import { ID, importTable, matchParen, skipString } from './map/extract.js';
import { CODE_EXT, lineIndex, stringSpans, stripComments } from './map/source.js';
import { escape, findMentions, mentionTerms } from './mentions.js';
import { listFiles, readJson } from './repo.js';
import { readGoal, triage, untagged } from './triage.js';

export const CLASSES = ['Must change', 'Regenerate', 'Should change', 'Verify only', 'No impact'];
const BREAKS = new Set(['remove', 'rename', 'type']);
const PROBE_MS = 10 * 60 * 1000;
// Should change is a budget, not a rule (the plan's focus: at most 3x the real change), sized by the lane: a small change
// by its targets, a wide one by its targets and acceptance criteria. Bonuses on impact's score: a barrel or registry,
// and each changed symbol a file uses.
const shouldBudget = (lane, targets, acs) => (lane <= 1
  ? { budget: Math.max(5, 2 * targets), formula: `lane ${lane}: max(5, 2 x ${targets} target(s))` }
  : { budget: Math.max(10, 3 * (targets + acs)), formula: `lane ${lane}: max(10, 3 x (${targets} target(s) + ${acs} acceptance criteria))` });
const BARREL_BONUS = 1;
const SYMBOL_BONUS = 0.5;
// A slice wider than this is a section, not a slice: a use inside one reads CLAMP lines from its own line instead.
const MAX_SLICE = 150;
const CLAMP = 60;
// A declaration the goal changes is read whole up to this many lines; past it, CLAMP lines from its head.
const DECL_MAX = 400;
// Verify only lists every pool file past the budget, in rank order; the first this many Should budgets are its top slice.
const VERIFY_BUDGETS = 4;
const EVIDENCE_BONUS = 0.25;
// The ranker's p is calibrated, so 0.3 means about one in three changes with the targets; uncalibrated scores mean nothing alone: top 3 only.
const RANKED_P = 0.3;
const RANKED_TOP = 3;
// Sections whose paths are planned edits, and those whose paths are evidence; Consumers is impact's own output, no evidence.
const PLANNED = /^##\s+(?:Contract|Acceptance criteria|Goal|Scope|What we want|Done looks like)\b/;
const EVIDENCE = /^##\s+(?:Glossary|Facts looked up)\b/;
// What stands before a name that declares it: its whole body is then the range.
const DECL = /(?:\b(?:function\*?|class|const|let|var|interface|type|enum|namespace|async|static|get|set|public|private|protected|readonly)\s+|^\s*)$/;
// A block a statement opens, not a declaration: a use inside it spans the declaration around it.
const CONTROL = /^\s*(?:if|for|while|switch|catch|else|try|finally|do)\b/;
const BARREL = /(?:^|\/)index\.[^/]+$/;
// An index file of re-exports only: `export *` passes a new name on with no edit.
const RE_EXPORTS = /\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s+from\s*(['"])[^'"]+\1\s*;?/g;
// triage's PATH, with the `(group)` folders of app routers, so new route and page paths are seen too.
const PATH = /[\w@.()[\]-]+(?:\/[\w@.()[\]-]+)+\.\w+/g;
// A header that says a tool wrote the file; the map's own tag covers "Code generated ... DO NOT EDIT".
const GENERATED_HEAD = /@generated\b|\bDO NOT EDIT\b|\b[Aa]uto-?generated\b/;
const HEAD_LINES = 10;
// A URL path the goal names (`/unsubscribe/<token>`, after a host or on its own), and its parameter segments.
const URL_PATH = /(?:^|[\s`(]|https?:\/\/[\w.-]+)(\/[\w<>[\]:{}.-]+(?:\/[\w<>[\]:{}.-]+)*)/g;
const PARAM = /^(?:<(.*)>|:(.*?)\*?|\[(.*)\]|\{(.*)\})$/;
// Words that say the goal changes the database's shape, unless a "no" stands before them.
const SCHEMA_CHANGE = /(?<!\bno\s)\b(?:columns?|db schema|database schema|migrations?)\b/i;
// Docs, lockfiles, Docker, CI and editor or agent folders: nothing a test of the change runs.
const INFRA = /(?:^|\/)(?:[\w.-]+\.lockb?|pnpm-lock\.yaml|package-lock\.json|Dockerfile[\w.-]*|[\w.-]+\.dockerfile|(?:docker-)?compose[\w.-]*\.ya?ml)$|(?:^|\/)\.(?:github|gitlab|circleci|vscode|idea|cursor|devcontainer|agents|claude)\//;
const notRun = (f) => INFRA.test(f) || (!languageOf(f).code && languageOf(f).extractor !== 'data');
// The source locale's files and the package folder above them (`apps/web/public/locales/en/app.json`: `apps/web`).
const LOCALE = /^(?:(.*?)\/)?(?:public\/)?locales?\/en(?:[-_][A-Za-z]+)?(?:\/[^/]+)?\.json$/;
// Words compared without case or a plural `s`: "Emails" names an email.
const singular = (w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w).toLowerCase();
const idWords = (n) => n.split(/[^A-Za-z0-9]+|(?<=[a-z])(?=[A-Z])/).filter(Boolean).map(singular);
const nameWords = (f) => idWords(stem(f));
// User-facing prose in quotes ("Link no longer valid"), not an error code ("FORBIDDEN").
const PROSE = /"[^"]*[a-z][^"]*"/;
// A page or area named in words: "the poll admin pages", "the general space settings".
const SURFACE = /\b((?:[a-z][\w-]*\s+){1,3})(pages?|screens?|views?|dashboard|settings)\b/gi;
const STOP = new Set(['the', 'a', 'an', 'on', 'in', 'of', 'and', 'or', 'to', 'for', 'with', 'its', 'their', 'all', 'every', 'both', 'each', 'this', 'that', 'shall', 'show', 'open', 'opens', 'when', 'if', 'then']);
// A file directly in a Next.js app-router folder, and that folder's URL segments (no `(group)`, `[param]`, `@slot`, `_private`).
const ROUTE_DIR = /(?:^|\/)app\/((?:[^/]+\/)+)[^/]+\.[cm]?[jt]sx?$/;
const routeWords = (f) => (ROUTE_DIR.exec(f)?.[1].split('/').filter((x) => x && !/^[([@_]/.test(x)) ?? []).map(singular);
// A name a top-level block declares: `model Space {`, `export function Notice(`, `const settings = {`.
const BLOCK_NAME = /\b(?:model|enum|type|view|function|class|const|let|var|interface)\s+([A-Za-z_$][\w$]*)/;

// Every top-level brace block of `code`: [head offset, close offset]; brackets and strings are skipped, comments ignored.
function topBlocks(code) {
  const clean = stripComments(code);
  const out = [];
  for (let i = 0, depth = 0, stop = 0, open = -1; i < clean.length; i++) {
    const c = clean[i];
    if ('\'"`'.includes(c)) i = skipString(clean, i) - 1;
    else if ('([{'.includes(c)) {
      if (c === '{' && depth === 0) open = i;
      depth++;
    } else if (')]}'.includes(c) && depth > 0) {
      depth--;
      if (c === '}' && depth === 0 && open >= 0) { out.push([stop + clean.slice(stop).search(/\S/), i]); [stop, open] = [i + 1, -1]; }
    } else if (c === ';' && depth === 0) stop = i + 1;
  }
  return out;
}
const unquote = (s) => s.trim().replace(/^`|`$/g, '');
const word = (n) => n.split('.').pop();
// A dotted name (`comments.add`) is matched whole: its last part alone is any `add`.
const local = (n) => (n.includes('.') ? n : word(n));
// The module a path names: its stem, or its folder for an index file (`../lib` and `src/lib/index.ts` are both lib).
const stem = (p) => posix.basename(p).replace(/\..*$/, '');
const moduleName = (p) => (stem(p) === 'index' ? stem(posix.dirname(p)) : stem(p));

export const rankedFiles = (r) => (r.ranking.status === 'calibrated' ? r.must_review.filter((m) => m.p >= RANKED_P) : r.must_review.slice(0, RANKED_TOP)).map((m) => m.file);

// name -> { op, to }: the Contract rows (a `change` row retypes its name when the goal is breaking) and every `--change` an intake facts tag cites.
function changedSymbols({ sections, fields, breaking }) {
  const out = new Map();
  const put = (name, op, to) => name && !(out.has(name) && !BREAKS.has(op)) && out.set(name, { op, ...(op === 'rename' ? { to } : {}) });
  for (const f of (sections.get('Contract')?.fields ?? []).filter((x) => x.cells)) {
    const [from, to] = unquote(f.cells.name ?? '').split(ARROW).map(unquote);
    const ch = (f.cells.change ?? '').toLowerCase();
    put(from, to ? 'rename' : ['add', 'remove'].includes(ch) ? ch : breaking ? 'type' : 'change', to);
  }
  for (const t of fields.flatMap((f) => f.tags).filter((x) => x.kind === 'verified')) {
    const w = t.value.split(/\s+/);
    const i = w.indexOf('--change');
    const c = w[1] === 'intake' && i > 2 && w[i + 1] ? parseChange(w[i + 1], w.slice(3, i)) : null;
    if (c) put(c.name, c.op, c.to);
  }
  return new Map([...out].sort(([a], [b]) => (a < b ? -1 : 1)));
}

// Each use of a name in `locals` (local name -> symbol): offset, symbol and [start, end] lines; comments and strings are no use.
// A declaration of the name spans its body; any other use the function, class or object around it.
function uses(code, locals) {
  const clean = stripComments(code);
  const quoted = stringSpans(clean);
  const lineOf = lineIndex(code);
  const blocks = []; // every brace pair, innermost first
  for (let i = 0, open = []; i < clean.length; i++) {
    if ('\'"`'.includes(clean[i])) i = skipString(clean, i) - 1;
    else if (clean[i] === '{') open.push(i);
    else if (clean[i] === '}' && open.length) blocks.push([open.pop(), i]);
  }
  blocks.sort((a, b) => b[0] - a[0]);
  const head = (o) => Math.max(...[';', '{', '}'].map((c) => clean.lastIndexOf(c, o - 1))) + 1;
  const out = [];
  for (const m of clean.matchAll(new RegExp(`(?<![\\w$])(?:${[...locals.keys()].map(escape).join('|')})(?![\\w$])`, 'g'))) {
    if (quoted(m.index)) continue;
    let range = null;
    const decl = DECL.test(clean.slice(clean.lastIndexOf('\n', m.index) + 1, m.index));
    if (decl) {
      for (let j = m.index + m[0].length; j < clean.length && !';\n'.includes(clean[j]); j++) {
        if (clean[j] === '(' || clean[j] === '[') j = matchParen(clean, j);
        else if (clean[j] === '{') { range = [m.index, matchParen(clean, j)]; break; }
      }
      // An object entry (`add: publicProcedure.input(x).mutation(...)`): up to the comma or bracket that ends it.
      if (!range && /^\s*:/.test(clean.slice(m.index + m[0].length))) {
        let j = m.index + m[0].length;
        for (; j < clean.length && !',;)]}'.includes(clean[j]); j++) {
          if ('\'"`'.includes(clean[j])) j = skipString(clean, j) - 1;
          else if ('([{'.includes(clean[j])) j = matchParen(clean, j);
        }
        range = [m.index, j - 1];
      }
    }
    const b = range ? null : blocks.find(([o, c]) => o < m.index && m.index < c && !CONTROL.test(clean.slice(head(o), o)));
    range ||= b ? [head(b[0]) + clean.slice(head(b[0])).search(/\S/), b[1]] : [m.index, m.index];
    const [a, b2] = range.map(lineOf);
    const at = lineOf(m.index);
    out.push({ offset: m.index, symbol: locals.get(m[0]), at, lines: b2 - a + 1 > (decl ? DECL_MAX : MAX_SLICE) ? [at, Math.min(b2, at + CLAMP - 1)] : [a, b2], decl });
  }
  return out;
}

const merge = (ranges) => ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  .reduce((acc, r) => (acc.length && r[0] <= acc.at(-1)[1] + 1 ? (acc.at(-1)[1] = Math.max(acc.at(-1)[1], r[1])) : acc.push([...r]), acc), []);

// The compiler probe: in a scratch copy, rename (or remove) the symbols in the targets and keep the tsc errors that are new. file -> lines.
function probeTsc(root, targets, symbols) {
  if (!existsSync(join(root, 'node_modules', '.bin', 'tsc')) || !existsSync(join(root, 'tsconfig.json'))) return { ran: false, reason: 'needs node_modules/.bin/tsc and a tsconfig.json at the repo root: lines are syntactic' };
  const edits = [...symbols].filter(([n, s]) => ['remove', 'rename'].includes(s.op) && new RegExp(`^${ID}$`).test(word(n)));
  if (!edits.length) return { ran: false, reason: 'no removed or renamed symbol to apply: lines are syntactic' };
  const dir = mkdtempSync(join(tmpdir(), 'factory-locate-'));
  try {
    cpSync(root, dir, { recursive: true, filter: (s) => s !== join(root, 'node_modules') && s !== join(root, '.git') });
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
    const errors = () => {
      const p = spawnSync(join(dir, 'node_modules', '.bin', 'tsc'), ['--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'], { cwd: dir, encoding: 'utf8', timeout: PROBE_MS, maxBuffer: 1 << 28 });
      if (p.error) throw p.error.code === 'ETIMEDOUT' ? new Error(`tsc ran past ${PROBE_MS / 1000}s`) : p.error;
      return new Set(p.stdout.split('\n').filter((l) => /\(\d+,\d+\): error TS\d+/.test(l)));
    };
    const before = errors();
    const locals = new Map(edits.map(([n]) => [word(n), n]));
    for (const t of targets) {
      let code = readText(join(dir, t));
      if (code === null) continue;
      // Back to front, so every offset still holds.
      for (const u of uses(code, locals).reverse()) code = code.slice(0, u.offset) + word(symbols.get(u.symbol).to ?? `${u.symbol}__factory_removed`) + code.slice(u.offset + word(u.symbol).length);
      writeFileSync(join(dir, t), code);
    }
    const lines = new Map(); // file -> [[line, line]]
    for (const l of errors()) {
      const m = /^(.+?)\((\d+),\d+\): error/.exec(l);
      if (!before.has(l) && m && !/^(?:\.\.|node_modules)\//.test(m[1])) lines.set(m[1], [...(lines.get(m[1]) ?? []), [+m[2], +m[2]]]);
    }
    return { ran: true, reason: `tsc --noEmit after ${edits.map(([n, s]) => `${s.op} ${n}`).join(', ')}: ${lines.size} file(s) with new errors`, lines };
  } catch (e) {
    return { ran: false, reason: `tsc probe failed (${e.message}): lines are syntactic` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Folders and files generators write, from their configs: prisma `output`, openapi-generator `output`, graphql-codegen `generates` keys.
function generatorOutputs(root, all) {
  const out = [];
  const at = (f, o) => posix.normalize(posix.join(posix.dirname(f), o.replace(/^#\{cwd\}\//, ''))).replace(/\/$/, '');
  for (const f of all) {
    const base = posix.basename(f);
    if (/\.prisma$/.test(f)) for (const m of (readText(join(root, f)) ?? '').matchAll(/^\s*output\s*=\s*"([^"]+)"/gm)) out.push(at(f, m[1]));
    if (base === 'openapitools.json') for (const x of Object.values(readJson(join(root, f))?.['generator-cli']?.generators ?? {})) if (x?.output) out.push(at(f, x.output));
    if (/^codegen\.(?:ya?ml|json|[cm]?[jt]s)$/.test(base)) {
      const text = (readText(join(root, f)) ?? '').split(/\bgenerates\b/)[1] ?? '';
      for (const m of text.matchAll(/(['"]?)([\w@./-]*[./][\w@./-]*)\1\s*:/g)) out.push(at(f, m[2]));
    }
  }
  return out;
}

// How many leading characters a folder shares with the nearest target.
const near = (d, targets) => Math.max(0, ...targets.map((t) => ((i) => (i < 0 ? d.length : i))([...d].findIndex((c, i) => c !== t[i]))));

// The migrations folder nearest the targets: an existing one, else beside a prisma schema.
function migrationsDir(all, targets) {
  const dirs = [...new Set(all.flatMap((f) => /^(.*?(?:^|\/)migrations)\//.exec(f)?.[1] ?? []))];
  if (!dirs.length) dirs.push(...all.filter((f) => /(?:^|\/)schema\.prisma$/.test(f)).map((f) => posix.join(posix.dirname(f), 'migrations')));
  if (!dirs.length) dirs.push(...migrationDirs(all));
  return dirs.sort((a, b) => near(b, targets) - near(a, targets) || (a < b ? -1 : 1))[0] ?? null;
}

// A URL no page or route serves yet, as a file beside the map's own Next.js `page.*` (or `/api/` `route.*`) files: the folder above each
// page's first fixed segment, the one nearest the targets and then the most used, and that page's file name.
function newRouteFile(map, url, targets) {
  const segs = (r) => r.split('/').filter(Boolean);
  const bare = (r) => segs(r).map((x) => (PARAM.test(x) ? ':' : x)).join('/').replace(/^(?::\/?)+/, '');
  const kind = segs(url)[0] === 'api' ? 'route' : 'page';
  if (Object.keys(map.nodes).some((k) => /^(?:page|route):\//.test(k) && bare(k.slice(k.indexOf(':') + 1)) === bare(url))) return null;
  const bases = new Map(); // folder -> [count, file name]
  for (const e of map.edges.filter((x) => x.type === 'defines' && x.to.startsWith(`${kind}:/`) && posix.basename(x.from).startsWith(`${kind}.`))) {
    const fixed = segs(e.to.slice(kind.length + 1)).find((x) => !PARAM.test(x));
    const parts = e.from.split('/');
    const i = parts.indexOf(fixed);
    if (i > 0) bases.set(parts.slice(0, i).join('/'), [(bases.get(parts.slice(0, i).join('/'))?.[0] ?? 0) + 1, parts.at(-1)]);
  }
  const [base, [, name]] = [...bases].sort(([a, [n]], [b, [m]]) => near(b, targets) - near(a, targets) || m - n || (a < b ? -1 : 1))[0] ?? [null, []];
  return base && [base, ...segs(url).map((x) => (PARAM.test(x) ? `[${PARAM.exec(x).slice(1).find(Boolean) ?? 'param'}]` : x)), name].join('/');
}

/** The located scope of the goal file at `goalPath`. Throws on anything it cannot read. */
export function locate(root, goalPath, { probe = false } = {}) {
  const goal = readGoal(root, goalPath);
  const map = readMap(root);
  const r = impact(root, goal.targets, { map });
  const g = indexMap(map);
  const symbols = changedSymbols(goal);
  const targets = goal.targets.filter((t) => map.nodes[t]?.kind === 'file');
  const p = probe ? probeTsc(root, targets, symbols) : { ran: false, reason: 'not asked (--probe): lines are syntactic' };
  // planned: Should, outside the budget; evidence (Glossary, Facts looked up): ranked candidates.
  // fresh: paths the Implementation, Contract or acceptance criteria name that do not exist yet; out: the Not in this goal lines;
  // cited: the lines a [verified: file:line] tag points at.
  const named = { planned: new Set(), evidence: new Set(), fresh: new Set(), urls: new Set(), out: [], cited: new Map(), prose: false, surfaces: [], words: new Set() };
  let sec = '';
  for (const l of goal.lines) {
    if (/^##\s/.test(l)) sec = l;
    if (/^##\s+Not in this goal\b/.test(sec) && !/^##\s/.test(l)) named.out.push(l.toLowerCase());
    if (/^##\s/.test(l) || /^##\s+Not in this goal\b/.test(sec) || /^\s*-\s*Impact is \w+:/.test(l)) continue;
    for (const [, f, n] of l.matchAll(/\[verified:\s*([^\s\]:]+):(\d+)\]/g)) named.cited.set(f, [...(named.cited.get(f) ?? []), +n]);
    const impl = /^\s*[-*]\s+Implementation:/i.test(l) || /^##\s+Contract\b/.test(sec);
    const text = untagged(l);
    for (const w of idWords(text)) named.words.add(w);
    if ((/^\s*[-*]\s+Implementation:/i.test(l) || /^##\s+(?:What we want|Done looks like|Acceptance criteria)\b/.test(sec)) && PROSE.test(text)) named.prose = true;
    for (const m of text.matchAll(SURFACE)) named.surfaces.push({ phrase: m[0].trim(), words: new Set(idWords(m[0]).filter((w) => !STOP.has(w))) });
    // The `>` that closes a header's `<url>` is no part of the URL.
    if (impl || /^##\s+Acceptance criteria\b/.test(sec)) for (const m of l.matchAll(URL_PATH)) named.urls.add(m[1].replace(/\.+$/, '').replace(/(<[^<>]*>)>+$/, '$1'));
    for (const f of l.match(PATH) ?? []) {
      // A new file goes in a folder the repo has: a URL's host is no folder.
      if (!existsSync(join(root, f))) {
        if ((impl || /^##\s+Acceptance criteria\b/.test(sec)) && existsSync(join(root, f.split('/')[0]))) named.fresh.add(f);
        continue;
      }
      if (impl || PLANNED.test(sec)) named.planned.add(f);
      else if (EVIDENCE.test(sec)) named.evidence.add(f);
    }
  }
  const outPaths = new Set(named.out.flatMap((l) => l.match(PATH) ?? []));
  const outWords = named.out.map((l) => new Set(idWords(l)));
  // "<Kind>s other than ...": every file with that kind as a folder or name word.
  const kinds = named.out.flatMap((l) => /^\s*[-*]\s*([a-z]+)\s+other than\b/.exec(l)?.[1] ?? []).map(singular);
  const allIn = (ws) => ws.length > 1 && outWords.some((o) => ws.every((w) => o.has(w)));
  // Not in this goal names a file by its path, or, unless the goal names it as evidence, by every word of its name or of
  // a name it exports (two words or more), or by its kind.
  const excluded = (f) => outPaths.has(f.toLowerCase()) || (!named.evidence.has(f) && (allIn(nameWords(f)) || f.split('/').some((x) => idWords(x).some((w) => kinds.includes(w)))
    || [...(CODE_EXT.test(f) ? readText(join(root, f)) ?? '' : '').matchAll(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|class|interface|type)\s+([\w$]+)/g)].some((m) => allIn(idWords(m[1])))));
  const names = [...symbols.keys()].filter((n) => !MAP_ID.test(n));
  // A member (a field, a method) no target exports by name: only a file that imports a target can use it, so text elsewhere is no use or mention.
  const exported = (n) => targets.some((t) => new RegExp(`\\bexport\\s+(?:default\\s+)?(?:async\\s+)?(?:function\\*?|const|let|var|class|interface|type|enum)\\s+${escape(n)}(?![\\w$])|\\bexport\\s*\\{[^}]*(?<![\\w$])${escape(n)}(?![\\w$])`).test(CODE_EXT.test(t) ? readText(join(root, t)) ?? '' : ''));
  // A route or procedure a target defines (`rpc:trpc:alphaGet`) is public by its id: callers reach it with no import.
  const packNodes = new Set(targets.flatMap((t) => g.outOf(t).filter((e) => e.producer?.startsWith('pack:')).map((e) => e.to)));
  const packed = (n) => [...packNodes].some((id) => id.endsWith(`.${n}`) || id.endsWith(`:${n}`));
  const members = new Set(names.filter((n) => !n.includes('.') && !exported(n) && !packed(n)));
  // Files no link reaches that name a changed symbol or a target's module: configs, JSON, generated code outside the map.
  const all = listFiles(root);
  const mentioned = new Set(findMentions(root, [...new Set([...names.filter((n) => !members.has(n)).map(local).filter((w) => w.length >= 3), ...targets.flatMap(mentionTerms)])], all)
    .map((m) => m.file).filter((f) => f !== relative(root, goalPath)));
  const ranked = new Set(rankedFiles(r));
  // Words the Implementation rows quote: in a target, their declarations are lines to read too.
  const quoted = (fields) => fields.flatMap((f) => [...f.text.matchAll(new RegExp(`\`(${ID})\``, 'g'))].map((m) => m[1]));
  const implNames = quoted(goal.fields.filter((f) => /^Implementation:/i.test(f.text)));
  // Every name the goal quotes, outside Not in this goal: in a Must file no changed name reaches, their declarations are the lines.
  const outFields = new Set(goal.sections.get('Not in this goal')?.fields ?? []);
  const goalNames = new Map(quoted(goal.fields.filter((f) => !outFields.has(f))).map((n) => [n, n]));
  const fallback = (f) => {
    const code = CODE_EXT.test(f) ? readText(join(root, f)) : null;
    if (code === null) return [];
    const lineOf = lineIndex(code);
    const lines = code.split('\n');
    const at = (named.cited.get(f) ?? []).flatMap((n) => {
      const ids = new Map([...(lines[n - 1] ?? '').matchAll(new RegExp(ID, 'g'))].map((m) => [m[0], m[0]]));
      return ids.size ? uses(code, ids).filter((u) => lineOf(u.offset) === n).map((u) => u.lines) : [];
    });
    return [...(goalNames.size ? uses(code, goalNames).filter((u) => u.decl).map((u) => u.lines) : []), ...at];
  };
  // Identifiers in the goal's backticks (`disableNotificationsUrl: absoluteUrl(...)`), outside Not in this goal.
  const quotedWords = [...new Set(goal.fields.filter((f) => !outFields.has(f)).flatMap((f) => [...f.text.matchAll(/`([^`]+)`/g)].flatMap((m) => m[1].match(new RegExp(ID, 'g')) ?? [])).filter((w) => w.length >= 4))];
  // No use and no decl: the top-level block around each cited line and each quoted word, else the blocks that declare a
  // word the goal says (`model History` for "a history row"), else a template's exported component.
  const blockLines = (f) => {
    const code = readText(join(root, f));
    if (code === null) return [];
    const lineOf = lineIndex(code);
    const blocks = topBlocks(code).map(([a, b]) => [lineOf(a), lineOf(b), code.slice(a, b)]);
    const around = (n) => blocks.filter(([a, b]) => a <= n && n <= b).map(([a, b]) => (b - a + 1 > MAX_SLICE ? [n, Math.min(b, n + CLAMP - 1)] : [a, b]));
    const lines = code.split('\n');
    const at = [...(named.cited.get(f) ?? []), ...lines.flatMap((l, i) => (quotedWords.some((w) => new RegExp(`(?<![\\w$])${escape(w)}(?![\\w$])`).test(l)) ? [i + 1] : []))].flatMap(around);
    const head = (pick) => blocks.filter(([, , t]) => pick(t.split('{')[0])).map(([a, b]) => [a, b - a + 1 > DECL_MAX ? a + CLAMP - 1 : b]);
    return at.length ? at : ((h) => (h.length ? h : head((t) => /\bexport\s+(?:default\s+)?(?:function|const)\s+[A-Z]/.test(t) && /\.[jt]sx$/.test(f))))(head((t) => named.words.has(singular(BLOCK_NAME.exec(t)?.[1] ?? ''))));
  };
  const outputs = generatorOutputs(root, all);
  const generated = (f) => map.nodes[f]?.tags?.includes('generated') || outputs.some((o) => f === o || f.startsWith(`${o}/`))
    || GENERATED_HEAD.test((readText(join(root, f)) ?? '').split('\n', HEAD_LINES).join('\n'));
  const dirs = new Set(targets.map(posix.dirname));
  // An index file that links a target or its folder's own index: any other file in the folder is not the target's module.
  const barrel = (f) => BARREL.test(f) && g.outOf(f).some((e) => targets.includes(e.to) || (BARREL.test(e.to) && dirs.has(posix.dirname(e.to))));
  const reshapes = [...symbols.values()].some((s) => ['add', 'rename', 'remove'].includes(s.op));
  const reExportsOnly = (f) => BARREL.test(f) && CODE_EXT.test(f) && stripComments(readText(join(root, f)) ?? 'x').replace(RE_EXPORTS, '').trim() === '';
  // An added name reaches a barrel by an edit only where it lists the target's names (`export { a } from './a'`).
  const addsTo = (f) => [...symbols.values()].some((s) => s.op === 'add') && g.outOf(f, 'imports').some((e) => targets.includes(e.to)
    && /^\s*export\s+(?:type\s+)?\{/.test((readText(join(root, f)) ?? '').split('\n')[+e.at.split(':').pop() - 1] ?? ''));
  // Every connected file, and every one the map cannot see into: never left out.
  // Route folders a page or area the goal names in words: every segment one of the phrase's words.
  const surfaceOf = (f) => ((w) => w.length && named.surfaces.find((x) => w.every((y) => x.words.has(y))))(routeWords(f));
  const surfaces = all.filter((f) => !isTest(f) && surfaceOf(f));
  // New UI text is written in the source locale of each package the goal touches (targets and new files).
  const routes = [...named.urls].map((u) => [u, newRouteFile(map, u, targets)]).filter(([, f]) => f && !named.fresh.has(f));
  const touched = [...targets, ...named.fresh, ...routes.map(([, f]) => f)];
  const locales = new Set(named.prose ? all.filter((x) => LOCALE.test(x) && ((d) => !d || touched.some((t) => t.startsWith(`${d}/`)))(LOCALE.exec(x)[1])) : []);
  const files = new Set([...targets, ...surfaces, ...locales, ...named.planned, ...named.evidence, ...mentioned, ...ranked, ...r.candidates.map((c) => c.file), ...r.unknown.files.map((f) => f.file), ...r.unknown.mentions.map((m) => m.file),
    ...(p.lines?.keys() ?? []), ...(reshapes ? Object.keys(map.nodes).filter(barrel) : [])]);
  const found = new Map(); // file -> { symbols, lines }
  // Files that neither are a target nor import one: a changed name there is text alone (`type`, `id`), never a Must.
  const textOnly = new Set();
  const hit = (file, symbol, lines) => {
    const u = found.get(file) ?? found.set(file, { symbols: new Set(), lines: [] }).get(file);
    u.symbols.add(symbol);
    u.lines.push(lines);
  };
  for (const f of files) {
    // Identifiers are read in code only: a README naming a symbol is a mention, not a use.
    const code = CODE_EXT.test(f) ? readText(join(root, f)) : null;
    if (code === null) continue;
    // The names f takes from a target: an edge's names (through a barrel), else the imports whose path names the target's module.
    // The changed symbols too, by name and under an alias (`import { a as b }`).
    const edges = g.outOf(f, 'imports').filter((e) => targets.includes(e.to));
    if (!targets.includes(f) && !edges.length) textOnly.add(f);
    const taken = new Set([...edges.flatMap((e) => e.names ?? []), ...symbols.keys()]);
    const mods = new Set(edges.map((e) => moduleName(e.to)));
    const locals = new Map([...names.filter((n) => !textOnly.has(f) || !members.has(n)).map((n) => [local(n), n]), ...(targets.includes(f) ? implNames.map((n) => [n, n]) : []), ...[...importTable(code)].filter(([, e]) => taken.has(e.imported) || mods.has(moduleName(e.spec)))
      .map(([as, e]) => [as, ['*', 'default'].includes(e.imported) ? as : e.imported])]);
    if (locals.size) for (const u of uses(code, locals)) hit(f, u.symbol, u.lines);
  }
  // Route strings, event names and keys: the map's own edges, with their lines. A route or procedure a target defines
  // is changed when its id ends in a changed name (`rpc:trpc:polls.comments.add` for `comments.add`).
  const changed = new Set([...symbols.keys()].filter((n) => map.nodes[n]));
  for (const id of packNodes) if (names.some((n) => id.endsWith(`.${n}`) || id.endsWith(`:${n}`))) changed.add(id);
  for (const id of changed) {
    for (const e of [...g.into(id), ...g.outOf(id)]) {
      const [file, line] = [e.from === id ? e.to : e.from, +e.at.split(':').pop()];
      // Where it is defined, the definition's body: `add: publicProcedure...` is more than its first line.
      const code = e.type === 'defines' && CODE_EXT.test(file) ? readText(join(root, file)) : null;
      const key = id.split(/[.:]/).pop();
      const body = code && new RegExp(`^${ID}$`).test(key) ? uses(code, new Map([[key, id]])).find((x) => x.decl && x.at === line)?.lines : null;
      hit(file, id, body ?? [line, line]);
      textOnly.delete(file);
      files.add(file);
    }
  }
  // A target the Implementation asks to use a name it neither declares nor imports, one another listed file exports: its import lines.
  const exportsName = (n) => [...files].some((x) => CODE_EXT.test(x) && new RegExp(`\\bexport\\s+(?:default\\s+)?(?:async\\s+)?(?:function\\*?|const|let|var|class|interface|type|enum)\\s+${escape(n)}(?![\\w$])`).test(readText(join(root, x)) ?? ''));
  const importHeader = (f) => {
    const code = CODE_EXT.test(f) ? readText(join(root, f)) : null;
    if (code === null) return null;
    const imports = importTable(code);
    const declared = new Set(uses(code, new Map(implNames.map((n) => [n, n]))).filter((u) => u.decl).map((u) => u.symbol));
    if (!implNames.some((n) => !imports.has(n) && !declared.has(n) && exportsName(n))) return null;
    const clean = stripComments(code);
    const ends = [...clean.matchAll(/^\s*import\b[^;'"]*?(?:['"][^'"\n]*['"])\s*;?|^\s*(?:const|let|var)\b[^;\n=]*=\s*require\s*\([^)]*\)\s*;?/gm)].map((m) => m.index + m[0].length);
    return [1, ends.length ? lineIndex(code)(Math.max(...ends) - 1) : 1];
  };
  const impactScore = new Map(r.candidates.map((c) => [c.file, c.p ?? c.score]));
  const linked = (f) => targets.some((t) => g.outOf(f).some((e) => e.to === t) || g.outOf(t).some((e) => e.to === f));
  const entries = [...files].sort().map((file) => {
    const node = map.nodes[file];
    const u = found.get(file);
    const syms = [...(u?.symbols ?? [])].sort();
    const ops = textOnly.has(file) ? [] : syms.filter((s) => BREAKS.has(symbols.get(s)?.op)).map((s) => `${symbols.get(s).op} ${s}`);
    const precise = p.lines?.get(file);
    let [cls, why, pool] = targets.includes(file) ? ['Must change', 'a target of the goal']
      : generated(file) && (linked(file) || u || mentioned.has(file)) ? ['Regenerate', 'a generated file made from a target: regenerate it, never edit it']
        : precise ? ['Must change', 'tsc fails here once the contract changes']
          : ops.length ? ['Must change', `uses what the goal changes: ${ops.join(', ')}`]
            : isTest(file) && (named.planned.has(file) || named.evidence.has(file)) ? ['Verify only', 'a test the goal names: it runs, it is not a file to change']
              : named.planned.has(file) ? ['Should change', 'named by the goal']
              : excluded(file) ? ['Verify only', 'the goal\'s Not in this goal names it: not a file to change']
              : reExportsOnly(file) && !addsTo(file) ? ['Verify only', 're-exports only, and the goal adds no name it lists']
              : locales.has(file) ? ['Should change', 'the goal adds UI text: the source locale file of a package it touches', true]
              : u ? ['Should change', `uses ${syms.join(', ')}: callers are where a feature is wired in`, true]
                : reshapes && barrel(file) && !reExportsOnly(file) ? ['Should change', 're-exports or registers the target\'s module, and a symbol is added, renamed or removed', true]
                  : surfaceOf(file) ? ['Should change', `in a route folder the goal names ("${surfaceOf(file).phrase}")`, true]
                  : ranked.has(file) ? ['Should change', 'the ranker predicts it changes with the targets', true]
                    : named.evidence.has(file) ? ['Should change', 'named in the goal as evidence (Glossary or Facts looked up)', true]
                    : linked(file) ? ['Verify only', 'linked to a target, uses none of its symbols']
                      : mentioned.has(file) ? ['Should change', 'names a changed symbol or a target\'s module, with no link the map can see', true]
                        : !node || belowSyntactic(node.read) ? ['Verify only', `coverage ${node?.read ?? 'unread'}${node?.reason ? ` (${node.reason})` : ''}: the map cannot say it is safe`]
                          : ['No impact', 'in the blast radius, uses none of the changed symbols'];
    const evidence = precise ? 'precise' : locales.has(file) ? 'i18n' : u ? 'syntactic' : surfaceOf(file) && cls === 'Should change' ? 'named-surface' : named.planned.has(file) || named.evidence.has(file) ? 'named-by-goal' : ranked.has(file) && cls === 'Should change' ? 'ranked' : 'syntactic';
    // Tests run whatever they use: they never take a Should slot.
    if (pool && isTest(file)) [cls, why, pool] = ['Verify only', `a test: ${why}`, false];
    // Users of a changed symbol, route or procedure rank ahead of every plain link.
    const promoted = locales.has(file) || syms.some((x) => symbols.has(x) || changed.has(x));
    const score = (impactScore.get(file) ?? 0) + (reshapes && barrel(file) ? BARREL_BONUS : 0) + SYMBOL_BONUS * syms.filter((x) => symbols.has(x)).length + (named.evidence.has(file) || surfaceOf(file) ? EVIDENCE_BONUS : 0);
    let lines = merge([...(precise ?? []), ...(u?.lines ?? [])]);
    if (!lines.length && cls === 'Must change') lines = merge(fallback(file));
    if (!lines.length && cls === 'Must change') lines = merge(blockLines(file));
    if (targets.includes(file)) { const h = importHeader(file); if (h) lines = merge([...lines, h]); }
    const slice = !lines.length && cls === 'Must change' ? { lines, located: false, why: `${why}; not located: no use of a changed name and no line the goal cites` } : { lines };
    return { file, class: cls, symbols: syms, evidence, why, ...slice, ...(pool ? { score, promoted } : {}) };
  });
  // The pool past the budget stays listed, as Verify only: never No impact.
  const { lane } = triage(root, goalPath, null, r);
  const acs = (goal.sections.get('Acceptance criteria')?.fields ?? []).filter((f) => /^AC\d+\b/.test(f.text)).length;
  const { budget, formula } = shouldBudget(lane, targets.length, acs);
  const pool = entries.filter((e) => e.score !== undefined).sort((a, b) => b.promoted - a.promoted || b.score - a.score || (a.file < b.file ? -1 : 1));
  // Nothing linked, used or mentioned is ever No impact: the pool past the budget is Verify only, ranked.
  const cutoff = VERIFY_BUDGETS * budget;
  pool.forEach((e, i) => {
    if (i >= budget) Object.assign(e, { class: 'Verify only', rank: i + 1, why: `over the Should budget, rank ${i + 1}: ${e.why}` });
    delete e.score;
    delete e.promoted;
  });
  // The tests of Must change files run, whatever they use; docs and agent instructions run nothing.
  const must = new Set(entries.filter((e) => e.class === 'Must change').map((e) => e.file));
  for (const e of entries) {
    if (e.class === 'No impact' && isTest(e.file) && g.outOf(e.file, 'imports').some((x) => must.has(x.to))) Object.assign(e, { class: 'Verify only', why: 'a test of a Must change file' });
    if (e.class === 'Verify only' && notRun(e.file)) Object.assign(e, { class: 'No impact', why: `docs, infra or tooling, nothing to run: ${e.why}` });
  }
  const fresh = (file, why) => ({ file, class: 'Must change', new: true, folder: posix.dirname(file), symbols: [], lines: [], evidence: 'named-by-goal', why });
  entries.push(...[...named.fresh].sort().map((f) => fresh(f, 'a new file the goal names')), ...routes.sort(([, a], [, b]) => (a < b ? -1 : 1))
    .map(([u, f]) => fresh(f, `the goal names ${u}, which no page or route serves: a new file beside the app's own`)));
  const schemaText = [...(goal.sections.get('Contract')?.fields ?? []), ...goal.fields.filter((f) => /^(?:Change type|Implementation):/i.test(f.text))].some((f) => SCHEMA_CHANGE.test(f.text));
  if (schemaText || targets.some((t) => t.endsWith('.prisma'))) {
    const dir = migrationsDir(all, targets);
    entries.push(dir ? fresh(`${dir}/<new migration>`, 'the goal changes the database schema: a new migration')
      : { ...fresh('<new migration>', 'the goal changes the database schema, and no migrations folder or prisma schema says where migrations go'), folder: null });
  }
  entries.sort((a, b) => CLASSES.indexOf(a.class) - CLASSES.indexOf(b.class) || (a.rank ?? Infinity) - (b.rank ?? Infinity) || (a.file < b.file ? -1 : 1));
  return {
    scope_version: 1,
    goal: relative(root, goalPath),
    goal_sha256: createHash('sha256').update(readFileSync(goalPath)).digest('hex'),
    lane,
    impact_status: r.status,
    should_budget: { budget, formula, pool: pool.length, over: Math.max(0, pool.length - budget) },
    verify_top: { cutoff, formula: `${VERIFY_BUDGETS} x the Should budget (${budget})` },
    probe: { ran: p.ran, reason: p.reason },
    symbols: Object.fromEntries(symbols),
    counts: Object.fromEntries(CLASSES.map((c) => [c, entries.filter((e) => e.class === c).length])),
    // "Any class but No impact" says little when Verify only is most of the repo: the two print together.
    listed: { any: entries.filter((e) => e.class !== 'No impact').length, verify_only: entries.filter((e) => e.class === 'Verify only').length, repo_files: all.length },
    entries,
  };
}

/** `factory locate --check`: every entry the script made is still in `edited`, in the same class or a higher one, with its lines. */
export function checkLocate(script, edited) {
  const now = new Map(edited.entries.map((e) => [e.file, e]));
  const errors = [];
  for (const e of script.entries) {
    const n = now.get(e.file);
    if (!n) errors.push(`${e.file} (${e.class}) was dropped: an agent may add entries, never remove one`);
    else if (!CLASSES.includes(n.class) || CLASSES.indexOf(n.class) > CLASSES.indexOf(e.class)) errors.push(`${e.file} was downgraded from ${e.class} to ${n.class}`);
    else if (e.lines.some(([a, b]) => !(n.lines ?? []).some(([c, d]) => c <= a && d >= b))) errors.push(`${e.file} lost a line range the script found`);
  }
  return { errors };
}

export function formatLocate(l) {
  return [
    `Locate: ${l.goal} (lane ${l.lane}, impact ${l.impact_status}; probe ${l.probe.ran ? 'ran' : 'not run'}: ${l.probe.reason})`,
    `${Object.entries(l.counts).map(([k, n]) => `${k} ${n}`).join(' · ')} (Should budget ${l.should_budget.budget} (${l.should_budget.formula}): ${l.should_budget.pool} ranked, ${l.should_budget.over} over it, now Verify only)`,
    `Listed ${l.listed.any} of ${l.listed.repo_files} repo files, ${l.listed.verify_only} of them Verify only (Verify-only top ${l.verify_top.cutoff} (${l.verify_top.formula}): ranks ${l.should_budget.budget + 1}-${l.verify_top.cutoff} first)`,
    ...CLASSES.slice(0, -1).flatMap((k) => {
      const list = l.entries.filter((e) => e.class === k);
      return list.length ? ['', `${k}:`, ...list.map((e) => `  ${e.file}${e.lines.length ? `  ${e.lines.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(',')}` : ''}  (${e.evidence}; ${e.why})`)] : [];
    }),
    ...(l.counts['No impact'] ? ['', `No impact: ${l.counts['No impact']} file(s) (use --json for the list)`] : []),
  ].join('\n');
}
