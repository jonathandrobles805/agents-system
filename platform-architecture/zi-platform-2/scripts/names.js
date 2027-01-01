// names.js: which file uses which, for the languages whose imports inspect_project.js does not read. No AI.
//
// First every file says what it defines: classes, functions, modules. Then each name that a file uses is looked up by the
// rules of its language: namespaces, packages, folders, or one name for the whole project. A name with one answer by those
// rules is a proven link. A name that fits two places is not a link: it goes to `unclear`, with the places it could be.
import fs from 'node:fs';
import path from 'node:path';
import { codeLanguage } from './inspect_project.js';
import { lineOf, readable } from './links.js';
import { TEST } from './screens.js';

const { posix } = path;
const HASH = new Set(['ruby', 'php', 'elixir', 'python']);
const LONG_TEXT = new Set(['rust', 'go', 'php', 'csharp']); // a text may go on over several lines
export const languageOf = (file) => (/\.blade\.php$/.test(file) ? 'blade' : /\.(erb|haml|slim)$/.test(file) ? 'erb' : /\.(razor|cshtml)$/.test(file) ? 'razor' : /\.(rake|gemspec)$|(^|\/)(Rakefile|Gemfile)$/.test(file) ? 'ruby' : /\.(html?|jinja2?|twig|hbs|mustache|ejs|njk|gohtml|tmpl|templ|heex|leex)$/.test(file) ? 'page' : /[mM]apper[^/]*\.xml$/.test(file) ? 'sql' : /\.(sql|proto|prisma|graphqls?|gql)$/.test(file) ? posix.extname(file).slice(1) : /\.(s[ac]ss|less|css)$/.test(file) ? 'css' : codeLanguage(file));

const blank = (s) => s.replace(/[^\n]/g, ' ');

/** The text without its comments (`code`), and also without what stands inside quotes (`bare`). Lines stay where they are. */
export function views(file, text) {
  const lang = languageOf(file);
  if (lang === 'erb') { // Ruby stands between <% and %>
    const code = text.replace(/<%#[\s\S]*?%>|<!--[\s\S]*?-->/g, blank);
    if (!file.endsWith('.erb')) return { lang, code, bare: code };
    let bare = '', last = 0;
    for (const m of code.matchAll(/<%[=-]?([\s\S]*?)-?%>/g)) { bare += blank(code.slice(last, m.index)) + m[0].replace(/^<%[=-]?|-?%>$/g, blank); last = m.index + m[0].length; }
    bare += blank(code.slice(last));
    return { lang, code, bare: views('x.rb', bare).bare };
  }
  if (lang === 'razor') {
    const code = text.replace(/@\*[\s\S]*?\*@|<!--[\s\S]*?-->/g, blank);
    const block = code.search(/@(code|functions)\s*\{/);
    const page = block < 0 ? code : code.slice(0, block);
    let bare = blank(page).split('');
    for (const m of page.matchAll(/^\s*@(using|inject|inherits|implements|model|layout|attribute)\b[^\n]*|<[A-Z]\w+|@\(?[\w.]+(?:\([^()\n]*\))?/gm)) for (let k = 0; k < m[0].length; k += 1) bare[m.index + k] = m[0][k];
    bare = bare.join('') + (block < 0 ? '' : views('x.cs', code.slice(block)).bare);
    return { lang, code, bare };
  }
  if (lang === 'blade' || lang === 'page') { const code = text.replace(/\{\{--[\s\S]*?--\}\}|<!--[\s\S]*?-->|\{#[\s\S]*?#\}/g, blank); return { lang, code, bare: code }; }
  if (/^(javascript|typescript|vue|svelte|astro|python)$/.test(lang ?? '')) {
    const { code, inText } = readable(text, lang === 'python');
    const bare = code.split(''); for (let i = 0; i < bare.length; i += 1) if (inText[i] && bare[i] !== '\n') bare[i] = ' ';
    return { lang, code, bare: bare.join('') };
  }
  const code = text.split(''), bare = text.split('');
  const wipe = (list, from, to) => { for (let k = from; k < to; k += 1) if (list[k] !== '\n') list[k] = ' '; };
  const hash = HASH.has(lang), slash = !hash || lang === 'php', long = LONG_TEXT.has(lang) && !(lang === 'php' && text.includes('?>'));
  for (let i = 0; i < text.length;) {
    const c = text[i];
    let end = -1;
    if ((slash && lang !== 'sql' && text.startsWith('//', i) && text[i - 1] !== ':') || (lang === 'sql' && text.startsWith('--', i)) || (hash && c === '#' && !(lang === 'php' && text[i + 1] === '['))) end = text.indexOf('\n', i);
    else if (slash && text.startsWith('/*', i)) { end = text.indexOf('*/', i + 2); if (end >= 0) end += 2; } else if (lang === 'ruby' && text.startsWith('=begin', i) && (i === 0 || text[i - 1] === '\n')) { end = text.indexOf('\n=end', i); if (end >= 0) end += 5; } else {
      const raw = lang === 'rust' ? text.slice(i, i + 12).match(/^r(#*)"/) : null;
      const mark = text.startsWith('"""', i) ? '"""' : raw && !/\w/.test(text[i - 1] ?? '') ? `"${raw[1]}` : c === '"' || c === '`' || (c === "'" && !/^(rust|go|swift|sql)$/.test(lang)) ? c : null;
      if (lang === 'sql' && c === "'") { let k = i + 1; while (k < text.length && (text[k] !== "'" || text[k + 1] === "'")) k += text[k] === "'" || text[k] === '\\' ? 2 : 1; i = k + 1; continue; } // a text can hold -- and /*
      if (!mark || lang === 'sql') { i += c === "'" && lang === 'rust' && /^'(\\.|[^\\'])'/.test(text.slice(i, i + 4)) ? text.slice(i, i + 4).match(/^'(\\.|[^\\'])'/)[0].length : 1; continue; }
      const from = i + (raw ? raw[0].length : mark.length);
      const exact = raw || mark === '"""' || (mark === '`' && lang === 'go') || (lang === 'csharp' && text[i - 1] === '@');
      let k = from;
      while (k < text.length && !text.startsWith(mark, k) && (long || exact || text[k] !== '\n')) k += text[k] === '\\' && !exact ? 2 : 1;
      if (!text.startsWith(mark, k)) { i += 1; continue; }
      wipe(bare, from, k);
      i = k + mark.length;
      continue;
    }
    if (end < 0) end = text.length;
    wipe(code, i, end); wipe(bare, i, end);
    i = end;
  }
  return { lang, code: code.join(''), bare: bare.join('') };
}

const TYPE = /\b(?:class|interface|enum|trait|struct|protocol|actor|mixin|typealias|object|annotation\s+class|record(?:\s+(?:class|struct))?|delegate\s+[\w<>?,. ]+?)\s+([A-Z]\w*)/g;
const DEFINES = {
  csharp: [TYPE], razor: [], java: [TYPE], kotlin: [TYPE, /^(?:(?:public|internal|private|inline|suspend|operator|infix)\s+)*fun\s+(?:<[^>]*>\s*)?(?:[\w<>?]+\.)?(\w+)\s*\(/gm], scala: [TYPE], swift: [TYPE], dart: [TYPE], php: [TYPE, /^function\s+(\w+)\s*\(/gm, /^\s{4}function\s+(\w+)\s*\(/gm],
  ruby: [/^\s*(?:class|module)\s+([A-Z][\w:]*)/gm], elixir: [/\bdefmodule\s+([A-Z][\w.]*)/g],
  go: [/^(?:func|type|var|const)\s+([A-Za-z_]\w*)/gm], rust: [/^(?:pub(?:\([^)]*\))?\s+)?(?:default\s+|async\s+|unsafe\s+|const\s+|extern\s+(?:"[^"]*"\s+)?)*(?:fn|const|static)\s+(\w+)/gm, /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|type|union)\s+(\w+)/gm, /^\s*macro_rules!\s*(\w+)/gm],
};
const METHOD = {
  go: /^func\s*\([^)]*\)\s*(\w+)\s*[([]/gm, rust: /^\s+(?:pub(?:\([^)]*\))?\s+)?(?:async\s+|const\s+|unsafe\s+)*fn\s+(\w+)/gm, ruby: /^\s*def\s+(?:self\.)?(\w+[?!]?)/gm, php: /^\s+(?:(?:abstract|final|public|protected|private|static)\s+)*function\s+&?(\w+)/gm,
  csharp: /^[ \t]+(?:(?:public|internal|protected|private|static|virtual|override|async|sealed|abstract|new|partial)\s+)+[\w<>?,.[\] ()]+?\s+(\w+)\s*(?:<[^>(]*>)?\(/gm, java: /^[ \t]+(?:(?:public|protected|private|static|final|abstract|synchronized|default)\s+)*[\w<>?,.[\]]+\s+(\w+)\s*\([^;{}]*\)\s*(?:throws[^{;]+)?[{;]/gm,
  kotlin: /^\s+(?:(?:override|public|internal|protected|private|suspend|open|inline)\s+)*fun\s+(\w+)\s*\(/gm, swift: /^\s+(?:(?:public|private|internal|static|override|class|mutating)\s+)*func\s+(\w+)/gm, elixir: /^\s*defp?\s+(\w+[?!]?)/gm,
};
// Before a name: these words are followed by a type or a value, any other word is the type of a thing that has this name.
const BEFORE = new Set('new return is as class struct in out ref public private static async readonly override virtual sealed abstract const partial params await typeof throw case where using else not or and implements extends instanceof final protected internal val var let interface enum record trait of with yield when required volatile event some any import default guard if while for match goto print echo clone insteadof enum object fun func throws permits non sizeof nameof default operator implicit explicit unsafe fixed lock from select init lateinit data open companion by reified crossinline inline suspend infix package inject inherits model'.split(' '));

const under = (s) => s.replace(/::/g, '/').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase();

export function readAll(project, map) {
  const out = [];
  for (const f of map.files) {
    if (!languageOf(f.path) || (f.not_read && !/larger than/.test(f.not_read) && !(f.path.endsWith('.sql') && /minified/.test(f.not_read)))) continue;
    let text;
    try { text = fs.readFileSync(path.join(project, f.path), 'utf8'); } catch { continue; }
    if (text.length > 1_500_000 || text.includes('\0')) continue;
    // A file that a tool wrote: nobody changes it by hand, and its names stand beside the real ones.
    const made = /(^|\/)(vendor|third_party|node_modules)\/|\.(pb|g|designer|generated|freezed)\.\w+$|_pb\d*(_grpc)?\.\w+$|\.min\.js$|\.connect\.go$/i.test(f.path) || /code generated|do not edit|<auto-generated/i.test(text.slice(0, 400));
    out.push({ path: f.path, text, ...views(f.path, text), test: TEST.test(f.path) || /(^|\/)(spec|testing?|fixtures?|factories)\/|_(test|spec)\.\w+$|Tests?\.(cs|java|kt|php|swift)$|\.?[Tt]ests?\/|UnitTests|FunctionalTests/.test(f.path), made, imports: f.imports ?? [] });
  }
  return out;
}

export function nameLinks(project, files) {
  const links = new Map(), unclear = [], here = new Map(files.map((f) => [f.path, f])), all = new Set(files.map((f) => f.path));
  // Every name with the place it leads to, also when a file uses ten names of one other file.
  const words = new Map();
  const learn = (f, to, name) => { if (name) { if (!words.has(f.path)) words.set(f.path, []); words.get(f.path).push({ parts: String(name).split(/::|\.|\\|\//).filter((x) => /^\w+$/.test(x)), to }); } };
  const put = (f, to, at, name, how, sure = 'proven') => {
    if (!to || to === f.path || !all.has(to)) return;
    if (!/only one place/.test(how)) learn(f, to, name);
    const key = `${f.path}\0${to}`, old = links.get(key);
    if (!old || (old.sure !== 'proven' && sure === 'proven')) links.set(key, { file: f.path, to, line: lineOf(f.text, at), word: name, how, sure });
  };
  const open = (f, at, name, options) => { if (options.length < 9) unclear.push({ file: f.path, line: lineOf(f.text, at), what: 'file', name, options: options.map((to) => ({ to })) }); };
  const of = (...langs) => files.filter((f) => langs.includes(f.lang));
  const read = (p) => { try { return fs.readFileSync(path.join(project, p), 'utf8'); } catch { return ''; } };

  // ---------- what every file defines ----------
  const defs = new Map(files.map((f) => {
    const own = new Map();
    for (const re of DEFINES[f.lang] ?? []) for (const m of f.bare.matchAll(re)) if (!own.has(m[1])) own.set(m[1], lineOf(f.text, m.index + m[0].length));
    if (f.lang === 'go') for (const g of f.bare.matchAll(/^(?:type|var|const)\s*\(\n([\s\S]*?)^\)/gm)) for (const m of g[1].matchAll(/^\t(\w+)/gm)) if (!own.has(m[1])) own.set(m[1], lineOf(f.text, g.index + m.index));
    if (f.path.endsWith('.razor')) own.set(posix.basename(f.path).replace(/\.\w+$/, ''), 1);
    return [f.path, own];
  }));
  const definedIn = (list, last = false) => { const at = new Map(); for (const f of list) for (const n of defs.get(f.path).keys()) { const k = last ? n.split(/::|\./).pop() : n; at.set(k, [...(at.get(k) ?? []), f.path]); } return at; };

  // Each name that starts with a capital and stands where a type stands. fn(name, position)
  const types = (f, calls, fn) => {
    const seen = new Set(), own = new Set();
    for (const m of f.bare.matchAll(/(?<![\w$@])[A-Z]\w*/g)) {
      if (seen.has(m[0])) continue;
      const before = f.bare.slice(Math.max(0, m.index - 60), m.index), after = f.bare.slice(m.index + m[0].length, m.index + m[0].length + 60);
      if (/[.]\s*$|->\s*$/.test(before)) continue;
      if (/^\s*=(?![=>])/.test(after) || /^\s*\{\s*((private|protected|internal)\s+)?(get|set|init)\b/.test(after) || (/^\s*:(?!:)/.test(after) && !/[?]\s*$/.test(before) && f.lang !== 'php')) continue;
      const word = before.match(/([A-Za-z_]\w*)[>\]?\[]*\s+$/)?.[1]; // but not for [FromBody] Order order: that is a label, and then the type
      if (word && !BEFORE.has(word) && !/(?:^|[(,\n\]])\s*\[[^[\]]*\]\s*$/.test(before)) { own.add(m[0]); continue; }
      // A thing of this file that has the name of a type: `CatalogService.Load()` is then the thing, not the type.
      if (own.has(m[0]) && !/(\bnew\s+|[<:([,]\s*)$/.test(before) && !/^\s+[A-Za-z_]/.test(after)) continue;
      if (!calls && /^\s*(<[^<>()]*>)?\s*\(/.test(after) && !/(\bnew\s+|[[:,]\s*|\bclass\s+|\brecord\s+)$/.test(before)) continue;
      seen.add(m[0]);
      fn(m[0], m.index);
    }
  };

  // ---------- C#: namespaces, inside the projects that a project may use ----------
  const cs = of('csharp', 'razor').filter((f) => !f.made);
  if (cs.length) {
    const homes = [...all, ...fs.readdirSync(project, { recursive: true }).map((x) => x.split(path.sep).join('/')).filter((x) => x.endsWith('.csproj') && !/(^|\/)(node_modules|obj|bin)\//.test(x))].filter((x) => x.endsWith('.csproj'));
    const homeOf = (f) => homes.filter((h) => posix.dirname(h) === '.' || f.startsWith(`${posix.dirname(h)}/`)).sort((a, b) => b.length - a.length)[0];
    const near = new Map(homes.map((h) => [h, [...read(h).matchAll(/<ProjectReference\s+Include="([^"]+)"/g)].map((m) => posix.join(posix.dirname(h), m[1].replaceAll('\\', '/')))]));
    const extra = new Map(homes.map((h) => [h, new Set([...read(h).matchAll(/<Compile\s+Include="([^"]+\.cs)"/g)].map((m) => posix.join(posix.dirname(h), m[1].replaceAll('\\', '/'))))]));
    const reach = new Map(homes.map((h) => { const s = new Set([h]); for (const x of s) for (const n of near.get(x) ?? []) s.add(n); return [h, s]; }));
    // References for many projects at once can stand in a Directory.Build file above them, with conditions. Then every project below it is open; the namespace still decides.
    for (const b of fs.readdirSync(project, { recursive: true }).map((x) => x.split(path.sep).join('/')).filter((x) => /(^|\/)Directory\.Build\.(props|targets)$/.test(x) && !/(^|\/)(node_modules|obj|bin)\//.test(x))) { if (!/<ProjectReference\s/.test(read(b))) continue; const d = posix.dirname(b), below = homes.filter((h) => d === '.' || h.startsWith(`${d}/`)); for (const h of below) for (const x of below) reach.get(h).add(x); }
    const at = new Map(cs.map((f) => { const h = homeOf(f.path); const folder = h ? posix.relative(posix.dirname(h), posix.dirname(f.path)) : ''; const top = h ? (read(h).match(/<RootNamespace>([^<]+)</)?.[1] ?? posix.basename(h, '.csproj')) : ''; return [f.path, { home: h, space: f.bare.match(/\bnamespace\s+([\w.]+)/)?.[1] ?? (f.lang === 'razor' ? [top, ...folder.split('/').filter(Boolean)].join('.') : ''), using: new Set([...f.bare.matchAll(/^\s*@?using\s+(?!static\b|var\b)([\w.]+)\s*;?\s*$/gm)].map((m) => m[1])) }]; }));
    const shared = new Map();
    for (const f of cs) { const g = [...f.bare.matchAll(/^\s*global\s+using\s+([\w.]+)\s*;/gm)].map((m) => m[1]); const h = at.get(f.path).home; if (g.length) shared.set(h, [...(shared.get(h) ?? []), ...g]); if (/_Imports\.razor$|_ViewImports\.cshtml$/.test(f.path)) shared.set(`${h} pages`, [...(shared.get(`${h} pages`) ?? []), ...at.get(f.path).using]); }
    const where = definedIn(cs);
    for (const f of cs) {
      for (const m of f.bare.matchAll(/(?<![\w.])[A-Za-z]\w*(?:\.[A-Z]\w*)+/g)) { const parts = m[0].split('.'); for (let n = parts.length; n > 1; n -= 1) { const l = (where.get(parts[n - 1]) ?? []).filter((p) => at.get(p).space === parts.slice(0, n - 1).join('.')); if (l.length === 1) { put(f, l[0], m.index, parts[n - 1], 'uses this class, by its full name'); break; } } }
      const a = at.get(f.path), seen = new Set([...a.using, ...(shared.get(a.home) ?? []), ...(f.lang === 'razor' ? shared.get(`${a.home} pages`) ?? [] : [])]);
      const parts = a.space.split('.'); for (let i = parts.length; i; i -= 1) seen.add(parts.slice(0, i).join('.'));
      types(f, false, (name, i) => {
        if (defs.get(f.path).has(name) && f.lang !== 'razor') return;
        const list = (where.get(name) ?? []).filter((p) => p !== f.path && seen.has(at.get(p).space) && (!a.home || reach.get(a.home).has(at.get(p).home) || extra.get(a.home).has(p)));
        const same = list.filter((p) => at.get(p).space === a.space);
        const one = list.length === 1 ? list : same.length === 1 ? same : [];
        // A class can be written in several files (partial): those files are one class.
        if (one.length) put(f, one[0], i, name, 'uses this class or type');
        else if (list.length) { if (list.every((p) => new RegExp(`\\bpartial\\s+(class|record|struct|interface)\\s+${name}\\b`).test(here.get(p).bare))) for (const p of list) put(f, p, i, name, 'uses this class or type'); else open(f, i, name, list); }
      });
    }
  }

  // ---------- Java, Kotlin, Scala: packages ----------
  const jvm = of('java', 'kotlin', 'scala').filter((f) => !f.made);
  if (jvm.length) {
    const space = new Map(jvm.map((f) => [f.path, f.bare.match(/^\s*package\s+([\w.]+)/m)?.[1] ?? '']));
    const full = new Map();
    for (const f of jvm) for (const n of defs.get(f.path).keys()) { const k = `${space.get(f.path)}.${n}`; full.set(k, [...(full.get(k) ?? []), f.path]); }
    const hit = (f, k, i, name, how) => { const l = full.get(k); if (!l || l.includes(f.path)) return Boolean(l); const live = l.length > 1 ? l.filter((p) => !here.get(p).test) : l; if (live.length === 1) put(f, live[0], i, name, how); else open(f, i, name, l); return true; };
    for (const f of jvm) {
      const wide = [space.get(f.path)];
      for (const m of f.bare.matchAll(/^\s*import\s+(?:static\s+)?([\w.]+?)(\.\*|\._|\.\{([^}]*)\})?(?:\s+as\s+\w+)?\s*;?\s*$/gm)) {
        if (m[3]) for (const n of m[3].split(',')) hit(f, `${m[1]}.${n.trim().split(/\s/)[0]}`, m.index + m[0].search(/\S/), n.trim(), 'imports it');
        else if (m[2]) wide.push(m[1]);
        else { const parts = m[1].split('.'); for (let n = parts.length; n > 1; n -= 1) if (hit(f, parts.slice(0, n).join('.'), m.index + m[0].search(/\S/), parts[n - 1], 'imports it')) break; }
      }
      types(f, f.lang !== 'java', (name, i) => { if (!defs.get(f.path).has(name)) for (const w of wide) if (hit(f, `${w}.${name}`, i, name, 'uses this class, from its own package')) break; });
    }
  }

  // ---------- PHP: namespaces ----------
  const php = of('php').filter((f) => !f.made);
  const phpNames = new Map(); // file -> what each short name means in it
  const phpFull = new Map();
  if (php.length) {
    const space = new Map(php.map((f) => [f.path, f.bare.match(/^\s*namespace\s+([\w\\]+)/m)?.[1] ?? '']));
    for (const f of php) for (const n of defs.get(f.path).keys()) { const k = `${space.get(f.path)}\\${n}`.replace(/^\\/, ''); phpFull.set(k, [...(phpFull.get(k) ?? []), f.path]); }
    const hit = (f, k, i, name, how) => { const l = phpFull.get(k); if (l?.length === 1) put(f, l[0], i, name, how); else if (l && !l.includes(f.path)) open(f, i, name, l); };
    for (const f of php) {
      const short = new Map();
      for (const m of f.bare.matchAll(/^use\s+(?:function\s+|const\s+)?([\w\\]+)(?:\{([^}]*)\})?(?:\s+as\s+(\w+))?\s*;/gm)) for (const part of (m[2] ?? '').split(',')) {
        const [name, as] = part.trim().split(/\s+as\s+/);
        const long = m[2] ? `${m[1]}${name}` : m[1];
        short.set(as ?? m[3] ?? long.split('\\').pop(), long);
        hit(f, long, m.index, long.split('\\').pop(), 'imports it');
        if ((as ?? m[3]) && phpFull.get(long)?.length === 1) learn(f, phpFull.get(long)[0], as ?? m[3]);
      }
      phpNames.set(f.path, (name) => { const [head, ...rest] = name.replace(/^\\/, '').split('\\'); const long = name.startsWith('\\') ? name.slice(1) : short.has(head) ? [short.get(head), ...rest].join('\\') : [space.get(f.path), name].filter(Boolean).join('\\'); return phpFull.get(long)?.[0] ?? null; });
      const seen = new Set();
      for (const m of f.bare.matchAll(/(?<![\w\\$>:])(\\?[A-Za-z_]\w*(?:\\\w+)*)(?=\s*(::|\(|\$|\{|\)|,|;|\|))/g)) {
        const name = m[1]; if (seen.has(name) || (!/[A-Z]/.test(name) && m[2] !== '(') || /\b(function|namespace|use|fn|const)\s+$/.test(f.bare.slice(Math.max(0, m.index - 12), m.index))) continue; seen.add(name);
        const to = phpNames.get(f.path)(name) ?? (m[2] === '(' && phpFull.get(name)?.length === 1 ? phpFull.get(name)[0] : null);
        if (to) put(f, to, m.index, name, 'uses this class or function');
      }
    }
  }

  // ---------- Ruby: one name for the whole app ----------
  const ruby = of('ruby', 'erb');
  const rubyAt = new Map();
  if (ruby.length) {
    const where = definedIn(of('ruby').filter((f) => !f.test && !/(^|\/)db\/(migrate|schema)/.test(f.path)), true);
    for (const [name, list] of where) { const named = list.filter((p) => posix.basename(p, '.rb') === under(name)); rubyAt.set(name, named.length === 1 ? named : list); }
    const full = (p) => [...defs.get(p).keys()].map((d) => under(d)).concat(p.replace(/\.rb$/, ''));
    // Rails finds a class by its place: app/models/shop/order.rb is Shop::Order. The nearest one comes first.
    const placeOf = (p) => p.match(/(?:^|\/)(?:app\/[^/]+|lib|extras)\/(.+)\.rb$/)?.[1].replace(/(^|\/)concerns\//, '$1');
    const byPlace = new Map(); for (const f of of('ruby')) { const k = !f.test && placeOf(f.path); if (k) byPlace.set(k, [...(byPlace.get(k) ?? []), f.path]); }
    for (const f of ruby) {
      const around = (placeOf(f.path) ?? '').split('/').map((_, i, a) => a.slice(0, a.length - i).join('/')).concat('');
      const seen = new Set();
      for (const m of f.bare.matchAll(/(?<![\w:@$.])(?:::)?[A-Z]\w*(?:::[A-Z]\w*)*/g)) {
        if (seen.has(m[0]) || /\b(class|module)\s+$/.test(f.bare.slice(Math.max(0, m.index - 9), m.index)) || /^\s*=[^=~>]/.test(f.bare.slice(m.index + m[0].length, m.index + m[0].length + 4))) continue;
        seen.add(m[0]);
        const parts = m[0].replace(/^::/, '').split('::');
        for (let n = parts.length; n; n -= 1) { // Story::LIMIT is in Story
          const list = rubyAt.get(parts[n - 1]); if (!list || (parts[n - 1] === parts[n - 1].toUpperCase() && parts[n - 1].length > 1)) continue;
          if ([...defs.get(f.path).keys()].some((d) => d.split('::').pop() === parts[n - 1])) break;
          const k = under(parts.slice(0, n).join('::')), near = around.map((s) => byPlace.get(s ? `${s}/${k}` : k)).find(Boolean);
          if (near?.length === 1) { put(f, near[0], m.index, m[0], 'uses this class or module'); break; }
          const fit = n > 1 ? list.filter((p) => full(p).some((x) => x.endsWith(under(parts.slice(0, n).join('::'))))) : list;
          if (n > 1 && !fit.length) continue; // Rack::Request is not our Request
          if (fit.length === 1) put(f, fit[0], m.index, m[0], 'uses this class or module', posix.basename(fit[0], '.rb') === under(parts[n - 1]) ? 'proven' : 'best guess'); else open(f, m.index, m[0], fit);
          break;
        }
      }
      for (const m of f.code.matchAll(/^\s*require_relative\s*\(?['"]([^'"]+)['"]/gm)) put(f, `${posix.join(posix.dirname(f.path), m[1]).replace(/\.rb$/, '')}.rb`, m.index + m[0].search(/\S/), m[1], 'loads it');
    }
  }

  // ---------- Go: a folder is a package ----------
  const go = of('go');
  const goAt = new Map(); // file -> (package name) -> folder
  if (go.length) {
    const mods = [...all, ...['go.mod'].filter((x) => fs.existsSync(path.join(project, x)))].concat(fs.readdirSync(project, { recursive: true }).map((x) => x.split(path.sep).join('/')).filter((x) => /(^|\/)go\.mod$/.test(x))).filter((x) => /(^|\/)go\.mod$/.test(x)).map((x) => [read(x).match(/^module\s+(\S+)/m)?.[1], posix.dirname(x)]).filter(([m]) => m).sort((a, b) => b[0].length - a[0].length);
    const inside = new Map(); // folder -> name -> files
    const pack = (f) => f.bare.match(/^package\s+(\w+)/m)?.[1];
    for (const f of go) { const d = posix.dirname(f.path), at = inside.get(d) ?? inside.set(d, { names: new Map(), pack: null }).get(d); if (!f.path.endsWith('_test.go')) at.pack ??= pack(f); for (const n of defs.get(f.path).keys()) if (n !== '_' && n !== 'init' && n !== 'main') at.names.set(n, [...(at.names.get(n) ?? []), f.path]); }
    for (const f of go) {
      const alias = new Map();
      for (const m of f.code.matchAll(/^\s*(?:import\s+)?(?:([\w.]+)\s+)?"([^"\s]+)"\s*$/gm)) { const mod = mods.find(([n]) => m[2] === n || m[2].startsWith(`${n}/`)); if (!mod) continue; const dir = posix.join(mod[1], m[2].slice(mod[0].length + 1)); if (inside.has(dir)) alias.set(m[1] ?? inside.get(dir).pack, { dir, at: m.index + m[0].search(/\S/) }); }
      goAt.set(f.path, alias);
      const choose = (list) => { const live = list.filter((p) => !p.endsWith('_test.go') || f.path.endsWith('_test.go')); return live.length > 1 ? live.filter((p) => !/_(windows|darwin|linux|unix|other|stub)\.go$/.test(p)) : live; };
      for (const [name, { dir, at }] of alias) {
        let any = false;
        const seen = new Set();
        for (const m of f.bare.matchAll(new RegExp(`(?<![\\w.])${name.replaceAll('.', '\\.')}\\.([A-Z]\\w*)`, 'g'))) {
          if (seen.has(m[1])) continue; seen.add(m[1]);
          const list = choose(inside.get(dir).names.get(m[1]) ?? []);
          if (list.length === 1) { put(f, list[0], m.index, `${name}.${m[1]}`, 'uses it from its package'); any = true; } else if (list.length) open(f, m.index, `${name}.${m[1]}`, list);
        }
        if (!any) { const first = [...inside.get(dir).names.values()].flat().filter((p) => !p.endsWith('_test.go')); if (new Set(first).size === 1) put(f, first[0], at, dir, 'imports this package'); }
      }
      const own = inside.get(posix.dirname(f.path)).names, local = new Set([...f.bare.matchAll(/(?:^|[\s(,{;])(\w+)(?:\s*,\s*\w+)*\s*:=|,\s*(\w+)\s*:=|\bvar\s+(\w+)/gm)].flatMap((m) => m.slice(1)).filter(Boolean));
      const seen = new Set();
      for (const m of f.bare.matchAll(/(?<![\w.])[A-Za-z_]\w*/g)) {
        const n = m[0]; if (seen.has(n) || !own.has(n) || defs.get(f.path).has(n) || local.has(n)) continue;
        const after = f.bare.slice(m.index + n.length, m.index + n.length + 3), line = f.bare.slice(f.bare.lastIndexOf('\n', m.index) + 1, m.index);
        if (/^:[^=]|^:$/.test(after) || (/^\s+$/.test(line) && /^\s+[\w*[]/.test(after)) || /[\w\])]\s+$/.test(line) && !/\b(return|func|range|case|type|go|defer|chan|map|else|if|for|switch|var|const|\))\s+$/.test(line) && /^[a-z]/.test(n)) continue;
        if (/^[a-z]/.test(n) && !/^[({,)\s.[]/.test(after)) continue;
        if (/^func\s*(\([^)]*\)\s*)?$/.test(line)) continue;
        seen.add(n);
        const list = choose(own.get(n)); if (list.length === 1) put(f, list[0], m.index, n, 'uses it from the same package'); else if (list.length > 1) open(f, m.index, n, list);
      }
    }
  }

  // ---------- Rust: modules are files ----------
  const rust = of('rust');
  if (rust.length) {
    const roots = rust.map((f) => f.path).filter((p) => /(^|\/)(lib|main)\.rs$/.test(p)).map((p) => posix.dirname(p));
    const rootOf = (p) => roots.filter((r) => r === '.' || p.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0] ?? posix.dirname(p);
    const top = (r) => [posix.join(r, 'lib.rs'), posix.join(r, 'main.rs')].find((x) => all.has(x));
    const child = (p, name) => { const d = /(^|\/)(mod|lib|main)\.rs$/.test(p) ? posix.dirname(p) : p.replace(/\.rs$/, ''); return [posix.join(d, `${name}.rs`), posix.join(d, name, 'mod.rs')].find((x) => all.has(x)); };
    const above = (p) => { const d = posix.dirname(p), r = rootOf(p); if (/(^|\/)(lib|main)\.rs$/.test(p)) return p; const up = /(^|\/)mod\.rs$/.test(p) ? posix.dirname(d) : d; return [posix.join(up, 'mod.rs'), `${up}.rs`].find((x) => all.has(x)) ?? top(r); };
    // use a::{b, c::{d, e as f}} -> [[a,b],[a,c,d],[a,c,e]]
    const tree = (s) => {
      const out = []; const go2 = (t, pre) => {
        let depth = 0, from = 0; const parts = [];
        for (let i = 0; i <= t.length; i += 1) { if (t[i] === '{') depth += 1; else if (t[i] === '}') depth -= 1; if ((t[i] === ',' && !depth) || i === t.length) { parts.push(t.slice(from, i).trim()); from = i + 1; } }
        for (const p of parts.filter(Boolean)) { const b = p.indexOf('{'); if (b >= 0) go2(p.slice(b + 1, p.lastIndexOf('}')), [...pre, ...p.slice(0, b).split('::').map((x) => x.trim()).filter(Boolean)]); else { const [x, as] = p.split(/\s+as\s+/); const segs = [...pre, ...x.split('::').map((y) => y.trim()).filter(Boolean)]; out.push({ segs: segs.at(-1) === 'self' && segs.length > 1 ? segs.slice(0, -1) : segs, as: as?.trim() }); } }
      }; go2(s, []); return out;
    };
    const uses = new Map(rust.map((f) => [f.path, [...f.bare.matchAll(/(^|[\s;{}])(pub(?:\([^)]*\))?\s+)?use\s+([^;]+);/g)].flatMap((m) => tree(m[3].replace(/\s+/g, ' ')).map((u) => ({ ...u, pub: Boolean(m[2]), at: m.index + m[0].indexOf('use') })))]));
    const crates = new Map(roots.map((r) => [read(posix.join(posix.dirname(r), 'Cargo.toml')).match(/^name\s*=\s*"([^"]+)"/m)?.[1]?.replaceAll('-', '_'), r]));
    const start = (p, segs) => {
      if (segs[0] === 'crate') return [top(rootOf(p)), segs.slice(1)];
      if (segs[0] === 'self') return [p, segs.slice(1)];
      if (segs[0] === 'super') { let q = p, s = segs; while (s[0] === 'super') { q = above(q); s = s.slice(1); } return [q, s]; }
      if (child(p, segs[0])) return [p, segs];
      if (crates.has(segs[0])) return [top(crates.get(segs[0])), segs.slice(1)];
      return [null, []];
    };
    const find = (p, segs, depth = 0) => { // { to, exact }
      let at = p, i = 0;
      if (!at) return null;
      while (i < segs.length) {
        const s = segs[i], next = child(at, s);
        if (next && here.get(at) && new RegExp(`\\bmod\\s+${s}\\s*;`).test(here.get(at).bare)) { at = next; i += 1; continue; }
        if (s === '*') return { to: at, exact: true };
        if (defs.get(at)?.has(s)) return { to: at, exact: true };
        if (depth < 6) {
          const via = (uses.get(at) ?? []).filter((u) => (u.as ?? u.segs.at(-1)) === s || u.segs.at(-1) === '*').sort((a, b) => (a.segs.at(-1) === '*') - (b.segs.at(-1) === '*'));
          for (const u of via) { const [b, rest] = start(at, u.segs); const r = b && find(b, u.segs.at(-1) === '*' ? [...rest.slice(0, -1), s] : rest, depth + 1); if (r?.exact) return i + 1 < segs.length && /\.rs$/.test(r.to) && r.module ? find(r.to, segs.slice(i + 1), depth + 1) : r; }
        }
        return i ? { to: at, exact: false } : null;
      }
      return { to: at, exact: true, module: true };
    };
    for (const f of rust) {
      for (const m of f.bare.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/gm)) put(f, child(f.path, m[1]), m.index + m[0].search(/\S/), m[1], 'this module is a part of it');
      const see = (segs, at) => { const [b, rest] = start(f.path, segs); const r = b && rest.length && find(b, rest); if (r) put(f, r.to, at, segs.filter((x) => x !== '*').at(-1), 'uses it', r.exact ? 'proven' : 'best guess'); return r; };
      const mods2 = new Map();
      // In a long list of names, the line of this name.
      const place = (u) => { const n = u.segs.filter((x) => x !== '*').at(-1), end = f.bare.indexOf(';', u.at), i = f.bare.slice(u.at, end).search(new RegExp(`\\b${n}\\b`)); return i < 0 ? u.at : u.at + i; };
      for (const u of uses.get(f.path)) { const r = see(u.segs, place(u)); if (r?.module) mods2.set(u.as ?? u.segs.at(-1), r.to); }
      const seen = new Set();
      for (const m of f.bare.matchAll(/(?<![\w:])([a-z_]\w*(?:::\w+)+)/g)) {
        if (seen.has(m[1]) || /\buse\s+[^;]*$/.test(f.bare.slice(Math.max(0, m.index - 200), m.index))) continue; seen.add(m[1]);
        const segs = m[1].split('::');
        if (mods2.has(segs[0])) { const r = find(mods2.get(segs[0]), segs.slice(1)); if (r?.exact) put(f, r.to, m.index, m[1], 'uses it'); } else see(segs, m.index);
      }
    }
  }

  // ---------- languages where a name is known in the whole project, or files are named in the import ----------
  for (const lang of ['swift']) { const list = of(lang), where = definedIn(list.filter((f) => !f.test && !f.made)); for (const f of list) types(f, true, (name, i) => { const l = where.get(name); if (l && !defs.get(f.path).has(name)) { if (l.length === 1) put(f, l[0], i, name, 'uses this class or type'); else open(f, i, name, l); } }); }
  const ex = of('elixir'); if (ex.length) { const where = definedIn(ex); for (const f of ex) { const short = new Map([...f.bare.matchAll(/\balias\s+([A-Z][\w.]*)(?:\.\{([^}]*)\})?(?:,\s*as:\s*(\w+))?/g)].flatMap((m) => (m[2] ? m[2].split(',').map((x) => [x.trim().split('.').pop(), `${m[1]}.${x.trim()}`]) : [[m[3] ?? m[1].split('.').pop(), m[1]]]))); for (const m of f.bare.matchAll(/(?<![\w.])[A-Z]\w*(?:\.[A-Z]\w*)*/g)) { const [h, ...r] = m[0].split('.'); const l = where.get([short.get(h) ?? h, ...r].join('.')); if (l?.length === 1) put(f, l[0], m.index, m[0], 'uses this module'); } } }
  const dart = of('dart'); if (dart.length) { const packs = new Map(fs.readdirSync(project, { recursive: true }).map((x) => x.split(path.sep).join('/')).filter((x) => /(^|\/)pubspec\.yaml$/.test(x)).map((x) => [read(x).match(/^name:\s*(\w+)/m)?.[1], posix.dirname(x)])); for (const f of dart) for (const m of f.code.matchAll(/^\s*(?:import|export|part)\s+['"]([^'"]+)['"]/gm)) { const p = m[1].match(/^package:(\w+)\/(.+)/); const to = p ? packs.has(p[1]) && posix.join(packs.get(p[1]), 'lib', p[2]) : posix.join(posix.dirname(f.path), m[1]); if (to) put(f, to, m.index + m[0].search(/\S/), m[1], 'imports it'); } }
  for (const f of of('c', 'cpp')) for (const m of f.code.matchAll(/^\s*#\s*include\s+"([^"]+)"/gm)) { const at = m.index + m[0].search(/\S/), side = posix.join(posix.dirname(f.path), m[1]); if (all.has(side)) put(f, side, at, m[1], 'includes it'); else { const l = [...all].filter((x) => x.endsWith(`/${m[1].replace(/^(\.\.?\/)+/, '')}`)); if (l.length === 1) put(f, l[0], at, m[1], 'includes it'); else if (l.length) open(f, at, m[1], l); } }
  for (const f of of('css')) for (const m of f.code.matchAll(/@(?:import|use|forward)\s+(?:url\()?['"]([^'"]+)['"]/g)) { const b = posix.join(posix.dirname(f.path), m[1]), d = posix.dirname(b), n = posix.basename(b); const to = [b, `${b}.scss`, `${b}.css`, `${b}.less`, `${b}.sass`, `${d}/_${n}.scss`, `${d}/_${n}`, `${b}/_index.scss`].find((x) => all.has(x)); if (to) put(f, to, m.index, m[1], 'takes its styles'); }

  // ---------- a method whose name exists only once in the project ----------
  const once = new Map();
  for (const f of files) if (METHOD[f.lang] && !f.made) for (const m of f.bare.matchAll(METHOD[f.lang])) { const k = `${f.lang === 'kotlin' ? 'java' : f.lang}\0${m[1]}`; if (!once.has(k)) once.set(k, new Map()); if (!once.get(k).has(f.path)) once.get(k).set(f.path, lineOf(f.text, m.index + m[0].length)); }
  const methodAt = (lang, name) => { const l = [...(once.get(`${lang}\0${name}`) ?? new Map()).keys()].filter((p) => !here.get(p).test); return l.length === 1 ? l[0] : null; };
  // Names that every language has on its own lists and texts.
  const COMMON = /^(to_?string|is_?empty|get_?data|get_?(name|type|value|id|class|size|length|instance)|to_?(json|array|list|lower|upper|lower_?case|upper_?case|dict|vec|owned)|as_?(str|ref|bytes|string)|has_?next|for_?each|index_?of|starts_?with|ends_?with|hash_?code|contains_?key|into_?iter|unwrap_or|is_?(some|none|null|ok|err|file|dir)|read_?all|write_?all|get_?or_?default|set_?value|on_?click|find_?all|find_?by_?id|try_?parse|get_?(async|hash_?code|string|int))$/i;
  for (const f of files) {
    const lang = { kotlin: 'java', erb: 'ruby', razor: 'csharp', blade: 'php' }[f.lang] ?? f.lang; if (!METHOD[lang]) continue;
    for (const m of f.bare.matchAll(/(?:\.|->|::)(\w+[?!]?)(?=\s*(\()?)/g)) {
      if (!/[a-z][A-Z]\w|[a-z]_[a-z]/.test(m[1]) || (!m[2] && lang !== 'ruby') || COMMON.test(m[1])) continue;
      const to = methodAt(lang, m[1]); if (to && !links.has(`${f.path}\0${to}`)) put(f, to, m.index, m[1], 'calls it: only one place in the project has this name', 'best guess');
    }
  }
  return { links: [...links.values()], words, unclear, defs, phpNames, rubyAt, methods: once, methodAt, goAt };
}
