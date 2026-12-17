// `factory locate <goal.md>`: Step 3 of docs/plans/factory-locate-plan.md. A
// script, not an agent: the goal's targets, one `factory impact` and the
// symbols the goal changes give every connected file one class and the lines
// a builder reads, so the same goal always gives the same list.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { impact, indexMap, isTest } from './impact.js';
import { ARROW, MAP_ID } from './intake/check.js';
import { parseChange } from './intake/facts.js';
import { readMap } from './map/build.js';
import { belowSyntactic, readText } from './map/coverage.js';
import { ID, importTable, matchParen } from './map/extract.js';
import { lineIndex, stringSpans, stripComments } from './map/source.js';
import { escape } from './mentions.js';
import { readGoal, triage } from './triage.js';

export const CLASSES = ['Must change', 'Regenerate', 'Should change', 'Verify only', 'No impact'];
const BREAKS = new Set(['remove', 'rename', 'type']);
const PROBE_MS = 10 * 60 * 1000;
// What stands before a name that declares it: its whole body is then the range.
const DECL = /(?:\b(?:function\*?|class|const|let|var|interface|type|enum|namespace|async|static|get|set|public|private|protected|readonly)\s+|^\s*)$/;
const unquote = (s) => s.trim().replace(/^`|`$/g, '');
const word = (n) => n.split('.').pop();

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

// Each use of a name in `locals` (local name -> symbol): offset, symbol and [start, end] lines; comments and strings are no use. In a target a declaration spans its body.
function uses(code, locals, whole) {
  const clean = stripComments(code);
  const quoted = stringSpans(clean);
  const lineOf = lineIndex(code);
  const out = [];
  for (const m of clean.matchAll(new RegExp(`(?<![\\w$])(?:${[...locals.keys()].map(escape).join('|')})(?![\\w$])`, 'g'))) {
    if (quoted(m.index)) continue;
    let end = m.index;
    if (whole && DECL.test(clean.slice(clean.lastIndexOf('\n', m.index) + 1, m.index))) {
      for (let j = m.index + m[0].length; j < clean.length && !';\n'.includes(clean[j]); j++) {
        if (clean[j] === '(' || clean[j] === '[') j = matchParen(clean, j);
        else if (clean[j] === '{') { end = matchParen(clean, j); break; }
      }
    }
    out.push({ offset: m.index, symbol: locals.get(m[0]), lines: [lineOf(m.index), lineOf(end)] });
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
      for (const u of uses(code, locals, false).reverse()) code = code.slice(0, u.offset) + word(symbols.get(u.symbol).to ?? `${u.symbol}__factory_removed`) + code.slice(u.offset + word(u.symbol).length);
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

/** The located scope of the goal file at `goalPath`. Throws on anything it cannot read. */
export function locate(root, goalPath, { probe = false } = {}) {
  const goal = readGoal(root, goalPath, (s, all) => [...['Contract', 'Acceptance criteria'].flatMap((k) => s.get(k)?.fields ?? []), ...all.filter((f) => /^Implementation:/i.test(f.text))]);
  const map = readMap(root);
  const r = impact(root, goal.targets, { map });
  const g = indexMap(map);
  const symbols = changedSymbols(goal);
  const targets = goal.targets.filter((t) => map.nodes[t]?.kind === 'file');
  const p = probe ? probeTsc(root, targets, symbols) : { ran: false, reason: 'not asked (--probe): lines are syntactic' };
  // Every connected file, and every one the map cannot see into: never left out.
  const files = new Set([...targets, ...goal.named, ...r.candidates.map((c) => c.file), ...r.unknown.files.map((f) => f.file), ...r.unknown.mentions.map((m) => m.file), ...(p.lines?.keys() ?? [])]);
  const found = new Map(); // file -> { symbols, lines }
  const hit = (file, symbol, lines) => {
    const u = found.get(file) ?? found.set(file, { symbols: new Set(), lines: [] }).get(file);
    u.symbols.add(symbol);
    u.lines.push(lines);
  };
  const names = [...symbols.keys()].filter((n) => !MAP_ID.test(n));
  for (const f of [...files].sort()) {
    const code = names.length ? readText(join(root, f)) : null;
    if (code === null) continue;
    // `import { a as b }` uses a under the name b.
    const locals = new Map(names.map((n) => [word(n), n]));
    for (const [as, e] of importTable(code)) if (locals.has(e.imported)) locals.set(as, locals.get(e.imported));
    for (const u of uses(code, locals, targets.includes(f))) hit(f, u.symbol, u.lines);
  }
  // Route strings, event names and keys: the map's own edges, with their lines.
  for (const id of [...symbols.keys()].filter((n) => map.nodes[n])) {
    for (const e of [...g.into(id), ...g.outOf(id)]) {
      const [file, line] = [e.from === id ? e.to : e.from, +e.at.split(':').pop()];
      hit(file, id, [line, line]);
      files.add(file);
    }
  }
  const linked = (f) => targets.some((t) => g.outOf(f).some((e) => e.to === t) || g.outOf(t).some((e) => e.to === f));
  const entries = [...files].sort().map((file) => {
    const node = map.nodes[file];
    const u = found.get(file);
    const syms = [...(u?.symbols ?? [])].sort();
    const ops = syms.filter((s) => BREAKS.has(symbols.get(s).op)).map((s) => `${symbols.get(s).op} ${s}`);
    const precise = p.lines?.get(file);
    const [cls, why] = targets.includes(file) ? ['Must change', 'a target of the goal']
      : node?.tags?.includes('generated') && (linked(file) || u) ? ['Regenerate', 'a generated file made from a target: regenerate it, never edit it']
        : precise ? ['Must change', 'tsc fails here once the contract changes']
          : ops.length ? ['Must change', `uses what the goal changes: ${ops.join(', ')}`]
            : goal.named.includes(file) ? ['Should change', 'named by the goal']
              : u ? ['Verify only', `uses ${syms.join(', ')}, in a way the change does not break`]
                : !node || belowSyntactic(node.read) ? ['Verify only', `coverage ${node?.read ?? 'unread'}${node?.reason ? ` (${node.reason})` : ''}: the map cannot say it is safe`]
                  : ['No impact', 'in the blast radius, uses none of the changed symbols'];
    const evidence = precise ? 'precise' : u || !goal.named.includes(file) ? 'syntactic' : 'named-by-goal';
    return { file, class: cls, symbols: syms, lines: merge([...(precise ?? []), ...(u?.lines ?? [])]), evidence, why };
  });
  // The tests of Must change files run, whatever they use.
  const must = new Set(entries.filter((e) => e.class === 'Must change').map((e) => e.file));
  for (const e of entries) {
    if (e.class === 'No impact' && isTest(e.file) && g.outOf(e.file, 'imports').some((x) => must.has(x.to))) Object.assign(e, { class: 'Verify only', why: 'a test of a Must change file' });
  }
  entries.sort((a, b) => CLASSES.indexOf(a.class) - CLASSES.indexOf(b.class) || (a.file < b.file ? -1 : 1));
  return {
    scope_version: 1,
    goal: relative(root, goalPath),
    goal_sha256: createHash('sha256').update(readFileSync(goalPath)).digest('hex'),
    lane: triage(root, goalPath, null, r).lane,
    impact_status: r.status,
    probe: { ran: p.ran, reason: p.reason },
    symbols: Object.fromEntries(symbols),
    counts: Object.fromEntries(CLASSES.map((c) => [c, entries.filter((e) => e.class === c).length])),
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
    Object.entries(l.counts).map(([k, n]) => `${k} ${n}`).join(' · '),
    ...CLASSES.slice(0, -1).flatMap((k) => {
      const list = l.entries.filter((e) => e.class === k);
      return list.length ? ['', `${k}:`, ...list.map((e) => `  ${e.file}${e.lines.length ? `  ${e.lines.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(',')}` : ''}  (${e.evidence}; ${e.why})`)] : [];
    }),
    ...(l.counts['No impact'] ? ['', `No impact: ${l.counts['No impact']} file(s) (use --json for the list)`] : []),
  ].join('\n');
}
