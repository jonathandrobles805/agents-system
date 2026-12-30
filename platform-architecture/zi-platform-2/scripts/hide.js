// hide.js: passwords written in a file never reach the AI through the reading. Only the value is replaced, so the AI still
// sees that a password stands there and can report it. Lines stay where they are.
// Limits: it knows the usual ways of writing a password, and the lines the secret scanner flagged. A password written in
// some other way is not recognised.
export const MARK = 'HIDDEN-BY-ZI';

// Not a password: a reference to one that is kept somewhere else, or a plain setting.
const NOT_A_VALUE = /^(["']?)(\$|\{\{|<|%|!|&|\*|var\.|local\.|data\.|module\.|env[.(]|process\.env|secrets\.|os\.|\/|\.\/)|^["']?(true|false|null|none|nil|yes|no|inherit|read|write|required|optional|changeme_?me)?["']?$/i;
const NOT_THE_SECRET = /(file|path|dir|url|uri|name|type|expir\w*|ttl|length|size|min|max|enabled|required|policy|algorithm|header|field|label)(s)?["']?$/i;
// The name must end like a password: "sendPasswordResetEmail" and "API_KEY_PREFIX" name something else.
const SETTING_KEY = /(password|passwd|pass|pwd|secret|token|(api|private|access|secret|app|encryption)[_-]?key|credentials?)([_-]?(base|\d+))?$/i;
// Code uses "token" and "secret" for many harmless things (a coin, a part of a text), so fewer names count there.
const CODE_KEY = /(password|passwd|[_-]pass|_pwd|^pwd|client[_-]?secret|(secret|api|private)[_-]?key)([_-]?\d+)?$/i;
// What stands there instead of a password: a kind of value, stars, or a name such as 'auth.secretKey'.
const stands = (value) => { const v = value.slice(1, -1); return /^(string|number|boolean|object|array|json|text)$|^[*\u2022.x-]+$/i.test(v) || (/^[a-z_.:-]+$/i.test(v) && /pass|secret|key|token/i.test(v)) || /^\.?\/|:\/\//.test(v); };

const urls = (line) => line.replace(/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@'"`]*):([^\s@'"`/]+)@/gi, (all, start, pass) => (/^(\$|\{|<|%)/.test(pass) ? all : `${start}:${MARK}@`));
const quoted = (value) => (/^["'`]/.test(value) ? `${value[0]}${MARK}${value[0]}` : MARK);

// Is this a value written out, and not a column, a reference or a call? In SQL only a text in '…' is one; in Terraform and
// Prisma only a quoted text.
const written = (file, value) => (/\.sql$/i.test(file) ? value.startsWith("'") : /\.(tf|prisma|rules)$/i.test(file) ? /^["']/.test(value) : /^["']/.test(value) || !value.includes('('));

function inSettings(file, line) {
  let out = line.replace(/\b(PASSWORD|IDENTIFIED\s+BY)(\s+)('(?:[^']|'')*')/gi, (all, word, gap) => `${word}${gap}'${MARK}'`)
    .replace(/\bcrypt\(\s*'(?:[^']|'')*'/gi, `crypt('${MARK}'`);
  out = out.replace(/([\w.-]+)(["']?\s*(?:=|:)\s*)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"',;#}\]]+)/g,
    (all, key, between, value) => (written(file, value) && SETTING_KEY.test(key) && !/^no_?passw/i.test(key) && !NOT_THE_SECRET.test(key) && !NOT_A_VALUE.test(value) && !value.includes(MARK) ? `${key}${between}${quoted(value)}` : all));
  if (/(^|\/)Dockerfile/.test(file)) out = out.replace(/^(\s*(?:ENV|ARG)\s+)([\w.-]+)(\s+)([^\s=].*)$/, (all, start, key, gap, value) => (SETTING_KEY.test(key) && !NOT_THE_SECRET.test(key) && !NOT_A_VALUE.test(value) ? `${start}${key}${gap}${MARK}` : all));
  return out;
}

// No space before ":", because "masked ? 'password' : 'text'" names nothing.
const inCode = (line) => line.replace(/([\w$-]+)(["']?(?:\s*(?:=|\?\?|\|\|)|:)\s*)("[^"\s]{4,}"|'[^'\s]{4,}'|`[^`\s$]{4,}`)/g,
  (all, key, between, value) => (CODE_KEY.test(key) && !NOT_THE_SECRET.test(key) && !stands(value) ? `${key}${between}${quoted(value)}` : all));

// A line the secret scanner flagged: every long text in it goes.
const flagged = (line) => {
  const out = line.replace(/(["'`])(?:(?!\1)[^\\]|\\.){8,}\1/g, (all, q) => `${q}${MARK}${q}`);
  return out !== line ? out : line.replace(/[A-Za-z0-9+/_=-]{16,}/g, MARK);
};

// The text with the values hidden, or null when a password is written over several lines and cannot be hidden safely.
export function hideSecrets(file, text, { settings, lines = new Set() }) {
  if (settings && /(^|\n)[ \t-]*[\w.-]*(password|passwd|secret|token|private[_-]?key)[\w.-]*["']?[ \t]*:[ \t]*[|>][0-9+-]*[ \t]*\r?\n/i.test(text)) return null;
  return text.split('\n').map((line, i) => {
    const clean = settings ? inSettings(file, urls(line)) : inCode(urls(line));
    return lines.has(i + 1) ? flagged(clean) : clean;
  }).join('\n');
}
