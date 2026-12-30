// follow.js: follows one action through the code, from the button to the database. No AI.
//
// SCIP (scip-typescript) says exactly which name is defined where, with TypeScript's own type checker. This script asks it
// "what does this code use?" again and again, crosses from the app to the server by the address that is called, and stops
// at a table. It shows a real line for each step, and says where it could not go on.
//
//   node follow.js PROJECT NAME     NAME is the function or component the action starts with
//
// SCIP is an outside tool: connections.js installs it, only after the owner said yes, and makes the index.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { connect, indexOf, toolsDir } from './connections.js';
import { buildMap } from './inspect_project.js';
import { takeInventory } from './inventory.js';

const HOME = toolsDir();
const need = createRequire(path.join(HOME, 'x.js'));
const MAX_DEPTH = 14;
const MAX_VISITS = 4000;

// SCIP's own libraries can only be loaded as modules, so the way in is read from their package file.
async function load(name) {
  const dir = path.join(HOME, 'node_modules', name);
  const main = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).exports?.['.'];
  const entry = [main?.import, main?.default, main].flatMap((x) => [x?.default, x]).find((x) => typeof x === 'string');
  return import(pathToFileURL(path.join(dir, entry)).href);
}

async function readIndex(file) {
  const { fromBinary } = await load('@bufbuild/protobuf');
  const { IndexSchema } = await load('@scip-code/scip');
  const index = fromBinary(IndexSchema, fs.readFileSync(file));
  const defs = new Map();
  const uses = new Map();
  for (const d of index.documents) {
    uses.set(d.relativePath, d.occurrences);
    for (const o of d.occurrences) if ((o.symbolRoles & 1) && !o.symbol.startsWith('local ') && !defs.has(o.symbol)) defs.set(o.symbol, { file: d.relativePath, line: o.range[0], col: o.range[1] });
  }
  return { defs, uses };
}

const words = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2).map((w) => w.replace(/s$/, ''));
const plain = (address) => address.replace(/^[A-Z]+ /, '').replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '').replace(/\[[^\]]+\]|:\w+|\{[^}]+\}/g, '*').replace(/^\/+|\/+$/g, '').replace(/^api\//, '');

export async function follow({ project, index, inventory, start }) {
  const ts = need('typescript');
  const { defs, uses } = await readIndex(index);
  const trees = new Map();
  const tree = (file) => {
    if (!trees.has(file)) trees.set(file, ts.createSourceFile(file, fs.readFileSync(path.join(project, file), 'utf8'), ts.ScriptTarget.Latest, true));
    return trees.get(file);
  };
  const lineText = (file, line) => tree(file).text.split('\n')[line].trim();
  // The smallest whole piece of code that a name at this place belongs to: a function, a method, a const, a call.
  const pieceAt = (file, line, col) => {
    const sf = tree(file);
    const pos = sf.getPositionOfLineAndCharacter(line, col);
    let found = null;
    const walk = (n) => {
      if (pos < n.getStart(sf) || pos >= n.getEnd()) return;
      if (n.name && pos >= n.name.getStart(sf) && pos < n.name.getEnd()) found = n;
      n.forEachChild(walk);
    };
    walk(sf);
    return found;
  };
  const callAt = (file, line) => { // the whole route, such as router.post('x', ..., handler), or an exported handler
    let found = null;
    const sf = tree(file);
    const walk = (n) => {
      const [a, b] = [sf.getLineAndCharacterOfPosition(n.getStart(sf)).line, sf.getLineAndCharacterOfPosition(n.getEnd()).line];
      if (a > line || b < line) return;
      if (a === line && !found && (ts.isExpressionStatement(n) || ts.isFunctionDeclaration(n) || ts.isVariableStatement(n) || ts.isMethodDeclaration(n) || ts.isPropertyAssignment(n))) found = n;
      n.forEachChild(walk);
    };
    walk(sf);
    return found;
  };
  const section = (id) => inventory.sections.find((s) => s.id === id).items;
  const tables = new Map(section('tables').map((t) => [`${t.file}\0${t.name}`, t]));
  const apis = section('apis');
  const gaps = [];
  const gap = (file, line, why) => { if (!gaps.some((g) => g.file === file && g.line === line)) gaps.push({ file, line, why, text: lineText(file, line - 1) }); };

  const isType = (n) => ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isEnumDeclaration(n) || ts.isParameter(n) || ts.isPropertySignature(n) || ts.isImportSpecifier(n) || ts.isImportClause(n) || ts.isNamespaceImport(n);

  // import Dialog from './dialog' with export default observer(Dialog): SCIP does not join the two, and many screens are written so.
  const defaults = new Map();
  const defaultImports = (file) => {
    if (defaults.has(file)) return defaults.get(file);
    const sf = tree(file);
    const found = new Map();
    defaults.set(file, found);
    for (const n of sf.statements) {
      if (!ts.isImportDeclaration(n) || !n.importClause?.name || n.importClause.isTypeOnly) continue;
      const [a, b] = [n.moduleSpecifier.getStart(sf), n.moduleSpecifier.getEnd()];
      const o = (uses.get(file) ?? []).find((x) => { const at = sf.getPositionOfLineAndCharacter(x.range[0], x.range[1]); return at >= a && at < b && defs.has(x.symbol); });
      const target = o && defs.get(o.symbol).file;
      const out = target && tree(target).statements.find((x) => ts.isExportAssignment(x) && ts.isCallExpression(x.expression));
      if (out) found.set(n.importClause.name.text, { file: target, node: out, line: tree(target).getLineAndCharacterOfPosition(out.getStart(tree(target))).line });
    }
    return found;
  };

  // What one piece of code uses: other pieces, and addresses it calls.
  const lookInside = (file, node, skip = null) => {
    const sf = tree(file);
    const [from, to] = [node.getStart(sf), node.getEnd()];
    const next = [];
    const calls = [];
    const whole = defaultImports(file);
    const walk = (n) => {
      if (ts.isIdentifier(n) && whole.has(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) next.push({ ...whole.get(n.text), name: n.text });
      if (ts.isCallExpression(n)) {
        const name = ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : ts.isIdentifier(n.expression) ? n.expression.text : '';
        const arg = n.arguments[0];
        if (arg && /^(get|post|put|patch|delete|fetch|request|\$fetch)$/i.test(name)) {
          const line = sf.getLineAndCharacterOfPosition(n.expression.getEnd()).line;
          if (ts.isStringLiteralLike(arg) && /^(\/|https?:)/.test(arg.text)) calls.push({ address: arg.text, line: sf.getLineAndCharacterOfPosition(arg.getStart(sf)).line, method: /fetch|request/i.test(name) ? null : name.toUpperCase() });
          else if (ts.isTemplateExpression(arg) && /^(\/|https?:|$)/.test(arg.head.text)) calls.push({ address: null, line, shape: arg.getText(sf) });
        }
      }
      n.forEachChild(walk);
    };
    walk(node);
    for (const o of uses.get(file) ?? []) {
      if (o.symbolRoles & 1) continue;
      const pos = sf.getPositionOfLineAndCharacter(o.range[0], o.range[1]);
      if (pos < from || pos >= to || (skip && pos >= skip[0] && pos < skip[1])) continue;
      const d = defs.get(o.symbol);
      if (d) next.push({ ...d, symbol: o.symbol, usedAt: o.range[0] });
    }
    return { next, calls };
  };

  // A call on an interface ("port.approve()") leads to no code by itself. The code with that name in the project is looked
  // up. Only one such piece is followed, and it is then a best guess; with several, they are named and none is followed.
  let written = null;
  const code = (n) => Boolean(n) && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
  const implementations = (name) => {
    if (!written) {
      written = new Map();
      for (const file of uses.keys()) {
        const sf = tree(file);
        const walk = (n) => {
          const is = (ts.isMethodDeclaration(n) && n.body) || (ts.isPropertyAssignment(n) && code(n.initializer)) || (ts.isPropertyDeclaration(n) && code(n.initializer));
          if (is && ts.isIdentifier(n.name)) written.set(n.name.text, [...(written.get(n.name.text) ?? []), { file, node: n, line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line }]);
          n.forEachChild(walk);
        };
        walk(sf);
      }
    }
    return written.get(name) ?? [];
  };
  const onlyShape = (n) => ts.isMethodSignature(n) || (ts.isPropertySignature(n) && n.type && ts.isFunctionTypeNode(n.type));

  // Everything one piece can reach, nearest first, with the way there. It never crosses to the server by itself.
  const explore = (first) => {
    const seen = new Set();
    const queue = [{ ...first, way: [] }];
    const calls = [];
    const hits = [];
    const pieces = [];
    while (queue.length && seen.size < MAX_VISITS) {
      const at = queue.shift();
      const id = `${at.file}\0${at.node.getStart(tree(at.file))}`;
      if (seen.has(id)) continue;
      seen.add(id);
      pieces.push(at);
      const { next, calls: found } = lookInside(at.file, at.node, at.skip);
      for (const c of found) calls.push({ ...c, file: at.file, way: at.way });
      if (at.way.length >= MAX_DEPTH) continue;
      for (const n of next) {
        const node = n.node ?? pieceAt(n.file, n.line, n.col);
        if (node && onlyShape(node)) {
          const name = node.name.getText(tree(n.file));
          const found = implementations(name);
          if (found.length === 1) queue.push({ file: found[0].file, node: found[0].node, way: [...at.way, { kind: 'code', name, file: found[0].file, line: found[0].line + 1, text: lineText(found[0].file, found[0].line), byName: true }] });
          else if (found.length) gap(at.file, n.usedAt + 1, `${name} is written in ${found.length} places, and which one runs must be read in the code: ${found.slice(0, 4).map((x) => `${x.file}:${x.line + 1}`).join(', ')}`);
          continue;
        }
        if (!node || isType(node)) continue;
        const name = n.name ?? node.name.getText(tree(n.file));
        const step = { kind: 'code', name, file: n.file, line: n.line + 1, text: lineText(n.file, n.line) };
        if (ts.isClassDeclaration(node)) {
          const t = tables.get(`${n.file}\0${name}`);
          if (t) hits.push({ table: t, file: at.file, usedAt: n.usedAt + 1, way: at.way, line: n.line + 1, text: step.text });
          continue; // its methods are followed one by one when they are used
        }
        queue.push({ file: n.file, node, way: [...at.way, step] });
      }
    }
    if (seen.size >= MAX_VISITS) gaps.push({ file: first.file, line: 1, why: `stopped after ${MAX_VISITS} pieces of code`, text: '' });
    return { calls, hits, pieces };
  };

  // ---------- the start ----------
  const at = [...defs].filter(([, d]) => { const n = pieceAt(d.file, d.line, d.col); return n && n.name.getText(tree(d.file)) === start && !isType(n); }).map(([, d]) => d)[0];
  if (!at) return { steps: [], others: [], touches: [], gaps: [{ why: `no code named ${start}` }], reached: 'not found' };
  const steps = [{ kind: 'start', name: start, file: at.file, line: at.line + 1, text: lineText(at.file, at.line) }];
  // const remove = action({ ... }): what action() itself does, such as analytics, happens for every action. It is kept apart.
  const node = pieceAt(at.file, at.line, at.col);
  const wrapper = node.initializer && ts.isCallExpression(node.initializer) ? node.initializer.expression : null;
  const client = explore({ file: at.file, node, skip: wrapper && [wrapper.getStart(tree(at.file)), wrapper.getEnd()] });
  const always = wrapper ? explore({ file: at.file, node: wrapper }).calls.filter((c) => c.address) : [];

  // Several addresses can be reached (analytics, for example). The one that shares words with the action comes first, then the nearest.
  const asked = words(start);
  const score = (c) => words(c.address ?? '').filter((w) => asked.includes(w)).length;
  const known = client.calls.filter((c) => c.address);
  known.sort((a, b) => score(b) - score(a) || a.way.length - b.way.length);
  // An address that is made in code and lies nearer is probably the real one, so it is not skipped in silence.
  const unread = client.calls.filter((c) => !c.address).sort((a, b) => a.way.length - b.way.length)[0];
  const main = known[0] && (score(known[0]) || !unread || known[0].way.length < unread.way.length) ? known[0] : null;
  const others = [...new Map([...known, ...always].filter((c) => c.address !== main?.address).map((c) => [c.address, { name: c.address, file: c.file, line: c.line + 1 }])).values()];
  if (!main) for (const c of client.calls.filter((x) => !x.address)) gap(c.file, c.line + 1, `the address is made in code: ${c.shape}`);
  if (!main && client.hits.length) { // no address: the start is on the server itself
    const h = client.hits[0];
    steps.push(...h.way, { kind: 'table', name: h.table.name, file: h.table.file, line: h.line, text: h.text });
    return { steps, others, touches: [], gaps, sure: client.hits.length === 1, reached: 'the database' };
  }
  if (!main) {
    if (!gaps.length) gap(at.file, at.line + 1, 'no call to a server was found from here: it may work only in the app, or the call was missed');
    return { steps, others, touches: [], gaps, sure: false, reached: 'stops in the app' };
  }
  // Sure only when the address says what the action does (archive... -> /x.archive), or when it is the only call there is.
  const choices = new Set(client.calls.map((c) => c.address ?? c.shape));
  let menu = false; // children: [a, b]: a menu that opens other actions, not an action
  const look = (n) => { if (ts.isPropertyAssignment(n) && n.name.getText(tree(at.file)) === 'children' && ts.isArrayLiteralExpression(n.initializer)) menu = true; else n.forEachChild(look); };
  look(node);
  if (menu) gap(at.file, at.line + 1, 'this is a menu of other actions: follow one of those');
  const sure = !menu && !main.way.some((s) => s.byName) && (words(main.address).includes(asked[0]) || choices.size === 1);
  if (main.way.some((s) => s.byName)) gap(main.file, main.line + 1, 'best guess: a step was found by its name alone, behind an interface');
  else if (!sure && !menu) gap(main.file, main.line + 1, `best guess: ${main.address} is one of ${choices.size} addresses this action can reach`);
  steps.push(...main.way, { kind: 'call', name: main.address, file: main.file, line: main.line + 1, text: lineText(main.file, main.line) });

  // ---------- across to the server, by the address ----------
  const same = apis.filter((a) => plain(a.name) === plain(main.address) && (!main.method || a.name.startsWith(main.method) || a.name.startsWith('ANY')));
  if (same.length !== 1) {
    gap(main.file, main.line + 1, same.length ? `${same.length} APIs have this address` : 'no API with this address was found');
    return { steps, others, touches: [], gaps, sure, reached: 'stops at the API' };
  }
  const [api] = same;
  steps.push({ kind: 'api', name: api.name, file: api.file, line: api.line, text: lineText(api.file, api.line - 1) });
  const route = callAt(api.file, api.line - 1);
  if (!route) {
    gap(api.file, api.line, 'the code of this API could not be read');
    return { steps, others, touches: [], gaps, sure, reached: 'stops at the API' };
  }
  const server = explore({ file: api.file, node: route });
  const best = [...server.hits].sort((a, b) => a.way.length - b.way.length || words(b.table.name).filter((w) => asked.includes(w)).length - words(a.table.name).filter((w) => asked.includes(w)).length)[0];
  // What the route itself uses that belongs to a table: the methods that do the work.
  const models = new Set([...tables.values()].map((t) => t.file));
  const touches = [...new Map(server.pieces.filter((p) => p.way.length && p.way.length <= 2 && models.has(p.file)).map((p) => { const s = p.way.at(-1); return [`${s.file}:${s.line}`, s]; })).values()];
  if (!best) {
    gap(api.file, api.line, 'no table was reached from this API');
    return { steps, others, touches, gaps, sure, reached: 'stops on the server' };
  }
  // Which table matters most is a judgement, so every table near the route is listed, and none is called the main one.
  const near = [...new Map(server.hits.filter((h) => h.way.length <= 3).sort((a, b) => a.way.length - b.way.length).map((h) => [h.table.name, { name: h.table.name, file: h.file, line: h.usedAt }])).values()];
  if (near.length > 1) gap(best.file, best.usedAt, `${near.length} tables are used here: which one matters most must be read in the code`);
  steps.push(...best.way, { kind: 'table', name: best.table.name, file: best.table.file, line: best.line, text: best.text });
  return { steps, others, touches, gaps, sure, tables: near, reached: 'the database' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [folder, start] = process.argv.slice(2);
  try {
    if (!folder || !start) throw new Error('Usage: follow.js PROJECT NAME');
    const project = fs.realpathSync(folder);
    const map = buildMap(project);
    if (!connect(project, map)) throw new Error('SCIP is not installed, so nothing was followed. Read the code instead.');
    console.log(JSON.stringify(await follow({ project, index: indexOf(project), inventory: takeInventory(project, map), start }), null, 1));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
