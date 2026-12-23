// `factory intake facts <names...>`: the facts intake needs for the names a
// request mentions (docs/plans/factory-intake-plan.md, "Where it lives"), read
// from the map and the code. No agent, no network, the same answer every run.
// Every fact carries the goal file's tag source, `verified: path:line` or
// `verified: factory <command>`, so it can be pasted into goal.md.
import { join, posix } from 'node:path';
import { configPath, readJson } from '../repo.js';
import { readMap } from '../map/build.js';
import { readText } from '../map/coverage.js';
import { normalizeRoute } from '../map/extract.js';
import { createResolver } from '../map/packages.js';
import { escape, findMentions } from '../mentions.js';
import { loadSections } from '../sections.js';
import { impact, isTest } from '../impact.js';

// Lists that can grow with the repo (candidates, rows, items to confirm) stop
// here and say how many more there are; consumers are summarised, never cut.
const CAP = 30;
// A Consumers section this long still reads: up to it, every consumer is named.
export const CONSUMERS_MAX = 50;
const IDENT = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?$/;
// The languages the declaration rules below read, and lines that only bring a name in.
const DECL_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte|pyi?|go|graphql|gql|sol)$/;
const IMPORT = /^\s*(?:import\b|from\s+\S+\s+import\b|export\s+(?:type\s+)?(?:\*|\{[^}]*\}\s*from\b))/;
const ROUTE = /^(?:(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+)?(\/\S*)$/i;
const LITERAL = /^(?:'[^']*'|"[^"]*"|`[^`$]*`|-?\d[\d_]*(?:\.\d+)?n?|true|false|True|False|None|null|nil)$/;
// The plan's rule table (Google AIP-180): what each kind of change is.
const RULES = {
  add: ['additive', 'an added optional field is additive; a new required input is breaking'],
  remove: ['breaking', 'a removed field is breaking'],
  rename: ['breaking', 'a renamed field is breaking'],
  type: ['breaking', 'a type change is breaking'],
};
const CHANGE_USAGE = '--change add:<name> | remove:<name> | rename:<a>:<b> | type:<name>:<type>';

const quote = (s) => (/^[\w./:@=+-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`);
const command = (...args) => `verified: factory ${args.map(quote).join(' ')}`;
const capped = (list) => (list.length > CAP ? { list: list.slice(0, CAP), more: list.length - CAP } : { list });

// Lines that declare a name: keyword declarations (TS/JS, Python, Go,
// GraphQL, Solidity), then fields, assignments and methods (a signature may
// go on over several lines), then Go fields.
function declarations(n) {
  const e = escape(n);
  return [
    ['declaration', new RegExp(`(?:^|[^\\w$.])(?:class|interface|type|enum|function\\*?|const|let|var|namespace|def|func(?:\\s*\\([^)]*\\))?|struct|contract|input|scalar)\\s+${e}(?![\\w$])`)],
    ['field', new RegExp(`^\\s*(?:(?:readonly|public|private|protected|static|async|export|declare|override)\\s+)*['"]?${e}['"]?\\s*(?:[?!]?\\s*:(?!:)|=(?![=>])|\\((?:[^)]*\\)\\s*(?::[^{]*)?\\{|[^)]*)\\s*$)`)],
    ['field', new RegExp(`^\\s*${e}\\s+[*\\[\\]\\w.]+(?:\\s+\`[^\`]*\`)?\\s*$`), '.go'],
  ];
}

// type, nullable and example from one declaring line, null where the line does not say.
function contractRow(file, line, n) {
  const m = new RegExp(`(?<![\\w$])${escape(n)}['"]?(?![\\w$])`).exec(line);
  const rest = line.slice(m.index + m[0].length);
  const ext = posix.extname(file);
  let type = null;
  let value = null;
  let optional = false;
  const annotated = /^\s*([?!]?)\s*:(?!:)\s*(.*?)\s*(?:=(?!>)\s*(.*?))?\s*$/.exec(rest);
  if (annotated) {
    const body = annotated[2].replace(/[;{]\s*$/, '').trim();
    // In an object or dict literal (`fee: 5,`) the part after the colon is a
    // value; in a type, interface or schema it is the type.
    if (annotated[3] !== undefined) [type, value] = [body, annotated[3]];
    else if (/,\s*$/.test(annotated[2])) value = body.replace(/,$/, '');
    else type = body || null;
    optional = annotated[1] === '?';
  } else if (ext === '.go' && /^\s+[*[\]\w.]/.test(rest)) {
    [type, value] = /^\s+(\S+)(?:\s*=\s*(.*))?/.exec(rest).slice(1);
  } else {
    value = /^\s*=(?![=>])\s*(.*)$/.exec(rest)?.[1] ?? null;
  }
  value = value?.replace(/[;,]\s*$/, '').trim() ?? null;
  // A literal type (`currency: 'EUR'`) is its own example.
  const example = [value, type].find((v) => v && LITERAL.test(v)) ?? null;
  const nullable = type === null ? null
    : /\.(?:graphql|gql)$/.test(ext) ? !type.endsWith('!')
      : ext === '.go' ? /^(?:\*|\[\]|map\[)/.test(type)
        : optional || /\b(?:null|undefined|None|Optional)\b/.test(type) || ['None', 'null', 'nil'].includes(example);
  return { type, nullable, example };
}

// Every declaring line of every name, in the code files the map read (tests
// are not a contract), sorted by file and line; and how many were unreadable.
function scan(root, map, names) {
  const files = Object.keys(map.nodes).filter((f) => map.nodes[f].kind === 'file' && DECL_FILE.test(f) && !isTest(f));
  const readable = files.filter((f) => map.nodes[f].read !== 'unread');
  const words = [...new Set(names.filter((n) => IDENT.test(n)).flatMap((n) => n.split('.')))].sort();
  const rows = new Map(words.map((w) => [w, []]));
  const res = words.map((w) => [w, declarations(w)]);
  const text = new Map();
  for (const { file, line } of findMentions(root, words, readable)) {
    if (!text.has(file)) text.set(file, (readText(join(root, file)) ?? '').split('\n'));
    const src = text.get(file)[line - 1] ?? '';
    if (IMPORT.test(src)) continue;
    for (const [w, list] of res) {
      let decl = list.find(([, re, ext]) => (!ext || file.endsWith(ext)) && re.test(src))?.[0];
      // An indented keyword declaration is a local variable, except a method or nested class.
      if (decl === 'declaration' && /^\s/.test(src)) decl = /^\s+(?:async\s+)?(?:def|class)\s/.test(src) ? 'field' : null;
      if (decl) rows.get(w).push({ name: w, decl, file, ...contractRow(file, src, w), source: `verified: ${file}:${line}` });
    }
  }
  const rowsFor = (n) => {
    if (!n.includes('.')) return rows.get(n) ?? [];
    // A.b: the member b in the files that declare A.
    const [head, tail] = n.split('.');
    const owners = new Set(rowsFor(head).filter((r) => r.decl === 'declaration').map((r) => r.file));
    return rowsFor(tail).filter((r) => owners.has(r.file) && r.decl === 'field').map((r) => ({ ...r, name: n }));
  };
  return { rowsFor, notSearched: files.length - readable.length };
}

// The map ids a name means, from the first rule that finds any:
// exact id, path suffix, a node's name, a package or alias, a declaration,
// a file's stem, a field. More than one id from that rule is ambiguous.
function match(name, { map, files, resolve, rowsFor }) {
  const ids = Object.keys(map.nodes);
  const route = ROUTE.exec(name);
  const routeId = route && `route:${normalizeRoute(route[1])}`;
  const self = command('intake', 'facts', name);
  const found = (how, list) => [...new Set(list)].sort().map((id) => ({ id, how, source: self }));
  const fromRows = (how, rows) => {
    const first = new Map();
    for (const r of rows) if (!first.has(r.file)) first.set(r.file, r.source);
    return [...first].sort().map(([id, source]) => ({ id, how, source }));
  };
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const tail = (id) => id.slice(id.indexOf(':') + 1);
  const rules = [
    () => found('exact', [name, routeId].filter((id) => id && map.nodes[id])),
    () => (/[/.]/.test(name) ? found('path-suffix', ids.filter((id) => id.endsWith('/' + name) || (routeId && id.startsWith('route:') && id.endsWith(routeId.slice(6))))) : []),
    () => found('node', ids.filter((id) => map.nodes[id].kind !== 'file' && (tail(id) === name || id.split(/[:=]/).pop() === name))),
    () => (/\s/.test(name) ? [] : found('package', resolve('', name))),
    () => fromRows('identifier', rowsFor(name).filter((r) => r.decl === 'declaration')),
    () => (IDENT.test(name) ? found('stem', files.filter((f) => !isTest(f) && norm(posix.basename(f).split('.')[0]) === norm(name))) : []),
    () => fromRows('field', rowsFor(name)),
  ];
  for (const rule of rules) {
    const m = rule();
    if (m.length) return m;
  }
  return [];
}

// The consumers a goal names (the check holds goals to the same rule); the rest is counted per section.
// Up to CONSUMERS_MAX in all, every one. Past it: the targets' direct consumers in their own folder, impact's must_review and its
// CAP top-ranked consumers, and every test that uses a target or a direct consumer beyond what a barrel
// re-exports (a cut by rank drops tests a change breaks first).
export function named(ids, r) {
  const all = Object.values(r.impacted).flat();
  if (all.length <= CONSUMERS_MAX) return () => true;
  const firsthand = new Set([...ids, ...all.filter((f) => f.direct).map((f) => f.file)]);
  const files = new Set(all.map((f) => f.file));
  const top = new Set([...r.must_review.map((m) => m.file), ...r.candidates.map((c) => c.file).filter((f) => files.has(f)).slice(0, CAP)]);
  const near = new Set(ids.map((t) => posix.dirname(t)));
  return (f) => (f.direct && near.has(posix.dirname(f.file))) || top.has(f.file) || (isTest(f.file) && firsthand.has(f.via) && !f.weak);
}

// What impact could not read, counted: files per reason, unresolved callers per kind, text mentions per
// folder. Past CAP a goal may give these counts instead of naming each item (the check accepts both).
export function unreadCounts(u) {
  const tally = (list, key) => {
    const n = new Map();
    for (const x of list) n.set(key(x), (n.get(key(x)) ?? 0) + 1);
    return [...n].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  };
  return { files: Object.entries(u.by_reason), unresolved_callers: tally(u.unresolved_callers, (c) => c.kind), mentions: tally(u.mentions, (m) => posix.dirname(m.file)) };
}

// What factory impact says about the ids: in-repo files with reasons, outside
// consumers, risk tags, and a partial or unknown answer as items to confirm.
// One run for all of them: each run searches the whole repo (its safety net).
function consumersOf(root, map, ids) {
  const r = impact(root, ids, { map });
  const source = command('impact', ...ids);
  const all = Object.entries(r.impacted).flatMap(([section, list]) => list.map((f) => ({ ...f, section }))).sort((a, b) => (a.file < b.file ? -1 : 1));
  const files = new Set(all.map((f) => f.file));
  const full = named(ids, r);
  const in_repo = all.filter(full).map(({ file, reason, at }) => ({ file, reason, at }));
  const counts = new Map();
  for (const f of all.filter((x) => !full(x))) counts.set(f.section, (counts.get(f.section) ?? 0) + 1);
  const more = [...counts].sort().map(([section, n]) => ({ section, files: n }));
  // consumers.json links a consumer to a file too, which impact does not walk.
  const outsideIds = new Set([
    ...r.outside_consumers.map((c) => c.consumer),
    ...map.edges.filter((e) => e.from.startsWith('consumer:') && (ids.includes(e.to) || files.has(e.to))).map((e) => e.from),
  ]);
  const lines = (readText(configPath(root, 'map', 'consumers.json')) ?? '').split('\n');
  const outside = [...outsideIds].sort().map((consumer) => {
    const line = lines.findIndex((l) => l.includes(JSON.stringify(consumer.slice('consumer:'.length))));
    return { consumer, source: line >= 0 ? `verified: factory/map/consumers.json:${line + 1}` : source };
  });
  const u = r.unknown;
  const tallies = unreadCounts(u);
  const each = (key, what, one) => (u[key].length > CAP ? [{ item: `${u[key].length} ${what}`, why: tallies[key].map(([k, n]) => `${k}: ${n}`).join(', ') }] : u[key].map(one));
  const to_confirm = r.status === 'complete' ? [] : [
    ...u.targets.map((t) => ({ item: t.target, why: `not read (${t.reason})` })),
    ...each('files', 'files not fully read', (f) => ({ item: f.file, why: f.reason || `partial: ${f.partial.join(', ')}` })),
    ...each('unresolved_callers', 'unresolved callers', (c) => ({ item: c.at, why: `${c.kind}${c.detail ? ' ' + c.detail : ''}` })),
    ...each('mentions', 'text mentions with no link', (m) => ({ item: m.at, why: `names "${m.hit}" with no link` })),
  ];
  const confirm = capped(to_confirm);
  const risk = Object.entries(r.risk_tags).map(([tag, list]) => ({ tag, files: [...list].sort(), source }));
  return { targets: ids, status: r.status, source, in_repo, more, all, outside, to_confirm: confirm.list, ...(confirm.more ? { to_confirm_more: confirm.more } : {}), risk };
}

export function parseChange(change, names) {
  const m = /^(add|remove|rename|type):(.+)$/.exec(change);
  if (!m) throw new Error(`unknown change "${change}". Use ${CHANGE_USAGE}`);
  const [, op, rest] = m;
  if (op === 'add' || op === 'remove') return { op, name: rest };
  // A name given on the command line may hold ':' (route:/x); otherwise the first ':' splits.
  const name = names.find((n) => rest.startsWith(n + ':')) ?? rest.slice(0, rest.indexOf(':'));
  const to = rest.slice(name.length + 1);
  if (!name || !to) throw new Error(`"${change}" needs two parts. Use ${CHANGE_USAGE}`);
  return { op, name, to };
}

function compatibility(root, map, change, c, names, { found, consumers, rowsFor }) {
  const [rule, why] = RULES[c.op];
  const rows = rowsFor(c.name);
  const types = [...new Set(rows.map((r) => r.type).filter(Boolean))];
  const verdict = c.op === 'type' && types.length === 1 && types[0] === c.to ? 'none' : rule;
  const at = (list) => list.map((r) => r.source.slice('verified: '.length)).join(', ');
  const note = c.op === 'add' && rows.length ? `${c.name} is already declared at ${at(rows.slice(0, 3))}: this changes an existing name`
    : c.op === 'rename' && rowsFor(c.to).length ? `${c.to} is already declared at ${at(rowsFor(c.to).slice(0, 3))}`
      : null;
  const out = { change, verdict, rule: why, ...(note ? { note } : {}), source: command('intake', 'facts', ...names, '--change', change) };
  if (verdict !== 'breaking') return out;
  const ids = found.get(c.name).status === 'matched' ? [found.get(c.name).matches[0].id] : null;
  if (!ids) return { ...out, breaks: null, outside_breaks: null, open: `${c.name} is ${found.get(c.name)?.status ?? 'unmatched'}: which code uses it is unknown` };
  // Only the consumers that use the name itself break (not every importer of its file).
  const word = c.name.split('.').pop();
  const mine = ids.join() === consumers?.targets.join() ? consumers : consumersOf(root, map, ids);
  const users = IDENT.test(c.name) ? new Set(findMentions(root, [word], mine.all.map((f) => f.file)).map((h) => h.file)) : null;
  return {
    ...out,
    breaks: mine.all.filter((f) => !users || users.has(f.file)).map(({ file, at: where }) => ({ file, at: where, source: mine.source })),
    outside_breaks: mine.outside,
    ...(mine.status === 'complete' ? {} : { open: `impact on ${c.name} was ${mine.status}: confirm what it could not read (${mine.source.slice('verified: '.length)})` }),
  };
}

export function facts(root, names, { change = null } = {}) {
  const map = readMap(root);
  const tree = loadSections(root);
  const settings = readJson(configPath(root, 'map', 'settings.json')) || {};
  const files = Object.keys(map.nodes).filter((f) => map.nodes[f].kind === 'file');
  const c = change ? parseChange(change, names) : null;
  const lookup = [...new Set([...names, ...(c ? [c.name] : [])])];
  const { rowsFor, notSearched } = scan(root, map, [...lookup, ...(c?.op === 'rename' ? [c.to] : [])]);
  const resolve = createResolver(root, files, tree.aliases, settings.platform_variants);
  const ctx = { map, files, rowsFor, resolve };
  const found = new Map();
  for (const name of lookup) {
    const all = match(name, ctx);
    const { list, more } = capped(all);
    found.set(name, { name, status: all.length === 0 ? 'unmatched' : all.length === 1 ? 'matched' : 'ambiguous', matches: list, ...(more ? { more } : {}) });
  }
  const targets = [...new Set([...found.values()].filter((f) => f.status === 'matched').map((f) => f.matches[0].id))];
  const consumers = targets.length ? consumersOf(root, map, targets) : null;
  const contract = [];
  for (const name of lookup) {
    const matched = new Set(found.get(name).matches.map((m) => m.id));
    const nodeRows = map.edges.filter((e) => matched.has(e.to) && ['defines', 'declares'].includes(e.type) && map.nodes[e.to].kind !== 'file')
      .map((e) => ({ name, decl: map.nodes[e.to].kind, type: null, nullable: null, example: null, source: `verified: ${e.at}` }));
    const rows = [...nodeRows, ...rowsFor(name).sort((a, b) => Number(matched.has(b.file)) - Number(matched.has(a.file)))];
    const { list, more } = capped(rows.map(({ file, ...r }) => r));
    contract.push(...list);
    if (more) contract.push({ name, more });
  }
  return {
    names: [...found.values()],
    consumers: consumers && (({ risk, all, ...x }) => x)(consumers),
    risk_tags: consumers?.risk ?? [],
    contract,
    compatibility: c ? compatibility(root, map, change, c, names, { found, consumers, rowsFor }) : null,
    not_searched: notSearched,
  };
}

export function formatFacts(r) {
  const out = [];
  const more = (n) => (n ? [`  ... ${n} more (use --json)`] : []);
  if (r.not_searched) out.push(`Not searched: ${r.not_searched} code file(s) the map could not read; a name declared there is not listed.`, '');
  out.push('Names:');
  for (const n of r.names) {
    const ids = n.matches.map((m) => `${m.id} (${m.how}) [${m.source}]`);
    if (n.status === 'matched') out.push(`  ${n.name}: ${ids[0]}`);
    else if (n.status === 'ambiguous') out.push(`  ${n.name}: AMBIGUOUS (${n.matches.length + (n.more || 0)}) [open: which of these is meant?]`, ...ids.map((i) => `    ${i}`), ...more(n.more));
    else out.push(`  ${n.name}: UNMATCHED [open: ${n.name} is in neither the map nor the code: new, or another name?]`);
  }
  const c = r.consumers;
  if (c) {
    out.push('', `Consumers (impact ${c.status}) [${c.source}]:`);
    if (!c.in_repo.length && !c.more.length && !c.outside.length) out.push(c.status === 'complete' ? '  none found (every code file in scope was read)' : '  none found among read files');
    for (const f of c.in_repo) out.push(`  ${f.file}  (${f.reason}, ${f.at})`);
    for (const m of c.more) out.push(`  section ${m.section}: ${m.files} more`);
    for (const o of c.outside) out.push(`  outside: ${o.consumer} [${o.source}]`);
    for (const x of c.to_confirm) out.push(`  [open: confirm ${x.item}: ${x.why}]`);
    out.push(...more(c.to_confirm_more));
  }
  out.push('', 'Risk tags:', ...(r.risk_tags.length ? r.risk_tags.map((t) => `  ${t.tag}: ${t.files.join(', ')} [${t.source}]`) : ['  none on the reached sections']));
  out.push('', 'Contract (name | declared as | type | nullable | example):');
  const cell = (v) => (v === null ? '-' : String(v));
  for (const x of r.contract) out.push(x.more ? `  ${x.name}: ... ${x.more} more (use --json)` : `  ${x.name} | ${x.decl} | ${cell(x.type)} | ${cell(x.nullable)} | ${cell(x.example)} [${x.source}]`);
  if (!r.contract.length) out.push('  none found in code');
  const k = r.compatibility;
  if (k) {
    out.push('', `Compatibility of ${k.change}: ${k.verdict} (${k.rule}) [${k.source}]`);
    if (k.note) out.push(`  note: ${k.note}`);
    for (const b of k.breaks || []) out.push(`  breaks: ${b.file}  (${b.at}) [${b.source}]`);
    for (const o of k.outside_breaks || []) out.push(`  [open: confirm outside consumer ${o.consumer}] [${o.source}]`);
    if (k.open) out.push(`  [open: ${k.open}]`);
  }
  return out.join('\n');
}
