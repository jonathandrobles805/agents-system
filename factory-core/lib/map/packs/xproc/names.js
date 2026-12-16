// How xproc reads one file and names things in it without a parser: where an
// imported name really comes from (through re-exports), what a constant or
// enum member holds, and which names are parameters (a name passed in from a
// caller, not known at this site).

import { findStringConstants, matchParen } from '../../extract.js';

const RESERVED = new Set(['if', 'for', 'while', 'switch', 'catch', 'with', 'return', 'function', 'typeof', 'await', 'new', 'else', 'do', 'try', 'super']);
const ID = '[A-Za-z_$][\\w$]*';

// Cached views of each file. `ctx.code` is the comment-stripped text the core saw.
export function sources(ctx, importsOf) {
  const memo = new Map();
  const src = (file) => {
    if (memo.has(file)) return memo.get(file);
    const code = ctx.code(file);
    let s = null;
    if (code !== null) {
      // Each view is built on first use: most files are only searched, never resolved.
      const lazy = {};
      const once = (k, fn) => () => (k in lazy ? lazy[k] : (lazy[k] = fn()));
      const reexports = once('reexports', () => [...code.matchAll(/\bexport\s+(?:type\s+)?(?:\{([^}]*)\}|\*)\s*from\s*(['"])([^'"]+)\2/g)].map((m) => {
        const names = new Map();
        for (const part of (m[1] ?? '').split(',')) {
          const [orig, local] = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).map((x) => x.trim());
          if (orig) names.set(local || orig, orig);
        }
        return { star: m[1] === undefined, names, spec: m[3] };
      }));
      const enums = once('enums', () => new Map([...code.matchAll(new RegExp(`\\benum\\s+(${ID})\\s*\\{([^}]*)\\}`, 'g'))].map((m) => [m[1], new Map([...m[2].matchAll(new RegExp(`(${ID})\\s*=\\s*(['"])([^'"]*)\\2`, 'g'))].map((e) => [e[1], e[3]]))])));
      const consts = once('consts', () => findStringConstants(code));
      const params = once('params', () => paramNames(code));
      s = {
        // The core's import table; its type-only imports name contracts, so they count here.
        file, code, lineOf: ctx.lineOf(file), imports: ctx.imports(file),
        get reexports() { return reexports(); }, get enums() { return enums(); },
        get consts() { return consts(); }, get params() { return params(); },
      };
    }
    memo.set(file, s);
    return s;
  };

  // Where `name`, as seen in `file`, is defined: { file, name }. Results are
  // kept (depth only stops import cycles), so each chain is walked once.
  const keep = (memo, fn) => (file, name, depth = 0) => {
    const key = `${file}\0${name}`;
    if (!memo.has(key)) memo.set(key, fn(file, name, depth));
    return memo.get(key);
  };
  const origin = keep(new Map(), (file, name, depth) => {
    const s = src(file);
    const imp = s?.imports.get(name);
    if (!imp || depth > 5) return { file, name };
    for (const t of ctx.resolve(file, imp.spec)) if (src(t)) return exportOrigin(t, imp.imported, depth + 1);
    return { file, name, external: imp.spec };
  });
  const exportOrigin = keep(new Map(), (file, exported, depth) => {
    const s = src(file);
    if (depth > 5) return { file, name: exported };
    for (const r of s.reexports) {
      const orig = r.star ? exported : r.names.get(exported);
      if (orig === undefined || (r.star && exported === 'default')) continue;
      for (const t of ctx.resolve(file, r.spec)) {
        if (!src(t)) continue;
        const o = exportOrigin(t, orig, depth + 1);
        if (!r.star || declares(o.file, o.name)) return o;
      }
    }
    if (exported === 'default') {
      const d = new RegExp(`\\bexport\\s+default\\s+(?:class\\s+|function\\s+)?(${ID})`).exec(s.code);
      return d ? origin(file, d[1], depth + 1) : { file, name: 'default' };
    }
    return origin(file, exported, depth + 1);
  });
  const declared = new Map();
  const declares = (file, name) => {
    if (!declared.has(file)) declared.set(file, new Set([...(src(file)?.code || '').matchAll(/\b(?:const|let|var|function|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1])));
    return declared.get(file).has(name);
  };

  // Whether an import of `file` can name something defined in `targets`:
  // it imports one of them, directly or through re-exporting files.
  const reached = new WeakMap();
  const reaches = (file, targets, depth = 0) => {
    const memo = reached.get(targets) || reached.set(targets, new Map()).get(targets);
    if (!memo.has(file)) memo.set(file, targets.has(file) || (depth < 4 && importsOf(file).some((t) => targets.has(t) || (src(t)?.reexports.length && reaches(t, targets, depth + 1)))));
    return memo.get(file);
  };

  // Names that re-exports make up (`export { default as x } from`): an import
  // of one of these may still name a definition with another name.
  let aliases;
  const reexported = () => (aliases ||= new Set(ctx.files.flatMap((f) => (memo.get(f)?.reexports || []).flatMap((r) => [...r.names].filter(([a, o]) => a !== o).map(([a]) => a)))));

  return { src, origin, reaches, reexported };
}

export const esc = (s) => s.replace(/\$/g, '\\$');

// Every parameter name in the file (plain, destructured, defaulted).
function paramNames(code) {
  const out = new Set();
  const add = (list) => {
    for (const p of list.replace(/\([^()]*\)/g, '').replace(/[{}[\]]/g, ',').split(',')) {
      const n = /^\s*(?:\.\.\.)?([A-Za-z_$][\w$]*)/.exec(p.split(/[:=]/)[0]);
      if (n) out.add(n[1]);
    }
  };
  for (const m of code.matchAll(/(?:\bfunction\b\s*[\w$]*\s*|([\w$]+)\s*)(?:<[^()]*?>\s*)?\(((?:[^()]|\([^()]*\))*)\)\s*(?::[^={;]+?)?(=>|\{)/g)) {
    if (m[1] && RESERVED.has(m[1])) continue;
    add(m[2]);
  }
  for (const m of code.matchAll(/(?<![\w$])([A-Za-z_$][\w$]*)\s*=>/g)) out.add(m[1]);
  for (const m of code.matchAll(/(?<![\w$])\(((?:[^()]|\([^()]*\))*)\)\s*(?::[^=>{;]+)?=>/g)) add(m[1]); // `= (a, b) =>`
  return out;
}

// The value of one expression used as a name: a literal, a template with a
// fixed head (`x:${id}` -> "x:*"), a constant, an enum member, or a function
// returning a few literals. Returns { names: [{ name, basis, from? }] } or
// { dynamic: true, param } (param: the parameter's name, when it is one).
export function nameOf(S, file, text, depth = 0) {
  const t = text.trim().replace(/\s+as\s+const$/, '');
  let m;
  // "*" is a wildcard: it takes every name.
  if ((m = /^(['"])((?:\\.|(?!\1).)*)\1$/.exec(t))) return m[2] === '*' ? { dynamic: true } : one(m[2], 'literal');
  if ((m = /^`([^`]*)`$/.exec(t))) {
    const head = m[1].split('${')[0];
    if (!m[1].includes('${')) return one(head, 'literal');
    if (/[A-Za-z0-9]/.test(head)) return one(`${head}*`, 'pattern');
    // `> ${topic}`: a wrapper's framing around a name passed in. With text
    // after it (`${type}-loaded`) the name is built, not passed in.
    const expr = /^\$\{\s*([A-Za-z_$][\w$]*)\s*\}$/.exec(m[1].slice(head.length))?.[1];
    return { dynamic: true, param: !!expr && S.src(file).params.has(expr) && expr };
  }
  if ((m = new RegExp(`^(${ID})$`).exec(t))) {
    const o = S.origin(file, m[1]);
    const v = S.src(o.file)?.consts.get(o.name);
    if (typeof v === 'string' && !v.includes('${')) return one(v, 'constant', o.file !== file ? o.file : undefined);
    const local = new RegExp(`\\b(?:const|let|var)\\s+${esc(m[1])}\\s*(?::[^=]+)?=\\s*([^;\\n]+)`).exec(S.src(o.file)?.code || '');
    if (local && depth < 2 && !/^['"`]/.test(local[1].trim())) {
      const r = nameOf(S, o.file, local[1], depth + 1);
      if (r.names) return r;
    }
    return { dynamic: true, param: S.src(file).params.has(m[1]) && m[1] };
  }
  if ((m = new RegExp(`^(${ID})\\.(${ID})$`).exec(t))) {
    const o = S.origin(file, m[1]);
    const s = S.src(o.file);
    // An enum member, or a key of a constant object (`MESSAGES.READY`).
    let v = s?.enums.get(o.name)?.get(m[2]);
    const obj = v === undefined && constObject(S, file, m[1]);
    if (obj) v = /^(['"])([^'"]*)\1$/.exec(objectFields(obj.text)?.find((f) => f.key === m[2])?.value?.trim().replace(/\s+as\s+const$/, '') || '')?.[2];
    // A member of a package's enum keeps its text (both sides spell it the
    // same); a local property with no constant value (`event.data`) is not a name.
    if (v === undefined && !o.external) return { dynamic: true };
    return one(v ?? t, 'enum', o.file !== file ? o.file : undefined);
  }
  if ((m = new RegExp(`^(${ID})\\(\\s*\\)$`).exec(t))) {
    const o = S.origin(file, m[1]);
    const values = returnedLiterals(S.src(o.file), o.name);
    if (values) return { names: values.map((v) => ({ name: v, basis: 'value-set', from: o.file !== file ? o.file : undefined })) };
  }
  return { dynamic: true };
}
const one = (name, basis, from) => ({ names: [{ name, basis, ...(from ? { from } : {}) }] });

// A function whose every `return` is a string literal, at most 8 of them.
function returnedLiterals(s, name) {
  if (!s) return null;
  const d = new RegExp(`(?:function\\s+${esc(name)}\\s*\\(|\\b(?:const|let)\\s+${esc(name)}\\s*=)`).exec(s.code);
  if (!d) return null;
  const open = s.code.indexOf('{', d.index);
  if (open < 0) return null;
  const body = s.code.slice(open, matchParen(s.code, open));
  const returns = [...body.matchAll(/\breturn\b\s*([^;\n}]*)/g)].map((r) => /^(['"])([^'"]+)\1$/.exec(r[1].trim())?.[2]);
  if (!returns.length || returns.length > 8 || returns.some((r) => !r)) return null;
  return [...new Set(returns)].sort();
}

// The object literal a constant (here or imported) is set to: { file, text }.
function constObject(S, file, name) {
  const o = S.origin(file, name);
  const s = S.src(o.file);
  const d = s && new RegExp(`\\b(?:const|let)\\s+${esc(o.name)}\\s*(?::[^=]+)?=\\s*\\{`).exec(s.code);
  return d ? { file: o.file, text: s.code.slice(d.index + d[0].length - 1, matchParen(s.code, d.index + d[0].length - 1) + 1) } : null;
}

// An object literal's fields with each `...X` of a constant object replaced
// by X's own fields (a later key wins). Each field keeps the file its value
// is read in; a spread of anything else is { spread } and has no fields.
// Null when the text is no object literal.
export function spreadFields(S, file, text, depth = 0) {
  const fields = objectFields(text);
  if (!fields) return null;
  const out = new Map();
  for (const f of fields) {
    const id = f.spread && new RegExp(`^(${ID})$`).exec(f.spread)?.[1];
    const obj = id && depth < 3 && constObject(S, file, id);
    const parts = !f.spread ? [{ ...f, file }] : obj ? spreadFields(S, obj.file, obj.text, depth + 1) : [f];
    for (const p of parts) {
      const k = p.key ?? `\0${out.size}`;
      out.delete(k);
      out.set(k, p);
    }
  }
  return [...out.values()];
}

// Top-level `key: value` pairs (and shorthand keys) of an object literal
// text; a spread `...x` is { spread: 'x' }.
export function objectFields(text) {
  const t = text.trim();
  if (!t.startsWith('{')) return null;
  const out = [];
  const body = t.slice(1, matchParen(t, 0));
  for (const part of splitTop(body)) {
    const spread = /^\s*\.\.\.([\s\S]+)$/.exec(part.text)?.[1].trim();
    if (spread) {
      out.push({ key: null, spread, offset: part.start });
      continue;
    }
    const m = new RegExp(`^(?:(['"])([^'"\\n]+)\\1|(${ID})|\\[\\s*([^\\]]+)\\])\\s*(?::\\s*([\\s\\S]*))?$`).exec(part.text.trim());
    if (m) out.push({ key: m[2] ?? m[3] ?? null, computed: m[4] ?? null, value: m[5] ?? m[3] ?? null, offset: part.start + part.text.length - part.text.trimStart().length });
  }
  return out;
}

// Splits text on commas at depth 0, keeping each part's offset.
function splitTop(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      i = skipQuote(text, i);
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) {
      parts.push({ text: text.slice(start, i), start });
      start = i + 1;
    }
  }
  if (text.slice(start).trim()) parts.push({ text: text.slice(start), start });
  return parts;
}
// Index of the quote closing the string that opens at `i`.
export function skipQuote(text, i) {
  const q = text[i];
  for (let k = i + 1; k < text.length; k++) {
    if (text[k] === '\\') k++;
    else if (text[k] === q) return k;
  }
  return text.length;
}

// Arguments of the call whose "(" is at `open`: [{ text, start }].
export function callArgs(code, open) {
  const close = matchParen(code, open);
  return { args: splitTop(code.slice(open + 1, close)).map((a) => ({ text: a.text.trim(), start: open + 1 + a.start })), close };
}

// The body and first parameter of a listener: inline `(msg) => {...}`, or a
// function named here or imported. `param` is the first parameter's text, so a
// destructured `{ type, data }` stays visible.
export function listenerOf(S, file, text) {
  const t = text.trim();
  if (/^(?:async\s+)?(?:function\b|\(|[A-Za-z_$][\w$]*\s*=>)/.test(t) && !new RegExp(`^${ID}$`).test(t)) return { body: t, param: firstParam(t), file };
  const id = new RegExp(`^(${ID})$`).exec(t);
  if (!id) return null;
  const o = S.origin(file, id[1]);
  const s = S.src(o.file);
  const d = s && new RegExp(`(?:function\\s+${esc(o.name)}\\s*\\(|\\b(?:const|let)\\s+${esc(o.name)}\\s*(?::[^=]+)?=)`).exec(s.code);
  if (!d) return null;
  const open = s.code.indexOf('{', d.index + d[0].length);
  const body = s.code.slice(d.index + d[0].length - (d[0].endsWith('(') ? 1 : 0), open < 0 ? d.index + 400 : matchParen(s.code, open) + 1);
  return { body, param: firstParam(body.trim()), file: o.file };
}

// The first parameter without its type: `msg: { type: string }` is `msg`.
function firstParam(t) {
  const s = t.replace(/^async\s+/, '').replace(/^function\s*[\w$]*\s*/, '');
  const p = s.startsWith('(') ? (splitTop(s.slice(1, matchParen(s, 0)))[0]?.text || '').trim() : s;
  return p.startsWith('{') ? p.slice(0, matchParen(p, 0) + 1) : (new RegExp(`^(${ID})`).exec(p) || [, ''])[1];
}

// The innermost named function (`function f(`, `const f = (...) =>`, a class
// method `private f(` or property `f = (...) =>`) whose body holds position
// `i`: { name, params } (the parameter list text), or null.
const MODIFIERS = '(?:(?:public|private|protected|static|readonly|async|override)\\s+)*';
export function enclosingFunction(code, i) {
  let best = null;
  const re = new RegExp(`(?:\\bfunction\\s*\\*?\\s*(${ID})|\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^=;]+)?=\\s*(?:async\\s*)?(?:function\\b[^(]*)?|^[ \\t]*${MODIFIERS}(${ID})(?:\\s*(?::[^=;\\n]+)?=\\s*(?:async\\s*)?)?)\\s*(?:<[^()]*?>)?\\s*\\(`, 'gm');
  for (const m of code.slice(0, i).matchAll(re)) {
    if (m[3] && RESERVED.has(m[3])) continue;
    const close = matchParen(code, m.index + m[0].length - 1);
    const end = bodyEnd(code, close + 1);
    if (end < 0) continue; // an overload or a call, not a body
    if (end > i) best = { name: m[1] || m[2] || m[3], params: code.slice(m.index + m[0].length, close) };
  }
  return best;
}

// Where a function body starting after its parameters ends: a block, an
// expression, or a chain of arrows (`(a) => (b) => { ... }`); -1 if none.
function bodyEnd(code, j) {
  const head = /^\s*(?::[^{;=]*)?\s*(=>\s*)?/.exec(code.slice(j, j + 300));
  j += head[0].length;
  if (code[j] === '{') return matchParen(code, j);
  if (!head[1]) return -1;
  if (code[j] !== '(') return code.indexOf('\n', j);
  const k = matchParen(code, j);
  return /^\s*(?::[^{;=]*)?\s*=>/.test(code.slice(k + 1, k + 300)) ? bodyEnd(code, k + 1) : k;
}
