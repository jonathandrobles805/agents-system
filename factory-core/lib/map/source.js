// Shared helpers for reading JavaScript/TypeScript source without a parser.
// Comments are blanked out (keeping line numbers) so commented-out code never
// creates a link.

export const CODE_EXT = /\.(?:[cm]?jsx?|[cm]?tsx?|vue|svelte)$/;

export function stripComments(src) {
  const out = src.split('');
  let i = 0;
  const n = src.length;
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  const templateDepth = []; // brace depth at which each open template resumes
  let braces = 0;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      const end = src.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      blank(i, stop);
      i = stop;
    } else if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === '/' && regexCanStart(src, i)) {
      i = skipRegex(src, i + 1);
    } else if (c === "'" || c === '"') {
      i++;
      while (i < n && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
      i++;
    } else if (c === '`') {
      i = skipTemplate(src, i + 1);
      if (i < 0) {
        // Entered a ${ ... } expression: remember where the template resumes.
        i = -i;
        templateDepth.push(braces);
        braces++;
      }
    } else if (c === '{') {
      braces++;
      i++;
    } else if (c === '}') {
      braces--;
      i++;
      if (templateDepth.length && templateDepth[templateDepth.length - 1] === braces) {
        templateDepth.pop();
        const j = skipTemplate(src, i);
        if (j < 0) {
          i = -j;
          templateDepth.push(braces);
          braces++;
        } else {
          i = j;
        }
      }
    } else {
      i++;
    }
  }
  return out.join('');
}

// Scans template text from `i`. Returns the index after the closing backtick,
// or the negative index just after "${" when an expression starts.
function skipTemplate(src, i) {
  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2;
    } else if (src[i] === '`') {
      return i + 1;
    } else if (src[i] === '$' && src[i + 1] === '{') {
      return -(i + 2);
    } else {
      i++;
    }
  }
  return src.length;
}

export function lineIndex(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

// Every string literal with its offset. Template literals come back with each
// ${...} replaced by ":param".
export function stringLiterals(code) {
  const found = [];
  const re = /(['"])((?:\\.|(?!\1)[^\\\n])*)\1|`((?:\\.|[^\\`])*)`/g;
  let m;
  while ((m = re.exec(code))) {
    if (m[3] !== undefined) {
      found.push({ value: m[3].replace(/\$\{[^}]*\}/g, ':param'), offset: m.index, template: true });
    } else {
      found.push({ value: m[2], offset: m.index, template: false });
    }
  }
  return found;
}

// Start and end offsets of every string literal, sorted. Used to tell an
// import statement from import-looking text inside a string.
export function stringSpans(code) {
  const spans = [];
  const re = /(['"])((?:\\.|(?!\1)[^\\\n])*)\1|`((?:\\.|[^\\`])*)`/g;
  let m;
  while ((m = re.exec(code))) spans.push([m.index, m.index + m[0].length]);
  return (offset) => {
    let lo = 0;
    let hi = spans.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (spans[mid][1] <= offset) lo = mid + 1;
      else if (spans[mid][0] > offset) hi = mid - 1;
      else return true;
    }
    return false;
  };
}

// A '/' starts a regex literal (not division) after an operator, an opening
// bracket, a comma or one of these keywords. Without this, '//' inside
// /https?:\/\// would be read as a comment.
const REGEX_AFTER_WORD = /(?:^|[^\w$])(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/;
function regexCanStart(src, i) {
  let k = i - 1;
  while (k >= 0 && /\s/.test(src[k])) k--;
  if (k < 0) return true;
  if ('(,=:[!&|?{};+-*%<>~^'.includes(src[k])) return true;
  return REGEX_AFTER_WORD.test(src.slice(Math.max(0, k - 10), k + 1));
}

function skipRegex(src, i) {
  let inClass = false;
  while (i < src.length && src[i] !== '\n') {
    const ch = src[i];
    if (ch === '\\') i += 2;
    else {
      if (ch === '[') inClass = true;
      else if (ch === ']') inClass = false;
      else if (ch === '/' && !inClass) return i + 1;
      i++;
    }
  }
  return i;
}

