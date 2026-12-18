// Links made through a string name instead of an import: an RPC handler
// registered as 'account-create' and called with send('account-create'), an
// Electron IPC channel, a modal name, a feature flag. Neither side imports the
// other, so only the shared name connects them.
//
// findKeys() reports both sides found in one file:
//   defines - where a name is handled or declared
//   calls   - where a name is used to reach that handler
// Each entry has a `kind`, because the same text can name different things in
// one codebase (a 'duplicate-budget' server call and a 'duplicate-budget'
// modal):
//   call  - RPC / IPC / command handlers   (app.method, ipcMain.handle <- send, invoke)
//   modal - modal registries               (switch/case, modals table  <- pushModal)
//   flag  - feature flags                  (flags table                <- useFeatureFlag)
// The map links a caller to a definer only when kind AND name match, so a
// pattern that over-matches on one side alone creates no link.
//
// Input is comment-stripped code (see source.js), so commented-out calls
// never count.

// A usable name: starts with a letter, at least 3 characters, no spaces.
// Names starting with "/" are URL paths, handled by the route scanner.
// A word all in capitals is a protocol command (Redis INCR, HTTP GET), and a
// BCP 47 tag (en-GB, zh-Hant, es-419) is a locale: neither names a handler.
const KEY = /^[A-Za-z][A-Za-z0-9_.:-]{2,}$/;
const NOT_KEY = /^(?:[A-Z]+|[a-z]{2,3}(?:-[A-Z][a-z]{3}|-[A-Z]{2}|-\d{3})+)$/;
const isKey = (k) => KEY.test(k) && !NOT_KEY.test(k);

const STR = `(['"\`])([^'"\`\\n]+)\\1`;

// ---------- defines ----------

// Registration calls: app.method('x', fn), ipcMain.handle('x', fn),
// registerHandler('x', fn). `.on(` is left to the events scanner.
const REGISTER = new RegExp(
  `(?:\\.|\\b)(?:method|handle|handleOnce|registerHandler|addHandler|registerCommand|registerMethod)\\s*\\(\\s*${STR}\\s*,`,
  'g',
);

// Assignment into a handler table: handlers['x'] = fn
const HANDLER_ASSIGN = new RegExp(`\\b[A-Za-z_$]*[Hh]andlers\\s*\\[\\s*${STR}\\s*\\]\\s*=(?!=)`, 'g');

// Object literal assigned to a variable whose name says it is a table of
// named things: handlers, modals, registry, flags, commands.
const TABLE_VAR = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;{]+)?=\s*\{/g;
const TABLE_NAME = /handlers|modals|registry|flag|commands/i;
const tableKind = (name) => (/flag/i.test(name) ? 'flag' : /modal/i.test(name) ? 'modal' : 'call');

// `case 'x':` inside a switch on something name-like: switch (name),
// switch (modal.name), switch (action.type). Only a switch with many string
// cases counts as a registry: small menu handlers also switch on `name`
// (case 'transfer': ...) and would otherwise claim to handle a modal.
const SWITCH = /\bswitch\s*\(([^)]*)\)\s*\{/g;
const SWITCH_ON = /\b(?:name|type|modal|kind|command|method|channel)\b/i;
export const MIN_REGISTRY_CASES = 8;
const CASE = new RegExp(`\\bcase\\s+${STR}\\s*:`, 'g');

// ---------- calls ----------

// send('x'), invoke('x'), ipcRenderer.invoke('x'), rpc('x'), sendCommand('x').
const CALL = new RegExp(
  `(?:\\.|\\b)(?:send|invoke|call|request|rpc|sendCommand|runHandler|executeCommand)\\s*\\(\\s*${STR}`,
  'g',
);

// Feature flags: useFeatureFlag('x'), isFeatureEnabled('x').
const FLAG_CALL = new RegExp(
  `\\b(?:useFeatureFlag|isFeatureEnabled|getFeatureFlag|isFlagEnabled)\\s*\\(\\s*${STR}`,
  'g',
);

// Modals: pushModal('x') or pushModal({ modal: { name: 'x' } }).
const MODAL_OPEN = /\b(?:pushModal|openModal|showModal|replaceModal)\s*\(/g;
const NAME_PROP = new RegExp(`\\bname\\s*:\\s*${STR}`, 'g');
const FIRST_ARG_STR = new RegExp(`^\\s*${STR}`);

export function findKeys(code, lineOf) {
  const defines = [];
  const calls = [];
  const def = (kind, key, offset) => {
    if (isKey(key)) defines.push({ kind, key, line: lineOf(offset) });
  };
  const use = (kind, key, offset) => {
    if (isKey(key)) calls.push({ kind, key, line: lineOf(offset) });
  };
  let m;

  REGISTER.lastIndex = 0;
  while ((m = REGISTER.exec(code))) def('call', m[2], m.index);

  HANDLER_ASSIGN.lastIndex = 0;
  while ((m = HANDLER_ASSIGN.exec(code))) def('call', m[2], m.index);

  TABLE_VAR.lastIndex = 0;
  while ((m = TABLE_VAR.exec(code))) {
    if (!TABLE_NAME.test(m[1])) continue;
    const open = m.index + m[0].length - 1;
    const kind = tableKind(m[1]);
    for (const k of topLevelKeys(code, open)) def(kind, k.key, k.offset);
  }

  SWITCH.lastIndex = 0;
  while ((m = SWITCH.exec(code))) {
    if (!SWITCH_ON.test(m[1])) continue;
    const open = m.index + m[0].length - 1;
    const close = matchBrace(code, open);
    const body = code.slice(open, close);
    // Only cases of this switch, not of a nested one.
    const cases = casesAtDepth(body);
    if (cases.length < MIN_REGISTRY_CASES) continue;
    // A registry of modals when the switch or the code just before it says so.
    const before = code.slice(Math.max(0, m.index - 400), m.index + m[0].length);
    const kind = /modal/i.test(before) ? 'modal' : 'call';
    for (const c of cases) def(kind, c.key, open + c.offset);
  }

  CALL.lastIndex = 0;
  while ((m = CALL.exec(code))) use('call', m[2], m.index);

  FLAG_CALL.lastIndex = 0;
  while ((m = FLAG_CALL.exec(code))) use('flag', m[2], m.index);

  MODAL_OPEN.lastIndex = 0;
  while ((m = MODAL_OPEN.exec(code))) {
    const start = m.index + m[0].length;
    const end = matchParen(code, start - 1);
    const args = code.slice(start, end);
    const first = FIRST_ARG_STR.exec(args);
    if (first) {
      use('modal', first[2], start);
      continue;
    }
    NAME_PROP.lastIndex = 0;
    const n = NAME_PROP.exec(args);
    if (n) use('modal', n[2], start + n.index);
  }

  return { defines: dedupe(defines), calls: dedupe(calls) };
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((x) => {
    const k = `${x.kind}\0${x.key}\0${x.line}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Index just past a quoted string starting at i (code[i] is the quote).
function skipString(code, i) {
  const q = code[i];
  i++;
  while (i < code.length && code[i] !== q) i += code[i] === '\\' ? 2 : 1;
  return i + 1;
}

function matchPair(code, open, o, c) {
  let depth = 0;
  for (let i = open; i < code.length; ) {
    const ch = code[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipString(code, i);
      continue;
    }
    if (ch === o) depth++;
    else if (ch === c) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return code.length;
}

const matchBrace = (code, open) => matchPair(code, open, '{', '}');
const matchParen = (code, open) => matchPair(code, open, '(', ')');

// Keys directly inside the object literal that opens at `open`:
// { 'a-b': 1, c: 2, nested: { d: 3 } } -> a-b, c, nested
function topLevelKeys(code, open) {
  const close = matchBrace(code, open);
  const keys = [];
  let depth = 0;
  let expectKey = true;
  for (let i = open; i < close; ) {
    const ch = code[i];
    if (ch === '{' || ch === '[' || ch === '(') {
      depth++;
      if (depth === 1) expectKey = true;
      i++;
      continue;
    }
    if (ch === '}' || ch === ']' || ch === ')') {
      depth--;
      i++;
      continue;
    }
    if (depth === 1 && ch === ',') {
      expectKey = true;
      i++;
      continue;
    }
    if (depth === 1 && expectKey && /\s/.test(ch)) {
      i++;
      continue;
    }
    if (depth === 1 && expectKey) {
      expectKey = false;
      const rest = code.slice(i, i + 200);
      const km = /^(?:(['"])([^'"\n]+)\1|([A-Za-z_$][\w$]*))\s*:/.exec(rest);
      if (km) keys.push({ key: km[2] ?? km[3], offset: i });
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipString(code, i);
      continue;
    }
    i++;
  }
  return keys;
}

// `case 'x':` at the top level of a switch body (body starts with "{").
function casesAtDepth(body) {
  const out = [];
  let depth = 0;
  for (let i = 0; i < body.length; ) {
    const ch = body[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipString(body, i);
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (depth === 1 && body.startsWith('case', i)) {
      CASE.lastIndex = i;
      const m = CASE.exec(body);
      if (m && m.index === i) {
        out.push({ key: m[2], offset: i });
        i = CASE.lastIndex;
        continue;
      }
    }
    i++;
  }
  return out;
}
