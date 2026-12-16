// Strict-subset readers for YAML (pnpm-workspace.yaml, catalog-info.yaml) and
// TOML (Cargo.toml, pyproject.toml). Input outside the subset throws Unread
// with its line, so the caller reports the file as unread instead of guessing.
//
// YAML: block mappings and sequences, one-line plain/quoted scalars, one-line
// flow collections of scalars, "|" and ">" block scalars, "---" documents.
// Not read: anchors, aliases, tags, directives, complex keys, multi-line
// plain scalars, nested flow collections, tab indentation.
// TOML: tables, arrays of tables, bare/quoted/dotted keys, strings (also
// multi-line), numbers, booleans, dates (as text), arrays, inline tables.
// Not read: a key defined twice, anything that does not parse.

export class Unread extends Error {
  constructor(line, reason) {
    super(`line ${line}: ${reason}`);
    this.line = line;
    this.reason = reason;
  }
}

// Removes a comment that starts outside quotes. Returns the text before it.
function stripComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) {
        if (quote === "'" && text[i + 1] === "'") i++;
        else quote = null;
      } else if (c === '\\' && quote === '"') i++;
    } else if ((c === '"' || c === "'") && (i === 0 || /[\s\[{,:-]/.test(text[i - 1]))) {
      quote = c;
    } else if (c === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
      return text.slice(0, i);
    }
  }
  return text;
}

export function parseYamlDocuments(text) {
  const raw = text.replace(/\r\n?/g, '\n').split('\n');
  const docs = [];
  let cur = [];
  const flush = () => {
    if (cur.some((l) => l.content !== null)) docs.push(cur);
    cur = [];
  };
  raw.forEach((line, i) => {
    const n = i + 1;
    if (/^%/.test(line)) throw new Unread(n, 'YAML directives are not read');
    if (/^---(\s|$)/.test(line)) {
      flush();
      const rest = stripComment(line.slice(3)).trim();
      if (rest) throw new Unread(n, 'content on the "---" line is not read');
      return;
    }
    if (/^\.\.\.(\s|$)/.test(line)) {
      flush();
      return;
    }
    const lead = /^[ \t]*/.exec(line)[0];
    const body = stripComment(line).replace(/\s+$/, '');
    if (!body.trim()) {
      cur.push({ n, raw: line, indent: lead.length, content: null });
      return;
    }
    if (lead.includes('\t')) throw new Unread(n, 'tabs used for indentation');
    cur.push({ n, raw: line, indent: lead.length, content: body.slice(lead.length) });
  });
  flush();
  return docs.map(parseDocument);
}

function parseDocument(lines) {
  const ctx = { lines, i: 0 };
  const value = parseNode(ctx, 0);
  skipBlank(ctx);
  if (ctx.i < lines.length) throw new Unread(lines[ctx.i].n, 'unexpected indentation');
  return value;
}

function skipBlank(ctx) {
  while (ctx.i < ctx.lines.length && ctx.lines[ctx.i].content === null) ctx.i++;
}

function isSeqLine(content) {
  return content === '-' || content.startsWith('- ');
}

function parseNode(ctx, minIndent) {
  skipBlank(ctx);
  if (ctx.i >= ctx.lines.length) return null;
  const line = ctx.lines[ctx.i];
  if (line.indent < minIndent) return null;
  if (line.content.startsWith('? ')) throw new Unread(line.n, 'complex keys are not read');
  if (isSeqLine(line.content)) return parseSeq(ctx, line.indent);
  if (keyOf(line.content)) return parseMap(ctx, line.indent);
  // A lone scalar document.
  ctx.i++;
  return scalar(line.content, line.n);
}

function parseSeq(ctx, indent) {
  const out = [];
  for (;;) {
    skipBlank(ctx);
    if (ctx.i >= ctx.lines.length) break;
    const line = ctx.lines[ctx.i];
    if (line.indent < indent) break;
    if (line.indent > indent) throw new Unread(line.n, 'unexpected indentation');
    if (!isSeqLine(line.content)) break;
    const rest = line.content.slice(1);
    const after = rest.replace(/^ +/, '');
    if (!after) {
      ctx.i++;
      out.push(parseNode(ctx, indent + 1));
      continue;
    }
    const col = indent + 1 + (rest.length - after.length);
    if (isSeqLine(after) || keyOf(after)) {
      // "- key: value" or "- - x": the item is a block starting at this column.
      ctx.lines[ctx.i] = { ...line, indent: col, content: after };
      out.push(parseNode(ctx, col));
      continue;
    }
    ctx.i++;
    out.push(inlineValue(ctx, after, line, indent));
  }
  return out;
}

const KEY = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^\s#'"{}\[\],&*!|>%@`?-][^:]*?|-[^\s:][^:]*?))\s*:(?:\s+(.*)|$)/;

function keyOf(content) {
  if (content.startsWith('? ')) return null;
  const m = KEY.exec(content);
  if (!m) return null;
  const key = m[1] !== undefined ? unescapeDouble(m[1]) : m[2] !== undefined ? m[2].replace(/''/g, "'") : m[3];
  return { key, rest: m[4] === undefined ? '' : m[4] };
}

function parseMap(ctx, indent) {
  const out = {};
  for (;;) {
    skipBlank(ctx);
    if (ctx.i >= ctx.lines.length) break;
    const line = ctx.lines[ctx.i];
    if (line.indent < indent) break;
    if (line.indent > indent) throw new Unread(line.n, 'unexpected indentation (a plain value over several lines?)');
    if (line.content.startsWith('? ')) throw new Unread(line.n, 'complex keys are not read');
    if (isSeqLine(line.content)) break;
    const kv = keyOf(line.content);
    if (!kv) throw new Unread(line.n, `not a "key: value" line`);
    ctx.i++;
    if (kv.rest === '') {
      skipBlank(ctx);
      const next = ctx.lines[ctx.i];
      if (next && next.indent === indent && isSeqLine(next.content)) out[kv.key] = parseSeq(ctx, indent);
      else out[kv.key] = parseNode(ctx, indent + 1);
    } else {
      out[kv.key] = inlineValue(ctx, kv.rest, line, indent);
    }
  }
  return out;
}

// A value written after "key:" or "- ": a scalar, a flow collection or a block scalar.
function inlineValue(ctx, text, line, indent) {
  const t = text.trim();
  if (/^[|>][-+0-9]*$/.test(t)) return blockScalar(ctx, t, indent);
  const v = scalar(t, line.n);
  // A plain scalar continued on the next, more indented line is not read.
  const next = ctx.lines[ctx.i];
  if (next && next.content !== null && next.indent > indent && !isSeqLine(next.content) && !keyOf(next.content)) {
    throw new Unread(next.n, 'a value spread over several lines is not read');
  }
  return v;
}

function blockScalar(ctx, header, indent) {
  const folded = header[0] === '>';
  const parts = [];
  let blockIndent = null;
  while (ctx.i < ctx.lines.length) {
    const l = ctx.lines[ctx.i];
    if (l.content === null) {
      parts.push('');
      ctx.i++;
      continue;
    }
    if (l.indent <= indent) break;
    if (blockIndent === null) blockIndent = l.indent;
    if (l.indent < blockIndent) break;
    parts.push(l.raw.slice(blockIndent));
    ctx.i++;
  }
  while (parts.length && parts[parts.length - 1] === '') parts.pop();
  return folded ? parts.join(' ') + '\n' : parts.join('\n') + '\n';
}

function unescapeDouble(s) {
  return s.replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t', '"': '"', '\\': '\\', '/': '/' })[c] ?? c);
}

function scalar(t, n) {
  if (!t) return null;
  const c = t[0];
  if (c === '&' || c === '*') throw new Unread(n, 'anchors and aliases are not read');
  if (c === '!') throw new Unread(n, 'tags are not read');
  if (c === '"') {
    const m = /^"((?:[^"\\]|\\.)*)"$/.exec(t);
    if (!m) throw new Unread(n, 'a quoted value must end on the same line');
    return unescapeDouble(m[1]);
  }
  if (c === "'") {
    const m = /^'((?:[^']|'')*)'$/.exec(t);
    if (!m) throw new Unread(n, 'a quoted value must end on the same line');
    return m[1].replace(/''/g, "'");
  }
  if (c === '[') return flow(t, n, '[', ']');
  if (c === '{') return flow(t, n, '{', '}');
  if (c === '|' || c === '>' || c === '%' || c === '@' || c === '`') throw new Unread(n, `a value starting with "${c}" is not read`);
  if (t === 'null' || t === '~') return null;
  if (t === 'true') return true;
  if (t === 'false') return false;
  return t;
}

function splitFlow(inner, n) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"') cur += inner[++i] ?? '';
    } else if (c === '"' || c === "'") {
      quote = c;
      cur += c;
    } else if (c === '[' || c === '{' || c === ']' || c === '}') {
      throw new Unread(n, 'nested flow collections are not read');
    } else if (c === ',') {
      parts.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  if (quote) throw new Unread(n, 'a quoted value must end on the same line');
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function flow(t, n, open, close) {
  if (!t.endsWith(close)) throw new Unread(n, 'a flow collection must end on the same line');
  const parts = splitFlow(t.slice(1, -1), n);
  if (open === '[') return parts.map((p) => scalar(p, n));
  const out = {};
  for (const p of parts) {
    const kv = keyOf(p);
    if (!kv) throw new Unread(n, 'not a "key: value" pair in a flow mapping');
    out[kv.key] = scalar(kv.rest.trim(), n);
  }
  return out;
}




export function parseToml(text) {
  const src = text.replace(/\r\n?/g, '\n');
  let i = 0;
  const lineAt = (p) => src.slice(0, p).split('\n').length;
  const fail = (reason, p = i) => {
    throw new Unread(lineAt(p), reason);
  };
  const root = {};
  let current = root;

  const ws = () => {
    while (src[i] === ' ' || src[i] === '\t') i++;
  };
  // Spaces, newlines and comments (inside arrays).
  const wsAll = () => {
    for (;;) {
      ws();
      if (src[i] === '#') while (i < src.length && src[i] !== '\n') i++;
      else if (src[i] === '\n') i++;
      else break;
    }
  };
  const endOfLine = () => {
    ws();
    if (src[i] === '#') while (i < src.length && src[i] !== '\n') i++;
    if (i < src.length && src[i] !== '\n') fail('unexpected text after a value');
  };

  const basicString = () => {
    // at opening quote
    if (src.startsWith('"""', i)) {
      i += 3;
      if (src[i] === '\n') i++;
      const end = src.indexOf('"""', i);
      if (end === -1) fail('a multi-line string never ends');
      const raw = src.slice(i, end);
      i = end + 3;
      return unescape(raw.replace(/\\\n\s*/g, ''));
    }
    i++;
    let out = '';
    while (i < src.length && src[i] !== '"') {
      if (src[i] === '\n') fail('a string must end on the same line');
      if (src[i] === '\\') {
        out += src.slice(i, i + 2);
        i += 2;
      } else out += src[i++];
    }
    if (src[i] !== '"') fail('a string never ends');
    i++;
    return unescape(out);
  };
  const literalString = () => {
    if (src.startsWith("'''", i)) {
      i += 3;
      if (src[i] === '\n') i++;
      const end = src.indexOf("'''", i);
      if (end === -1) fail('a multi-line string never ends');
      const raw = src.slice(i, end);
      i = end + 3;
      return raw;
    }
    const end = src.indexOf("'", i + 1);
    const nl = src.indexOf('\n', i + 1);
    if (end === -1 || (nl !== -1 && nl < end)) fail('a string must end on the same line');
    const s = src.slice(i + 1, end);
    i = end + 1;
    return s;
  };
  const unescape = (s) =>
    s.replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (_, c) => {
      if (c[0] === 'u' || c[0] === 'U') return String.fromCodePoint(parseInt(c.slice(1), 16));
      const map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\' };
      if (!(c in map)) fail(`unknown escape "\\${c}"`);
      return map[c];
    });

  const key = () => {
    const parts = [];
    for (;;) {
      ws();
      if (src[i] === '"') parts.push(basicString());
      else if (src[i] === "'") parts.push(literalString());
      else {
        const m = /^[A-Za-z0-9_-]+/.exec(src.slice(i, i + 200));
        if (!m) fail('expected a key');
        parts.push(m[0]);
        i += m[0].length;
      }
      ws();
      if (src[i] === '.') {
        i++;
        continue;
      }
      return parts;
    }
  };

  const value = () => {
    const c = src[i];
    if (c === '"') return basicString();
    if (c === "'") return literalString();
    if (c === '[') {
      i++;
      const arr = [];
      for (;;) {
        wsAll();
        if (src[i] === ']') {
          i++;
          return arr;
        }
        arr.push(value());
        wsAll();
        if (src[i] === ',') {
          i++;
          continue;
        }
        if (src[i] === ']') {
          i++;
          return arr;
        }
        fail('expected "," or "]" in an array');
      }
    }
    if (c === '{') {
      i++;
      const obj = {};
      ws();
      if (src[i] === '}') {
        i++;
        return obj;
      }
      for (;;) {
        const k = key();
        if (src[i] !== '=') fail('expected "=" in an inline table');
        i++;
        ws();
        assign(obj, k, value());
        ws();
        if (src[i] === ',') {
          i++;
          continue;
        }
        if (src[i] === '}') {
          i++;
          return obj;
        }
        fail('expected "," or "}" in an inline table');
      }
    }
    const m = /^[A-Za-z0-9_+\-.:]+(?: [0-9][0-9:.+\-Z]*)?/.exec(src.slice(i, i + 100));
    if (!m) fail('a value that is not read');
    i += m[0].length;
    const t = m[0];
    if (t === 'true') return true;
    if (t === 'false') return false;
    if (/^[+-]?\d[\d_]*$/.test(t)) return Number(t.replace(/_/g, ''));
    if (/^[+-]?(\d[\d_]*)(\.\d[\d_]*)?([eE][+-]?\d+)?$/.test(t)) return Number(t.replace(/_/g, ''));
    if (/^\d{4}-\d{2}-\d{2}|^\d{2}:\d{2}/.test(t) || /^[+-]?(inf|nan)$/.test(t) || /^0[xob]/.test(t)) return t;
    fail(`a value that is not read ("${t}")`);
  };

  const assign = (obj, parts, v) => {
    let o = obj;
    for (const p of parts.slice(0, -1)) {
      if (o[p] === undefined) o[p] = {};
      else if (typeof o[p] !== 'object' || Array.isArray(o[p])) fail(`key "${p}" is defined twice`);
      o = o[p];
    }
    const last = parts[parts.length - 1];
    if (Object.hasOwn(o, last)) fail(`key "${parts.join('.')}" is defined twice`);
    o[last] = v;
  };

  const table = (parts, isArray) => {
    let o = root;
    parts.forEach((p, idx) => {
      const lastPart = idx === parts.length - 1;
      if (lastPart && isArray) {
        if (o[p] === undefined) o[p] = [];
        if (!Array.isArray(o[p])) fail(`"${parts.join('.')}" is both a table and an array of tables`);
        const t = {};
        o[p].push(t);
        o = t;
        return;
      }
      if (o[p] === undefined) o[p] = {};
      o = Array.isArray(o[p]) ? o[p][o[p].length - 1] : o[p];
      if (typeof o !== 'object' || o === null) fail(`"${parts.join('.')}" is not a table`);
    });
    return o;
  };

  for (;;) {
    wsAll();
    if (i >= src.length) break;
    if (src[i] === '[') {
      const isArray = src[i + 1] === '[';
      i += isArray ? 2 : 1;
      const parts = key();
      if (isArray ? !src.startsWith(']]', i) : src[i] !== ']') fail('a table header must end with "]"');
      i += isArray ? 2 : 1;
      current = table(parts, isArray);
      endOfLine();
      continue;
    }
    const parts = key();
    if (src[i] !== '=') fail('expected "key = value"');
    i++;
    ws();
    assign(current, parts, value());
    endOfLine();
  }
  return root;
}
