// actions.js: every action a person can take, and the API it reaches. No AI.
//   node actions.js PROJECT        writes actions.json with the results, outside the project, and prints the totals
//
// An action is the place that gives a button, a form or another element its function, or a part of a screen that loads
// data when it is shown. The code is followed from there, name by name: SCIP says where a name is defined, and the import
// lines say it where SCIP has no answer. Where a library joins the two ends (tRPC, SWR, server actions, messages of a
// browser extension), a rule of this file joins them, and the link says which.
//
// A link is `proven` only when every step was followed, the address is written in the code, the type of call is one the
// API accepts, and exactly one API fits. A step that could not be followed is a gap, and a gap is always shown.

import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkCode, loadGuard } from './check_proof.js';
import { connect, indexOf, toolsDir } from './connections.js';
import { buildMap } from './inspect_project.js';
import { kindOf, takeInventory } from './inventory.js';
import { findScreens } from './screens.js';
import { readable } from './links.js';
import { TEST } from './screens.js';
import { folderOf, readJson, saveFile, saveJson } from './store.js';

// Something that happens, not a button someone presses. The whole name counts: onKeyDown happens, onImportKey is a button.
const HAPPENS = /^on(?:\w*(?:Error|Finally|Load|Loaded|LoadStart|LoadEnd|Changed?|Blur|Focus|Focused|Success|Completed?|Closed?)|Change(?:Text|Value|Complete|End)|\w*Key(?:Down|Up|Press)|\w*(?:Mouse|Pointer)(?:Down|Up|Enter|Leave|Move|Over|Out|Cancel|DownOutside)|\w*Scroll(?:End|Begin|BeginDrag|EndDrag)?|\w*Drag(?:Start|Stop|End|Enter|Leave|Over|Exit|Move|Cancel)?|\w*Touch(?:Start|End|Move|Cancel))(?:Capture)?$/;

const MAX_DEPTH = 16;
const MAX_CALLS = 1500; // for one action
const VERBS = /^(get|post|put|patch|delete|head|options)$/i;
// What a library calls by itself, not a person.
const NOT_A_PERSON = /^on(Success|Error|Settled|Mutate|Completed|Load|LoadingComplete|LoadStart|LoadedData|LoadedMetadata|CanPlay|Progress|Data|Started|Complete|Connect|Disconnect|Open|Close|Message|AnimationEnd|AnimationStart|AnimationComplete|TransitionEnd|Mount|Unmount|Init|Ready|Rehydrate|RehydrateStorage|Request|Response|Finish|Abort|Retry|Warn|Log|Cancel)$/;
const FOR_COMPONENTS = /^on(Open|Close|Cancel|Complete|Connect|Disconnect|Finish|Retry|Success|Data|Ready)$/; // ... but a component may name a person's action so
const RUNS_ITS_FUNCTION = /^(useCallback|useMemo|useEffectEvent|startTransition|handleSubmit|debounce|throttle|once|memoize|batch|flushSync|unstable_batchedUpdates|memo|forwardRef|then|catch|finally|map|forEach|filter|some|every|find|reduce|flatMap|setTimeout|requestAnimationFrame|queueMicrotask|setInterval|promise|all|allSettled|race|any)$/;
const ONLY_MAKES = /^(debounce|throttle|once|memoize|useCallback|useEffectEvent|useMemoizedFn|usePersistFn|useEventCallback|useEvent|memo|forwardRef|cache|observer|use\w*(Debounce|Throttle)\w*)$/i; // gives back a function, and runs it when that is called
// Where an action can go, besides an API of this project. Every platform has some of these; none is made for one project.
export const RESULTS = ['proven', 'best guess', 'not proven', 'only the screen', 'not connected yet'];
export const PLACES = ['API', 'blockchain', 'database', 'outside service', 'this device'];
const CHAIN_SENDS = /^(send\w*Transactions?(Sync|Async)?|sendRaw\w*|sendAndConfirm\w*|signAndSend\w*|signAndExecute\w*|signAndBroadcast\w*|signAndSubmit\w*|broadcast\w*|submit(Transaction|AndWait|Tx)\w*|writeContract\w*|deployContract\w*|sendUserOperation\w*|sendCalls\w*|rpc|requestAirdrop|eth_send\w*|wallet_sendCalls)$/;
const CHAIN_READS = /^(get[A-Z]\w*|fetch\w*|read[A-Z]\w*|simulate\w*|estimate\w*|call|multicall|confirm\w*|waitFor\w*|balanceOf|query\w*|watch[A-Z]\w*|on(Account|Logs|Program|Signature)\w*|use(Balance|Read|Block|Token|Gas|Transaction|Estimate|Simulate)\w*|eth_\w+)$/;
const CHAIN_LOCAL = /^(extend|\w+Actions\w*|from\w*|(number|hex|bytes|string|bool|bigint)To\w*|div|times|plus|minus|mul|sub|add|gt|gte|lt|lte|eq|to[A-Z]\w*|is[A-Z]\w*|create\w*|make\w*|parse\w*|format\w*|encode\w*|decode\w*|serialize\w*|deserialize\w*|compile\w*|add\w*|set\w*|append\w*|prepend\w*|pipe|assert\w*|address|find\w*|derive\w*|generate\w*|verify\w*|equals|transfer\w*|use[A-Z]\w*|configure\w*|http|custom|fallback|getContract|getContractAddress|get\w*(Instruction|Address|AddressSync|Sync|Encoder|Decoder|Codec|Size|Pda|PDA)|getAddress\w*|methods|accounts\w*|signers|instruction|transaction|remainingAccounts|preInstructions|postInstructions|keccak256|hash\w*|disconnect|connect)$/;
const CHAIN_RPC = /^(eth_\w+|send(Raw)?Transaction|simulateTransaction|requestAirdrop|get(Balance|AccountInfo|LatestBlockhash|Signature\w*|Transactions?|Token(Account|Supply)\w*|MultipleAccounts|ProgramAccounts|Slot|BlockHeight|MinimumBalance\w*|FeeFor\w*|RecentPrioritizationFees|Assets?\w*)|sui_\w+|suix_\w+|starknet_\w+|author_\w+|broadcast_tx_\w+|sendrawtransaction)$/;
const DATA_CHANGES = /^(insert\w*|update\w*|upsert\w*|delete\w*|remove\w*|set|setDoc|add|addDoc|put|create|createMany|save|push|bulk\w*|write\w*|runTransaction|commit|rpc|invoke|execute\w*|\$executeRaw\w*|signIn\w*|signUp|signOut|upload)$/;
const DATA_READS = /^(select|get|getDocs?|getAll\w*|getFirst\w*|find\w*|query|\$queryRaw\w*|count|aggregate|groupBy|toArray|onSnapshot|onValue|subscribe|single|maybeSingle|getUser|getSession|download|list)$/;
const SCREEN_ONLY_NATIVE = /^(react-native|expo-(router|font|constants|status-bar|splash-screen|linear-gradient|image|blur|haptics|navigation-bar|system-ui)|react-native-(reanimated|gesture-handler|safe-area-context|svg|screens|web|vector-icons|paper|modal|toast-message|keyboard-controller)|@react-navigation\/.*|@shopify\/.*|@expo\/vector-icons)$/;
const DEVICE_GLOBAL = /^(localStorage|sessionStorage|indexedDB|caches|cookieStore|Notification)$/;
const DEVICE_NAVIGATOR = /^(clipboard|mediaDevices|geolocation|usb|hid|bluetooth|serial|share|credentials|storage|serviceWorker|vibrate|wakeLock|nfc)$/;
const DEVICE_EXTENSION = /^(storage|tabs|windows|scripting|downloads|notifications|sidePanel|action|permissions|identity|alarms|cookies|history|bookmarks|debugger|offscreen|contextMenus|tabGroups|system)$/;
const ON_RESULT = /^(startsWith|endsWith|split|match|matchAll|filter|find|findIndex|map|flatMap|toLowerCase|toUpperCase|trim|includes|indexOf|slice|substring|replace|replaceAll|some|every|join|at|then|catch|finally|forEach|reduce|push|pop|toString|test|sort|concat|keys|values|entries|length|charAt|padStart|parse|json|text)$/;
const LISTENS = /^(removeListener|removeEventListener|off|unsubscribe|unobserve|addListener|addEventListener|on|once|subscribe|observe|listen)$/;
const HARMLESS_KIND = /^(screens_kit|helpers|languages|checking|building|testing|previews|documents|measuring|watching)$/;
const HARMLESS_PACKAGE = /^(node:|bs58|@noble\/|@scure\/|bip39$|bip32$|tweetnacl|ed25519-|punycode\/?$|sonner$|react-hot-toast$|react-toastify$|copy-to-clipboard$|usehooks-ts$|@uidotdev\/|use-|cookies-next$|js-cookie$|next-themes$|zustand|jotai|valtio|immer|nuqs$|cmdk$|radix-ui$|p-(queue|limit|retry|throttle|debounce|map)$|[\w-]*-errors?$|ahooks$|react-use$|usehooks|bignumber\.js$|@base-ui\/|@base-ui-components\/|@tanstack\/(react-)?(table|virtual|form|store)|@tanstack\/(react-)?router$|vaul$|@dnd-kit\/|react-hook-form$|mitt$|xterm|@xterm\/|dompurify$|isomorphic-dompurify$|sanitize-html$|transliteration$|base-x$|chrono-node$|idb$|idb-keyval$|react-dropzone$|@stepperize\/|@codemirror\/|codemirror|@uiw\/|monaco|@monaco-editor\/|recharts$|@tiptap\/|prosemirror|lexical|@lexical\/)/;
const OUTSIDE_KIND = /^(measuring|watching)$/;
const ONLY_LOGS = /^(pino.*|winston.*|bunyan|debug|loglevel|consola|morgan|web-vitals)$/; // writes a line, sends nothing by itself
const BUILT_IN = new Set([Array, String, Number, Boolean, Promise, Map, Set, WeakMap, Date, RegExp, Object, Math, JSON, Function, Symbol, ArrayBuffer, Uint8Array, URL, URLSearchParams, AbortController, FormData, Blob, Headers, Response, TextDecoder, TextEncoder]
  .flatMap((c) => [...Object.getOwnPropertyNames(c), ...Object.getOwnPropertyNames(c.prototype ?? {})]).concat(('div times plus minus multipliedBy dividedBy toFixed gt gte lt lte eq isZero negated abs toNumber toFormat shiftedBy integerValue decimalPlaces pow mod idiv isGreaterThan isGreaterThanOrEqualTo isLessThan isLessThanOrEqualTo isEqualTo preventDefault stopPropagation stopImmediatePropagation persist focus blur click select reset scroll scrollTo scrollBy scrollIntoView append appendChild prepend remove removeChild insertBefore replaceChildren setAttribute getAttribute removeAttribute hasAttribute toggleAttribute closest matches querySelector querySelectorAll getElementById getElementsByClassName createElement createObjectURL revokeObjectURL addEventListener removeEventListener dispatchEvent getBoundingClientRect setPointerCapture releasePointerCapture requestSubmit checkValidity reportValidity setCustomValidity showModal play pause load getContext toDataURL toBlob drawImage writeText readText write getItem setItem removeItem clear pushState replaceState back forward reload assign observe unobserve disconnect abort getSelection removeAllRanges addRange createRange selectNodeContents execCommand contains item namedItem composedPath setSelectionRange setData getData setDragImage readAsDataURL readAsText readAsArrayBuffer log warn error info debug table alert confirm prompt print matchMedia getComputedStyle cancelAnimationFrame clearTimeout clearInterval json text blob arrayBuffer formData getReader getTime').split(' ')));
for (const x of ['fetch', 'request', 'send', 'query', 'execute', 'constructor']) BUILT_IN.delete(x);

const VALUE = /===?|!==?/; // a condition that compares with a value, not only "is it there"
const LIVE_CALLS = /^(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|WebTransport|RTCPeerConnection)$/;

export async function traceActions(project, map, inventory) {
  const scip = connect(project, map);
  if (!scip || scip.failed) return null;
  const need = createRequire(path.join(toolsDir(), 'x.js'));
  const ts = need('typescript');
  const lib = path.dirname(need.resolve('typescript'));
  const browserHas = new Set(['lib.dom.d.ts', 'lib.es5.d.ts', 'lib.es2015.core.d.ts', 'lib.webworker.d.ts'].filter((f) => fs.existsSync(path.join(lib, f))).flatMap((f) => [...fs.readFileSync(path.join(lib, f), 'utf8').matchAll(/^declare (?:var|function|const) (\w+)/gm)].map((m) => m[1])).filter((n) => !LIVE_CALLS.test(n)));

  // ---------- the code and what SCIP says about it ----------
  const load = async (name) => {
    const dir = path.join(toolsDir(), 'node_modules', name);
    const main = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).exports?.['.'];
    return import(pathToFileURL(path.join(dir, [main?.import, main?.default, main].flatMap((x) => [x?.default, x]).find((x) => typeof x === 'string'))).href);
  };
  const { fromBinary } = await load('@bufbuild/protobuf');
  const { IndexSchema } = await load('@scip-code/scip');
  const defs = new Map();
  const at = new Map(); // file -> 'line:col' -> symbols
  for (const d of fromBinary(IndexSchema, fs.readFileSync(indexOf(project))).documents) {
    if (at.has(d.relativePath)) continue;
    const here = new Map();
    at.set(d.relativePath, here);
    for (const o of d.occurrences) {
      const key = `${o.range[0]}:${o.range[1]}`;
      const symbol = o.symbol.startsWith('local ') ? `${d.relativePath}\0${o.symbol}` : o.symbol;
      if (here.has(key)) here.get(key).push(symbol); else here.set(key, [symbol]);
      if ((o.symbolRoles & 1) && !defs.has(symbol)) defs.set(symbol, { file: d.relativePath, line: o.range[0], col: o.range[1] });
    }
  }
  const byPath = new Map(map.files.map((f) => [f.path, f]));
  const isCode = (f) => /\.[cm]?[jt]sx?$/.test(f) && !/\.d\.[cm]?ts$/.test(f);
  const trees = new Map();
  const tree = (file) => {
    if (!trees.has(file)) {
      const sf = ts.createSourceFile(file, fs.readFileSync(path.join(project, file), 'utf8'), ts.ScriptTarget.Latest, true, /\.(jsx|js)$/.test(file) ? ts.ScriptKind.JSX : undefined);
      sf.where = file;
      trees.set(file, sf);
    }
    return trees.get(file);
  };
  const fileOf = (n) => n.getSourceFile().where;
  const lineOf = (n) => { const sf = n.getSourceFile(); return sf.getLineAndCharacterOfPosition(n.getStart(sf)).line; };
  const textAt = (n) => n.getSourceFile().text.split('\n')[lineOf(n)].trim();
  const place = (n, name, by) => ({ name, file: fileOf(n), line: lineOf(n) + 1, text: textAt(n), by });
  const short = (n, max = 60) => n.getText().replace(/\s+/g, ' ').slice(0, max);
  const nameAt = ({ file, line, col }) => {
    if (!byPath.has(file) || !isCode(file)) return null;
    const sf = tree(file);
    let pos;
    try { pos = sf.getPositionOfLineAndCharacter(line, col); } catch { return null; }
    let n = sf;
    for (let next = sf; next; ) { n = next; next = ts.forEachChild(n, (c) => (pos >= c.getStart(sf) && pos < c.getEnd() ? c : undefined)); }
    return n;
  };

  // ---------- where a name is defined ----------
  const isFn = (n) => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isGetAccessor(n) || ts.isConstructorDeclaration(n);
  const names = new Map(); // a block -> the names it declares
  const declared = (scope) => {
    if (names.has(scope)) return names.get(scope);
    const out = new Map();
    names.set(scope, out);
    const bind = (name, decl) => { if (ts.isIdentifier(name)) { if (!out.has(name.text)) out.set(name.text, decl); } else for (const e of name.elements) if (ts.isBindingElement(e)) bind(e.name, e); };
    if (scope.parameters) for (const p of scope.parameters) bind(p.name, p);
    if (scope.variableDeclaration) bind(scope.variableDeclaration.name, scope.variableDeclaration);
    if (scope.initializer && ts.isVariableDeclarationList(scope.initializer)) for (const d of scope.initializer.declarations) bind(d.name, d);
    for (const s of scope.statements ?? []) {
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) bind(d.name, d);
      else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) && s.name) bind(s.name, s);
      else if (ts.isImportDeclaration(s) && s.importClause) {
        const c = s.importClause;
        if (c.name) bind(c.name, c);
        if (c.namedBindings) { if (ts.isNamespaceImport(c.namedBindings)) bind(c.namedBindings.name, c.namedBindings); else for (const e of c.namedBindings.elements) bind(e.name, e); }
      }
    }
    return out;
  };
  const inScope = (id) => {
    for (let n = id.parent; n; n = n.parent) { const d = declared(n).get(id.text); if (d) return d; }
    return null;
  };
  // An imported name: the file and the thing itself, through index files, or the outside package it comes from.
  const importOf = (spec, file, line) => (byPath.get(file)?.imports ?? []).find((i) => i.spec === spec && (line === undefined || Math.abs(i.line - line) < 40)) ?? (byPath.get(file)?.imports ?? []).find((i) => i.spec === spec);
  const exported = (file, name, seen = new Set()) => {
    if (!isCode(file) || seen.has(`${file}\0${name}`)) return null;
    seen.add(`${file}\0${name}`);
    const sf = tree(file);
    for (const s of sf.statements) {
      if (ts.isExportAssignment(s) && name === 'default') return s.expression;
      const mods = ts.canHaveModifiers(s) ? ts.getModifiers(s) ?? [] : [];
      if (mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
        const isDefault = mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
        if (isDefault ? name === 'default' : s.name?.text === name) return s;
      }
      if (ts.isExportDeclaration(s) && !s.moduleSpecifier && s.exportClause && ts.isNamedExports(s.exportClause)) {
        const e = s.exportClause.elements.find((x) => x.name.text === name);
        if (e) return declared(sf).get((e.propertyName ?? e.name).text) ?? null;
      }
    }
    const own = declared(sf).get(name);
    if (own && ts.isVariableDeclaration(own) && ts.getModifiers(own.parent.parent)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return own;
    if (own && ts.isBindingElement(own)) return own;
    for (const s of sf.statements) if (ts.isExportDeclaration(s) && s.moduleSpecifier) {
      const i = importOf(s.moduleSpecifier.text, file);
      const e = s.exportClause && ts.isNamedExports(s.exportClause) ? s.exportClause.elements.find((x) => x.name.text === name) : null;
      if (s.exportClause && !e) continue;
      if (i?.resolved) { const d = exported(i.resolved, e ? (e.propertyName ?? e.name).text : name, seen); if (d) return d; } else if (e && i?.package) return { pkg: i.package, name: (e.propertyName ?? e.name).text };
    }
    return null;
  };
  const throughImport = (d) => {
    const statement = ts.findAncestor(d, ts.isImportDeclaration);
    const spec = statement.moduleSpecifier.text;
    const i = importOf(spec, fileOf(d), lineOf(statement) + 1);
    const name = ts.isImportClause(d) ? 'default' : ts.isNamespaceImport(d) ? '*' : (d.propertyName ?? d.name).text;
    if (i?.resolved && isCode(i.resolved)) return name === '*' ? { all: i.resolved } : exported(i.resolved, name);
    const scipSays = ts.isNamespaceImport(d) ? null : bySCIP(d.name); // a short name for a folder that only SCIP could read
    return scipSays && fileOf(scipSays) !== fileOf(d) ? scipSays : { pkg: i?.package ?? spec, spec, name };
  };
  // SCIP's answer for the name at this place; null when it has none.
  const bySCIP = (id) => {
    const sf = id.getSourceFile();
    const p = sf.getLineAndCharacterOfPosition(id.getStart(sf));
    for (const s of at.get(sf.where)?.get(`${p.line}:${p.character}`) ?? []) {
      const d = defs.get(s);
      const n = d && nameAt(d);
      if (n && n !== id && n.parent && (n.parent.name === n || n.parent.propertyName === n)) return n.parent;
    }
    return null;
  };
  const fromLibrary = (id) => { // the package SCIP names for something that is defined outside the project
    const sf = id.getSourceFile();
    const p = sf.getLineAndCharacterOfPosition(id.getStart(sf));
    for (const s of at.get(sf.where)?.get(`${p.line}:${p.character}`) ?? []) if (!s.includes('\0') && !defs.has(s)) return s.match(/^scip-typescript npm (\S+) /)?.[1] ?? null;
    return null;
  };

  // ---------- what an expression is, followed to its end ----------
  // An end is { node, env } (a piece of code), { chain } (something of a library or the browser), or { given } (it comes
  // from whoever uses this component or function). env: what each parameter stands for on this way.
  const NONE = new Map();
  let facts = new Map();
  let opening = false; // while we look at what happens when a part of the screen is first shown
  const firstValue = (id) => { // const [open, setOpen] = useState(false): what it is then. undefined: not known
    let e = id;
    while (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e)) e = e.expression;
    const d = opening && ts.isIdentifier(e) ? inScope(e) : null;
    if (!d || !ts.isBindingElement(d) || !ts.isArrayBindingPattern(d.parent) || d.parent.elements[0] !== d || !ts.isVariableDeclaration(d.parent.parent)) return undefined;
    const c = d.parent.parent.initializer;
    if (!c || !ts.isCallExpression(c) || !/(^|\.)useState$/.test(c.expression.getText())) return undefined;
    const v = c.arguments[0];
    if (!v || v.kind === ts.SyntaxKind.NullKeyword || v.getText() === 'undefined') return null;
    if (v.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (v.kind === ts.SyntaxKind.TrueKeyword) return true;
    return ts.isStringLiteralLike(v) ? v.text : ts.isNumericLiteral(v) ? Number(v.text) : undefined;
  };
  const factsAt = (n) => {
    const out = new Map();
    const learn = (c, yes) => {
      if (ts.isParenthesizedExpression(c)) learn(c.expression, yes);
      else if (ts.isPrefixUnaryExpression(c) && c.operator === ts.SyntaxKind.ExclamationToken) learn(c.operand, !yes);
      else if (ts.isBinaryExpression(c) && c.operatorToken.kind === (yes ? ts.SyntaxKind.AmpersandAmpersandToken : ts.SyntaxKind.BarBarToken)) { learn(c.left, yes); learn(c.right, yes); } else if (ts.isIdentifier(c)) { const d = inScope(c); if (d && !out.has(d)) out.set(d, yes); }
    };
    for (let x = n; x?.parent && !isFn(x); x = x.parent) {
      const p = x.parent;
      if (ts.isConditionalExpression(p) && p.condition !== x) learn(p.condition, p.whenTrue === x);
      if (ts.isBinaryExpression(p) && p.right === x && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) learn(p.left, true);
      if (ts.isIfStatement(p) && p.expression !== x) learn(p.expression, p.thenStatement === x);
    }
    return out;
  };
  const isUseServer = (file) => { const s = tree(file).statements[0]; return Boolean(s && ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression) && s.expression.text === 'use server'); };
  const enclosingFn = (n) => ts.findAncestor(n.parent, isFn);
  const returnsOf = (fn) => {
    if (!fn.body) return [];
    if (!ts.isBlock(fn.body)) return [fn.body];
    const out = [];
    const walk = (n) => { if (ts.isReturnStatement(n)) { if (n.expression) out.push(n.expression); } else if (!isFn(n) && !ts.isClassLike(n)) ts.forEachChild(n, walk); };
    walk(fn.body);
    return out;
  };
  const argsFor = (fn, args, env) => {
    const out = new Map(env);
    fn.parameters?.forEach((p, i) => { if (p.dotDotDotToken) out.set(p, { list: args.slice(i), env }); else out.set(p, args[i] ? { expr: args[i], env } : { missing: true }); });
    return out;
  };
  const namedCalls = new Map(); // a function -> the calls in it, by name: save(x)
  const callsIn = (scope) => {
    if (!namedCalls.has(scope)) { const m = new Map(); visit(scope, (n) => { if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.arguments[0]) { if (m.has(n.expression.text)) m.get(n.expression.text).push(n); else m.set(n.expression.text, [n]); } }); namedCalls.set(scope, m); }
    return namedCalls.get(scope);
  };
  const DEEP = 24;
  // list[kind] ? list[kind]() : other: `other` only runs for a kind that is not in the list, and perhaps there is none.
  const isFallback = (c) => {
    let e = c.condition;
    if (ts.isIdentifier(e)) { const d = inScope(e); e = d && ts.isVariableDeclaration(d) && d.initializer ? d.initializer : e; }
    return ts.isElementAccessExpression(e) && !ts.isStringLiteralLike(e.argumentExpression) && c.whenTrue.getText().startsWith(c.condition.getText());
  };
  const look = (expr, way = [], env = NONE, depth = 0, from = null) => {
    if (depth > DEEP) return [{ lost: expr }];
    const on = (e, w = way, v = env) => look(e, w, v, depth + 1, from);
    if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isNonNullExpression(expr) || ts.isSatisfiesExpression(expr) || ts.isAwaitExpression(expr) || ts.isTypeAssertionExpression?.(expr)) return on(expr.expression);
    if (ts.isConditionalExpression(expr)) { const h = holds(expr.condition, env, depth + 1); const other = h === true ? [] : on(expr.whenFalse); return [...(h === false ? [] : on(expr.whenTrue)), ...(h === null && isFallback(expr) ? other.map((x) => ({ ...x, maybe: true })) : other)]; }
    if (ts.isBinaryExpression(expr) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(expr.operatorToken.kind)) return [...on(expr.left), ...on(expr.right)];
    if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return on(expr.right);
    if (ts.isElementAccessExpression(expr) && !ts.isStringLiteralLike(expr.argumentExpression)) { // services[kind]: the one that is named, or all of them, none for certain
      const said = depth < 12 ? word(expr.argumentExpression, env, depth + 1) : null;
      if (said) return said.flatMap((w) => on(expr.expression, [w, ...way])).map((x) => (said.length > 1 ? { ...x, maybe: true } : x));
      const whole = on(expr.expression, []).filter((x) => x.node && !x.chain && (ts.isObjectLiteralExpression(x.node) || ts.isArrayLiteralExpression(x.node)));
      const all = whole.flatMap((x) => (ts.isArrayLiteralExpression(x.node) ? x.node.elements.flatMap((e) => look(e, way, x.env, depth + 1)) : x.node.properties.filter((q) => q.name).flatMap((q) => look(x.node, [q.name.getText().replace(/^['"]|['"]$/g, ''), ...way], x.env, depth + 1))));
      return all.length ? all.slice(0, 40).map((x) => ({ ...x, maybe: true })) : [{ lost: expr }];
    }
    if (ts.isIdentifier(expr)) {
      if (expr.text === 'undefined') return [];
      const d = inScope(expr) ?? bySCIP(expr);
      if (!d) return [{ chain: { global: expr.text, ops: way.map((g) => ({ get: g })) }, node: expr, env }];
      return ofDeclaration(d, way, env, depth + 1, expr);
    }
    if (ts.isPropertyAccessExpression(expr) || (ts.isElementAccessExpression(expr) && ts.isStringLiteralLike(expr.argumentExpression))) {
      const name = ts.isPropertyAccessExpression(expr) ? expr.name.text : expr.argumentExpression.text;
      const got = on(expr.expression, [name, ...way]);
      if (got.some((g) => g.chain?.pkg === 'react' && /^use(Context|Ref|State|Reducer|SyncExternalStore)?$/.test(g.chain.name) && g.chain.ops.some((o) => o.call))) { const t = throughType(expr, way, depth); if (t.length) return t; } // React keeps it; its type says what it is
      const good = got.filter((g) => !g.lost && !g.given && !g.chain?.unknown);
      if (good.length === got.length && got.length) return got;
      const d = ts.isPropertyAccessExpression(expr) ? bySCIP(expr.name) : null;
      if (d && !ts.isPropertySignature(d) && !ts.isMethodSignature(d) && !ts.isParameter(d)) { const f = ofDeclaration(d, way, env, depth + 1, expr); return /\[[^\]'"]+\]/.test(expr.expression.getText()) || got.some((g) => g.maybe) ? f.map((x) => ({ ...x, maybe: true })) : f; }
      if (!got.length || got.some((g) => g.lost || (g.given && !usedAs(g.given)))) { const t = throughType(expr, way, depth); if (t.length) return [...good, ...t]; }
      return got.length ? got : [{ lost: expr }];
    }
    if (expr.kind === ts.SyntaxKind.ThisKeyword) {
      const c = ts.findAncestor(expr, ts.isClassLike);
      return c ? ofMember(c, way, env, depth + 1) : [{ lost: expr }];
    }
    if (ts.isObjectLiteralExpression(expr)) {
      if (!way.length) return [{ node: expr, env }];
      const [first, ...rest] = way;
      let spread = [];
      for (const p of [...expr.properties].reverse()) {
        if (ts.isSpreadAssignment(p)) { spread = [...spread, ...on(p.expression)]; continue; }
        if (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) && p.name.text === first) {
          if (ts.isPropertyAssignment(p)) return on(p.initializer, rest);
          if (ts.isShorthandPropertyAssignment(p)) { const d = inScope(p.name) ?? null; return d ? ofDeclaration(d, rest, env, depth + 1, p.name) : [{ lost: p.name }]; }
          return [{ node: p, env }];
        }
      }
      return spread;
    }
    if (ts.isArrayLiteralExpression(expr) && way.length && /^\d+$/.test(way[0])) { const e = expr.elements[Number(way[0])]; return e ? on(e, way.slice(1)) : []; }
    // new Proxy({}, { get: (_, name) => (...params) => send(name, params) }): what `get` gives back runs for every name
    if (ts.isNewExpression(expr) && expr.expression.getText() === 'Proxy' && way.length) {
      const own = expr.arguments?.[0] ? on(expr.arguments[0]).filter((x) => !x.lost && !x.chain) : [];
      if (own.length) return own;
      const got = (expr.arguments?.[1] ? look(expr.arguments[1], ['get'], env, depth + 1) : []).filter((x) => x.node && isFn(x.node)).flatMap((g) => returnsOf(g.node).filter((x) => x.getText() !== 'undefined').flatMap((x) => look(x, way.slice(1), g.env ?? env, depth + 1, g.node))).filter((x) => !x.lost && (way.length > 1 || (x.node && isFn(x.node))));
      return got.length ? got.map((x) => (got.length > 1 ? { ...x, maybe: true } : x)) : [{ lost: expr }];
    }
    if (ts.isNewExpression(expr)) {
      const c = on(expr.expression, []);
      return c.flatMap((x) => (x.node && ts.isClassLike(x.node) ? (way.length ? ofMember(x.node, way, NONE, depth + 1).map((y) => (y.node && isFn(y.node) && !y.chain ? { ...y, env: new Map([...(y.env ?? NONE), ['self', x.node]]) } : y)) : [{ node: expr, env }]) : x.chain ? [{ chain: { ...x.chain, ops: [...x.chain.ops, { make: expr, env }, ...way.map((g) => ({ get: g }))] }, node: expr, env }] : [{ lost: expr }]));
    }
    if (ts.isCallExpression(expr)) {
      const callee = on(expr.expression, []);
      const still = (c, list) => (c.maybe ? list.map((x) => ({ ...x, maybe: c.maybe })) : list); // one of several stays one of several
      return callee.flatMap((c) => still(c, ((() => {
        if (c.chain) {
          const last = c.chain.ops.at(-1)?.get ?? c.chain.name ?? c.chain.global;
          if (/^(useMemo)$/.test(last) && expr.arguments[0] && way.length) return look(expr.arguments[0], [], env, depth + 1).flatMap((f) => (f.node && isFn(f.node) ? returnsOf(f.node).flatMap((r) => look(r, way, f.env, depth + 1)) : [{ lost: expr }]));
          if (!way.length && /^(useCallback|useEffectEvent|useMemoizedFn|usePersistFn|useEventCallback|useEvent|memo|forwardRef|debounce|throttle|observer|cache)$/.test(last) && expr.arguments[0]) return on(expr.arguments[0], []);
          if (last === 'useRef' && way[0] === 'current') { // const latest = useRef(save); latest.current = save
            const name = ts.isVariableDeclaration(expr.parent) ? expr.parent.name.getText() : null;
            const given = [...(expr.arguments[0] ? [expr.arguments[0]] : []), ...(name ? assigned(enclosingFn(expr) ?? expr.getSourceFile(), (l) => l.getText() === `${name}.current`) : [])].filter((x) => x.kind !== ts.SyntaxKind.NullKeyword);
            if (given.some((x) => ts.isIdentifier(x) || isFn(x))) return given.flatMap((x) => look(x, way.slice(1), env, depth + 1));
          }
          if (last === 'useState' && way[0] === '0' && way.length > 1) { // const [client, setClient] = useState(): what is put into it
            const pattern = ts.isVariableDeclaration(expr.parent) && ts.isArrayBindingPattern(expr.parent.name) ? expr.parent.name : null;
            const setter = pattern?.elements[1] && ts.isBindingElement(pattern.elements[1]) ? pattern.elements[1] : null;
            const put = [...(expr.arguments[0] ? [expr.arguments[0]] : [])];
            if (setter) for (const n of callsIn(enclosingFn(expr) ?? expr.getSourceFile()).get(setter.name.getText()) ?? []) if (inScope(n.expression) === setter) put.push(n.arguments[0]);
            const got = put.filter((x) => x.kind !== ts.SyntaxKind.NullKeyword).flatMap((x) => (isFn(x) ? returnsOf(x) : [x])).flatMap((x) => look(x, way.slice(1), env, depth + 1)).filter((x) => !x.lost && !x.given);
            return got.length ? got : [{ lost: expr }];
          }
          if (c.chain.pkg === 'zustand' && /^create(Store|WithEqualityFn)?$/.test(c.chain.name) && c.chain.ops.some((o) => o.call)) { // useStore((s) => s.save)
            const chosen = expr.arguments[0] && isFn(expr.arguments[0]) ? returnsOf(expr.arguments[0])[0] : null;
            const steps = [];
            for (let x = chosen; x && ts.isPropertyAccessExpression(x); x = x.expression) steps.unshift(x.name.text);
            const makers = c.chain.ops.filter((o) => o.call).flatMap((o) => [...o.call.arguments]).flatMap(function open(a) { return ts.isCallExpression(a) ? a.arguments.flatMap(open) : [a]; }).flatMap((a) => look(a, [], NONE, depth + 1)).filter((x) => x.node && isFn(x.node));
            const got = makers.flatMap((m) => returnsOf(m.node).flatMap((x) => look(x, [...steps, ...way], m.env, depth + 1))).filter((x) => !x.lost);
            if (got.length) return got;
            if (steps.length + way.length) return [{ lost: expr }];
          }
          if (last === 'useContext' || last === 'use') { const v = ofContext(expr.arguments[0], way, env, depth + 1); if (v.length) return v; }
          return [{ chain: { ...c.chain, ops: [...c.chain.ops, { call: expr, env }, ...way.map((g) => ({ get: g }))] }, node: expr, env }];
        }
        if (c.node && isFn(c.node)) {
          if (c.node === from) return [{ lost: expr }];
          const inner = argsFor(c.node, [...expr.arguments], new Map([...(c.env ?? NONE)]));
          for (const [k, v] of inner) if (v.env === c.env && c.node.parameters.includes(k)) inner.set(k, { ...v, env });
          return returnsOf(c.node).flatMap((r) => look(r, way, inner, depth + 1, c.node));
        }
        if (c.given) { // the function itself is given: look at what the ones who give it write there
          const real = fromMaker(c, depth + 1).filter((x) => x.node && isFn(x.node) && x.node !== from);
          if (real.length && way.length) return real.flatMap((x) => returnsOf(x.node).flatMap((r) => look(r, way, argsFor(x.node, [...expr.arguments], x.env ?? NONE), depth + 2, x.node))).map((x) => (real.length > 1 || real[0].maybe ? { ...x, maybe: true } : x));
          return [way.length ? { lost: expr } : c];
        }
        return [{ lost: expr }];
      })())));
    }
    return way.length ? [{ lost: expr }] : [{ node: expr, env }];
  };
  // <WalletProvider wallet={wallet}>: what the users of a component give, looked up now
  const fromUsers = (e, depth) => {
    const users = e.given && depth < DEEP - 6 ? usedIn.get(e.given.parent) ?? [] : [];
    if (!users.length || users.length > 8 || inside.has(e.given)) return [e];
    inside.add(e.given);
    const got = users.flatMap((u) => ofParameter(e.given, e.way, new Map([[e.given, { jsx: u, env: NONE }]]), depth + 1, u)).flatMap((x) => fromMaker2(x, depth + 2)).filter((x) => !x.lost);
    inside.delete(e.given);
    return !got.length ? [e] : users.length > 1 ? got.map((x) => ({ ...x, maybe: true })) : got;
  };
  const fromMaker2 = (x, depth) => (!x.given ? [x] : usedIn.has(x.given.parent) ? fromUsers(x, depth) : fromMaker(x, depth));
  // useContext(X): the value its provider gives, when there is one provider.
  let providers = null;
  const ofContext = (arg, way, env, depth) => {
    if (!arg || !ts.isIdentifier(arg)) return [];
    if (!providers) {
      providers = new Map();
      for (const f of code) if (/Context/.test(tree(f).text)) visit(tree(f), (n) => {
        if (!ts.isJsxOpeningLikeElement(n)) return;
        const tag = ts.isPropertyAccessExpression(n.tagName) && n.tagName.name.text === 'Provider' ? n.tagName.expression : /Context$/.test(n.tagName.getText()) ? n.tagName : null;
        const value = tag && n.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText() === 'value')?.initializer?.expression;
        if (value && ts.isIdentifier(tag)) { const d = root(tag); if (d) providers.set(d, [...(providers.get(d) ?? []), value]); }
      });
    }
    const values = providers.get(root(arg)) ?? [];
    return values.length === 1 ? look(values[0], way, NONE, depth).flatMap((x) => fromUsers(x, depth)) : [];
  };
  // The declaration behind a name, through imports: to compare two names.
  const root = (id) => {
    let d = inScope(id) ?? bySCIP(id);
    for (let i = 0; d && i < 6 && !d.pkg && (ts.isImportSpecifier(d) || ts.isImportClause(d)); i += 1) d = throughImport(d) ?? bySCIP(id);
    if (d && !d.pkg && ts.isVariableStatement(d)) d = d.declarationList.declarations.find((x) => x.name.getText() === id.text) ?? d.declarationList.declarations[0];
    if (d && !d.pkg && ts.isIdentifier(d)) return root(d);
    return d;
  };
  const kept = new Map();
  const assigned = (scope, is) => { // what is put into a name later: x = ..., this.port = ..., ref.current = ...
    if (!kept.has(scope)) { const list = []; visit(scope, (n) => { if (ts.isBinaryExpression(n) && [ts.SyntaxKind.EqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken, ts.SyntaxKind.BarBarEqualsToken].includes(n.operatorToken.kind)) list.push(n); }); kept.set(scope, list); }
    return kept.get(scope).filter((n) => is(n.left)).map((n) => n.right);
  };
  // What is given to a function or a class, when it is one of ours: looked up at every place that calls or makes it.
  const inside = new Set();
  const fromMaker = (e, depth) => {
    const fn = e.given.parent;
    const i = fn.parameters?.indexOf(e.given) ?? -1;
    if (i < 0 || depth > DEEP - 4 || inside.has(e.given)) return [e];
    inside.add(e.given);
    const got = callersOf(fn).filter((c) => c.arguments?.[i]).flatMap((c) => look(c.arguments[i], e.way, NONE, depth + 1)).flatMap((x) => (x.given && x.given !== e.given ? fromMaker(x, depth + 2) : [x]));
    inside.delete(e.given);
    const one = [...new Map(got.map((x) => [x.node ?? x, x])).values()];
    return !one.length ? [e] : one.length > 1 ? one.map((x) => ({ ...x, maybe: true })) : one;
  };
  // The code behind an interface or a type: classes that say `implements Port`, and objects that are written as a Port.
  let behind = null;
  const implementers = (d) => {
    const holder = ts.findAncestor(d, (n) => ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n));
    if (!holder) return [];
    if (!behind) {
      behind = new Map();
      const put = (type, node) => {
        if (!type || !node) return;
        let t = type;
        if (ts.isTypeReferenceNode(t) && t.typeName.getText() === 'Promise' && t.typeArguments?.[0]) t = t.typeArguments[0];
        const id = ts.isTypeReferenceNode(t) ? t.typeName : ts.isExpressionWithTypeArguments(t) ? t.expression : null;
        if (!id || !ts.isIdentifier(id)) return;
        const r = root(id);
        if (r && !r.pkg) { if (!behind.has(r)) behind.set(r, new Set()); behind.get(r).add(node); }
      };
      const bare = (e) => { let x = e; while (x && (ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isSatisfiesExpression(x))) x = x.expression; return x && ts.isObjectLiteralExpression(x) ? x : null; };
      for (const f of live) visit(tree(f), (n) => {
        if (ts.isClassLike(n)) for (const h of n.heritageClauses ?? []) if (h.token === ts.SyntaxKind.ImplementsKeyword) for (const t of h.types) put(t, n);
        if (ts.isVariableDeclaration(n) && n.type) put(n.type, bare(n.initializer));
        if ((ts.isSatisfiesExpression(n) || ts.isAsExpression(n))) put(n.type, bare(n.expression));
        if (isFn(n) && n.type && n.body) for (const r of returnsOf(n)) put(n.type, bare(r));
      });
      // interface A extends B: what is an A is a B too
      for (const f of live) visit(tree(f), (n) => { if (ts.isInterfaceDeclaration(n)) for (const h of n.heritageClauses ?? []) for (const t of h.types) for (const x of behind.get(n) ?? []) put(t, x); });
    }
    return [...(behind.get(holder) ?? [])];
  };
  const throughType = (expr, way, depth) => {
    const d = ts.isPropertyAccessExpression(expr) ? bySCIP(expr.name) : null;
    if (!d || !(ts.isMethodSignature(d) || ts.isPropertySignature(d)) || depth > DEEP - 4 || inside.has(d)) return [];
    inside.add(d);
    const got = implementers(d).flatMap((x) => (ts.isClassLike(x) ? ofMember(x, [expr.name.text, ...way], NONE, depth + 1) : look(x, [expr.name.text, ...way], NONE, depth + 1))).filter((x) => !x.lost && !x.given);
    inside.delete(d);
    return got.map((x) => ({ ...x, maybe: got.length > 1 ? true : 'it is the only code found for this type, but where it is put in place was not found' }));
  };
  const ofMember = (cls, way, env, depth) => {
    if (!way.length) return [{ node: cls, env }];
    const m = cls.members.find((x) => x.name?.getText() === way[0]);
    const maker = cls.members.find(ts.isConstructorDeclaration);
    // constructor(private ports: Ports), or this.ports = ports: what the one who makes it gives
    const handed = !m && maker?.parameters.find((p) => p.name.getText() === way[0] && ts.getModifiers(p)?.length);
    if (handed) return fromMaker({ given: handed, way: way.slice(1), node: handed, env }, depth);
    if (m && ts.isMethodDeclaration(m)) return [{ node: m, env }];
    if (m && ts.isPropertyDeclaration(m)) {
      const given = [...(m.initializer ? [m.initializer] : []), ...assigned(cls, (l) => ts.isPropertyAccessExpression(l) && l.expression.kind === ts.SyntaxKind.ThisKeyword && l.name.text === way[0])].filter((x) => x.kind !== ts.SyntaxKind.NullKeyword);
      if (given.length) return given.flatMap((x) => look(x, way.slice(1), env, depth + 1)).flatMap((x) => (x.given && x.given.parent === maker ? fromMaker(x, depth) : [x]));
    }
    const base = cls.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
    if (base) return look(base, [], env, depth + 1).flatMap((b) => (b.node && ts.isClassLike(b.node) ? ofMember(b.node, way, env, depth + 1) : [{ lost: cls }]));
    return [{ lost: cls }];
  };
  const ofDeclaration = (d, way, env, depth, used) => {
    if (depth > DEEP) return [{ lost: used }];
    if (d.all) { if (!way.length) return [{ lost: used }]; const x = exported(d.all, way[0]); return x ? ofDeclaration(x, way.slice(1), env, depth + 1, used) : [{ lost: used }]; }
    if (d.pkg) return [{ chain: { pkg: d.pkg, spec: d.spec, name: d.name, ops: way.map((g) => ({ get: g })) }, node: used, env }];
    // Code marked 'use server' runs on the server: calling it from elsewhere is a call to an API.
    const serverFile = isUseServer(fileOf(d)) && fileOf(d) !== fileOf(used);
    if (ts.isImportSpecifier(d) || ts.isImportClause(d) || ts.isNamespaceImport(d)) {
      let x = throughImport(d);
      if (!x) x = bySCIP(used) && bySCIP(used) !== d ? bySCIP(used) : null;
      if (!x || x === d) return [{ lost: used }];
      if (!x.pkg && !x.all && ts.isExpression(x) && !isFn(x) && !ts.isClassLike(x)) return look(x, way, env, depth + 1);
      return ofDeclaration(x, way, env, depth + 1, used);
    }
    if (serverFile && !way.length && (isFn(d) || ts.isVariableDeclaration(d) || ts.isVariableStatement(d))) return [{ action: d }];
    if (ts.isVariableStatement(d)) return ofDeclaration(d.declarationList.declarations[0], way, env, depth + 1, used);
    if (isFn(d)) return way.length ? (/^(bind|call|apply)$/.test(way[0]) ? [{ node: d, env }] : [{ lost: used }]) : [{ node: d, env }];
    if (ts.isClassLike(d)) return ofMember(d, way, env, depth + 1);
    if (ts.isBindingElement(d)) {
      let w = way;
      let n = d;
      while (ts.isBindingElement(n)) {
        const pattern = n.parent;
        if (n.dotDotDotToken) { /* the rest keeps the names */ } else w = [ts.isArrayBindingPattern(pattern) ? String(pattern.elements.indexOf(n)) : (n.propertyName ?? n.name).getText().replace(/^['"]|['"]$/g, ''), ...w];
        n = pattern.parent;
      }
      const got = ts.isParameter(n) ? ofParameter(n, w, env, depth, used) : n.initializer ? look(n.initializer, w, env, depth + 1) : [{ lost: used }];
      // ({ channel = new Port() }): used when nothing is given
      return got.length || !d.initializer ? got.map((g) => (g.given && d.initializer && !g.other ? { ...g, other: d.initializer, otherWay: way } : g)) : look(d.initializer, way, env, depth + 1);
    }
    if (ts.isParameter(d)) return ofParameter(d, way, env, depth, used);
    if (ts.isVariableDeclaration(d) && ts.isForOfStatement(d.parent.parent)) return entriesOf(d.parent.parent.expression, env, depth).flatMap((x) => look(x.expr, way, x.env, depth + 1));
    if (ts.isVariableDeclaration(d)) {
      if (d.parent.flags & ts.NodeFlags.Const && d.initializer) return look(d.initializer, way, env, depth + 1);
      const given = [...(d.initializer ? [d.initializer] : []), ...assigned(d.parent.parent.parent ?? d.getSourceFile(), (l) => ts.isIdentifier(l) && l.text === d.name.getText() && inScope(l) === d)].filter((x) => x.kind !== ts.SyntaxKind.NullKeyword);
      const got = given.flatMap((x) => look(x, way, env, depth + 1));
      return given.length > 1 ? got.map((g) => ({ ...g, maybe: true })) : given.length ? got : [{ lost: used }]; // given one value in the whole code: it is that one
    }
    if (ts.isPropertyAssignment(d) || ts.isPropertyDeclaration(d)) return d.initializer ? look(d.initializer, way, env, depth + 1) : [{ lost: used }];
    if (ts.isShorthandPropertyAssignment(d)) { const x = inScope(d.name); return x ? ofDeclaration(x, way, env, depth + 1, used) : [{ lost: used }]; }
    if (ts.isEnumMember(d) || ts.isEnumDeclaration(d)) { const m = ts.isEnumDeclaration(d) ? d.members.find((x) => x.name.getText() === way[0]) : d; return m?.initializer ? [{ node: m.initializer, env }] : [{ lost: used }]; }
    return [{ lost: used }];
  };
  // What is in a list, a Set or a Map: written in place, or put in later with add, push or set, also through a function.
  const entriesOf = (expr, env, depth) => {
    const e = ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression) && /^(values|slice|toSorted|toReversed|filter)$/.test(expr.expression.name.text) ? expr.expression.expression : expr;
    const out = [];
    for (const x of look(e, [], env, depth + 1)) if (x.node && ts.isArrayLiteralExpression(x.node)) for (const y of x.node.elements) if (!(ts.isSpreadElement(y) && y.expression.getText() === e.getText()) && !(ts.isIdentifier(y) && inScope(y) && ts.isParameter(inScope(y)))) out.push({ expr: ts.isSpreadElement(y) ? y.expression : y, env: x.env });
    const store = ts.isIdentifier(e) ? root(e) : ts.isPropertyAccessExpression(e) && e.expression.kind === ts.SyntaxKind.ThisKeyword ? { of: ts.findAncestor(e, ts.isClassLike), name: e.name.text } : null;
    if (!store || store.pkg) return out;
    const same = (n) => (store.of ? ts.isPropertyAccessExpression(n) && n.expression.kind === ts.SyntaxKind.ThisKeyword && n.name.text === store.name : ts.isIdentifier(n) && n.text === e.text && root(n) === store);
    // A list inside a function is there once for each time that function runs: which one is meant is not known.
    const many = Boolean(store.of || enclosingFn(store));
    const put = (a) => {
      const p = ts.isIdentifier(a) ? inScope(a) : null;
      if (p && ts.isParameter(p)) { for (const c of callersOf(p.parent)) if (c.arguments[p.parent.parameters.indexOf(p)]) out.push({ expr: c.arguments[p.parent.parameters.indexOf(p)], env: NONE, many }); } else out.push({ expr: a, env: NONE, many });
    };
    visit(store.of ?? tree(fileOf(store)), (n) => {
      // listeners = [...listeners, listener]
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isArrayLiteralExpression(n.right) && same(n.left)) { for (const y of n.right.elements) if (!ts.isSpreadElement(y)) put(y); return; }
      if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression) || !/^(add|push|unshift|set)$/.test(n.expression.name.text) || !same(n.expression.expression)) return;
      const a = n.arguments.at(-1);
      if (a) put(a);
    });
    return out;
  };
  // Every place that calls a function by its name.
  const usedIn = new Map(); // a component -> every place that shows it
  let callsByName = null;
  const callers = new Map();
  // Is this given by the users of a component, or by callers that can be found? Then it is followed from there.
  const usedAs = (p) => Boolean(p.parent && (usedIn.has(p.parent) || callersOf(p.parent).length));
  const callersOf = (fn) => {
    const name = ts.isConstructorDeclaration(fn) ? `new ${fn.parent.name?.getText() ?? ''}` : fn.name?.getText() ?? (ts.isVariableDeclaration(fn.parent) || ts.isPropertyAssignment(fn.parent) ? fn.parent.name.getText() : null);
    if (!name) return [];
    if (!callsByName) {
      callsByName = new Map();
      for (const f of live) visit(tree(f), (n) => { if (ts.isCallExpression(n) || ts.isNewExpression(n)) { const c = ts.isNewExpression(n) ? `new ${n.expression.getText().split('.').pop()}` : ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : ts.isIdentifier(n.expression) ? n.expression.text : ts.isElementAccessExpression(n.expression) ? '[]' : null; if (c) { if (callsByName.has(c)) callsByName.get(c).push(n); else callsByName.set(c, [n]); } } });
    }
    if (callers.has(fn)) return callers.get(fn);
    callers.set(fn, []); // a function that calls itself
    // SCREENS[name](nav): a table of functions, called by a name that changes
    const list = [...(callsByName.get(name) ?? []), ...(ts.isPropertyAssignment(fn.parent) || ts.isMethodDeclaration(fn) ? callsByName.get('[]') ?? [] : [])];
    const out = list.length > 400 ? [] : ts.isConstructorDeclaration(fn) ? list.filter((c) => { const r = ts.isIdentifier(c.expression) ? root(c.expression) : null; return r === fn.parent || look(c.expression).some((x) => x.node === fn.parent); }) : list.filter((c) => look(c.expression).some((x) => x.node === fn));
    callers.set(fn, out);
    return out;
  };
  // Who calls a function that is written in place: a list (map, filter), or a component or function of a library.
  const calls = new Map();
  const calledBy = (fn) => {
    if (calls.has(fn)) return calls.get(fn);
    calls.set(fn, null);
    let out = null;
    let n = fn;
    while (n.parent && (ts.isParenthesizedExpression(n.parent) || ts.isAsExpression(n.parent) || ts.isPropertyAssignment(n.parent) || ts.isObjectLiteralExpression(n.parent) || ts.isArrayLiteralExpression(n.parent))) n = n.parent;
    const p = n.parent;
    const pkgOf = (e) => look(e).find((x) => x.chain?.pkg)?.chain.pkg ?? null;
    if (p && ts.isCallExpression(p) && p.arguments.includes(n)) {
      if (ts.isPropertyAccessExpression(p.expression) && /^(map|forEach|filter|flatMap|find|some|every)$/.test(p.expression.name.text)) out = { list: p.expression.expression };
      else { const pkg = /^(memo|forwardRef|observer)$/.test(p.expression.getText().split('.').pop()) ? null : pkgOf(p.expression); if (pkg) out = { pkg }; } // forwardRef(Button) is still Button: its users give it what it gets
    } else if (p && ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent)) {
      const tag = p.parent.parent.parent.tagName;
      let pkg = pkgOf(tag);
      if (!pkg) for (const e of look(tag)) if (e.node && isFn(e.node)) for (const r of returnsOf(e.node)) visit(r, (x) => { if (!pkg && ts.isJsxOpeningLikeElement(x) && x.attributes.properties.some((a) => ts.isJsxSpreadAttribute(a) || a.name?.getText() === p.parent.name.getText())) pkg = pkgOf(x.tagName); }); // a thin cover around a library's component
      if (pkg) out = { pkg };
    }
    // const columns: ColumnDef[] = [{ cell: ({ row }) => ... }]: the type says whose list this is
    if (!out && p && ts.isVariableDeclaration(p) && p.type) visit(p.type, (x) => { if (!out && ts.isTypeReferenceNode(x) && ts.isIdentifier(x.typeName)) { const d = inScope(x.typeName); const i = d && ts.isImportSpecifier(d) ? throughImport(d) : null; if (i?.pkg) out = { pkg: i.pkg }; } });
    calls.set(fn, out);
    return out;
  };
  const ofParameter = (p, way, env, depth, used) => {
    const v = env.get(p);
    if (!v) {
      const by = calledBy(p.parent);
      if (by?.list) { // rows.map((row) => ...): each entry of the list
        const entries = p.parent.parameters[0] === p ? entriesOf(by.list, env, depth) : [];
        if (entries.length) return entries.flatMap((x) => look(x.expr, way, x.env, depth + 1).map((y) => (x.many ? { ...y, maybe: y.maybe || true } : y)));
      }
      if (by?.pkg) return [{ chain: { pkg: by.pkg, name: 'callback', ops: way.map((g) => ({ get: g })) }, node: used, env }];
      return [{ given: p, way, node: used, env }];
    }
    if (v.missing) return p.initializer ? look(p.initializer, way, env, depth + 1) : [];
    if (v.list) return /^\d+$/.test(way[0] ?? '') && v.list[way[0]] ? look(v.list[way[0]], way.slice(1), v.env, depth + 1) : [{ lost: used }];
    if (v.jsx) {
      const [first, ...rest] = way;
      const found = v.jsx.attributes.properties.flatMap((a) => (ts.isJsxSpreadAttribute(a) ? look(a.expression, way, v.env, depth + 1).filter((x) => !x.lost && !x.given) : a.name.getText() !== first || !a.initializer ? [] : ts.isJsxExpression(a.initializer) ? (a.initializer.expression ? look(a.initializer.expression, rest, v.env, depth + 1) : []) : [{ node: a.initializer, env: v.env }]));
      return found;
    }
    return look(v.expr, way, v.env, depth + 1);
  };

  // ---------- an address or a name that is written in the code ----------
  // A list of possibilities, each a list of parts: a text, or null for something that changes. `setting`: a fixed value we
  // cannot see, such as an environment setting, which is the same for every call.
  const written = (expr, env = NONE, depth = 0) => {
    if (depth > 12) return [[{ v: '?' }]];
    const on = (e, v = env) => written(e, v, depth + 1);
    const both = (a, b) => a.flatMap((x) => b.map((y) => [...x, ...y])).slice(0, 16);
    if (ts.isStringLiteralLike(expr)) return [[{ s: expr.text }]];
    if (ts.isNumericLiteral(expr)) return [[{ s: expr.text }]];
    if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isNonNullExpression(expr) || ts.isSatisfiesExpression(expr) || ts.isAwaitExpression(expr)) return on(expr.expression);
    if (ts.isTemplateExpression(expr)) return expr.templateSpans.reduce((a, s) => both(both(a, on(s.expression)), [[{ s: s.literal.text }]]), [[{ s: expr.head.text }]]);
    if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) return both(on(expr.left), on(expr.right));
    if (ts.isConditionalExpression(expr)) { const h = holds(expr.condition, env, depth + 1); return [...(h === false ? [] : on(expr.whenTrue)), ...(h === true ? [] : on(expr.whenFalse))]; }
    if (ts.isBinaryExpression(expr) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(expr.operatorToken.kind)) return [...on(expr.left), ...on(expr.right)];
    if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return on(expr.right);
    if (expr.kind === ts.SyntaxKind.NullKeyword || expr.kind === ts.SyntaxKind.FalseKeyword || (ts.isIdentifier(expr) && expr.text === 'undefined')) return [];
    if (/^(process\.env|import\.meta\.env)\b/.test(expr.getText()) || /\.env\.[A-Z_]+$/.test(expr.getText())) return [[{ v: 'setting' }]];
    if (ts.isArrowFunction(expr) && !ts.isBlock(expr.body) && depth < 2) return on(expr.body); // useSWR(() => key)
    if (ts.isNewExpression(expr) && expr.expression.getText() === 'URL' && expr.arguments?.[0]) return on(expr.arguments[0]);
    if (ts.isCallExpression(expr)) {
      const name = ts.isPropertyAccessExpression(expr.expression) ? expr.expression.name.text : expr.expression.getText();
      if (name === 'toString' && ts.isPropertyAccessExpression(expr.expression)) { const x = on(expr.expression.expression); return x.some((p) => p.some((q) => q.s)) ? x : [[{ v: '?' }]]; }
    }
    if (ts.isIdentifier(expr) || ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr) || ts.isCallExpression(expr)) {
      const ends = look(expr, [], env, depth);
      if (!ends.length) return [];
      const out = ends.flatMap((e) => (e.chain?.global === 'process' && e.chain.ops[0]?.get === 'env' ? [[{ v: 'setting' }]] : e.node && !e.maybe && !e.chain && !e.given && !e.lost && !isFn(e.node) && e.node !== expr ? written(e.node, e.env, depth + 1) : [[{ v: '?' }]]));
      return out.slice(0, 16);
    }
    return [[{ v: '?' }]];
  };
  const word = (expr, env, depth = 0) => { const w = expr ? written(expr, env, depth) : []; return w.length && w.every((p) => p.every((x) => x.s !== undefined)) ? w.map((p) => p.map((x) => x.s).join('')) : null; };

  // ---------- the APIs, exact ----------
  const code = map.files.filter((f) => isCode(f.path) && !f.not_read && at.has(f.path)).map((f) => f.path).sort();
  const live = code.filter((f) => !TEST.test(f) && !/\.stories\.|(^|\/)(stories|__mocks__|mocks?|fixtures?)\//.test(f));
  function visit(n, make) { make(n); ts.forEachChild(n, (c) => visit(c, make)); }
  const cut = (address) => address.replace(/[?#].*$/, '').split('/').filter(Boolean);
  const apis = [];
  const seenApi = new Set();
  const addApi = (a) => { const k = `${a.kind}\0${a.name}\0${a.file}`; if (!seenApi.has(k)) { seenApi.add(k); apis.push({ ...a, reached: 0 }); } };
  for (const a of inventory.sections.find((s) => s.id === 'apis').items) {
    if (a.how === 'tRPC') continue;
    if (/^GraphQL/.test(a.how)) { addApi({ kind: 'graphql', name: a.name, file: a.file, line: a.line }); continue; }
    const m = a.name.match(/^([A-Z]+) (\/.*)$/);
    if (!m) { addApi({ kind: 'other', name: a.name, file: a.file, line: a.line }); continue; }
    let accepts = m[1] === 'ANY' || m[1] === 'ALL' ? null : [m[1]];
    if (a.how === 'Next.js' && m[1] === 'ANY' && isCode(a.file)) {
      // Which types of call it accepts: every place that compares req.method.
      const said = new Set();
      let asks = false;
      visit(tree(a.file), (n) => {
        if (ts.isPropertyAccessExpression(n) && n.name.text === 'method' && /^(req|request|_req)$/.test(n.expression.getText())) asks = true;
        if (ts.isBindingElement(n) && n.name.getText() === 'method') asks = true;
        if (ts.isBinaryExpression(n) && /={2,3}$/.test(n.operatorToken.getText()) && /\bmethod$/.test(n.left.getText()) && ts.isStringLiteralLike(n.right)) said.add(n.right.text.toUpperCase());
        if (ts.isCaseClause(n) && ts.isStringLiteralLike(n.expression) && VERBS.test(n.expression.text)) said.add(n.expression.text.toUpperCase());
      });
      accepts = said.size ? [...said].sort() : asks ? [] : null; // []: it looks at the type, but how could not be read
    }
    const given = a.how === 'Next.js' && a.line === 1 && isCode(a.file) ? tree(a.file).statements.find((n) => ts.isExportAssignment(n) || (ts.canHaveModifiers(n) && ts.getModifiers(n)?.some((x) => x.kind === ts.SyntaxKind.DefaultKeyword))) : null;
    addApi({ kind: 'http', name: accepts?.length ? `${accepts.join('|')} ${m[2]}` : a.name, accepts, path: m[2], segments: cut(m[2]), file: a.file, line: given ? lineOf(given) + 1 : a.line });
  }
  // tRPC: the whole name of each procedure, from the routers that hold it.
  const routers = new Map();
  const isRouter = (n) => ts.isCallExpression(n) && /(^|\.)(?!use)\w*[rR]outer$/.test(n.expression.getText()) && n.arguments.length === 1 && ts.isObjectLiteralExpression(n.arguments[0]);
  for (const f of live) if (/[rR]outer\(/.test(tree(f).text)) visit(tree(f), (n) => { if (isRouter(n)) routers.set(n, { inside: false, items: [] }); });
  const looksTrpc = [...routers.keys()].some((r) => r.arguments[0].properties.some((p) => ts.isPropertyAssignment(p) && /\.(query|mutation|subscription)\(/.test(p.initializer.getText().slice(-20000))));
  const callOf = (e) => (e.chain ? e.chain.ops.at(-1)?.call : e.node && ts.isCallExpression(e.node) ? e.node : null) ?? null;
  const isProcedure = (n) => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^(query|mutation|subscription)$/.test(n.expression.name.text);
  const valueOf = (p) => (ts.isPropertyAssignment(p) ? (isProcedure(p.initializer) ? [{ node: p.initializer }] : look(p.initializer)) : ts.isShorthandPropertyAssignment(p) && inScope(p.name) ? ofDeclaration(inScope(p.name), [], NONE, 0, p.name) : []);
  if (looksTrpc) {
    const procedures = (n, before, depth) => {
      if (depth > 6) return;
      for (const p of n.arguments[0].properties) {
        if (!p.name) continue;
        const name = [...before, p.name.getText().replace(/^['"]|['"]$/g, '')];
        for (const e of valueOf(p)) {
          const c = callOf(e);
          if (!c) continue;
          if (isRouter(c)) { if (routers.has(c)) routers.get(c).inside = true; procedures(c, name, depth + 1); } else {
            const type = ts.isPropertyAccessExpression(c.expression) ? c.expression.name.text : '';
            if (/^(query|mutation|subscription)$/.test(type)) { const w = lineOf(p.name) + 1; addApi({ kind: 'trpc', name: `${type} ${name.join('.')}`, type, key: name.join('.'), file: fileOf(p), line: w }); }
          }
        }
      }
    };
    // First see which routers are a property of another one; what is left is where the names begin.
    for (const r of routers.keys()) for (const p of r.arguments[0].properties) for (const e of valueOf(p)) { const c = callOf(e); if (c && c !== r && routers.has(c)) routers.get(c).inside = true; }
    for (const [r, { inside }] of routers) if (!inside) procedures(r, [], 0);
  }
  // Server actions: what a 'use server' file gives out, and functions marked so.
  for (const f of live) {
    if (!tree(f).text.includes('use server')) continue;
    if (isUseServer(f)) for (const s of tree(f).statements) {
      if (!ts.canHaveModifiers(s) || !ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
      if (ts.isFunctionDeclaration(s) && s.name) addApi({ kind: 'action', name: `server action ${s.name.text}`, node: s, file: f, line: lineOf(s.name) + 1 });
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) addApi({ kind: 'action', name: `server action ${d.name.getText()}`, node: d, file: f, line: lineOf(d) + 1 });
    }
  }
  // Messages inside a browser extension: what each listener compares the message with. A message goes to the other side,
  // so each listener is kept with its side: `runtime` (sendMessage), `opener` or `host` of a port.
  const hostPort = (p) => p && ts.isCallExpression(p.parent?.parent ?? p) && /\bonConnect(External)?\.addListener$/.test(p.parent.parent.expression.getText());
  const sideOf = (expr, env = NONE) => {
    for (const e of look(expr, [], env)) {
      if (e.given && hostPort(e.given)) return 'host';
      if (e.chain && /^(chrome|browser)$/.test(e.chain.global ?? '')) return e.chain.ops.some((o) => o.call) ? 'opener' : 'runtime';
      if (e.chain && /webextension-polyfill|^wxt/.test(e.chain.spec ?? e.chain.pkg ?? '')) return e.chain.ops.some((o) => o.call) ? 'opener' : 'runtime';
    }
    return null;
  };
  // known: a name -> the field of the message it holds, or '' for the message itself
  const heard = (body, known, env, side, deep) => {
    const keyOf = (raw) => {
      let n = raw;
      while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) n = n.expression;
      if (ts.isPropertyAccessExpression(n) && (ts.isParenthesizedExpression(n.expression) || ts.isAsExpression(n.expression))) { let e = n.expression; while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) e = e.expression; if (ts.isIdentifier(e) && known.get(inScope(e)) === '') return n.name.text; }
      if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && known.get(inScope(n.expression)) === '') return n.name.text;
      if (!ts.isIdentifier(n)) return null;
      const d = inScope(n);
      if (known.get(d)) return known.get(d);
      if (d && ts.isBindingElement(d)) { const from = d.parent.parent; if (known.get(from) === '' || (ts.isVariableDeclaration(from) && from.initializer && ts.isIdentifier(from.initializer) && known.get(inScope(from.initializer)) === '')) return (d.propertyName ?? d.name).getText(); }
      return null;
    };
    const hear = (key, value, n) => { if (value !== undefined && value !== null) addApi({ kind: 'message', name: `message ${key}: ${value}`, key, value, side, file: fileOf(n), line: lineOf(n) + 1 }); };
    visit(body, (n) => {
      if (ts.isBinaryExpression(n) && /^[=!]={1,2}$/.test(n.operatorToken.getText())) { const k = keyOf(n.left); if (k) for (const v of word(n.right, env) ?? []) hear(k, v, n); }
      if (ts.isSwitchStatement(n)) { const k = keyOf(n.expression); if (k) for (const c of n.caseBlock.clauses) if (ts.isCaseClause(c)) for (const v of word(c.expression, env) ?? []) hear(k, v, c); }
      if (ts.isElementAccessExpression(n)) { const k = keyOf(n.argumentExpression); if (k) for (const e of look(n.expression, [], env)) if (e.node && ts.isObjectLiteralExpression(e.node)) for (const q of e.node.properties) if (q.name) hear(k, ts.isComputedPropertyName(q.name) ? word(q.name.expression, env)?.[0] : q.name.getText().replace(/^['"]|['"]$/g, ''), q); }
      // handlers.get(message.method), with handlers.set('x', ...) or register('x', ...) elsewhere
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'get' && n.arguments[0]) {
        const k = keyOf(n.arguments[0]);
        const store = k && ts.isIdentifier(n.expression.expression) ? root(n.expression.expression) : null;
        if (store) for (const [v, q] of putInto(store)) hear(k, v, q);
      }
      if (deep < 5 && ts.isCallExpression(n)) {
        const passes = n.arguments.map((a) => (ts.isIdentifier(a) && known.get(inScope(a)) === '' ? '' : keyOf(a)));
        if (passes.some((x) => x !== null)) for (const e of look(n.expression, [], env)) if (e.node && isFn(e.node) && e.node.body && e.node.body !== body) heard(e.node.body, new Map(e.node.parameters.map((p, i) => [p, passes[i] ?? null]).filter(([, k]) => k !== null)), e.env ?? NONE, side, deep + 1);
      }
    });
  };
  const putInto = (store) => { // [name, place] for every store.set('name', ...), also through a function such as register('name', ...)
    const out = [];
    const f = fileOf(store);
    visit(tree(f), (n) => {
      if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression) || n.expression.name.text !== 'set' || !ts.isIdentifier(n.expression.expression) || root(n.expression.expression) !== store || !n.arguments[0]) return;
      const direct = word(n.arguments[0], NONE);
      if (direct) { out.push([direct[0], n]); return; }
      const fn = enclosingFn(n);
      const i = fn && ts.isIdentifier(n.arguments[0]) ? fn.parameters.indexOf(inScope(n.arguments[0])) : -1;
      if (i >= 0) for (const c of callersOf(fn)) if (c.arguments[i]) for (const v of word(c.arguments[i], NONE) ?? []) out.push([v, c]);
    });
    return out;
  };
  for (const f of live) if (/onMessage(External)?\b/.test(tree(f).text)) visit(tree(f), (n) => {
    if (!ts.isCallExpression(n) || !/\bonMessage(External)?\??\.addListener$/.test(n.expression.getText()) || !n.arguments[0]) return;
    const side = sideOf(n.expression.expression.expression);
    if (side) for (const e of look(n.arguments[0])) if (e.node && isFn(e.node) && e.node.body && e.node.parameters[0]) heard(e.node.body, new Map([[e.node.parameters[0], '']]), e.env ?? NONE, side, 0);
  });
  // next.config: addresses that are sent on to another one.
  const rewrites = [];
  for (const f of map.files) if (/(^|\/)next\.config\.[cm]?[jt]s$/.test(f.path)) for (const m of fs.readFileSync(path.join(project, f.path), 'utf8').matchAll(/source:\s*(['"`])([^'"`]+)\1[^{}]{0,300}?destination:\s*(['"`])(\/[^'"`]*)\3/g)) rewrites.push({ from: cut(m[2]), to: m[4], dir: path.posix.dirname(f.path) });

  // ---------- which API an address belongs to ----------
  const isOpen = (s) => /^(\[.*\]|:.*|\{.*\}|\*.*|<.*>)$/.test(s);
  const isRest = (s) => /^(\[{1,2}\.\.\..*\]|\*.*|:\w+[*+])$/.test(s);
  const appOf = (file) => { const own = map.files.filter((f) => path.posix.basename(f.path) === 'package.json').map((f) => path.posix.dirname(f.path)); return own.filter((d) => d === '.' || file.startsWith(`${d}/`)).sort((a, b) => b.length - a.length)[0] ?? '.'; };
  const apps = new Map();
  const app = (file) => { if (!apps.has(file)) apps.set(file, appOf(file)); return apps.get(file); };
  const fits = (parts, route) => { // 0: no. Higher is a closer fit. `open`: a changing part met a fixed one
    let open = false;
    let score = 1;
    for (let i = 0; i < Math.max(parts.length, route.length); i += 1) {
      if (route[i] !== undefined && isRest(route[i])) return parts.length > i || /^\[\[|\*$/.test(route[i]) ? { score: score + (parts[i] === null ? 1.5 : 0.1), open } : null; // [...x] needs a part, [[...x]] does not
      if (parts[i] === undefined || route[i] === undefined) return null;
      if (parts[i] === null) { if (isOpen(route[i])) score += 2; else { open = true; score += 0.5; } } else if (isOpen(route[i])) score += 1; else if (parts[i] === route[i]) score += 3; else return null;
    }
    return { score, open };
  };
  const matchHttp = (parts, methods, node) => {
    let list = parts;
    let guess = null;
    let ownBase = false;
    if (list[0]?.v !== undefined && (list[1]?.s ?? '').startsWith('/')) { if (list[0].v !== 'setting') guess = 'the start of the address is not known'; else { ownBase = true; guess = 'the start of the address comes from a setting, which can name another server'; } list = list.slice(1); }
    if (/^https?:\/\//.test(list[0]?.s ?? '')) return { outside: (list[0].s.match(/^https?:\/\/([^/?#]+)/)?.[1] ?? 'an outside address') + (list[1]?.v !== undefined && !/^https?:\/\/[^/]+\//.test(list[0].s) ? '…' : '') };
    if (list[0]?.v !== undefined) return { why: 'the address is put together while the app runs' };
    let text = list.map((p) => (p.s !== undefined ? p.s : '\0')).join('');
    if (!text.startsWith('/')) { if (/^[a-z][\w-]*(\/|$)/i.test(text) && ownBase) text = `/${text}`; else return { why: 'the address is put together while the app runs' }; }
    const segments = cut(text).map((s) => { if (s === '\0') return null; if (s.includes('\0')) { const fixed = s.replace(/\0+$/, ''); if (!fixed || fixed.includes('\0')) guess = 'a changing part of the address chooses the API'; else guess ??= 'the end of the address changes'; return fixed.includes('\0') ? null : fixed; } return s; });
    for (const r of rewrites) {
      if (r.from.some(isRest) || r.from.length !== segments.length || !fits(segments, r.from) || fits(segments, r.from).open) continue;
      const held = new Map(r.from.map((x, i) => [x, segments[i]]).filter(([x]) => isOpen(x)));
      segments.splice(0, segments.length, ...cut(r.to).map((x) => (held.has(x) ? held.get(x) : x)));
      break;
    }
    const http = apis.filter((a) => a.kind === 'http');
    const tried = http.map((a) => ({ a, f: fits(segments, a.segments) })).filter((x) => x.f);
    if (!tried.length) {
      // A router can be mounted under a prefix the list of APIs does not know.
      const tail = http.filter((a) => a.segments.length && a.segments.length < segments.length && a.segments.some((s) => !isOpen(s)) && fits(segments.slice(-a.segments.length), a.segments) && !fits(segments.slice(-a.segments.length), a.segments).open && (a.accepts === null || methods.some((m) => a.accepts.includes(m))));
      const head = http.filter((a) => a.segments.length > segments.length && segments.length && fits(segments, a.segments.slice(-segments.length)) && !fits(segments, a.segments.slice(-segments.length)).open && segments.some((s) => s) && (a.accepts === null || methods.some((m) => a.accepts.includes(m))));
      const near = [...new Set([...tail, ...head])].sort((x, y) => y.segments.length - x.segments.length);
      if (near.length && near.filter((x) => x.segments.length === near[0].segments.length).length === 1) return { api: near[0], guess: 'the end of the address fits, the start could not be compared' };
      return { why: `no API with the address /${segments.map((s) => s ?? '*').join('/')} is in the list` };
    }
    const taking = tried.filter((x) => x.a.accepts === null || !x.a.accepts.length || methods.some((m) => x.a.accepts.includes(m)));
    if (!taking.length) return { why: `/${segments.map((s) => s ?? '*').join('/')} exists, but it does not accept ${methods.join(' or ')}`, wrong: true };
    let best = taking.filter((x) => x.f.score === Math.max(...taking.map((y) => y.f.score)));
    if (best.length > 1 && !ownBase && !guess) { const same = best.filter((x) => app(x.a.file) === app(fileOf(node))); if (same.length) best = same; }
    if (best.length > 1) return { api: best[0].a, guess: `${best.length} APIs have this address` };
    const [{ a, f }] = best;
    if (f.open) guess ??= 'a changing part of the address chooses the API';
    if (a.accepts && !a.accepts.length) guess ??= 'which types of call this API accepts could not be read';
    if (methods.length > 1 && a.accepts && !methods.every((m) => a.accepts.includes(m))) guess ??= 'the type of call changes';
    return { api: a, guess };
  };

  // ---------- what a call does ----------
  const optionsOf = (expr, env, key) => (expr ? look(expr, [key], env).filter((x) => x.node || x.action) : []);
  const field = (expr, env, key) => { // the text of one field of an object, or null when it is not all written
    if (!expr) return undefined;
    const ends = look(expr, [key], env);
    if (!ends.length) return undefined;
    const w = ends.flatMap((e) => (e.node && !e.chain && !e.given && !isFn(e.node) ? word(e.node, e.env) ?? [null] : [null]));
    return w.includes(null) ? null : [...new Set(w)];
  };
  const gets = (chain) => chain.ops.map((o) => o.get ?? (o.make ? '(new)' : '()'));
  const isTrpc = (c) => /^@trpc\//.test(c.pkg ?? '') || /createTRPC/.test(c.name ?? '');
  const TRPC_LOAD = /^(useQuery|useSuspenseQuery|useInfiniteQuery|useSuspenseInfiniteQuery|useSubscription|query|fetch|ensureData|prefetch|fetchInfinite|prefetchInfinite|subscribe)$/;

  // One call whose function belongs to a library or the browser. Gives what it reaches, what it runs next, or a gap.
  const ofChain = (chain, call, env, node) => {
    const args = [...(call.arguments ?? [])];
    const g = gets(chain);
    const last = g.at(-1);
    // A blockchain is also called with a plain fetch: { jsonrpc: '2.0', method: 'sendTransaction' }
    const chainCall = () => {
      const fn = enclosingFn(node);
      if (!fn?.body || !/jsonrpc/.test(fn.body.getText())) return null;
      let m;
      visit(fn.body, (n) => { if (m === undefined && ts.isObjectLiteralExpression(n) && n.properties.some((p) => p.name?.getText().replace(/['"]/g, '') === 'jsonrpc')) { const p = n.properties.find((q) => q.name?.getText().replace(/['"]/g, '') === 'method'); m = p ? word(ts.isPropertyAssignment(p) ? p.initializer : p.name, env) : null; } });
      if (m?.length && m.every((x) => CHAIN_RPC.test(x))) return { calls: m.map((x) => ({ kind: 'place', to: 'blockchain', name: x, does: CHAIN_SENDS.test(x) || /^(send|broadcast)/.test(x) ? 'changes' : 'reads', node, ...(m.length > 1 ? { doubt: 'which call it is depends on a value' } : {}) })) };
      return !m && usesChain ? { calls: [{ kind: 'place', to: 'blockchain', name: 'a call whose name is not known here', node, doubt: 'the name of the call is only known while the app runs' }] } : null;
    };
    const http = (address, methods, rule) => { const chained = chainCall(); if (chained) return chained; const all = written(address, env); return { calls: all.map((parts) => ({ kind: 'http', parts, methods: methods ?? ['*'], node, rule, unsure: methods === null, ...(all.length > 1 && methods?.length > 1 ? { doubt: 'the address and the type of call change together' } : {}) })) }; };
    const methodOf = (o, e = env, usual = 'GET') => { const m = field(o, e, 'method'); return m === undefined ? [usual] : m === null ? null : m.map((x) => x.toUpperCase()); };
    const callbacks = (o, e = env, keys = ['onSuccess', 'onError', 'onSettled', 'onMutate']) => keys.flatMap((k) => optionsOf(o, e, k)).filter((x) => x.action || isFn(x.node));
    const name = chain.global ?? chain.name;
    if (/^(then|catch|finally)$/.test(last ?? '') && chain.ops.some((o) => o.call)) return { next: args.flatMap((a) => (ts.isIdentifier(a) || ts.isPropertyAccessExpression(a) ? look(a, [], env).filter((x) => x.action || x.chain || (x.node && isFn(x.node))) : [])) }; // save().then(refresh)
    const isPlain = (n) => chain.global === n && !g.length;
    const on = (n) => /^(window|globalThis|self|global)$/.test(chain.global ?? '') && g.length === 1 && last === n;
    if ((isPlain('fetch') || on('fetch') || (/^(node-fetch|cross-fetch|undici|ofetch|isomorphic-fetch)$/.test(chain.pkg ?? '') && !g.length)) && args[0]) return http(args[0], methodOf(args[1]), null);
    if (isPlain('$fetch') && args[0]) return http(args[0], methodOf(args[1]), null);
    if (chain.global === 'navigator' && last === 'sendBeacon' && args[0]) return http(args[0], ['POST'], null);
    if (chain.global === 'XMLHttpRequest' && last === 'open' && args[1]) return http(args[1], word(args[0], env)?.map((x) => x.toUpperCase()) ?? null, null);
    if (chain.global === 'XMLHttpRequest') return {};
    if (/^(axios|ky|got|superagent|wretch|redaxios)$/.test(chain.pkg ?? '')) {
      const made = chain.ops.find((o, i) => o.call && /^(create|extend)$/.test(chain.ops[i - 1]?.get ?? ''));
      const base = made ? look(made.call.arguments[0] ?? made.call, ['baseURL'], made.env).concat(look(made.call.arguments[0] ?? made.call, ['prefixUrl'], made.env)).filter((x) => x.node && !x.chain && !x.lost) : [];
      const put = (r) => { if (base.length) for (const c of r.calls) { const b = written(base[0].node, base[0].env)[0] ?? []; const first = c.parts[0]; if (!/^https?:/.test(first?.s ?? '')) c.parts = [...b, ...(first?.s && !first.s.startsWith('/') ? [{ s: '/' }] : []), ...c.parts]; } else if (made) for (const c of r.calls) c.parts = [{ v: 'setting' }, ...c.parts]; return r; };
      if (VERBS.test(last ?? '') && args[0]) return put(http(args[0], [last.toUpperCase()], null));
      if ((!g.length || last === '()' || last === 'request') && args[0] && !/^(create|extend)$/.test(last ?? '')) {
        const url = look(args[0], ['url'], env).filter((x) => x.node && !x.chain);
        if (url.length) return put({ calls: url.flatMap((u) => written(u.node, u.env).map((parts) => ({ kind: 'http', parts, methods: methodOf(args[0]) ?? ['*'], node, unsure: methodOf(args[0]) === null }))) });
        return put(http(args[0], methodOf(args[1]), null));
      }
      return {};
    }
    if (isTrpc(chain)) {
      const handle = chain.ops.findLastIndex((o, i) => o.call && /^use(Mutation|Query|SuspenseQuery|InfiniteQuery)$/.test(chain.ops[i - 1]?.get ?? ''));
      const upTo = handle > 0 ? handle - 1 : chain.ops.length - 1;
      const start = chain.ops.slice(0, upTo).findLastIndex((o) => o.call) + 1;
      const key = g.slice(start, upTo).filter((x) => x !== 'client').join('.');
      if (handle > 0) {
        const o = chain.ops[handle];
        const type = g[handle - 1];
        if (/^(mutate|mutateAsync)$/.test(last) && type === 'useMutation') return { calls: [{ kind: 'trpc', key, type: 'mutation', node: o.call, rule: 'tRPC' }], next: [...callbacks(o.call.arguments[0], o.env), ...callbacks(args[1])] };
        if (/^(refetch|fetchNextPage|fetchPreviousPage)$/.test(last)) return { calls: [{ kind: 'trpc', key, type: 'query', node: o.call, rule: 'tRPC' }] };
        return {};
      }
      if (last === 'mutate' && key) return { calls: [{ kind: 'trpc', key, type: 'mutation', node, rule: 'tRPC' }] };
      if (TRPC_LOAD.test(last ?? '') && key) return { calls: [{ kind: 'trpc', key, type: /subscri/i.test(last) ? 'subscription' : 'query', node, rule: 'tRPC' }] };
      if (/^(invalidate|refetch|reset)$/.test(last ?? '') && key) return { calls: apis.filter((a) => a.kind === 'trpc' && a.type === 'query' && (a.key === key || a.key.startsWith(`${key}.`))).slice(0, 40).map((a) => ({ kind: 'trpc', key: a.key, type: 'query', node, rule: 'tRPC', reload: true, doubt: 'loaded again only when it is on the screen' })) };
      return {}; // setData, useUtils: they work on what is loaded already
    }
    if (/^swr(\/|$)/.test(chain.spec ?? chain.pkg ?? '')) {
      if (chain.name === 'defaultConfig') return { gap: 'SWR itself decides if the data is loaded again' };
      if (last === 'mutate' || chain.name === 'mutate') { const o = args[chain.name === 'useSWRConfig' || (chain.name === 'mutate' && !g.length) ? 2 : 1]; if (o && (o.kind === ts.SyntaxKind.FalseKeyword || (ts.isObjectLiteralExpression(o) && /\brevalidate:\s*false\b/.test(o.getText())))) return {}; } // only what is shown changes
      const hook = chain.ops.find((o) => o.call);
      const o = hook ?? { call, env };
      if (chain.name === 'useSWRConfig') return last === 'mutate' && args[0] ? { calls: written(args[0], env).filter((p) => p.length && p[0].v === undefined).map((parts) => ({ kind: 'http', parts, methods: ['GET'], node, rule: 'SWR: the key is the address', reload: true, doubt: 'loaded again only when it is on the screen' })) } : {};
      const [key, second] = o.call.arguments ?? [];
      const mutation = /mutation/.test(chain.spec ?? '');
      if (!hook ? mutation || !/^(default|useSWR\w*|mutate)$/.test(chain.name ?? '') : !/^(mutate|trigger)$/.test(last)) return {};
      if (!key) return {};
      if (!hook && chain.name === 'mutate') return { calls: written(key, o.env).filter((p) => p.length).map((parts) => ({ kind: 'http', parts, methods: ['GET'], node: o.call, rule: 'SWR: the key is the address', reload: true, doubt: 'loaded again only when it is on the screen' })) };
      const fetchers = second ? look(second, [], o.env).filter((x) => x.node && isFn(x.node)) : [];
      if (fetchers.length) return { next: fetchers.map((x) => ({ ...x, args: [key], argEnv: o.env })), again: Boolean(hook) && !mutation };
      if (mutation) return { gap: 'the function that does the call was not found' };
      return { calls: written(key, o.env).filter((p) => p.length).map((parts) => ({ kind: 'http', parts, methods: ['GET'], node: o.call, rule: 'SWR: the key is the address', unsure: !swrFetches(), ...(hook ? { reload: true } : {}) })) };
    }
    if (/^(@tanstack\/(react-|vue-|solid-|svelte-)?query|react-query)$/.test(chain.pkg ?? '')) {
      const hook = chain.ops.findLast((o) => o.call);
      const o = hook ? { ...hook } : { call, env };
      const options = o.call.arguments[0];
      const run = (k) => [...optionsOf(options, o.env, k), ...(options ? look(options, [], o.env).filter((x) => x.node && isFn(x.node)) : []), ...(o.call.arguments[1] ? look(o.call.arguments[1], [], o.env).filter((x) => x.node && isFn(x.node)) : [])].filter((x) => x.action || isFn(x.node));
      const made = g.length && last !== '()' ? last : name;
      if (/^(mutate|mutateAsync)$/.test(made)) { const f = run('mutationFn'); return f.length ? { next: [...f.map((x) => ({ ...x, args, argEnv: env })), ...callbacks(options, o.env), ...callbacks(args[1])] } : { gap: 'the function that does the call was not found' }; }
      if (/^(refetch|fetchNextPage)$/.test(made)) { const f = run('queryFn'); return f.length ? { next: f } : { gap: 'the function that does the call was not found' }; }
      if (!hook && /^use(Suspense)?(Infinite)?Query$/.test(made)) { const f = run('queryFn'); return f.length ? { next: f } : { gap: 'the function that loads the data was not found' }; }
      if (/^(invalidateQueries|refetchQueries|resetQueries)$/.test(made)) return { gap: 'data that is on the screen is loaded again; which data was not followed' };
      if (/^(fetchQuery|prefetchQuery|ensureQueryData)$/.test(made)) { const f = optionsOf(args[0], env, 'queryFn').filter((x) => x.node && isFn(x.node)); return f.length ? { next: f } : { gap: 'the function that loads the data was not found' }; }
      return {};
    }
    if (/^(@apollo\/client.*|urql|@urql\/.*|graphql-request)$/.test(chain.pkg ?? '')) {
      const hook = chain.ops.find((o) => o.call && !o.make);
      const doc = hook?.call.arguments[0] ?? args[0];
      const e = hook?.env ?? env;
      const kind = /mutation/i.test(name + g.join('')) ? 'mutation' : 'query';
      if (!hook && /^use(Lazy)?(Mutation|LazyQuery)$/.test(name)) return {};
      const found = doc ? [...look(doc, [], e), ...look(doc, ['mutation'], e), ...look(doc, ['query'], e)].map((x) => x.node ?? null).filter((n) => n && ts.isTaggedTemplateExpression(n)) : [];
      const fields = found.flatMap((n) => { const t = n.template.getText().replace(/#[^\n]*/g, ''); const m = t.match(/\b(query|mutation|subscription)\b[^{]*\{\s*(?:\w+\s*:\s*)?(\w+)/); return m ? [{ kind: 'graphql', name: `${m[1]} ${m[2]}`, node: n, rule: 'GraphQL' }] : []; });
      return fields.length ? { calls: fields } : { gap: `the GraphQL ${kind} was not found` };
    }
    if (/^(next-safe-action|zsa-react)/.test(chain.spec ?? chain.pkg ?? '')) {
      const hook = chain.ops.find((o) => o.call);
      if (hook && /^(execute|executeAsync)$/.test(last) && hook.call.arguments[0]) return { next: [...look(hook.call.arguments[0], [], hook.env), ...callbacks(hook.call.arguments[1], hook.env)] };
      return {};
    }
    if (chain.pkg === 'react' && /^(useActionState|useFormState|useTransition|useOptimistic)$/.test(name)) { const hook = chain.ops.find((o) => o.call); if (hook && last === '1' && hook.call.arguments[0]) return { next: look(hook.call.arguments[0], [], hook.env) }; if (hook && last === '1') return {}; }
    if (/^(chrome|browser)$/.test(chain.global ?? '') || /^(webextension-polyfill|wxt\/browser|wxt)$/.test(chain.spec ?? chain.pkg ?? '')) {
      if (/^(sendMessage|postMessage)$/.test(last ?? '') && !(last === 'postMessage' && g.includes('(new)'))) {
        const body = args.find((a) => look(a, [], env).some((x) => x.node && ts.isObjectLiteralExpression(x.node))) ?? args[g.includes('tabs') ? 1 : 0];
        return body ? { calls: [{ kind: 'message', body, env, node, to: chain.ops.some((o) => o.call) ? 'host' : 'runtime', rule: 'message of a browser extension' }] } : { gap: 'the message was not found' };
      }
      const part = [chain.name, ...g].find((x) => DEVICE_EXTENSION.test(x ?? ''));
      return part && !(chain.ops.some((o) => o.call) && ON_RESULT.test(last ?? '')) && !g.some((x) => /^on[A-Z]/.test(x)) && last ? { calls: [{ kind: 'place', to: 'this device', name: `browser ${part}.${last}`, node }] } : {};
    }
    if (/^(better-auth|next-auth|@auth\/)/.test(chain.pkg ?? '') && (chain.ops.length || /^(signIn|signOut|useSession|getSession)$/.test(name)) && !/^create/.test(last ?? name)) {
      const own = apis.filter((a) => a.kind === 'http' && a.segments.at(-2) === 'auth' && isRest(a.segments.at(-1)));
      const files = new Set(own.map((a) => a.file));
      if (files.size) return { calls: [{ kind: 'library', api: own[0], many: files.size, name: `${chain.pkg} ${[name, ...g.filter((x) => x !== '()')].slice(-3).join('.')}`, node, rule: 'a login library calls its own address' }] };
    }
    if (last === 'postMessage' && (chain.global === 'BroadcastChannel' || chain.global === 'Worker' || chain.global === 'SharedWorker')) return { gap: `a message to another window or worker (${chain.global}) is not followed` };
    if (LISTENS.test(last ?? '') && chain.global) return {}; // put in place now, run at another event
    if (ONLY_MAKES.test(last ?? name ?? '') && args.some((a) => isFn(a) || ts.isIdentifier(a))) return {};
    if (((/^(window|globalThis|self)$/.test(chain.global ?? '') && last === 'open') || (chain.global === 'open' && !g.length) || (/^(location|window|globalThis)$/.test(chain.global ?? '') && g.includes('location') !== (chain.global === 'location') && /^(assign|replace)$/.test(last ?? ''))) && args[0]) { const w = written(args[0], env).filter((p) => /^\/api\//.test(p[0]?.s ?? '')); return { calls: w.map((parts) => ({ kind: 'http', parts, methods: ['GET'], node, rule: 'the browser opens this address' })) }; }
    // form.setValue('range', x), and a query on this screen uses form.watch('range')
    if (chain.pkg === 'react-hook-form' && last === 'setValue' && args[0] && ts.isStringLiteralLike(args[0])) { const list = loadedWithField(chain.ops.find((o) => o.call)?.call, args[0].text); return { calls: list.filter((x) => !x.effect), next: list.filter((x) => x.effect).map((x) => ({ node: x.effect, env: NONE })), doubt: 'it runs when this value changes' }; }
    if (chain.global === 'WebSocket' || chain.global === 'EventSource') return { gap: `a live connection (${chain.global}) is not followed` };
    // setRange(x), and a query on this screen uses range: a new value loads again
    if (pkg0(chain) === 'react' && /^use(Context)?$/.test(name) && chain.ops.some((o) => o.call) && last !== '()' && g.lastIndexOf(last) > g.indexOf('()') && g.indexOf('()') >= 0 && !BUILT_IN.has(last)) return { gap: `${last} comes from a React context, and what it runs could not be found` };
    // ahooks: useRequest(load) runs when the part is shown, unless it is manual; run() and refresh() run it again
    if (/^ahooks/.test(chain.pkg ?? '') && /^useRequest$/.test(name)) {
      const made = chain.ops.find((o) => o.call)?.call ?? (ts.isCallExpression(node) ? node : null);
      const start = !chain.ops.some((o) => o.call);
      if (start && made?.arguments[1] && ts.isObjectLiteralExpression(made.arguments[1]) && /\bmanual:\s*true\b/.test(made.arguments[1].getText())) return {};
      if (!start && !/^(run|runAsync|refresh|refreshAsync)$/.test(last)) return {};
      return { next: made?.arguments[0] ? look(made.arguments[0]).filter((x) => x.action || x.chain || (x.node && isFn(x.node))) : [] };
    }
    if (pkg0(chain) === 'react' && name === 'useState' && last === '1') {
      const made = chain.ops.find((o) => o.call)?.call;
      const value = made && ts.isVariableDeclaration(made.parent) && ts.isArrayBindingPattern(made.parent.name) ? made.parent.name.elements[0] : null;
      const list = value && ts.isBindingElement(value) ? loadedWith(value) : [];
      return args[0]?.kind === ts.SyntaxKind.FalseKeyword ? {} : { calls: list.filter((x) => !x.effect), next: list.filter((x) => x.effect).map((x) => ({ node: x.effect, env: NONE })), doubt: 'it runs when this value changes' };
    }
    // Everything else: it goes to a known place, or it runs the functions it is given, and it is harmless, an outside service, or unknown.
    const pkg = chain.pkg;
    const place0 = placeOf(chain, g, last, args, env, node);
    const next = args.flatMap((a) => (ts.isIdentifier(a) || ts.isPropertyAccessExpression(a) || ts.isCallExpression(a) ? look(a, [], env).filter((x) => x.action || (x.node && isFn(x.node)) || (x.chain && RUNS_ITS_FUNCTION.test(last ?? name ?? ''))) : []));
    if (place0) return { calls: place0, next };
    if (!pkg) {
      const known = (chain.global in globalThis && !LIVE_CALLS.test(chain.global)) || browserHas.has(chain.global) || BUILT_IN.has(last ?? chain.global) || /^(React|global|process|Buffer|require|module|umami|gtag|dataLayer|chrome|browser)$/.test(chain.global);
      return { next, gap: known ? null : `${chain.global} is not defined in the code that was read` };
    }
    const kind = kindOf(pkg);
    const keeps = pkg === 'react' && chain.ops.some((o) => o.call) && /^use(Ref|Context|Reducer|Memo|SyncExternalStore|Optimistic|DeferredValue|ImperativeHandle)?$/.test(name) && last !== '()' && last !== '1';
    if (keeps && !BUILT_IN.has(last)) return { next, gap: `what ${short(call.expression ?? node, 40)} runs could not be found` };
    if (OUTSIDE_KIND.test(kind ?? '')) return ONLY_LOGS.test(pkg) ? { next } : { next, outside: pkg };
    if (kind === 'blockchain' || (kind === 'tables' && !/^create|^get[A-Z]/.test(last ?? '')) || SCREEN_ONLY_NATIVE.test(pkg)) return { next }; // it only makes or changes something here
    if (HARMLESS_KIND.test(kind ?? '') || HARMLESS_PACKAGE.test(pkg) || isBuiltin(pkg)) return { next };
    return { next, gap: `the package ${pkg} may call a server` };
  };
  const usesChain = inventory.sections.some((s) => s.id === 'blockchain' && s.items.length);
  // Does this call leave the screen, and to where? null: no known place.
  const placeOf = (chain, g, last, args, env, node) => {
    const said = g.filter((x) => x !== '()' && x !== '(new)');
    while (/^(window|globalThis|self)$/.test(chain.global ?? '') && /^(window|globalThis|self)$/.test(said[0] ?? '')) said.shift();
    const name = chain.name && !/^(default|\*)$/.test(chain.name) ? chain.name : null;
    const all = [...(name ? [name] : []), ...said];
    const to = (place, what, more = {}) => [{ kind: 'place', to: place, name: what, node, ...more }];
    const global = /^(window|globalThis|self)$/.test(chain.global ?? '') ? said[0] : chain.global;
    if (!chain.pkg) {
      if (chain.ops.some((o) => o.call) && ON_RESULT.test(last ?? '')) return null;
      if (DEVICE_GLOBAL.test(global ?? '') && last && last !== global) return to('this device', `${global}.${last}`, { does: /^(set|remove|clear|delete|put)/.test(last) ? 'changes' : 'reads' });
      const own = chain.global === 'navigator' ? said[0] : global === 'navigator' ? said[1] : null;
      if (DEVICE_NAVIGATOR.test(own ?? '') && last) return to('this device', `${own}${last === own ? '' : `.${last}`}`);
      if (/^(ethereum|solana)$/.test(global ?? '') || said.some((x) => /^(ethereum|solana)$/.test(x))) {
        const asked = last === 'request' ? field(args[0], env, 'method')?.[0] : last;
        if (!asked) return last === 'request' ? to('blockchain', 'a request to the wallet', { doubt: 'the name of the call is only known while the app runs' }) : null;
        return CHAIN_SENDS.test(asked) || /^(eth_send|send)/.test(asked) ? to('blockchain', asked, { does: 'changes' }) : /^sign|_sign|equestAccounts|^connect$/.test(asked) ? to('this device', `the wallet: ${asked}`) : CHAIN_READS.test(asked) ? to('blockchain', asked, { does: 'reads' }) : null;
      }
      return null;
    }
    const { pkg } = chain;
    const kind = kindOf(pkg);
    if (chain.ops.some((o) => o.call) && ON_RESULT.test(last ?? '')) return null; // it works on what came back
    const label = (x) => `${pkg} ${x}`;
    if (/^@(ledgerhq|trezor)\//.test(pkg)) return last === '(new)' || /^(build|add[A-Z]\w*|\w*Builder|\w*Factory|create\w*)$/.test(last && last !== '()' ? last : name ?? '') ? null : to('this device', label(last ?? name ?? ''));
    if (/^(idb|idb-keyval|dexie|expo-sqlite|expo-secure-store|react-native-keychain|@react-native-async-storage\/.*|react-native-mmkv|localforage)$/.test(pkg)) return last ? to('this device', label(last)) : name ? to('this device', label(name)) : null;
    if (kind === 'blockchain') {
      if (/^(@noble|@scure)\/|^(bs58|bip3\d|tweetnacl.*|ed25519-.*)$/.test(pkg) || last === '(new)') return null;
      const sends = all.find((x, i) => CHAIN_SENDS.test(x) || (x === 'write' && all.slice(0, i).includes('getContract') && i < all.length - 1)); // contract.write.deposit()
      const hook = chain.ops.some((o) => o.call) || said.length > 0;
      if (sends && !(all.length === 1 && /^use/.test(sends))) return to('blockchain', label(sends), { does: 'changes' });
      const asksWallet = all.find((x) => /^sign(All)?(Transactions?|Message|TypedData)$/.test(x));
      if (asksWallet) return to('this device', label(`${asksWallet}: a signature`));
      const reads = all.find((x) => CHAIN_READS.test(x) && !CHAIN_LOCAL.test(x) && (hook || /^(use|fetch|read|simulate|estimate|confirm|waitFor)/.test(x)));
      if (reads) return to('blockchain', label(reads), { does: 'reads' });
      const word0 = last && last !== '()' ? last : name;
      return !word0 || CHAIN_LOCAL.test(word0) || /^[A-Z]/.test(all[0] ?? '') ? null : to('blockchain', label(word0), { doubt: `what ${word0} does in ${pkg} is not known` });
    }
    if (kind === 'tables') {
      const change = all.find((x) => DATA_CHANGES.test(x));
      const verb = change ?? all.find((x) => DATA_READS.test(x));
      return verb && (said.length || /Docs?$|^on(Snapshot|Value)$/.test(verb) || /^firebase/.test(pkg)) ? to('database', label(verb), { does: change ? 'changes' : 'reads' }) : null;
    }
    if (/^(payments|messages|files_storage)$/.test(kind ?? '') || (kind === 'ai' && pkg !== '@ai-sdk/react' && pkg !== 'ai')) {
      if (HARMLESS_PACKAGE.test(pkg) || last === '(new)' || (all.length === 1 && /^(use|create)[A-Z]/.test(all[0]))) return null;
      return to('outside service', label(last && last !== '()' ? last : name ?? ''), { doubt: `this package talks to an outside service; if ${last && last !== '()' ? last : name} does was not checked` });
    }
    if (kind === 'native' && !SCREEN_ONLY_NATIVE.test(pkg) && (said.length || !/^use[A-Z]/.test(name ?? ''))) return to('this device', label(last && last !== '()' ? last : name ?? ''));
    return null;
  };
  const isBuiltin = (pkg) => NODE.has(pkg.replace(/^node:/, ''));
  const NODE = new Set(createRequire(import.meta.url)('node:module').builtinModules);
  const pkg0 = (c) => c.pkg ?? null;
  const usesOf = new Map();
  const loadedWith = (value) => {
    if (usesOf.has(value)) return usesOf.get(value);
    usesOf.set(value, []);
    const before = opening;
    opening = false;
    const fn = enclosingFn(value);
    const out = [];
    const text = value.name.getText();
    if (fn?.body && ts.isBlock(fn.body)) {
      const from = new Set([value]); // the value, and what is made of it in one step
      for (const st of fn.body.statements) if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (d.initializer && ts.isIdentifier(d.name) && !/(^|\.)use[A-Z]/.test(d.initializer.getText().slice(0, 60)) && !isFn(d.initializer)) { let u = false; visit(d.initializer, (n) => { if (ts.isIdentifier(n) && n.text === text && inScope(n) === value) u = true; }); if (u) from.add(d); }
      const walk = (n) => {
        if (isFn(n)) return;
        if (ts.isCallExpression(n) && /(^|\.)use[A-Z]\w*$/.test(n.expression.getText()) && !/use(State|Effect|Memo|Callback|Ref|Reducer|Mutation|LayoutEffect)$/.test(n.expression.getText())) {
          let u = false;
          for (const a of n.arguments) visit(a, (x) => { if (ts.isIdentifier(x) && from.has(inScope(x))) u = true; });
          if (u) for (const e of look(n.expression)) if (e.chain) { const got = ofChain(e.chain, n, NONE, n); for (const c of got.calls ?? []) out.push({ ...c, reload: true, doubt: 'loaded again when this value changes' }); if (/Query$/.test(n.expression.getText())) for (const x of got.next ?? []) if (x.node && isFn(x.node)) out.push({ effect: x.node }); }
        }
        if (ts.isCallExpression(n) && /(^|\.)use(Layout)?Effect$/.test(n.expression.getText()) && n.arguments[1] && ts.isArrayLiteralExpression(n.arguments[1]) && n.arguments[1].elements.some((x) => { let u = false; visit(x, (y) => { if (ts.isIdentifier(y) && from.has(inScope(y))) u = true; }); return u; })) for (const e of look(n.arguments[0])) if (e.node && isFn(e.node)) out.push({ effect: e.node });
        ts.forEachChild(n, walk);
      };
      walk(fn.body);
    }
    opening = before;
    usesOf.set(value, out);
    return out;
  };
  const loadedWithField = (form, name) => { // const range = form.watch('range') or useWatch({ control, name: 'range' })
    const fn = form && enclosingFn(form);
    const own = form && ts.isVariableDeclaration(form.parent) ? form.parent : null;
    const out = [];
    if (own && fn?.body) visit(fn.body, (n) => {
      if (!ts.isVariableDeclaration(n) || !n.initializer || !ts.isCallExpression(n.initializer) || !ts.isIdentifier(n.name)) return;
      const c = n.initializer;
      const watch = c.expression.getText().split('.').pop();
      if (watch === 'watch' ? c.arguments[0] && ts.isStringLiteralLike(c.arguments[0]) && c.arguments[0].text === name : watch === 'useWatch' && word(c.arguments[0] && ts.isObjectLiteralExpression(c.arguments[0]) ? c.arguments[0].properties.find((p) => p.name?.getText() === 'name')?.initializer : null, NONE)?.[0] === name) out.push(...loadedWith(n));
    });
    return out;
  };
  let swr = null;
  const swrFetches = () => { // a fetcher given to every useSWR, or none is needed because each brings its own
    if (swr === null) swr = live.some((f) => /\bfetcher\b/.test(tree(f).text) && /SWRConfig/.test(tree(f).text));
    return swr;
  };

  // The API behind one call.
  const matchCall = (c) => {
    if (c.kind === 'place') return { place: c.to };
    if (c.kind === 'library') return { api: c.api, guess: 'the library adds the end of the address itself' };
    if (c.kind === 'http') {
      const m = matchHttp(c.parts, c.unsure && c.methods[0] === '*' ? ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] : c.methods, c.node);
      if (c.unsure && m.api) m.guess ??= c.rule ? 'how the data is fetched was not found' : 'the type of call is not known';
      return m;
    }
    if (c.kind === 'trpc') { const found = apis.filter((a) => a.kind === 'trpc' && a.key === c.key && a.type === c.type); return found.length === 1 ? { api: found[0] } : found.length ? { api: found[0], guess: `${found.length} procedures have this name` } : { why: `no tRPC ${c.type} named ${c.key} was found` }; }
    if (c.kind === 'graphql') { const found = apis.filter((a) => a.kind === 'graphql' && a.name === c.name); return found.length === 1 ? { api: found[0] } : found.length ? { api: found[0], guess: `${found.length} APIs have this name` } : { why: `no GraphQL ${c.name} was found` }; }
    if (c.kind === 'message') {
      const there = apis.filter((a) => a.kind === 'message' && a.side === c.to);
      const keys = [...new Set(there.map((a) => a.key))].map((k) => ({ k, n: there.filter((a) => a.key === k).length })).sort((a, b) => b.n - a.n);
      for (const { k } of keys) {
        const v = field(c.body, c.env, k);
        if (v === undefined) continue;
        if (v === null) return { why: `the ${k} of the message is not written in the code` };
        const found = there.filter((a) => a.key === k && v.includes(a.value));
        if (found.length === 1 && v.length === 1) return { api: found[0] };
        if (found.length) return { api: found[0], guess: v.length > 1 ? `the message can be one of ${v.length}` : `${found.length} places listen to this message` };
      }
      return { why: 'nobody was found that listens to this message' };
    }
    return { why: 'unknown kind of call' };
  };

  // ---------- from an action to its calls ----------
  // Who uses a component: to find the functions it is given.
  for (const f of live) if (/\.[jt]sx$|\.js$/.test(f)) visit(tree(f), (n) => {
    if (!ts.isJsxOpeningLikeElement(n) || !ts.isIdentifier(n.tagName) || !/^[A-Z]/.test(n.tagName.text)) return;
    let d = root(n.tagName);
    if (!d || d.pkg) return;
    if (ts.isVariableDeclaration(d) && d.initializer) { const e = look(d.initializer).find((x) => x.node && isFn(x.node)); d = e?.node ?? d; } else if (!isFn(d) && ts.isExpression(d)) d = look(d).find((x) => x.node && isFn(x.node))?.node ?? d;
    if (usedIn.has(d)) usedIn.get(d).push(n); else usedIn.set(d, [n]);
  });
  // A condition whose words are known on this way: true or false. Otherwise null.
  // facts: what is certain because the button is only there then: {!checked && <Button onClick=... />}
  function holds(c, env, depth = 0) {
    if (depth > 10) return null;
    if (ts.isParenthesizedExpression(c)) return holds(c.expression, env, depth + 1);
    if (c.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (c.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (ts.isPrefixUnaryExpression(c) && c.operator === ts.SyntaxKind.ExclamationToken) { const x = holds(c.operand, env, depth + 1); return x === null ? null : !x; }
    if (ts.isBinaryExpression(c)) {
      const k = c.operatorToken.kind;
      if (k === ts.SyntaxKind.AmpersandAmpersandToken || k === ts.SyntaxKind.BarBarToken) { const [a, b] = [holds(c.left, env, depth + 1), holds(c.right, env, depth + 1)]; const ends = k === ts.SyntaxKind.BarBarToken; return a === ends || b === ends ? ends : a === null || b === null ? null : !ends; }
      if (/^[=!]={1,2}$/.test(c.operatorToken.getText())) {
        const start = firstValue(c.left);
        if (start !== undefined) { const other = ts.isStringLiteralLike(c.right) ? c.right.text : c.right.kind === ts.SyntaxKind.NullKeyword || c.right.getText() === 'undefined' ? null : c.right.kind === ts.SyntaxKind.TrueKeyword ? true : c.right.kind === ts.SyntaxKind.FalseKeyword ? false : ts.isNumericLiteral(c.right) ? Number(c.right.text) : undefined; return other === undefined ? null : (start === other) === c.operatorToken.getText().startsWith('='); }
        const [a, b] = [word(c.left, env, depth + 2), word(c.right, env, depth + 2)];
        if (!a || !b) return null;
        const same = a.length === 1 && b.length === 1 ? a[0] === b[0] : a.some((x) => b.includes(x)) ? null : false;
        return same === null ? null : c.operatorToken.getText().startsWith('=') ? same : !same;
      }
      return null;
    }
    if (ts.isIdentifier(c)) {
      const d = inScope(c);
      if (facts.has(d)) return facts.get(d);
      const start = firstValue(c);
      if (start !== undefined) return Boolean(start);
      if (d && ts.isParameter(d) && env.get(d)?.missing && !d.initializer) return false;
      const v = d && opening ? givenFor(d, env) : null;
      if (v && v.expr !== c) { const h = holds(v.expr, v.env ?? NONE, depth + 1); if (h !== null) return h; }
    }
    if (ts.isIdentifier(c) || ts.isPropertyAccessExpression(c)) { const e = look(c, [], env, depth + 1); if (e.length === 1 && e[0].node && !e[0].maybe && !e[0].chain && !e[0].given && !e[0].lost) { if (e[0].node.kind === ts.SyntaxKind.TrueKeyword) return true; if (e[0].node.kind === ts.SyntaxKind.FalseKeyword) return false; } }
    return null;
  }
  // Does a condition hang on something this function is given? Then the one who calls it decides, not the state of the screen.
  const unsureOf = (c, depth) => isGiven(c) && (depth > 0 ? VALUE.test(c.getText()) : /[=!]==?\s*(null|undefined)\b/.test(c.getText()));
  const isGiven = (c) => { let out = false; visit(c, (n) => { if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) { let d = inScope(n); while (d && ts.isBindingElement(d)) d = d.parent.parent; if (d && ts.isParameter(d)) out = true; } }); return out; };
  // What the person does, read in the handler itself: (e) => { if (e.key === 'Enter') … }
  const ownEvent = (c, fn, depth) => { let out = false; if (depth === 0) visit(c, (n) => { if (ts.isIdentifier(n)) { let d = inScope(n); while (d && ts.isBindingElement(d)) d = d.parent.parent; if (d && ts.isParameter(d) && d.parent === fn) out = true; } }); return out; };
  // A condition that compares values, and that we cannot answer: maybe it is never so. "Is it there" (if (id), if (!res.ok)) is not one.
  const undecided = (c, fn, depth, deep = 0) => {
    let x = c;
    while (ts.isParenthesizedExpression(x) || (ts.isPrefixUnaryExpression(x) && x.operator === ts.SyntaxKind.ExclamationToken)) x = x.expression ?? x.operand;
    if (ownEvent(x, fn, depth)) return false;
    if (ts.isBinaryExpression(x)) {
      const k = x.operatorToken.getText();
      if (k === '&&' || k === '||' || k === '??') return undecided(x.left, fn, depth, deep) || undecided(x.right, fn, depth, deep);
      if (/^[=!]==?$/.test(k)) return !/^(null|undefined|''|""|0)$/.test(x.right.getText()) && !/^typeof\b/.test(x.left.getText()) && !/\.(status|ok|length)$/.test(x.left.getText());
      return false;
    }
    if (ts.isCallExpression(x)) return ts.isPropertyAccessExpression(x.expression) && /^(includes|has|some|every|startsWith|endsWith|test)$/.test(x.expression.name.text);
    if (ts.isIdentifier(x) && deep < 3) { const d = inScope(x); return Boolean(d && ts.isVariableDeclaration(d) && ts.isIdentifier(d.name) && d.initializer && undecided(d.initializer, fn, 1, deep + 1)); }
    return false;
  };
  const usesState = (c, deep = 0) => { let out = false; visit(c, (n) => { const d = ts.isIdentifier(n) && !out ? inScope(n) : null; const put = d && ts.isBindingElement(d) ? d.parent.parent : null; if (put && ts.isVariableDeclaration(put) && /(^|\.)useState(<.*>)?\(/s.test(put.initializer?.getText().slice(0, 200) ?? '')) out = true; else if (d && ts.isVariableDeclaration(d) && d.initializer && !ts.isCallExpression(d.initializer) && !isFn(d.initializer) && d.initializer !== c && d.initializer.getText().length < 200 && deep < 4 && usesState(d.initializer, deep + 1)) out = true; }); return out; };
  const leaves = (st) => ts.isReturnStatement(st) || ts.isThrowStatement(st) || (ts.isBlock(st) && st.statements.length > 0 && leaves(st.statements.at(-1)));
  const conditionOf = (n, stop) => { // the nearest `if` or ? around a call, inside the same function
    for (let x = n; x && x !== stop && x.parent && !isFn(x); x = x.parent) {
      const p = x.parent;
      if (ts.isIfStatement(p) && p.expression !== x) return `${p.elseStatement === x ? 'not ' : ''}${short(p.expression)}`;
      if (ts.isConditionalExpression(p) && p.condition !== x) return `${p.whenFalse === x ? 'not ' : ''}${short(p.condition)}`;
      if (ts.isCaseClause(p)) return `${short(p.parent.parent.expression)} is ${short(p.expression)}`;
    }
    return null;
  };

  // The value that is given for a parameter, also for one name out of ({ enabled = true }): { expr, env }, or null.
  const givenFor = (d, env) => {
    if (ts.isParameter(d)) { const v = env.get(d); return v?.expr ? v : v?.missing && d.initializer ? { expr: d.initializer, env } : null; }
    if (!ts.isBindingElement(d) || !ts.isObjectBindingPattern(d.parent) || !ts.isParameter(d.parent.parent) || d.dotDotDotToken) return null;
    const v = env.get(d.parent.parent);
    const name = (d.propertyName ?? d.name).getText();
    if (!v?.expr || !ts.isObjectLiteralExpression(v.expr) || v.expr.properties.some(ts.isSpreadAssignment)) return null;
    const p = v.expr.properties.find((x) => x.name?.getText() === name);
    return !p ? (d.initializer ? { expr: d.initializer, env } : null) : ts.isPropertyAssignment(p) ? { expr: p.initializer, env: v.env } : null;
  };
  const shortHand = (b, env) => { // { enabled }
    const d = inScope(b.name);
    if (!d) return null;
    const v = givenFor(d, env);
    return v ? holds(v.expr, v.env ?? NONE) : ts.isVariableDeclaration(d) && d.initializer ? holds(d.initializer, env) : null;
  };
  const mayBeEmpty = (x, callee, stop) => {
    if (x.questionDotToken || callee.questionDotToken) return true;
    const asked = callee.getText().replace(/[?!]/g, '').split('.')[0];
    for (let y = x; y.parent && y !== stop && !ts.isSourceFile(y.parent); y = y.parent) { const c = ts.isIfStatement(y.parent) ? y.parent.expression : ts.isConditionalExpression(y.parent) ? y.parent.condition : ts.isBinaryExpression(y.parent) ? y.parent.left : null; if (c && c !== y && c.getText().replace(/[?!]/g, '').includes(asked)) return true; }
    return false;
  };
  let below = null; // a class -> the classes that extend it
  const classesOf = (cls, done = new Set()) => {
    if (!below) { below = new Map(); for (const f of live) visit(tree(f), (n) => { if (!ts.isClassLike(n)) return; const h = n.heritageClauses?.find((x) => x.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression; const up = h && ts.isIdentifier(h) ? root(h) : null; if (up) below.set(up, [...(below.get(up) ?? []), n]); }); }
    return (below.get(cls) ?? []).flatMap((c) => (done.has(c) ? [] : (done.add(c), [c, ...classesOf(c, done)])));
  };
  const wanted = new Map(); // component -> names of functions it takes that do not start with "on"
  const want = (fn, name) => { if (/^on[A-Z]/.test(name)) return; if (!wanted.has(fn)) wanted.set(fn, new Set()); wanted.get(fn).add(name); };
  const follow = (starts) => {
    const links = [];
    const gaps = [];
    const outside = new Set();
    const gives = new Set();
    const seen = new Set();
    let calls = 0;
    // The way so far. `doubt`: why nothing found further on can be proven.
    const on = (way, step) => Object.assign([...way, step], { doubt: way.doubt });
    const unsure = (way, why) => (way.doubt ? way : Object.assign([...way], { doubt: why }));
    const gap = (n, why) => { if (!gaps.some((g) => g.file === fileOf(n) && g.line === lineOf(n) + 1)) gaps.push({ file: fileOf(n), line: lineOf(n) + 1, text: textAt(n), why }); };
    let again = false; // inside a load that only repeats
    const reach = (c0, way, cond) => {
      const c = again ? { ...c0, reload: true } : c0;
      const m = matchCall(c);
      if (m.outside || m.place) {
        const to = m.place ?? 'outside service';
        const name = m.outside ?? c.name;
        const why = way.doubt ?? c.doubt ?? null;
        const old = links.find((l) => l.key === `${to}\0${name}`);
        const link = { key: `${to}\0${name}`, to, api: null, call: name, result: why ? 'best guess' : 'proven', why, when: cond, ...(c.does ? { does: c.does } : {}), steps: [...way, place(c.node, `${to}: ${name}`, 'code')] };
        if (!old) links.push(link); else if (old.result !== 'proven' && !why) Object.assign(old, link);
        return;
      }
      const what = c.kind === 'http' ? `${c.methods.join('|')} ${c.parts.map((p) => p.s ?? (p.v === 'setting' ? '' : '*')).join('')}` : c.kind === 'trpc' ? `${c.type} ${c.key}` : c.kind === 'message' ? `message ${short(c.body, 50)}` : c.name;
      const steps = [...way, place(c.node, what, c.rule ? `rule: ${c.rule}` : 'code')];
      if (m.api) steps.push({ name: m.api.name, file: m.api.file, line: m.api.line, text: tree2(m.api.file, m.api.line), by: 'the API' });
      const key = `${m.api ? `${m.api.name}\0${m.api.file}` : what}${c.reload ? '\0again' : ''}`; // loading again never stands in for the call itself
      if (m.api && !m.guess) m.guess = way.doubt ?? c.doubt ?? null;
      const result = m.api ? (m.guess ? 'best guess' : 'proven') : 'not proven';
      const old = links.find((l) => l.key === key);
      if (old) { if (old.result !== 'proven' && result === 'proven') Object.assign(old, { result, call: what, why: null, steps, when: cond, reload: c.reload }); return; }
      links.push({ key, to: 'API', api: m.api ? m.api.name : null, call: what, result, why: m.guess ?? m.why ?? null, when: cond, steps, of: m.api, ...(c.reload ? { reload: true } : {}) });
    };
    const runEnds = (ends, before, cond, n, args = null, argEnv = NONE, depth = 0) => {
      for (const e of ends) {
        const way = e.maybe ? unsure(before, typeof e.maybe === 'string' ? e.maybe : 'which of several functions runs depends on a value') : before;
        if (e.action) { reachAction(e.action, way, cond, n); continue; }
        if (e.given) { given(e, way, cond, n, depth, args, argEnv); continue; }
        if (e.node && isFn(e.node) && !e.chain) {
          if (e.node.body && ts.isBlock(e.node.body) && e.node.body.statements[0]?.expression && ts.isStringLiteral(e.node.body.statements[0].expression) && e.node.body.statements[0].expression.text === 'use server') { reachAction(e.node, way, cond, n); continue; }
          const a = e.args ?? args;
          run(e.node, a ? argsFor2(e.node, a, e.args ? e.argEnv : argEnv, e.env) : e.env ?? NONE, way, cond, depth);
          continue;
        }
        if (e.chain) {
          one(e.chain, { arguments: args ?? [] }, argEnv, n, way, cond, depth);
          // onSubmit={form.handleSubmit(save)}: what a library gave back runs the functions it was given
          const made = e.chain.ops.at(-1);
          if (made?.call && depth <= MAX_DEPTH) for (const a of made.call.arguments ?? []) { const f = look(a, [], made.env).filter((x) => x.action || (x.node && isFn(x.node) && !x.chain)); if (f.length) runEnds(f, on(way, place(made.call, short(made.call, 40), 'code')), cond, a, null, NONE, depth + 1); }
          continue;
        }
        if (e.lost || e.node) gap(n, `what ${short(n, 40)} runs could not be found`);
      }
    };
    const argsFor2 = (fn, args, argEnv, own) => { const out = new Map(own ?? NONE); fn.parameters?.forEach((p, i) => out.set(p, p.dotDotDotToken ? { list: args.slice(i), env: argEnv } : args[i] ? { expr: args[i], env: argEnv } : { missing: true })); return out; };
    const reachAction = (d, way, cond, n) => {
      const a = apis.find((x) => x.kind === 'action' && (x.node === d || (ts.isVariableStatement(d) && d.declarationList.declarations.includes(x.node))));
      const name = a?.name ?? `server action ${d.name?.getText?.() ?? 'without a name'}`;
      const why = way.doubt ?? null;
      const steps = [...way, place(n, short(n, 40), 'code'), a ? { name, file: a.file, line: a.line, text: tree2(a.file, a.line), by: 'rule: server action' } : place(d, name, 'rule: server action')];
      if (!links.some((l) => l.key === `${name}\0${fileOf(d)}`)) links.push({ key: `${name}\0${fileOf(d)}`, to: 'API', api: name, call: name, result: why ? 'best guess' : 'proven', why, when: cond, steps, of: a });
    };
    // A function that the users of this component give. Each place that gives it is an action of its own in the list, so it is
    // not followed here: one shared button would seem to do what every button does.
    const given = (e, way, cond, n, depth, args, argEnv) => {
      const fn = e.given.parent;
      const name = e.way[0] ?? e.given.name.getText().slice(0, 40);
      if (e.way.length && fn.parameters?.[0] === e.given && usedIn.has(fn)) {
        if (e.way.length === 1) { gives.add(name); want(fn, name); return; }
        const got = usedIn.get(fn).slice(0, 40).map((u) => [u, ofParameter(e.given, e.way, new Map([[e.given, { jsx: u, env: NONE }]]), 0, n)]);
        const from = got.filter(([, x]) => x.length).length > 1 ? unsure(way, `several places give ${name}, and which one is meant here is not known`) : way;
        for (const [u, ends] of got) if (ends.length && depth <= MAX_DEPTH) runEnds(ends, on(from, place(u, `<${u.tagName.getText()}> gives ${name}`, 'code')), cond, n, args, argEnv, depth + 1);
        return;
      }
      const i = fn.parameters?.indexOf(e.given) ?? -1;
      const callers = depth > MAX_DEPTH || i < 0 ? [] : callersOf(fn).filter((c) => c.arguments[i]);
      if (!callers.length) { gap(n, `${[...e.way].join('.') || name} is given from outside, and it was not found by whom`); return; }
      const from = callers.length > 1 ? unsure(way, `${callers.length} places give ${name}, and which one is meant here is not known`) : way;
      const each = callers.map((c) => { const x = look(c.arguments[i], e.way); return [c, x.length || !e.other ? x : look(e.other, e.otherWay)]; });
      if (each.every(([, x]) => !x.length) && ts.isCallExpression(n) && !mayBeEmpty(n, n.expression)) { gap(n, `what ${short(n.expression, 40)} runs could not be found: nothing is given for it`); return; }
      for (const [c, x] of each) runEnds(x, on(from, place(c, `${short(c.expression, 40)} gives ${name}`, 'code')), cond, n, args, argEnv, depth + 1);
    };
    const one = (chain, call, env, n, way, cond, depth) => {
      const r = ofChain(chain, call, env, n);
      // useQuery({ …, enabled: open }): it does not load while that is false
      const last = [...chain.ops].reverse().find((o) => o.get)?.get ?? chain.name;
      if (/^use\w*(Query|Queries|SWR\w*)$/.test(last ?? '')) for (const o of call.arguments ?? []) {
        const b = ts.isObjectLiteralExpression(o) ? o.properties.find((p) => p.name?.getText() === 'enabled') : null;
        if (!b) continue;
        const c = ts.isPropertyAssignment(b) ? b.initializer : b.name;
        const h = ts.isShorthandPropertyAssignment(b) ? shortHand(b, env) : holds(c, env);
        if (h === false) return;
        if (h === null && usesState(c)) way = unsure(way, `it loads only when \`${short(c, 60)}\` is true`); else if (h === null) cond = cond ?? short(c, 60);
      }
      for (const c of r.calls ?? []) reach(c, way, cond);
      if (r.outside) reach({ kind: 'place', to: 'outside service', name: r.outside, node: n }, way, cond);
      if (r.doubt) way = unsure(way, r.doubt);
      if (r.gap) gap(n, r.gap);
      if (r.next?.length) { const old = again; again ||= Boolean(r.again); runEnds(r.next, way, cond, n, null, NONE, depth + 1); again = old; }
    };
    const run = (fn, env, way, cond, depth) => {
      const id = `${fileOf(fn)}:${fn.pos}:${[...env].filter(([p]) => fn.parameters?.includes(p)).map(([, v]) => (v.expr ? `${fileOf(v.expr)}${v.expr.pos}` : v.jsx ? v.jsx.pos : '-')).join()}`;
      if (seen.has(id)) return;
      seen.add(id);
      if (!fn.body) { // abstract send(): the classes that fill it in
        const cls = ts.isClassLike(fn.parent) ? fn.parent : null;
        const name = fn.name?.getText();
        const self = env.get('self'); // the class that was really made
        const all = cls ? classesOf(cls) : [];
        const real = cls && name ? (self && all.includes(self) && self.members.some((m) => m.name?.getText() === name) ? [self] : all).flatMap((c) => c.members.filter((m) => m.name?.getText() === name)).map((m) => (ts.isPropertyDeclaration(m) ? m.initializer : m)).filter((m) => m && isFn(m) && m.body) : [];
        if (!real.length) { gap(fn, 'this function has no code here'); return; }
        const args = fn.parameters.map((p) => env.get(p));
        for (const m of real) run(m, new Map([...m.parameters.map((p, i) => [p, args[i] ?? { missing: true }]), ...(self ? [['self', self]] : [])]), real.length > 1 ? unsure(way, `${real.length} classes fill in ${name}`) : way, cond, depth + 1);
        return;
      }
      if (depth > MAX_DEPTH) { gap(fn, `stopped after ${MAX_DEPTH} steps`); return; }
      const walk = (x) => {
        if (calls > MAX_CALLS) return;
        // useCallback(() => ...), useMutation({ ... }): only made here, not run. What runs them is followed from there.
        const holder = x !== fn && isFn(x) ? ts.findAncestor(x.parent, (y) => ts.isCallExpression(y) || isFn(y)) : null;
        if (holder && ts.isCallExpression(holder)) { const made = holder.expression.getText().split('.').pop(); if (/^use[A-Z]/.test(made) && !/^use(Effect|LayoutEffect|InsertionEffect|Memo|State)$/.test(made)) return; }
        // A listener that is only put in place here runs later, at another event: it is not a part of this action.
        if (x !== fn && isFn(x) && ts.isCallExpression(x.parent) && x.parent.arguments.includes(x) && (ts.isPropertyAccessExpression(x.parent.expression) ? LISTENS.test(x.parent.expression.name.text) : /listener$/i.test(x.parent.expression.getText()))) return;
        if (x !== fn && isFn(x) && ts.isCallExpression(x.parent) && x.parent.arguments.includes(x) && ONLY_MAKES.test(x.parent.expression.getText().split('.').pop())) return;
        if (x !== fn && isFn(x) && !(ts.isCallExpression(x.parent) || ts.isNewExpression(x.parent) || ts.isParenthesizedExpression(x.parent) || (ts.isPropertyAssignment(x.parent) && ts.findAncestor(x, (y) => y !== x && (ts.isCallExpression(y) || isFn(y)))?.kind === ts.SyntaxKind.CallExpression))) return;
        if (ts.isJsxAttribute(x) && /^on[A-Z]/.test(x.name.getText())) return;
        if (ts.isBlock(x)) { // if (action !== 'move') return: what comes after is not reached
          let doubt = false;
          for (const st of x.statements) {
            if (doubt) inDoubt(() => walk(st), doubt); else walk(st);
            if (ts.isIfStatement(st) && leaves(st.thenStatement)) { const h = holds(st.expression, env); if (h === true) return; if (h === null && (unsureOf(st.expression, depth) || undecided(st.expression, fn, depth))) doubt = `not (${short(st.expression, 60)})`; }
          }
          return;
        }
        const branch = ts.isIfStatement(x) ? [x.expression, x.thenStatement, x.elseStatement] : ts.isConditionalExpression(x) ? [x.condition, x.whenTrue, x.whenFalse] : ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? [x.left, x.right, null] : null;
        if (branch) {
          walk(branch[0]);
          const h = holds(branch[0], env);
          const only = short(branch[0], 60);
          const both = () => { if (h !== false) walk(branch[1]); if (h !== true && branch[2]) walk(branch[2]); };
          if (h === null && ts.isConditionalExpression(x) && isFallback(x)) { walk(branch[1]); inDoubt(() => walk(branch[2])); return; }
          if (h === null && (unsureOf(branch[0], depth) || undecided(branch[0], fn, depth))) { inDoubt(() => walk(branch[1]), only); if (branch[2]) inDoubt(() => walk(branch[2]), `not (${only})`); } else both();
          return;
        }
        if (ts.isCatchClause(x)) { inDoubt(() => walk(x.block), 'something went wrong before'); return; }
        if (x !== fn && isFn(x) && ts.isCallExpression(x.parent) && ts.isPropertyAccessExpression(x.parent.expression) && x.parent.expression.name.text === 'catch') { inDoubt(() => ts.forEachChild(x, walk), 'something went wrong before'); return; }
        if (ts.isSwitchStatement(x)) {
          walk(x.expression);
          const said = word(x.expression, env);
          const clauses = x.caseBlock.clauses;
          const hit = said ? clauses.filter((c) => ts.isCaseClause(c) && (word(c.expression, env) ?? said).some((w) => said.includes(w))) : clauses;
          const all = () => { for (const c of hit.length ? hit : clauses.filter(ts.isDefaultClause)) c.statements.forEach(walk); };
          if (!said && !ownEvent(x.expression, fn, depth)) inDoubt(all, `${short(x.expression, 40)} has the right value`); else all();
          return;
        }
        if (ts.isCallExpression(x) || ts.isNewExpression(x)) doCall(x, fn, env, here, cond, depth);
        // link.href = '/api/file': the browser opens it
        if (ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.EqualsToken && /(\.href|(^|\.)location)$/.test(x.left.getText())) for (const parts of written(x.right, env)) if (/^\/api\//.test(parts[0]?.s ?? '')) reach({ kind: 'http', parts, methods: ['GET'], node: x, rule: 'the browser opens this address' }, here, conditionOf(x, fn) ?? cond);
        ts.forEachChild(x, walk);
      };
      let here = way;
      const inDoubt = (make, only) => { const old = here; here = unsure(here, only ? `it runs only when ${only}` : 'the one who calls this function decides, with a value that could not be read'); make(); here = old; };
      walk(fn.body);
      if (calls > MAX_CALLS) gap(fn, `stopped after ${MAX_CALLS} calls`);
    };
    const doCall = (x, fn, env, way, cond, depth) => {
      calls += 1;
      const when = conditionOf(x, fn) ?? cond;
      const callee = x.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword || callee.kind === ts.SyntaxKind.SuperKeyword) return;
      if (isFn(callee) || (ts.isParenthesizedExpression(callee) && isFn(callee.expression))) return; // its body is walked anyway
      const ends = look(callee, [], env);
      // Functions given to something that runs them: .then(save), handleSubmit(save)
      if (!ends.length) { // nothing is given for it: fine when the code expects that, onDone?.() or if (onDone) onDone()
        const expected = mayBeEmpty(x, callee, fn);
        if (!expected) gap(x, `what ${short(callee, 40)} runs could not be found`);
        return;
      }
      let method = null;
      if (ts.isPropertyAccessExpression(callee)) method = callee.name;
      const before = way;
      for (const e of ends) {
        const way = e.maybe ? unsure(before, typeof e.maybe === 'string' ? e.maybe : 'which of several functions runs depends on a value') : before;
        if (method && LISTENS.test(method.text) && !(e.node && isFn(e.node)) && !(e.chain && isTrpc(e.chain))) continue; // put in place now, run at another event
        if (e.node && !e.chain && !e.given && !e.lost && ts.isClassLike(e.node)) { const c = e.node.members.find(ts.isConstructorDeclaration); if (c) run(c, argsFor2(c, [...(x.arguments ?? [])], env, NONE), way, when, depth + 1); continue; }
        if (e.node && isFn(e.node) && !e.chain) {
          const step = place(callee, short(callee, 40), bySCIPquick(callee) ? 'SCIP' : 'import line');
          runEnds([{ ...e, args: [...(x.arguments ?? [])], argEnv: env }], on(way, step), when, callee, null, NONE, depth + 1);
          continue;
        }
        if (e.action) { reachAction(e.action, way, when, callee); continue; }
        if (e.chain) { one(e.chain, x, env, x, way, when, depth); continue; }
        if (e.given && method && fromLibrary(method) === 'typescript') continue; // the browser's own method, on something that is given
        if (e.given && !(method && BUILT_IN.has(method.text))) { given(e, way, when, callee, depth, [...(x.arguments ?? [])], env); continue; }
        // Not found. Harmless when it is one of JavaScript's or the browser's own methods, or a library SCIP can name.
        const from = method && (fromLibrary(method) ?? null);
        if (from === 'typescript' || (method && BUILT_IN.has(method.text) && !(VERBS.test(method.text) && x.arguments?.[0] && written(x.arguments[0], env).some((p) => /^(\/|https?:)/.test(p[0]?.s ?? ''))))) {
          if (method && LISTENS.test(method.text)) continue;
          const then = method && /^(then|catch|finally)$/.test(method.text);
          for (const a of x.arguments ?? []) if (ts.isIdentifier(a) || (then && ts.isPropertyAccessExpression(a))) runEnds(look(a, [], env).filter((q) => q.action || (q.node && isFn(q.node)) || (then && q.chain)), way, when, a, null, NONE, depth + 1);
          continue;
        }
        if (from && (HARMLESS_KIND.test(kindOf(from) ?? '') || HARMLESS_PACKAGE.test(from) || from.startsWith('@types/'))) continue;
        gap(callee, `what ${short(callee, 40)} runs could not be found`);
      }
    };
    const bySCIPquick = (c) => { const id = ts.isPropertyAccessExpression(c) ? c.name : c; return ts.isIdentifier(id) && Boolean(bySCIP(id)); };
    for (const s of starts) {
      if (s.fn) run(s.fn, s.env ?? NONE, [], null, 0);
      else runEnds(look(s.expr, [], s.env ?? NONE), [], null, s.expr, null, NONE, 0);
    }
    return { links, gaps, outside: [...outside], gives: [...gives] };
  };
  const lines = new Map();
  const tree2 = (file, line) => { if (!lines.has(file)) lines.set(file, fs.readFileSync(path.join(project, file), 'utf8').split('\n')); return (lines.get(file)[line - 1] ?? '').trim(); };

  // ---------- every action ----------
  const worstOf = (links) => { const own = links.filter((l) => !l.reload); return ['not proven', 'best guess', 'proven'].find((k) => (own.length ? own : links).some((l) => l.result === k)); };
  // Something that could not be followed counts, unless the action is already known to reach an API, a database or a blockchain.
  const resultOf = (links, gaps) => { const w = worstOf(links); return gaps.length && !links.some((l) => !l.reload && !/^(outside service|this device)$/.test(l.to)) ? 'not proven' : w ?? 'only the screen'; };
  const goesOf = (links) => PLACES.filter((p) => links.some((l) => l.to === p && l.result !== 'not proven'));
  const actions = [];
  const passed = [];
  const counted = new Map();
  const labelOf = (el) => {
    const attribute = (k) => { const a = el.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === k)?.initializer; return a && ts.isStringLiteral(a) ? a.text : null; };
    const inside = ts.isJsxOpeningElement(el) ? el.parent.children.map((c) => (ts.isJsxText(c) ? c.text : ts.isJsxExpression(c) && c.expression && ts.isStringLiteralLike(c.expression) ? c.expression.text : ts.isJsxElement(c) ? c.children.filter(ts.isJsxText).map((t) => t.text).join(' ') : '')).join(' ').replace(/\s+/g, ' ').trim() : '';
    return (inside || attribute('aria-label') || attribute('title') || attribute('label') || attribute('name') || attribute('placeholder') || '').slice(0, 60) || null;
  };
  // Code that no page of the app leads to: the call is right, but nobody can press the button.
  // Which files does an app reach from where it starts? By the imports and by what SCIP found next to them. A file with a
  // component that nothing imports starts nothing, unless it is a page, has a name such as main.tsx, or a settings file names it.
  const { starts: from } = findScreens(project, map);
  const begin = new Set();
  let opened = null;
  if (from) {
    const to = new Map(live.map((f) => [f, new Set()]));
    for (const f of live) for (const i of byPath.get(f).imports ?? []) if (i.resolved) to.get(f).add(i.resolved);
    for (const l of scip.links ?? []) to.get(l.from)?.add(l.to);
    const imported = new Set([...to].flatMap(([f, list]) => [...list].filter((x) => x !== f)));
    const settings = map.files.filter((f) => !f.not_read && /(^|\/)(package\.json|manifest[^/]*\.json|[^/]*\.config\.\w+|[^/]*\.html?)$/.test(f.path)).map((f) => fs.readFileSync(path.join(project, f.path), 'utf8')).join('\n');
    const named = /^(main|index|app|_app|_document|__root|page|root|entry.*|client|server|popup|options|background|content.*|side-?panel|renderer|preload|layout|_layout|template|loading|error|global-error|not-found|default|providers?)$/i;
    for (const f of live) {
      const base = path.posix.basename(f);
      const stem = base.replace(/\.[^.]+$/, '');
      const part = /\.[jt]sx$/.test(f) && !named.test(stem) && !settings.includes(`/${base}`) && /(^|\n)export /.test(tree(f).text);
      if (/^(_app|_document|__root|layout|_layout|template|loading|error|global-error|not-found)$/.test(stem) || (from.has(f) && !(part && !imported.has(f) && !/(^|\/)(app|pages|routes)\//.test(f))) || (!imported.has(f) && !part)) begin.add(f);
    }
    for (const f of live) for (const m of tree(f).text.matchAll(/import\.meta\.glob(?:Eager)?(?:<[^(]*>)?\(\s*['"`]([^'"`*]+)\*/g)) {
      const at0 = m[1].startsWith('.') ? path.posix.join(path.posix.dirname(f), m[1]) : m[1].replace(/^[/@~]+/, '');
      for (const x of live) if (x.startsWith(at0) || (!m[1].startsWith('.') && x.includes(`/${at0}`))) begin.add(x);
    }
    opened = new Set();
    const work = [...begin];
    while (work.length) { const f = work.pop(); if (opened.has(f)) continue; opened.add(f); for (const x of to.get(f) ?? []) work.push(x); }
  }
  // Every place that uses a name with a capital, except to import it, export it or name a type.
  const uses = new Map();
  if (opened) for (const f of live) visit(tree(f), (n) => {
    if (!ts.isIdentifier(n) || !/^[A-Z]/.test(n.text)) return;
    const p = n.parent;
    // A page can be only: export default Editor, or export { Editor as default } from './editor'.
    const isPage = ts.isExportSpecifier(p) && begin.has(f) && /(^|\/)(app|pages|routes)\//.test(f);
    if (!isPage && (ts.isImportClause(p) || ts.isNamespaceImport(p) || ((ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) && !(p.propertyName === n)) || ts.isTypeReferenceNode(p) || ts.isQualifiedName(p) || (p.name === n && (ts.isFunctionDeclaration(p) || ts.isVariableDeclaration(p) || ts.isClassLike(p) || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p))))) return;
    if (ts.isPropertyAccessExpression(p) && p.name.getText() === 'displayName') return;
    if (uses.has(n.text)) uses.get(n.text).push(n); else uses.set(n.text, [n]);
  });
  // Can a person meet this code? Start with what an app begins with and with everything that is not a component; then add
  // each component that something met uses, until nothing is added. What is left is used by nothing a person can meet.
  const namesOf = (top) => (ts.isFunctionDeclaration(top) || ts.isClassLike(top) ? [top.name?.text] : ts.isVariableStatement(top) ? top.declarationList.declarations.map((d) => d.name.getText()) : []);
  // import * as Screens; Screens[name]: any of them can be shown. import.meta.glob('./pages/*.tsx') too.
  if (opened) {
    const names = (file, done = new Set()) => { // every name with a capital that a file gives, also through export … from
      if (!file || done.has(file) || !byPath.has(file) || !live.includes(file)) return [];
      done.add(file);
      return tree(file).statements.flatMap((x) => {
        if (ts.isExportDeclaration(x)) {
          if (x.exportClause && ts.isNamedExports(x.exportClause)) return x.exportClause.elements.map((e) => (e.propertyName ?? e.name).text);
          const to = x.moduleSpecifier && byPath.get(file).imports?.find((i) => i.spec === x.moduleSpecifier.text)?.resolved;
          return names(to, done);
        }
        return ts.canHaveModifiers(x) && ts.getModifiers(x)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ? namesOf(x).filter(Boolean) : [];
      });
    };
    for (const f of opened) if (byPath.has(f) && live.includes(f) && /import\s*\*\s*as/.test(tree(f).text)) visit(tree(f), (n) => {
      if (!ts.isIdentifier(n) || ts.isNamespaceImport(n.parent) || (ts.isPropertyAccessExpression(n.parent) && n.parent.expression === n) || ts.isQualifiedName(n.parent)) return;
      const d = inScope(n);
      if (!d || !ts.isNamespaceImport(d)) return;
      const spec = d.parent.parent.moduleSpecifier.text;
      for (const x of names(byPath.get(f).imports?.find((i) => i.spec === spec)?.resolved)) if (/^[A-Z]/.test(x)) { if (uses.has(x)) uses.get(x).push(n); else uses.set(x, [n]); }
    });
  }
  const topOf = (node) => { let t = node; while (t.parent && !ts.isSourceFile(t.parent)) t = t.parent; return t; };
  const met = new Set();
  if (opened) {
    const waiting = new Map();
    for (const f of live) {
      const sf = tree(f);
      const byDefault = sf.statements.filter(ts.isExportAssignment).map((s) => s.getText()).join(' ');
      for (const top of sf.statements) {
        const names = namesOf(top);
        const part = names.length && names.every((x) => x && /^[A-Z]\w*$/.test(x) && !/^[A-Z0-9_]+$/.test(x) && !new RegExp(`\\b${x}\\b`).test(byDefault)) && !(ts.canHaveModifiers(top) && ts.getModifiers(top)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword));
        if (begin.has(f) || (opened.has(f) && !part)) met.add(top); else if (opened.has(f)) waiting.set(top, names);
      }
    }
    for (let before = -1; before !== met.size;) {
      before = met.size;
      for (const [top, names] of waiting) if (names.some((x) => (uses.get(x) ?? []).some((u) => { const t = topOf(u); return t !== top && met.has(t); }))) { met.add(top); waiting.delete(top); }
    }
  }
  const connected = (node) => !opened || met.has(topOf(node));
  const finish = (item, r, node) => {
    const { gaps, gives = [] } = r;
    // One call whose name was read in one way and not in another: the one that was read is the answer.
    const links = r.links.filter((l) => l.result !== 'not proven' || !r.links.some((x) => x !== l && x.result !== 'not proven' && x.steps.length > l.steps.length && x.steps.some((y) => y.file === l.steps.at(-1).file && y.line === l.steps.at(-1).line)));
    const there = connected(node);
    if (!there) {
      for (const l of links) { if (l.result === 'proven') Object.assign(l, { result: 'best guess', why: 'no page of an app leads to this part' }); delete l.of; }
      actions.push({ ...item, result: 'not connected yet', goes: [], links: links.map(({ key, ...l }) => l), gaps: gaps.filter((g) => !/is given from outside/.test(g.why)) });
      return;
    }
    if (gives.length && !links.length && !gaps.length) { passed.push({ file: item.file, line: item.line, event: item.event, name: gives.join(', ') }); return; }
    actions.push({ ...item, result: resultOf(links, gaps), goes: goesOf(links), links: links.map(({ key, ...l }) => l), gaps, ...(gives.length ? { also_runs: gives } : {}) });
  };
  const take = (node, expr, event, label, element) => {
    const ends = look(expr);
    const only = ends.length && ends.every((e) => e.given);
    if (only) {
      const e = ends[0];
      const fn = e.given.parent;
      const by = usedIn.get(fn)?.length ?? 0;
      const name = e.way[0] ?? e.given.name.getText();
      if (by && e.way.length && connected(node)) {
        passed.push({ file: fileOf(node), line: lineOf(node) + 1, event, name });
        want(fn, name);
        return;
      }
    }
    const item = { file: fileOf(node), line: lineOf(node) + 1, event, element, label };
    if (!ends.length) { finish(item, { links: [], gaps: [], outside: [] }, node); return; }
    // onClick={isNew ? invite : remove}: each side with what is certain there
    const sides = (e) => { let x = e; while (ts.isParenthesizedExpression(x)) x = x.expression; return ts.isConditionalExpression(x) ? [...sides(x.whenTrue), ...sides(x.whenFalse)] : [x]; };
    const r = { links: [], gaps: [], outside: [], gives: [] };
    for (const side of sides(expr)) {
      facts = factsAt(side);
      const one = follow([{ expr: side }]);
      const pick = ts.findAncestor(side.parent, (n) => n === expr.parent || ts.isConditionalExpression(n));
      if (pick && ts.isConditionalExpression(pick) && side.pos >= expr.pos && holds(pick.condition, NONE) === null && undecided(pick.condition, null, 1)) for (const l of one.links) if (l.result === 'proven') Object.assign(l, { result: 'best guess', why: `it runs only when ${pick.whenFalse.pos <= side.pos ? `not (${short(pick.condition, 60)})` : short(pick.condition, 60)}` });
      for (const l of one.links) { const old = r.links.find((x) => x.key === l.key); if (!old) r.links.push(l); else if (old.result !== 'proven' && l.result === 'proven') Object.assign(old, l); }
      r.gaps.push(...one.gaps);
      r.outside = [...new Set([...r.outside, ...one.outside])];
      r.gives = [...new Set([...r.gives, ...one.gives])];
    }
    facts = new Map();
    // onSwap={() => console.log('swap')}, or onClick={() => {}}: a button that is there, with nothing behind it yet
    const nothing = (f) => {
      if (!f || !isFn(f) || !f.body) return null;
      const does = ts.isBlock(f.body) ? f.body.statements.map((x) => (ts.isExpressionStatement(x) ? x.expression : x)) : [f.body];
      if (!does.length) return /^on(Click|Press|Submit)$/.test(item.event) ? 'it does nothing: its function is empty' : null;
      return does.every((x) => ts.isCallExpression(ts.isVoidExpression(x) ? x.expression : x) && /^console\.\w+$/.test((ts.isVoidExpression(x) ? x.expression : x).expression.getText())) ? 'it only writes a line for developers' : null;
    };
    const behind0 = sides(expr).flatMap((x) => look(x));
    const why = ts.isJsxExpression(expr.parent) && !HAPPENS.test(item.event) && !r.links.length && !r.gaps.length && behind0.length && behind0.every((x) => nothing(x.node)) ? nothing(behind0[0].node) : null;
    if (why) { actions.push({ ...item, result: 'not connected yet', goes: [], links: [], gaps: [{ file: item.file, line: item.line, text: short(expr, 60), why }] }); return; }
    finish(item, r, node);
  };
  const isTaken = new Set();
  for (const f of live) {
    const sf = tree(f);
    let n1 = 0;
    const onScreen = !/(^|\/)pages\/api\/|(^|\/)route\.[jt]s$/.test(f) && (/\.[jt]sx$/.test(f) || (byPath.get(f).imports ?? []).some((i) => i.package === 'react'));
    visit(sf, (n) => {
      if (ts.isJsxAttribute(n)) {
        const event = n.name.getText();
        const el = n.parent.parent;
        const tag = el.tagName.getText();
        const expr = n.initializer && ts.isJsxExpression(n.initializer) ? n.initializer.expression : null;
        if (/^on[A-Z]/.test(event)) {
          n1 += 1;
          if (NOT_A_PERSON.test(event) && !(FOR_COMPONENTS.test(event) && /^[A-Z]/.test(tag))) return;
          if (expr) { isTaken.add(n); take(n, expr, event, labelOf(el), tag); }
        } else if (/^(action|formAction)$/.test(event) && /^(form|button|input)$/i.test(tag)) {
          if (expr) take(n, expr, event, labelOf(el), tag);
          else if (n.initializer && ts.isStringLiteral(n.initializer) && n.initializer.text.startsWith('/')) {
            const method = el.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === 'method')?.initializer;
            finish({ file: f, line: lineOf(n) + 1, event, element: tag, label: labelOf(el) }, direct([{ kind: 'http', parts: [{ s: n.initializer.text }], methods: [(method && ts.isStringLiteral(method) ? method.text : 'GET').toUpperCase()], node: n }]), n);
          }
        } else if (event === 'href' && n.initializer) { // a link that opens an API, such as a download
          const value = ts.isStringLiteral(n.initializer) ? n.initializer : expr;
          if (value) { const w = written(value).filter((p) => /^\/api\//.test(p[0]?.s ?? '')); if (w.length) finish({ file: f, line: lineOf(n) + 1, event, element: tag, label: labelOf(el) }, direct(w.map((parts) => ({ kind: 'http', parts, methods: ['GET'], node: n }))), n); }
        }
      } else if ((ts.isPropertyAssignment(n) || ts.isMethodDeclaration(n)) && ts.isObjectLiteralExpression(n.parent) && /^on[A-Z]/.test(n.name.getText()) && !NOT_A_PERSON.test(n.name.getText()) && onScreen) {
        const expr = ts.isPropertyAssignment(n) ? n.initializer : n;
        const text = n.parent.properties.find((p) => ts.isPropertyAssignment(p) && /^(label|title|text|name)$/.test(p.name.getText()) && ts.isStringLiteralLike(p.initializer));
        take(n, expr, n.name.getText(), text?.initializer.text.slice(0, 60) ?? null, 'object');
      } else if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'addEventListener' && n.arguments[1] && ts.isStringLiteralLike(n.arguments[0]) && /^(click|submit|change|input|keydown|keyup|keypress|pointerdown|pointerup|mousedown|mouseup|touchstart|touchend|paste|drop|dblclick)$/.test(n.arguments[0].text)) take(n, n.arguments[1], n.arguments[0].text, null, short(n.expression.expression, 30));
    });
    counted.set(f, n1);
  }
  function direct(calls) {
    const links = [];
    const outside = [];
    for (const c of calls) {
      const m = matchCall(c);
      if (m.outside) { outside.push(m.outside); continue; }
      const what = `${c.methods.join('|')} ${c.parts.map((p) => p.s ?? '*').join('')}`;
      links.push({ key: what, to: 'API', api: m.api?.name ?? null, call: what, result: m.api ? (m.guess ? 'best guess' : 'proven') : 'not proven', why: m.guess ?? m.why ?? null, when: null, of: m.api, steps: [place(c.node, what, 'code'), ...(m.api ? [{ name: m.api.name, file: m.api.file, line: m.api.line, text: tree2(m.api.file, m.api.line), by: 'the API' }] : [])] });
    }
    return { links, gaps: [], outside };
  }
  // A component that takes its function under another name (save, action): the places that give it.
  for (let before = -1; before !== isTaken.size; ) {
    before = isTaken.size;
    for (const [fn, list] of wanted) for (const u of usedIn.get(fn) ?? []) for (const a of u.attributes.properties) if (ts.isJsxAttribute(a) && list.has(a.name.getText()) && a.initializer && ts.isJsxExpression(a.initializer) && a.initializer.expression && !isTaken.has(a)) { isTaken.add(a); take(a, a.initializer.expression, a.name.getText(), labelOf(u), u.tagName.getText()); }
  }
  // What a part of a screen loads when it is shown.
  for (const f of live) if (/\.[jt]sx$/.test(f)) visit(tree(f), (n) => {
    if (!isFn(n) || !n.body || !returnsOf(n).some((r) => /^\(?\s*</.test(r.getText()))) return;
    const name = n.name?.getText() ?? (ts.isVariableDeclaration(n.parent) ? n.parent.name.getText() : ts.isCallExpression(n.parent) && ts.isVariableDeclaration(n.parent.parent) ? n.parent.parent.name.getText() : null);
    if (!name || !/^[A-Z]/.test(name)) return;
    const hooks = [];
    const walk = (x) => {
      if (x !== n.body && isFn(x)) return;
      if (ts.isCallExpression(x) && /(^|\.)use[A-Z]\w*$/.test(x.expression.getText())) hooks.push(x);
      ts.forEachChild(x, walk);
    };
    walk(n.body);
    if (!hooks.length) return;
    opening = true;
    const r = loads(hooks);
    opening = false;
    if (r.links.some((l) => l.to !== 'this device')) finish({ file: f, line: lineOf(n) + 1, event: 'shown', element: name, label: null }, r, n);
  });
  function loads(hooks) {
    const all = { links: [], gaps: [], outside: [] };
    const starts = [];
    for (const h of hooks) {
      const last = h.expression.getText().split('.').pop();
      if (/^use(Effect|LayoutEffect|InsertionEffect)$/.test(last)) { for (const e of h.arguments[0] ? look(h.arguments[0]) : []) if (e.node && isFn(e.node)) starts.push({ fn: e.node, env: e.env }); } else if (!/^use(State|Ref|Memo|Callback|Reducer|Context|Id|Transition|Router|Params|SearchParams|Pathname|Form|Theme|Mutation|LazyQuery|SWRMutation|Utils|Context|Translation|Translations)$/.test(last)) starts.push({ hook: h });
    }
    for (const s of starts) {
      const r = follow(s.fn ? [s] : [{ fn: { body: s.hook, parameters: [], getSourceFile: () => s.hook.getSourceFile(), getStart: (x) => s.hook.getStart(x), pos: s.hook.pos, kind: 0 } }]);
      for (const l of r.links) if (!all.links.some((x) => x.key === l.key)) all.links.push(l);
      all.gaps.push(...r.gaps);
      all.outside.push(...r.outside);
    }
    return { ...all, outside: [...new Set(all.outside)] };
  }

  // ---------- the second count, in another way: the text without comments ----------
  const differ = [];
  for (const f of live) {
    const { code: text } = readable(tree(f).text, false);
    const n2 = (text.match(/(?<![\w$.])on[A-Z]\w*\s*=\s*(?:\{|["'])/g) ?? []).length;
    if (n2 !== counted.get(f)) differ.push({ file: f, structure: counted.get(f), text: n2 });
  }
  // Pages this script cannot follow. Their actions are counted, never left out in silence.
  const notFollowed = [];
  for (const f of map.files) {
    if (f.not_read || TEST.test(f.path) || !/\.(vue|svelte|astro|html?)$/.test(f.path)) continue;
    const text = fs.readFileSync(path.join(project, f.path), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const n = (text.match(f.path.endsWith('.vue') ? /\s(?:@|v-on:)[a-z][\w.:-]*\s*=/g : /\son:?[a-z]+\s*=\s*["'{]/g) ?? []).length;
    if (n) notFollowed.push({ file: f.path, actions: n });
  }
  const outsideIndex = map.files.filter((f) => isCode(f.path) && !TEST.test(f.path) && !at.has(f.path)).map((f) => f.path);

  // ---------- every proven step is opened again ----------
  const guard = loadGuard(project);
  const cache = new Map();
  for (const a of actions) for (const l of a.links) {
    if (l.of) l.of.reached += 1;
    if (l.result !== 'proven') continue;
    const wrong = l.steps.map((s) => (s.text ? checkCode(project, { label: s.name, evidence: { file: s.file, line: s.line, quote: s.text } }, cache, guard) : 'an empty line')).filter(Boolean);
    if (wrong.length) { l.result = 'not proven'; l.why = wrong[0]; }
  }
  for (const a of actions) if (a.links.length && a.result !== 'not connected yet') { a.result = resultOf(a.links, a.gaps); a.goes = goesOf(a.links); }
  // Where most changes on a blockchain are also saved by an API or a database, one that is not saved is worth a look.
  const changes = (a) => a.links.some((l) => l.to === 'blockchain' && l.does === 'changes' && l.result !== 'not proven');
  const saves = (a) => a.links.some((l) => !l.reload && (l.to === 'API' || l.to === 'database') && l.result !== 'not proven');
  const onChain = actions.filter((a) => a.result !== 'not connected yet' && changes(a));
  if (onChain.some(saves)) for (const a of onChain) if (!saves(a)) a.no_copy = true;
  for (const a of actions) for (const l of a.links) delete l.of;
  const order = (x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : x.line - y.line);
  actions.sort(order);
  const all = actions.flatMap((a) => a.links);
  const count = (list, key) => Object.fromEntries(RESULTS.map((k) => [k, list.filter((x) => x[key] === k).length]));
  return {
    totals: { actions: actions.length, results: count(actions, 'result'), goes: Object.fromEntries(PLACES.map((p) => [p, actions.filter((a) => a.goes.includes(p)).length])), no_copy: actions.filter((a) => a.no_copy).length, links: { ...count(all, 'result') }, passed_on: passed.length, not_followed: notFollowed.reduce((n, x) => n + x.actions, 0), apis: apis.length, apis_reached: apis.filter((a) => a.reached).length },
    actions, passed: passed.sort(order), count_differs: differ, not_followed: notFollowed, not_in_index: outsideIndex,
    apis: apis.map(({ node, segments, ...a }) => a).sort(order),
  };
}

const nameOf = (a) => `${a.element ?? ''} ${a.event}${a.label ? ` "${a.label}"` : ''}`.trim();
// What the AI looks at: each place where the script stopped, once, and a random part of what it is sure of. The same code
// gives the same part.
export function listForAI(r, seed = 1) {
  const open = new Map();
  for (const a of r.actions) {
    if (a.result === 'not connected yet') continue;
    const who = { action: nameOf(a), file: a.file, line: a.line };
    for (const l of a.links) if (l.result === 'not proven') { const s = l.steps.at(-1); stop(`${s.file}:${s.line}`, { ...who, stopped_at: `${s.file}:${s.line}`, code: s.text, why: `${l.call}: ${l.why}` }); }
    if (a.result === 'not proven') for (const g of a.gaps) stop(sameAs(g), { ...who, stopped_at: `${g.file}:${g.line}`, code: g.text, why: g.why });
  }
  // One thing that is given to a file is one question, however many buttons use it.
  function sameAs(g) { return / is given from outside/.test(g.why) ? `${g.file} ${g.why}` : `${g.file}:${g.line}`; }
  function stop(key, x) { if (!open.has(key)) open.set(key, { ...x, actions: 0, also_at: [] }); const o = open.get(key); o.actions += 1; if (x.stopped_at !== o.stopped_at && !o.also_at.includes(x.stopped_at)) o.also_at.push(x.stopped_at); }
  let n = seed;
  const next = () => { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; };
  const pick = (list, k) => { const from = [...list]; const out = []; while (out.length < k && from.length) out.push(from.splice(Math.floor(next() * from.length), 1)[0]); return out; };
  const sure = r.actions.flatMap((a) => a.links.filter((l) => l.result === 'proven').map((l) => ({ action: nameOf(a), file: a.file, line: a.line, says: 'proven', goes_to: l.to, api: l.api ?? l.call, steps: l.steps.map((s) => `${s.file}:${s.line} ${s.name}`) })));
  const none = r.actions.filter((a) => a.result === 'only the screen').map((a) => ({ action: nameOf(a), file: a.file, line: a.line, says: 'only the screen' }));
  const places = [...open.values()].sort((a, b) => b.actions - a.actions || (a.stopped_at < b.stopped_at ? -1 : 1));
  return { open: places.map((x, i) => ({ id: `o${i + 1}`, ...x })), sample: [...pick(sure, 12), ...pick(none, 12)].map((x, i) => ({ id: `s${i + 1}`, ...x })) };
}

// The result with what the AI found: for each action, and in the totals. `by_ai`: how many results come from it.
const PER_AGENT = 40;
export function withAI(r, lists, checks, real = () => true) {
  const said = new Map();
  const wrong = new Set(lists.flatMap((l, i) => (checks[i]?.wrong ?? []).filter(real).map((w) => l.sample.find((s) => s.id === w.id)).filter(Boolean).map((s) => `${s.file}:${s.line} ${s.action}`)));
  for (const [i, list] of lists.entries()) for (const x of checks[i]?.answers ?? []) {
    const o = list.open.find((y) => y.id === x.id);
    if (o && (x.result === 'cannot tell' || real(x))) for (const p of [o.stopped_at, ...o.also_at]) said.set(p, x);
  }
  const ai = (p) => { const x = said.get(`${p.file}:${p.line}`); return x ? { ai: { result: x.result, to: PLACES.includes(x.goes_to) ? x.goes_to : null, api: x.api ?? null, why: x.why } } : {}; };
  const totals = { ...r.totals, results: { ...r.totals.results }, goes: { ...r.totals.goes }, by_ai: 0 };
  const actions = r.actions.map((a) => {
    const links = a.links.map((l) => (l.result === 'not proven' ? { ...l, ...ai(l.steps.at(-1)) } : l));
    const gaps = a.gaps.map((g) => ({ ...g, ...ai(g) }));
    const move = (result, more = {}) => { totals.results[a.result] -= 1; totals.results[result] += 1; totals.by_ai += 1; return { ...a, links, gaps, result, by_ai: true, ...more }; };
    if ((a.result === 'proven' || a.result === 'only the screen') && wrong.has(`${a.file}:${a.line} ${nameOf(a)}`)) return move('not proven');
    if (a.result !== 'not proven') return { ...a, links, gaps };
    const open = [...links.filter((l) => l.result === 'not proven'), ...gaps];
    if (!open.length || !open.every((x) => x.ai && x.ai.result !== 'cannot tell')) return { ...a, links, gaps };
    const found = open.map((x) => x.ai.to).filter(Boolean);
    const goes = PLACES.filter((p) => a.goes.includes(p) || found.includes(p));
    for (const p of goes) if (!a.goes.includes(p)) totals.goes[p] += 1;
    if (goes.length || open.some((x) => x.ai.result === 'best guess')) return move('best guess', { goes });
    return move(open.every((x) => x.ai.result === 'not connected yet') ? 'not connected yet' : 'only the screen', { goes });
  });
  return { ...r, totals, actions };
}

// ---------- what the AI said, kept ----------
// button-answers.json is a lasting result: every place the AI answered and every sure answer it tested, each with the code
// it is about. The lists in work/ only carry questions to an agent and its answers back. When that code changes, the entry
// does not count any more and the question is asked again; the new answer takes its place and remembers the old one.
const answersFile = (project) => path.join(folderOf(project), 'button-answers.json');
const placeOf = (at) => at.replace(/:\d+$/, '');
const filesOf = (q) => (q.stopped_at ? [placeOf(q.stopped_at)] : [...new Set([q.file, ...(q.steps ?? []).map((s) => s.match(/^(.*?):\d+ /)[1])])].sort());
export function printOfFiles(project, files) {
  const h = crypto.createHash('sha256');
  try { for (const f of files) h.update(fs.readFileSync(path.join(project, f))); } catch { return null; }
  return h.digest('hex').slice(0, 16);
}
// The same question: word for word, about the same code. The same thing: also when its lines moved or its code changed.
const sameQuestion = (q) => JSON.stringify(q.stopped_at ? [q.stopped_at, q.also_at, q.why, q.code, q.print] : [q.file, q.line, q.action, q.says, q.goes_to, q.api, q.print]);
// The id comes from the question, so a late answer to an older list never lands on another button.
const idOf = (q) => crypto.createHash('sha256').update(sameQuestion(q)).digest('hex').slice(0, 8);
const sameThing = (q) => JSON.stringify(q.stopped_at ? [placeOf(q.stopped_at), q.why, q.code] : [q.file, q.action, q.says]);

export const answersOf = (project) => {
  const prints = new Map();
  const now = (files) => { const k = files.join('\0'); if (!prints.has(k)) prints.set(k, printOfFiles(project, files)); return prints.get(k); };
  return (readJson(answersFile(project)) ?? []).map((a) => ({ ...a, holds: Boolean(a.q.print) && a.q.print === now(filesOf(a.q)) }));
};

// Is every question of a list answered? A late answer to an older list has other ids, so it does not close this one.
export function listAnswered(project, n) {
  try {
    const [list, check] = ['list', 'check'].map((x) => JSON.parse(fs.readFileSync(path.join(folderOf(project), 'work', `actions-${x}-${n}.json`), 'utf8')));
    const [said, tested] = [new Set((check.answers ?? []).map((x) => x.id)), new Set([...(check.checked ?? []), ...(check.wrong ?? []).map((w) => w.id)])];
    return list.open.every((q) => said.has(q.id)) && list.sample.every((q) => tested.has(q.id));
  } catch { return false; }
}

// Takes what the agents wrote so far. It can run again and again: an answer that is kept already changes nothing.
export function keepAnswers(project) {
  const work = path.join(folderOf(project), 'work');
  if (!fs.existsSync(work)) return;
  const kept = answersOf(project);
  const have = new Set(kept.map((a) => sameQuestion(a.q)));
  let more = 0;
  for (const f of fs.readdirSync(work).filter((x) => /^actions-list-\d+\.json$/.test(x))) {
    let list; let check;
    try { [list, check] = [f, f.replace('list', 'check')].map((x) => JSON.parse(fs.readFileSync(path.join(work, x), 'utf8'))); } catch { continue; } // not answered yet
    const wrong = new Map((check.wrong ?? []).map((w) => [w.id, w]));
    const tested = new Set([...(check.checked ?? []), ...wrong.keys()]);
    const said = new Map((check.answers ?? []).map((x) => [x.id, x]));
    const got = [...list.open.filter((q) => said.has(q.id)).map((q) => ({ q, said: said.get(q.id) })), ...list.sample.filter((q) => tested.has(q.id)).map((q) => ({ q, said: { wrong: wrong.get(q.id) ?? null } }))];
    for (const { q, said: answer } of got) {
      if (!q.print || have.has(sameQuestion(q))) continue;
      have.add(sameQuestion(q));
      const old = kept.findIndex((a) => !a.holds && sameThing(a.q) === sameThing(q));
      const before = old < 0 ? null : kept.splice(old, 1)[0];
      kept.push({ q, said: answer, when: new Date().toISOString(), ...(before ? { before: { said: before.said, when: before.when } } : {}), holds: true });
      more += 1;
    }
  }
  if (more) saveJson(answersFile(project), kept.map(({ holds, ...a }) => a));
}

// The buttons with everything the AI said that still holds. real: is the line it gives as proof in the code?
export function withAnswers(r, answers, real) {
  // A test of a sure answer counts as long as the script still says the same about that button.
  // Two buttons without a name can stand on one line: one of them is enough.
  const at = new Map();
  for (const a of r.actions) { const k = `${a.file}:${a.line} ${nameOf(a)}`; at.set(k, [...(at.get(k) ?? []), a]); }
  const stands = (q) => (at.get(`${q.file}:${q.line} ${q.action}`) ?? []).some((a) => (q.says === 'proven' ? a.links.some((l) => l.result === 'proven' && l.to === q.goes_to && (l.api ?? l.call) === q.api) : a.result === q.says));
  const now = answers.filter((a) => a.holds && (a.q.stopped_at || stands(a.q))).map((a, i) => ({ ...a, q: { ...a.q, id: `a${i}` } }));
  const [open, sample] = [now.filter((a) => a.q.stopped_at), now.filter((a) => !a.q.stopped_at)];
  const wrong = sample.filter((a) => a.said.wrong && real(a.said.wrong));
  const all = withAI(r, [{ open: open.map((a) => a.q), sample: sample.map((a) => a.q) }], [{ answers: open.map((a) => ({ ...a.said, id: a.q.id })), wrong: wrong.map((a) => ({ ...a.said.wrong, id: a.q.id })) }], real);
  return { ...all, checked: now.length ? { places: open.length, of: Math.max(open.length, listForAI(r).open.length), sample: sample.length, wrong: wrong.map(({ q, said }) => ({ file: q.file, line: q.line, action: q.action, said: q.says, truth: said.wrong.truth })) } : null };
}

export async function writeActions(project, map, inventory) {
  const r = await traceActions(project, map, inventory);
  if (!r) return null;
  const work = path.join(folderOf(project), 'work');
  keepAnswers(project);
  const have = new Set(answersOf(project).filter((a) => a.holds).map((a) => sameQuestion(a.q)));
  // Every open place goes to an AI, in groups. The part of the sure answers is tested by the first one. What was answered
  // about the same code is not asked again.
  const { open: all, sample: part } = listForAI(r, r.actions.length + 1);
  const [open, sample] = [all, part].map((list) => list.map((q) => ({ ...q, print: printOfFiles(project, filesOf(q)) })).filter((q) => !have.has(sameQuestion(q))).map((q) => ({ ...q, id: idOf(q) })).filter((q, i, l) => l.findIndex((x) => x.id === q.id) === i));
  if (fs.existsSync(work)) for (const f of fs.readdirSync(work)) if (/^actions-(list|check)(-\d+)?\.json$/.test(f)) fs.rmSync(path.join(work, f));
  for (let i = 0; i * PER_AGENT < Math.max(open.length, sample.length && 1); i += 1) saveJson(path.join(work, `actions-list-${i + 1}.json`), { open: open.slice(i * PER_AGENT, (i + 1) * PER_AGENT), sample: i ? [] : sample });
  saveFile(path.join(folderOf(project), 'actions.json'), `${JSON.stringify(r)}\n`);
  return r;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try {
    if (!process.argv[2]) throw new Error('Usage: actions.js PROJECT');
    const project = fs.realpathSync(process.argv[2]);
    const map = buildMap(project);
    const r = await writeActions(project, map, takeInventory(project, map));
    if (!r) throw new Error('SCIP is not installed or could not read this project, so no action was followed.');
    console.log(JSON.stringify({ ...r.totals, count_differs: r.count_differs.length, not_in_index: r.not_in_index.length }, null, 1));
  } catch (error) { console.error(error.stack); process.exitCode = 1; }
}
