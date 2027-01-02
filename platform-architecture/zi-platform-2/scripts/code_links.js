// code_links.js: step 2, the links. Which code reads or changes which table, which code calls which address of the server,
// where the work behind an address is, and which file uses which. In any language, and no AI.
//   node code_links.js PROJECT        writes code-links.json in the results, outside the project, and prints the totals
//
// Every link keeps its proof: the file, the line, and the word on that line. `proven`: the code says it and only one place
// fits. `best guess`: one place fits, but the code does not say it in one clear line. Everything else is no link: it is on
// the list `not_sure`, with the places it could be. links_check.js reads the result again with other code.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildMap } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { checkLinks } from './links_check.js';
import { lineOf, resolveJs, makeResolver } from './links.js';
import { withAnswers } from './links_reading.js';
import { languageOf, nameLinks, readAll } from './names.js';
import { findAddresses, findTables, past, plural, snake, split } from './ends.js';
import { findScreens } from './screens.js';
import { folderOf, makeFolder, readJson, saveJson } from './store.js';

const { posix } = path;
const JS = new Set(['javascript', 'typescript', 'vue', 'svelte', 'astro']);
const CHANGES = /^_?(create|insert|update|upsert|delete|destroy|remove|save|store|put|increment|decrement|touch|bulk_?(create|update|insert)|add|set|toggle|dispense|trash|replace|merge|push|exec|first_or_create|firstOrCreate|updateOrCreate|find_or_create|get_or_create|truncate|attach|detach|sync)/i;
const does = (set) => (set.has('sets it up') ? (set.has('changes it') && set.size > 1 ? 'changes and sets it up' : 'sets it up') : set.has('changes it') ? (set.has('reads it') ? 'reads and changes it' : 'changes it') : set.has('reads it') ? 'reads it' : [...set][0]);
// What a data library offers on a class that stands for a table.
const READS = {
  ruby: /^(where|find|find_by|find_by!|find_each|find_in_batches|all|first|last|take|count|exists\?|pluck|ids|joins|includes|left_joins|left_outer_joins|preload|eager_load|order|limit|select|sum|maximum|minimum|average|group|not|none|unscoped|find_or_create_by!?|find_or_initialize_by|create!?|insert_all!?|upsert(_all)?|update_all|delete_all|destroy_all|destroy_by|delete_by|update|delete|transaction|connection|from|distinct|having|lock|with|in_batches|find_by_sql|count_by_sql|reset_column_information|increment_counter|decrement_counter|new)$/,
  php: /^(query|where\w*|find\w*|first\w*|all|get|count|create|insert\w*|update\w*|upsert|delete|destroy|with\w*|select|orderBy|latest|oldest|has|doesntHave|join|leftJoin|paginate|pluck|max|min|sum|on|chunk\w*|cursor|truncate|withTrashed|onlyTrashed|withoutGlobalScopes?|newQuery|factory|exists|lockForUpdate|when|firstOrCreate|updateOrCreate|firstOrNew|forceCreate|make)$/,
  python: /^(objects|query|_default_manager|select|insert|update|delete|get|create|filter|get_or_create|get_or_none|get_by_id|all_objects|save|metadata|__table__)$/,
};
// The rest of one instruction: to its end, also when it goes on over several lines.
const statement = (bare, from) => { let depth = 0; for (let k = from; k < bare.length && k < from + 1500; k += 1) { const c = bare[k]; if ('([{'.includes(c)) depth += 1; else if (')]}'.includes(c)) { depth -= 1; if (depth < 0) return bare.slice(from, k); } else if (c === ';' && !depth) return bare.slice(from, k); else if (c === '\n' && !depth && !/^\s*(\.|->|\?->)/.test(bare.slice(k + 1, k + 200))) return bare.slice(from, k); } return bare.slice(from, from + 1500); };
const blankOf = (s) => s.replace(/[^\n]/g, ' ');

export function findLinks(project, map = buildMap(project), inventory = takeInventory(project, map), more2 = false) {
  const files = readAll(project, map), here = new Map(files.map((f) => [f.path, f])), names = nameLinks(project, files);
  const tables = findTables(files, inventory, names);
  const uses = new Map(), calls = new Map(), more = new Map(), notSure = [...names.unclear];
  const of = (...l) => files.filter((f) => l.includes(f.lang));
  const line = (f, i) => lineOf(f.text, i);

  // ---------- what a name in JavaScript or TypeScript is: followed through index files to the place that defines it ----------
  const paths = new Set(map.files.map((f) => f.path));
  const resolve = makeResolver(project, paths);
  const to = (from, spec) => (spec.startsWith('.') ? resolveJs(from, spec, paths) : resolve(from, spec)) || null;
  const jsNames = new Map();
  const wordsOf = (s) => s.split(',').map((x) => x.trim().replace(/^type\s+/, '')).filter(Boolean).map((x) => { const [a, b] = x.split(/\s+as\s+/); return [a, b ?? a]; });
  const js = files.filter((f) => JS.has(f.lang));
  for (const f of js) {
    const n = { in: new Map(), out: new Map(), all: [] };
    for (const m of f.code.matchAll(/\bimport\s+(?:type\s+)?(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}|\*\s*as\s+([\w$]+))?\s*from\s*['"]([^'"]+)['"]/g)) { const at = to(f.path, m[4]); if (!at) continue; if (m[1]) n.in.set(m[1], [at, 'default', m.index]); if (m[3]) n.in.set(m[3], [at, '*', m.index]); for (const [a, b] of wordsOf(m[2] ?? '')) n.in.set(b, [at, a, m.index]); }
    for (const m of f.code.matchAll(/\b(?:const|let|var)\s+(?:\{([^}]*)\}|([\w$]+))\s*=\s*(?:await\s+)?(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g)) { const at = to(f.path, m[3]); if (!at) continue; if (m[2]) n.in.set(m[2], [at, '*', m.index]); for (const x of (m[1] ?? '').split(',').map((y) => y.trim()).filter(Boolean)) { const [a, b] = x.split(/\s*:\s*/); n.in.set(b ?? a, [at, a, m.index]); } }
    for (const m of f.code.matchAll(/\bexport\s+(?:type\s+)?(?:\*(?:\s*as\s+([\w$]+))?|\{([^}]*)\})\s*(?:from\s*['"]([^'"]+)['"])?/g)) { const at = m[3] ? to(f.path, m[3]) : f.path; if (!at) continue; if (m[2] === undefined) { if (m[1]) n.out.set(m[1], [at, '*']); else n.all.push(at); } else for (const [a, b] of wordsOf(m[2])) n.out.set(b, [at, a]); }
    jsNames.set(f.path, n);
  }
  const source = (file, name, depth = 0) => { // where `name`, given by `file`, is defined
    const n = jsNames.get(file); if (!n || depth > 8) return null;
    if (n.out.has(name)) { const [at, a] = n.out.get(name); if (at !== file) return a === '*' ? { file: at, name: '*' } : source(at, a, depth + 1) ?? { file: at, name: a }; if (n.in.has(a)) { const [x, y] = n.in.get(a); return source(x, y, depth + 1) ?? { file: x, name: y }; } return { file, name: a }; }
    if (new RegExp(`\\bexport\\s+(?:default\\s+)?(?:async\\s+)?(?:const|let|var|function\\*?|class|enum|abstract\\s+class|type|interface)\\s+${name.replace(/\$/g, '\\$')}\\b`).test(here.get(file).bare) || name === 'default') return { file, name };
    for (const a of n.all) { const r = source(a, name, depth + 1); if (r) return r; }
    return null;
  };
  // What a word in a file stands for: { file, name }, also for a thing in a namespace (schema.orders).
  const meaning = (f, word) => { if (/^['"]/.test(word)) { const at = to(f.path, word.slice(1, -1)); return at && { file: at, name: '*' }; } const [a, b] = word.split('.'); const i = jsNames.get(f.path)?.in.get(a); if (!i) return new RegExp(`\\b(?:const|class|function)\\s+${a.replace(/\$/g, '\\$')}\\b`).test(f.bare) ? { file: f.path, name: a } : null; return i[1] === '*' ? (b ? source(i[0], b) : { file: i[0], name: '*' }) : source(i[0], i[1]) ?? { file: i[0], name: i[1] }; };

  const addresses = findAddresses(files, inventory, names, meaning);
  // The address of a page of the app is not the address of an API, also when the words are the same.
  const screens = new Set(findScreens(project, map).screens.map((x) => x.name).filter((n) => n.startsWith('/')).map((n) => n.replace(/\/(\([^)]*\)|\[(locale|lang)\])(?=\/|$)/g, '') || '/'));
  const pageOf = [...screens].map((n) => n.slice(1).split('/').map((b) => (/^\[\[?\.\.\./.test(b) ? null : /^[[:]/.test(b) ? true : b)));
  const isPage = (seg) => pageOf.some((p) => p.length === seg.length && p.every((b, i) => b === true || b === seg[i]));

  // ---------- code that uses a table ----------
  const use = (table, f, at, what, how, word, sure = 'proven') => {
    const key = `${f.path}\0${table}`, u = uses.get(key) ?? uses.set(key, { file: f.path, table, set: new Set(), lines: new Map(), how, sure }).get(key);
    if (u.sure !== 'proven' && sure === 'proven') { u.sure = sure; u.how = how; u.lines.clear(); u.set.clear(); } else if (u.sure === 'proven' && sure !== 'proven') return;
    u.set.add(what); if (u.lines.size < 40) u.lines.set(line(f, at), word);
  };
  const byName = new Map(tables.flatMap((t) => [...(t.aliases ?? []), t.name].map((n) => [n.toLowerCase(), t.name])));
  const isTable = (n) => byName.get(n?.toLowerCase());
  const SQL = /\b(FROM|JOIN|INTO|UPDATE|TABLE|REFERENCES|TRUNCATE|ON)\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:ONLY\s+)?(?:TABLE\s+)?((?:[\\"'`[]*\w+[\\"'`\]]*\s*\.\s*)?[\\"`[]*)(\w+)/gi;
  for (const f of files) {
    if (f.lang === 'proto' || f.lang === 'css' || (f.made && !['sql'].includes(f.lang))) continue;
    const sql = f.lang === 'sql';
    for (const m of f.code.matchAll(SQL)) {
      const t = isTable(m[3]); if (!t) continue;
      const word = m[1].toUpperCase(), at = m.index, loud = m[1] === word, start = Math.max(0, at - 1500), before = f.code.slice(start, at);
      if (!sql) {
        if (f.bare[at] !== ' ' && !(loud && f.lang === 'ruby')) continue; // it has to stand inside a text
        if (/^(erb|page|blade|razor)$/.test(f.lang)) continue;
        const said = blankOf(f.bare.slice(start, at)) === f.bare.slice(start, at) ? before : before.slice(Math.max(0, f.bare.slice(start, at).search(/\s*$/)));
        if (word === 'ON') continue;
        if (word === 'FROM' || word === 'JOIN') { if (!loud && !/\b(select|delete)\b/i.test(said)) continue; } else if (word === 'INTO') { if (!/\b(insert|replace|merge|select)\b[^;]{0,300}$/i.test(before)) continue; } else if (word === 'UPDATE') { if (!/^[\s\S]{0,200}?\bset\b/i.test(f.code.slice(at + 6)) && !loud) continue; } else if (!/\b(create|alter|drop|lock|truncate)\b[^;]{0,60}$/i.test(before) && word !== 'TRUNCATE') continue;
      } else if (word === 'ON' && !/\b(index|trigger|policy|grant|revoke|rule)\b[^;]*$/i.test(before)) continue;
      const what = word === 'TABLE' || word === 'ON' ? 'sets it up' : word === 'REFERENCES' ? 'points to it' : word === 'FROM' ? (/\bdelete\s+$/i.test(before) ? 'changes it' : 'reads it') : word === 'JOIN' ? 'reads it' : 'changes it';
      if (sql && word === 'UPDATE' && /\b(for|on|do|or|before|after|,)\s*$/i.test(before)) continue;
      use(t, f, at + m[0].length - 1, what, 'SQL', m[3]);
      if (/^(FROM|TRUNCATE)$/.test(word)) for (let rest = f.code.slice(at + m[0].length, at + m[0].length + 200), next; (next = rest.match(/^["`\]]?(?:\s+(?:AS\s+)?\w+)?\s*,\s*["`[]?(\w+)/i)); rest = rest.slice(next[0].length)) if (isTable(next[1])) use(isTable(next[1]), f, f.code.length - rest.length < 0 ? at : f.code.indexOf(next[0], at) + next[0].length - 1, what, 'SQL', next[1]);
    }
  }
  // The query makers that take the name of a table as a text.
  for (const f of files) {
    if (!(JS.has(f.lang) || ['php', 'go', 'python', 'java', 'kotlin', 'elixir', 'ruby', 'dart', 'swift'].includes(f.lang)) || f.made) continue;
    for (const m of f.code.matchAll(/(?:([\w$)\]]+)\s*(?:\.|->|::|\?\.)\s*)?\b(from|into|table|Table|join|leftJoin|rightJoin|innerJoin|crossJoin|selectFrom|insertInto|updateTable|deleteFrom|replaceInto|dispense|find|findOne|findAll|findMulti|load|loadAll|count|store|getAll|insert|update|delete|query|collection|create_table|createTable|alterTable|dropTable|drop_table|add_column|remove_column|add_index|remove_index|add_foreign_key|change_column|rename_column|batch_alter_table|alter_column|drop_column|unique|exists|assertDatabaseHas|assertDatabaseMissing|assertDatabaseCount|assertSoftDeleted|create|dropIfExists|hasTable|dropTableIfExists)\s*\(?\s*(['"`:])([\w.]+)(?=\3|\s*[,)]|\s)/g)) {
      const [, on = '', verb, , raw] = m, t = isTable(raw.split('.').pop()); if (!t || f.bare[m.index] === ' ' || /^(Array|Buffer|Object|Set|Map|Date|String)$/.test(on)) continue;
      const setup = (verb === 'Table' && f.lang === 'python') || (verb === 'table' && /\b(create|alter|drop|rename|create_if_not_exists|drop_if_exists)\b[^\n]{0,30}$/.test(f.code.slice(Math.max(0, m.index - 50), m.index))) || /[tT]able$|_column$|_index$|_foreign_key$|dropIfExists|dropTableIfExists/.test(verb) && !/^(table|updateTable)$/.test(verb) || (/^(create|table|drop|rename)$/.test(verb) && on === 'Schema');
      const short = /^(find|findOne|findAll|findMulti|load|loadAll|count|store|getAll|dispense)$/.test(verb);
      if (short && on !== 'R') continue; // RedBean
      if (/^(insert|update|delete|query|collection|create|join|from)$/.test(verb) && !/^(db|DB|database|trx|tx|knex|conn|supabase\w*|client|qb|query\w*|builder|sql|cursor|firestore|)$/i.test(on.replace(/[)\]]/g, '')) && !(verb === 'from' || /join$/i.test(verb))) continue;
      if ((verb === 'from' && !on) || (/^(unique|exists)$/.test(verb) && on !== 'Rule')) continue;
      use(t, f, m.index + m[0].lastIndexOf(raw), setup ? 'sets it up' : /^(into|insertInto|updateTable|deleteFrom|replaceInto|dispense|store|insert|update|delete)$/.test(verb) || (/^(from|table|Table|collection)$/.test(verb) && /(\.|->)(insert\w*|update\w*|upsert\w*|delete\w*|truncate|increment|decrement)\(/.test(statement(f.bare, f.bare.indexOf(')', m.index + m[0].length) + 1 || f.bare.length))) ? 'changes it' : 'reads it', `${verb}(${raw})`, raw);
    }
    if (JS.has(f.lang)) for (const m of f.code.matchAll(/\b(?:knex|trx|kx)\s*\(\s*['"`](\w+)['"`]\s*\)([\s\S]{0,300})/g)) { const t = isTable(m[1]); if (t) use(t, f, m.index, /\.(insert|update|del|delete|increment|decrement|truncate)\(/.test(m[2].split(';')[0]) ? 'changes it' : 'reads it', `knex(${m[1]})`, m[1]); }
  }

  for (const f of files) {
    if (f.made || /^(sql|proto|css|page|blade)$/.test(f.lang)) continue;
    // Django writes the steps of its tables with the name of the class.
    if (f.lang === 'python' && /(^|\/)migrations\//.test(f.path)) for (const m of f.code.matchAll(/\b(?:model_name\s*=\s*|(?:CreateModel|DeleteModel)\(\s*(?:name\s*=\s*)?)['"](\w+)['"]/g)) { const t = isTable(m[1]); if (t) use(t, f, m.index + m[0].lastIndexOf(m[1]), 'sets it up', 'a step that changes the table', m[1]); }
    if (f.lang === 'php') for (const m of f.code.matchAll(/['"|](?:unique|exists):(\w+)/g)) if (isTable(m[1])) use(isTable(m[1]), f, m.index + m[0].length - 1, 'reads it', `the check ${m[0].slice(1)}`, m[1]);
    // A list with the names of tables, that the code goes through: three or more, near each other.
    const all = [...f.code.matchAll(/(['"`])(\w+)\1|^\s*(\w+)\s*:/gm)].map((m) => ({ n: m[2] ?? m[3], t: isTable(m[2] ?? m[3]), at: m.index + m[0].search(/\w/) })).filter((x) => x.t).map((x) => ({ ...x, l: line(f, x.at) }));
    for (const x of all) { const near = new Set(all.filter((y) => Math.abs(y.l - x.l) < 9).map((y) => y.t)); if (near.size > 2 && [...near].filter((t) => /_/.test(t)).length > 1) use(x.t, f, x.at, 'names it in a list', 'the name is in a list the code goes through', x.n, 'best guess'); }
  }

  // Drizzle: a table is a constant. `from(orders)` reads it, `insert(orders)` changes it.
  const constants = new Map();
  for (const t of tables.filter((x) => x.how === 'Drizzle')) { const f = here.get(t.file); for (const m of f.code.matchAll(new RegExp(`\\b(?:const|let|var)\\s+([\\w$]+)\\s*=\\s*[\\w.]*Table\\(\\s*['"\`]${t.name}['"\`]`, 'g'))) constants.set(`${t.file}\0${m[1]}`, t.name); }
  if (constants.size) for (const f of js) {
    const mine = new Map(); const word = (w) => { if (!mine.has(w)) { const s = meaning(f, w); mine.set(w, s ? constants.get(`${s.file}\0${s.name}`) ?? null : null); } return mine.get(w); };
    for (const m of f.bare.matchAll(/\.(from|insert|update|delete|leftJoin|rightJoin|innerJoin|fullJoin|crossJoin|\$count|references)\(\s*(?:\(\)[^=\n]*=>\s*)?([\w$]+(?:\.[\w$]+)?)/g)) { const [a] = m[2].split('.'); const t = word(m[2]) ?? word(a); if (t) use(t, f, m.index + m[0].length - 1, /^(insert|update|delete)$/.test(m[1]) ? 'changes it' : m[1] === 'references' ? 'points to it' : 'reads it', `${m[1]}(${m[2]})`, m[2].split('.')[0]); }
    for (const m of f.bare.matchAll(/\.query\.([\w$]+)\.(findMany|findFirst)\(/g)) for (const [k, t] of constants) if (k.endsWith(`\0${m[1]}`)) use(t, f, m.index, 'reads it', `query.${m[1]}`, m[1]);
  }
  // A table that is given on, to a library or a function, or one of its columns that another table points to.
  if (constants.size) for (const f of js) for (const local of jsNames.get(f.path).in.keys()) {
    const s = meaning(f, local), t = s && constants.get(`${s.file}\0${s.name}`); if (!t || uses.has(`${f.path}\0${t}`)) continue;
    const m = [...f.bare.matchAll(new RegExp(`(?<![\\w$.])${local.replace(/\$/g, '\\$')}(?![\\w$])(\\.\\w+)?`, 'g'))].find((x) => !/\btypeof\s+$/.test(f.bare.slice(Math.max(0, x.index - 10), x.index)) && !/^[^;]*?\bfrom\s*['"]/.test(f.bare.slice(x.index, x.index + 600)) && (x[1] || !/^\s*:/.test(f.bare.slice(x.index + local.length))));
    if (m) use(t, f, m.index, m[1] && [...constants.keys()].some((k) => k.startsWith(`${f.path}\0`)) ? 'points to it' : 'uses it', m[1] ? `${local}${m[1]}` : 'gives it to other code', local, m[1] ? 'proven' : 'best guess');
  }
  for (const t of tables) if (here.has(t.file) && !uses.has(`${t.file}\0${t.name}`)) { const f = here.get(t.file), at = f.text.split('\n').slice(0, t.line - 1).join('\n').length + (t.line > 1 ? 1 : 0); use(t.name, f, at, 'sets it up', 'describes the table', null); }

  // Prisma: prisma.user.findMany()
  const prisma = new Map(tables.filter((t) => t.how === 'Prisma').map((t) => [t.name[0].toLowerCase() + t.name.slice(1), t.name]));
  if (prisma.size) for (const f of js) for (const m of f.bare.matchAll(/\.\s*(\w+)\s*\.\s*(find(?:Many|First|Unique)(?:OrThrow)?|create(?:Many(?:AndReturn)?)?|update(?:Many(?:AndReturn)?)?|upsert|delete(?:Many)?|count|aggregate|groupBy)\s*\(/g)) if (prisma.has(m[1])) use(prisma.get(m[1]), f, m.index + m[0].indexOf(m[1]), CHANGES.test(m[2]) ? 'changes it' : 'reads it', `${m[1]}.${m[2]}`, m[1]);

  // ---------- a class that stands for a table ----------
  // The body of a method in the file of the class: does it work with the database?
  const DATA = { ruby: /\b(where|find_by|find|create!?|update!?|save!?|transaction|joins|order|insert|upsert|select_all|execute|first|pluck|exists\?|count|delete_all|destroy)\b/, php: /(->|::)(where\w*|query|save|create|update|delete|get|first\w*|find\w*|insert|join|newQuery)\(/, python: /\.(objects|query|session|save|execute|filter|get|select|delete)\b/, rust: /\b(table|dsl|execute|load|first|get_result|get_results|insert_into|replace_into|diesel)\b/ };
  const methodBody = (f, name) => {
    const re = { ruby: `^([ \\t]*)(?:def\\s+self\\.${name}(?![\\w?!])|scope\\s+:${name}\\b)`, php: `^([ \\t]*)[\\w ]*\\bfunction\\s+(?:scope)?${name}\\s*\\(`, python: `^([ \\t]*)(?:async\\s+)?def\\s+${name}\\b`, rust: `^([ \\t]*)(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?fn\\s+${name}\\b` }[f.lang];
    const m = re && f.bare.match(new RegExp(re.replace(name, name.replace(/[?!]/g, '\\$&')), 'mi')); if (!m) return null;
    if (/^\s*scope\b/.test(m[0])) return 'where';
    if (f.lang === 'php' || f.lang === 'rust') { const b = f.bare.indexOf('{', m.index); return f.bare.slice(b, past(f.bare, b)); }
    const rest = f.bare.slice(m.index + m[0].length).split('\n'); const end = rest.findIndex((l, i) => i && l.trim() && l.match(/^[ \t]*/)[0].length <= m[1].length); return rest.slice(0, end < 0 ? undefined : end).join('\n');
  };
  const linked = new Set(names.links.filter((l) => l.sure === 'proven' || /ruby|erb/.test(here.get(l.file).lang)).map((l) => `${l.file}\0${l.to}`));
  const seesClass = (f, cls, file) => (f.path === file ? true : f.lang === 'php' || f.lang === 'blade' ? names.phpNames.get(f.path)?.(cls) === file : f.lang === 'python' ? f.imports.some((i) => i.resolved === file || (i.resolved?.endsWith('__init__.py') && file.startsWith(posix.dirname(i.resolved)))) && new RegExp(`import[^=]*\\b(${cls}|models)\\b`).test(f.bare) : linked.has(`${f.path}\0${file}`));
  const classes = new Map(); for (const t of tables) for (const m of t.models) classes.set(m.name, [...(classes.get(m.name) ?? []), { table: t.name, file: m.file }]);
  const touching = new Map();
  const touches = (file, cls, name, depth = 0) => { const k = `${file}\0${name}`; if (touching.has(k)) return touching.get(k); touching.set(k, false); const f = here.get(file), b = f && methodBody(f, name); const r = Boolean(b) && (DATA[f.lang]?.test(b) || (depth < 3 && [...b.matchAll(/(?:\b(?:self|Self|static|cls)|\b[A-Z]\w*)(?:\.|::)(\w+[?!]?)/g)].some((m) => touches(file, cls, m[1], depth + 1)))); touching.set(k, r); return r; };
  for (const f of files) {
    if (!['ruby', 'erb', 'php', 'blade', 'python', 'rust'].includes(f.lang) || f.made) continue;
    const lang = { erb: 'ruby', blade: 'php' }[f.lang] ?? f.lang, saves = new RegExp(lang === 'ruby' ? '\\.(save|update|destroy)!?\\b' : lang === 'php' ? '->(save|update|delete|forceFill)\\(' : '\\.save\\(').test(f.bare);
    const near = new Map();
    for (const m of f.bare.matchAll(/(?<![\w:$.\\])(?:models\.)?([A-Z]\w*)(\.|::)(\w+[?!]?)/g)) {
      const cls = classes.get(m[1])?.find((c) => { const k = `${m[1]}\0${c.file}`; if (!near.has(k)) near.set(k, seesClass(f, m[1], c.file)); return near.get(k); }); if (!cls) continue;
      const verb = m[3]; if (verb === 'class' || (lang === 'ruby' && m[2] === '::')) continue;
      const known = READS[lang]?.test(verb), own = !known && touches(cls.file, m[1], verb); if (!known && !own) continue;
      if (lang === 'ruby' && verb === 'new' && !saves) continue;
      const after = statement(f.bare, m.index + m[0].length);
      const what = verb === 'new' || CHANGES.test(verb) || /(\.|->)(update\w*|delete\w*|destroy\w*|create\w*|get_or_create|bulk_\w+|insert\w*|firstOrCreate|increment|decrement|save\w*|attach|detach|sync\w*|forceDelete|restore)!?(\(|$)/m.test(after) ? 'changes it' : 'reads it';
      use(cls.table, f, m.index, what, `${m[1]}${m[2]}${verb}${own ? ', which works with the table' : ''}`, m[1]);
    }
    if (lang === 'python') for (const m of f.bare.matchAll(/\b(query|select|insert|update|delete|join|outerjoin|get|select_from|with_entities|get_object_or_404|get_list_or_404)\(\s*(?:models\.)?([A-Z]\w*)\b(?!\s*\()/g)) { const cls = classes.get(m[2])?.find((c) => seesClass(f, m[2], c.file)); if (cls) use(cls.table, f, m.index + m[0].length - 1, /^(insert|update|delete)$/.test(m[1]) ? 'changes it' : 'reads it', `${m[1]}(${m[2]})`, m[2]); }
    if (/^(php|python)$/.test(lang) && saves) for (const m of f.bare.matchAll(lang === 'php' ? /\bnew\s+([A-Z]\w*)\b/g : /(?<![\w.])(?:models\.)?([A-Z]\w*)\(/g)) { const cls = classes.get(m[1])?.find((c) => seesClass(f, m[1], c.file)); if (cls) use(cls.table, f, m.index + m[0].indexOf(m[1]), 'changes it', `makes a new ${m[1]} and saves`, m[1], 'best guess'); }
    if (lang === 'rust') { const real = tables.filter((t) => t.schema && t.schema !== f.path); if (real.length && /\bschema\b|\bdiesel::/.test(f.bare)) for (const t of real) for (const m of f.bare.matchAll(new RegExp(`(?<![\\w:])${t.name}::(table|dsl|\\w+)`, 'g'))) { const b = f.bare.slice(Math.max(0, m.index - 40), m.index), after = f.bare.slice(m.index); use(t.name, f, m.index, /(insert_into|update|delete|replace_into)\(\s*$/.test(b) || /^\w+::table[^;]{0,200}?\)\s*\.set\(/.test(after) ? 'changes it' : 'reads it', `${t.name}::${m[1]}`, t.name); } }
  }
  // Mongoose, TypeORM, Sequelize: the class or model is imported, and its methods are the queries.
  for (const f of js) for (const m of f.bare.matchAll(/(?<![\w$.])([A-Z]\w*)\.(find\w*|create|insertMany|update\w*|delete\w*|count\w*|aggregate|exists|distinct|bulkWrite|save|destroy|upsert|findOrCreate|replaceOne|createQueryBuilder|query)\(|\b(?:getRepository|InjectRepository|InjectModel|Repository|EntityRepository|forFeature)\s*[(<]\s*\[?\s*([A-Z]\w*)/g)) { const n = m[1] ?? m[3], cls = classes.get(n); if (!cls) continue; const s = meaning(f, n), c = cls.find((x) => x.file === s?.file || x.file === f.path); if (c) use(c.table, f, m.index + m[0].indexOf(n), m[2] ? (CHANGES.test(m[2]) ? 'changes it' : 'reads it') : 'reads and changes it', m[2] ? `${n}.${m[2]}` : `the store of ${n}`, n); }
  // Entity Framework: context.Orders. Java and Kotlin: a repository for a class.
  const sets = tables.filter((t) => t.sets);
  if (sets.length) for (const f of of('csharp', 'razor')) if (!f.made) for (const t of sets) for (const s of t.sets) for (const m of f.bare.matchAll(new RegExp(`(\\w*(?:[cC]ontext|[dD]b)\\w*)(?:\\.Value)?\\s*[?!]?\\.\\s*(${s})\\b(?!\\s*\\()([^;]{0,300})`, 'g'))) use(t.name, f, m.index + m[0].indexOf(s, m[1].length), /^\s*\.\s*(Add|Update|Remove|Attach|ExecuteDelete|ExecuteUpdate)/.test(m[3]) ? 'changes it' : 'reads it', `${m[1]}.${s}`, s);
  const repos = new Map(); for (const f of of('java', 'kotlin')) for (const m of f.bare.matchAll(/\binterface\s+(\w+)[^{;]*?(?:Repository|Dao)<\s*(\w+)/g)) { const c = classes.get(m[2])?.[0]; if (c) { repos.set(m[1], c); use(c.table, f, m.index, 'reads and changes it', `the store of ${m[2]}`, m[1]); } }
  if (repos.size) for (const f of of('java', 'kotlin')) for (const [r, c] of repos) { const v = f.bare.match(new RegExp(`\\b${r}\\s+(\\w+)|\\b(\\w+)\\s*:\\s*${r}\\b`)); const n = v?.[1] ?? v?.[2]; if (n) for (const m of f.bare.matchAll(new RegExp(`\\b${n}\\s*\\.\\s*(\\w+)\\(`, 'g'))) use(c.table, f, m.index, CHANGES.test(m[1]) ? 'changes it' : 'reads it', `${n}.${m[1]}`, n); }
  for (const f of of('elixir')) for (const m of f.bare.matchAll(/\b(?:from\s*\(?\s*\w+\s+in\s+|Repo\.\w+!?\(\s*)([A-Z][\w.]*)/g)) { const short = m[1].split('.').pop(), hit = tables.flatMap((t) => t.models.map((x) => ({ t: t.name, ...x }))).filter((x) => x.name.split('.').pop() === short); if (hit.length === 1) use(hit[0].t, f, m.index + m[0].length - 1, 'reads it', m[0].trim().slice(0, 40), short); }

  // ---------- code that calls an address ----------
  const call = (f, a, at, how, word, sure = 'proven', extra = {}) => { if (a.file === f.path) return; const key = `${f.path}\0${a.file}\0${a.name}`, old = calls.get(key); if (!old || (old.sure !== 'proven' && sure === 'proven')) calls.set(key, { file: f.path, to: a.file, name: a.name, line: line(f, at), to_line: a.line, how, sure, word, ...extra }); };
  const ways = addresses.filter((a) => a.path).map((a) => ({ ...a, bits: a.path.replace(/\{[\w.]+=([^{}]*)\}/g, (_, x) => x.replace(/(^|\/)\*\*$/, '$1<path:rest>').replace(/(^|\/)\*(?=\/|$)/g, '$1{one}')).replace(/^\/|\/$/g, '').split('/').filter(Boolean).map((s) => (/^(\[\[?\.\.\.|\*|<path:|\{\.\.\.)|\*$|\.\*|^\{[^}]*=\*\*/.test(s) ? { rest: true } : /^[:[<{(]|\{[^}]*\}|<[^>]+>|^\w+\(\/:/.test(s) ? { any: true, tail: s.replace(/^.*[\]>})]/, '') } : { is: s })) }));
  const byBit = new Map(); for (const w of ways) for (const b of w.bits) if (b.is) byBit.set(b.is, [...(byBit.get(b.is) ?? []), w]);
  // The parts of the address against the parts of the text, from the front; `skip` parts of the address may be missing.
  const fits = (w, seg, skip) => { const b = w.bits.slice(skip); let fixed = 0; for (let i = 0; i < b.length; i += 1) { if (b[i].rest) return fixed ? fixed + 0.5 : 0; if (i >= seg.length) return 0; if (b[i].any) { if (!seg[i]) return 0; continue; } if (b[i].is !== seg[i]) return 0; fixed += 1; } return b.length === seg.length ? fixed : 0; };
  const DOOR = /\b(fetch|axios|ky|got|request|ajax|XMLHttpRequest|HttpClient|http|client|api|curl|href|action|src|url|redirect\w*|link_to\w*|button_to|form_with|form_tag|form_for|visit|navigate\w*|goto|push|replace|open|location|sendBeacon|EventSource|WebSocket|useSWR|get|post|put|patch|delete|GET|POST|PUT|PATCH|DELETE|endpoint|path|to|Get\w*Async|Post\w*Async|Put\w*Async|Delete\w*Async|uri|URI)\b[^\n]{0,80}$/;
  const written = new Set(addresses.map((a) => `${a.from}\0${a.at}`));
  // `${list}/export`, where list is a text in the same file.
  const fixed = (f, raw, depth = 0) => { const m = raw.match(/^\$\{(\w+)\}(?=\/)/); const v = m && depth < 4 && f.code.match(new RegExp(`\\b(?:const|let|var)\\s+${m[1]}\\s*(?::[^=\\n]+)?=\\s*(["'\`])((?:https?:)?[^\\n]*?)\\1\\s*(?:;|\\n|$)`))?.[2]; return v ? fixed(f, v + raw.slice(m[0].length), depth + 1) : raw; };
  const usesWay = (f, raw, at, before, after) => {
    let p = fixed(f, raw).replace(/<%=?[\s\S]*?%>|\{\{[\s\S]*?\}\}|\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}|#\{[^{}]*\}|%[sd]|\{\w*(?::[^}]*)?\}|\$\w+/g, '\u0001').replace(/^(?:https?:\/\/(?:(?:[\w-]+\.)*localhost|127\.0\.0\.1|\[::1\]|[\w.-]+\.test)(?::\d+|:\u0001)?|\u0001)(?=\/)/, '').replace(/[?#][\s\S]*$/, '').replace(/\/$/, '');
    if (!/^\/[^/\s]/.test(p) || /\s|[<>|\\^*]/.test(p) || p.length > 200) return;
    const seg = p.slice(1).split('/'); if (seg.every((s) => s === '\u0001') || isPage(seg) || /\broutes\s*=\s*\[[^\]]*$/.test(before)) return;
    const some = [...new Set(seg.filter((s) => byBit.has(s)).flatMap((s) => byBit.get(s)))]; if (!some.length || /^\s*,\s*(func\b|async\s*\(|function\b|\([\w\s,:{}]*\)\s*=>|web::)/.test(after)) return; // the last: here the address is made, not called
    let best = [], how = 'exact';
    const top = (list) => { const max = Math.max(...list.map((x) => x[1])); return list.filter((x) => x[1] === max).map((x) => ({ ...x[0], skip: x[2] ?? 0 })); };
    let hit = some.map((w) => [w, fits(w, seg, 0)]).filter((x) => x[1]);
    if (hit.length) best = top(hit); else {
      // The address stands behind something that is not in this text: a folder of the app, a prefix, a version.
      hit = some.flatMap((w) => [1, 2, 3].filter((k) => w.bits.length > k && w.bits.slice(0, k).every((b) => b.is)).map((k) => [w, fits(w, seg, k), k])).filter((x) => x[1] >= (x[1] % 1 || (seg.length < 2 && !/[-_]/.test(seg[0])) ? 2 : 1));
      if (!hit.length && some.some((w) => w.part)) hit = some.filter((w) => w.part).flatMap((w) => [1, 2, 3].filter((k) => seg.length > k).map((k) => [w, fits(w, seg.slice(k), 0), 0, k])).filter((x) => x[1] >= 2 || (x[1] && seg[x[3] - 1] !== '\u0001' && posix.basename(x[0].file).toLowerCase().startsWith(seg[x[3] - 1].replace(/s$/, '').toLowerCase())));
      if (!hit.length) return; best = top(hit); how = 'behind';
    }
    if (best.some((w) => w.file === f.path)) return; // it speaks about its own address
    // The kind of request, when it is written next to it.
    const verb = after.match(/^[\s\S]{0,200}?\bmethod\s*[:=]\s*['"]?(\w+)/)?.[1] ?? before.match(/\bmethod\s*[:=]\s*['"](\w+)['"][^<>]{0,120}$/)?.[1] ?? before.match(/(?:\.|\b)(get|post|put|patch|delete)(?:Async|_json|JSON|Json|AsJsonAsync)?\s*(?:<[^>()]*>)?\(\s*['"`$@]*$/i)?.[1]
      ?? (/<form[^<>]*$/.test(before) ? null : /\b(href|redirect\w*|see_other|goto|visit|link_to|fetch|Location|location)\b[^\n;]{0,60}$/.test(before) ? 'GET' : null);
    if (verb && best.length > 1) { const v = best.filter((w) => w.verb === verb.toUpperCase()); if (v.length) best = v; }
    const kept = new Set(best.map((w) => w.file)); const word = seg.filter((s) => s !== '\u0001').at(-1);
    if (kept.size > 1) { // the server that stands nearest to this file
      const shared = (w) => { const a = w.file.split('/'), b = f.path.split('/'); let i = 0; while (i < a.length && a[i] === b[i]) i += 1; return i; }; const max = Math.max(...best.map(shared)), close = best.filter((w) => shared(w) === max);
      const ends2 = new Set(best.map((w) => w.bits.slice(w.skip).map((b) => b.is ?? '*').join('/')));
      if (new Set(close.map((w) => w.file)).size === 1 && how === 'behind') best = close;
      else if (kept.size <= 3 && ends2.size === 1) { for (const w of new Map(best.map((x) => [x.file, x])).values()) call(f, w, at, `address ${p.replaceAll('\u0001', '…')}, which ${kept.size} parts of the app answer`, word, 'best guess'); return; } else { notSure.push({ file: f.path, line: line(f, at), what: 'address', name: p.replaceAll('\u0001', '…'), options: [...new Map(best.map((w) => [w.file, { to: w.file, name: w.name, to_line: w.line }])).values()].slice(0, 8) }); return; }
    }
    const door = !/(startsWith|endsWith|includes|indexOf|match\w*|test|[!=]==?|starts_with|str_starts_with|start_with\?)\s*\(?\s*['"`$@]*$/.test(before) && !best[0].part && DOOR.test(before.replace(/['"`$@]*$/, '')) || /^\s*<form/.test(before);
    call(f, best[0], at, `address ${p.replaceAll('\u0001', '…')}`, word, how === 'exact' && door ? 'proven' : 'best guess');
  };
  if (ways.length) for (const f of files) {
    if (['sql', 'proto', 'css', 'prisma'].includes(f.lang) || f.made) continue;
    for (const m of f.code.matchAll(/(["'`])((?:https?:\/\/(?:(?:[\w-]+\.)*localhost|127\.0\.0\.1|[\w.-]+\.test)[:\w${}.]*|\$\{[^{}\n]*\}|\{\{[^{}\n]*\}\}|<%=[^%\n]*%>|\{\w+\})?\/(?:(?!\1)[^\n\\])*)\1/g)) {
      const at = m.index + 1; if (written.has(`${f.path}\0${line(f, m.index)}`)) continue;
      usesWay(f, m[2], at, f.code.slice(Math.max(0, m.index - 160), m.index + 1), f.code.slice(m.index + m[0].length, m.index + m[0].length + 220));
    }
  }
  // api.get('songs'): the front part of the address, with its slash, is in the settings of `api`.
  if (ways.length) for (const f of js) for (const m of f.code.matchAll(/\b(?:\$?http|\$?api|\$?axios|\w*[cC]lient|request|ky|got|fetcher|rest)\s*\.\s*(get|post|put|patch|delete|del|head)\w*(?:<[^()]*>)?\(\s*(['"`])([A-Za-z$][^'"`\n]*)\2/g)) if (!/^\w+:|^https?/.test(m[3])) { const at = m.index + m[0].length - m[3].length - 1; usesWay(f, `/${m[3]}`, at, f.code.slice(Math.max(0, at - 160), at), f.code.slice(at + m[3].length + 1, at + m[3].length + 220)); }
  // http.get(this.baseUrl + 'orders/' + id): an address that is glued together.
  if (ways.length) for (const f of js) for (const m of f.bare.matchAll(/\b\w*(?:[hH]ttp|[cC]lient|[aA]pi|[aA]xios|request)\w*\s*\.\s*(get|post|put|patch|delete)(?:<[^()]*>)?\(/g)) { const open = m.index + m[0].length - 1, end = past(f.bare, open), first = split(f.code.slice(open + 1, end - 1), f.bare.slice(open + 1, end - 1))[0] ?? ''; if (!first.includes('+') || first.length > 400) continue; let n = 0; const bare = f.bare.slice(open + 1, open + 1 + first.length + 20); const bits = []; let from = 0, depth = 0; for (let k = 0; k <= first.length; k += 1) { if ('([{'.includes(bare[k] ?? 'x')) depth += 1; else if (')]}'.includes(bare[k] ?? 'x')) depth -= 1; if (k === first.length || (bare[k] === '+' && !depth)) { bits.push(first.slice(from, k).trim()); from = k + 1; } } const raw = bits.map((b) => { const t = b.match(/^(['"`])([\s\S]*)\1$/); if (t) { n += 1; return t[2]; } return '${x}'; }).join(''); if (!n) continue; const at = open + 1; usesWay(f, `/${raw.replace(/^\$\{x\}\/?/, '').replace(/^\//, '')}`, at, f.code.slice(Math.max(0, m.index - 20), open + 1), ''); }
  // A timer or a script that calls an address of the app.
  if (ways.length) for (const x of map.files) if (/\.(ya?ml|sh|toml|json)$/.test(x.path) && !x.not_read && !/(^|\/)(package(-lock)?|composer|tsconfig[\w.]*)\.json$|lock/.test(x.path) && (x.lines ?? 0) < 3000) { let text; try { text = fs.readFileSync(path.join(project, x.path), 'utf8'); } catch { continue; } if (!/\bcurl\b|\bwget\b|"crons"|schedule/.test(text)) continue; const f = { path: x.path, text }; for (const m of text.matchAll(/(?:^|[\s"'=])(?:https?:\/\/[^\s"'/]+|\$\{\{[^}]*\}\}|\$\{?\w+\}?)?(\/[\w\-]+(?:\/[\w\-${}]+)+)(?=[\s"'?]|$)/gm)) usesWay(f, m[1], m.index + m[0].indexOf(m[1]), 'curl ', ''); }

  // Names that a framework gives to an address: orders_path, route('orders.show'), url_for('orders.show'), {% url 'order' %}
  const named = new Map(); for (const a of addresses) if (a.call) named.set(a.call, [...(named.get(a.call) ?? []), a]);
  const byCall = (f, n, at, how) => { const l = named.get(n); if (!l) return; const to2 = new Set(l.map((a) => a.file)); if (to2.size === 1) call(f, l[0], at, how, n); else notSure.push({ file: f.path, line: line(f, at), what: 'address', name: n, options: [...new Map(l.map((a) => [a.file, { to: a.file, name: a.name, to_line: a.line }])).values()].slice(0, 8) }); };
  if (named.size) for (const f of files) {
    if (f.lang === 'ruby' || f.lang === 'erb') { if (/(^|\/)config\/routes/.test(f.path)) continue; for (const m of f.bare.matchAll(/(?<![\w@.:])(\w+?)_(?:path|url)\b(?!\s*=[^=~>]|:(?!:))/g)) if (!/\bdef\s+$/.test(f.bare.slice(Math.max(0, m.index - 6), m.index))) byCall(f, m[1], m.index, `${m[0]} names the address`); } else if (f.lang === 'php' || f.lang === 'blade') for (const m of f.code.matchAll(/\b(?:route|to_route|redirectToRoute|signedRoute|temporarySignedRoute)\(\s*['"]([\w.-]+)['"]/g)) byCall(f, m[1], m.index + m[0].indexOf(m[1]), `route(${m[1]})`); else if (f.lang === 'python' || f.lang === 'page') for (const m of f.code.matchAll(/\b(?:reverse|reverse_lazy|redirect|url_for|resolve_url)\(\s*['"]([\w.:-]+)['"]|\{%-?\s*url\s+['"]([\w.:-]+)['"]/g)) { const n = m[1] ?? m[2]; byCall(f, named.has(n) ? n : n.split(':').pop(), m.index + m[0].indexOf(n), `${m[2] ? 'url' : m[0].split('(')[0]} ${n}`); } else if (JS.has(f.lang)) for (const m of f.code.matchAll(/(?<![\w$])route\(\s*['"]([\w.-]+)['"]/g)) byCall(f, m[1], m.index + m[0].indexOf(m[1]), `route(${m[1]})`);
  }
  // gRPC: the client calls the method by its name.
  const rpc = new Map(); for (const a of addresses) if (a.rpc) rpc.set(a.rpc.toLowerCase(), [...(rpc.get(a.rpc.toLowerCase()) ?? []), a]);
  if (rpc.size) for (const f of files) { if (f.made) continue; for (const m of f.bare.matchAll(/\b(\w*)\s*(?:\(\)|\?)?\s*\.\s*(\w+)\s*(?:<[^>()]*>)?\(/g)) { const l = rpc.get(m[2].replace(/Async$/, '').replaceAll('_', '').toLowerCase()); if (!l) continue; const on = m[1].toLowerCase(), hit = l.filter((a) => a.file !== f.path && (/client|stub|connect/.test(on) || on.includes(a.service.replace(/Service$/, '').toLowerCase()))); const one = hit.length > 1 ? hit.filter((a) => on.includes(a.service.replace(/Service$/, '').toLowerCase())) : hit; if (one.length === 1) call(f, one[0], m.index + m[0].indexOf(m[2]), `${m[1]}.${m[2]} calls the server`, m[2]); } }

  // Server actions: functions of the server that a screen calls or gives to a form.
  const actionFiles = new Map();
  for (const f of js) if (/^\s*(['"])use server\1/.test(f.code.trimStart().slice(0, 20)) && !f.test) for (const m of f.bare.matchAll(/^export\s+(?:async\s+function|const)\s+([\w$]+)/gm)) { const a = { name: m[1], verb: 'ACTION', path: null, file: f.path, line: line(f, m.index), from: f.path, at: line(f, m.index), how: 'server action' }; addresses.push(a); actionFiles.set(`${f.path}\0${m[1]}`, a); }
  if (actionFiles.size) for (const f of js) for (const [local, [, , at]] of jsNames.get(f.path).in) { const s = meaning(f, local), a = s && actionFiles.get(`${s.file}\0${s.name}`); if (!a) continue; const rest = f.bare.slice(at).replace(/^[^;\n]*from[^\n]*\n?/, ''); const i = f.bare.search(new RegExp(`(?<![\\w$.'"])${local.replace(/\$/g, '\\$')}(?![\\w$])(?!['"\\s]*(?:,[^;{}]*)?\\}\\s*from)`)); const all = [...f.bare.matchAll(new RegExp(`(?<![\\w$.])${local.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))].filter((m) => !/^\s*(import|export)\b/.test(f.bare.slice(f.bare.lastIndexOf(';', m.index) + 1, m.index + 1).trimStart()) || !/\bfrom\b/.test(f.bare.slice(m.index, m.index + 400).split(';')[0])); const u = all.at(0); if (!u || i < 0 || !rest) continue; const jsx = f.bare.slice(0, u.index).match(/<([A-Z]\w*)[^<>]*$/)?.[1]; call(f, a, u.index, /^\s*\(/.test(f.bare.slice(u.index + local.length)) ? 'calls it' : jsx ? `gives it to ${jsx}` : 'uses it', local); }
  // tRPC and GraphQL: the operation is called by its name.
  const ops = new Map(); for (const a of addresses) if (a.operation) ops.set(a.operation, [...(ops.get(a.operation) ?? []), a]);
  // A router gives the operation another name: router({ find: findTeamsRoute })
  for (const f of js) if (/[rR]outer\(\s*\{/.test(f.bare)) for (const m of f.bare.matchAll(/^\s*(\w+)\s*:\s*([A-Za-z_$][\w$]*)\s*,?\s*$/gm)) { const s = meaning(f, m[2]), a = s && addresses.find((x) => x.operation === s.name && x.file === s.file); if (a && a.operation !== m[1]) ops.set(m[1], [...(ops.get(m[1]) ?? []), a]); }
  if (ops.size) for (const f of js) { if (!/trpc|api\b|caller|gql|graphql/i.test(f.code)) continue; for (const m of f.bare.matchAll(/\b(\w+)((?:\.\w+)*)\.(\w+)\.(useQuery|useMutation|useSuspenseQuery|useInfiniteQuery|query|mutate|queryOptions|mutationOptions|prefetch|fetch|invalidate)\(/g)) { const l = ops.get(m[3]); if (!l) continue; const word = m[2].split('.').filter(Boolean).pop()?.toLowerCase(); const hit = l.length > 1 && word ? l.filter((a) => a.file.toLowerCase().replace(/[-_]/g, '').includes(word)) : l; if (new Set(hit.map((a) => a.file)).size === 1) call(f, hit[0], m.index + m[0].indexOf(`.${m[3]}`) + 1, `${m[1]}${m[2]}.${m[3]}`, m[3], l.length === 1 || hit.length === 1 ? 'proven' : 'best guess'); else notSure.push({ file: f.path, line: line(f, m.index), what: 'address', name: `${m[2].slice(1)}.${m[3]}`, options: l.slice(0, 8).map((a) => ({ to: a.file, name: a.name, to_line: a.line })) }); } }
  // What the button follower found: from the screen, over every step, to the address.
  const acts = readJson(path.join(folderOf(project), 'actions.json'));
  for (const a of acts?.actions ?? []) for (const l of a.links) { const last = l.steps?.at(-1); if (l.to !== 'API' || !last || !here.has(a.file) || !here.has(last.file) || !/^(proven|best guess)$/.test(l.result)) continue; const f = here.get(a.file); if (last.file === a.file) continue; const key = [...calls.keys()].find((k) => k.startsWith(`${a.file}\0${last.file}\0`)); if (key) continue; const at = f.text.split('\n').slice(0, a.line - 1).join('\n').length + (a.line > 1 ? 1 : 0); call(f, { file: last.file, name: l.api, line: last.line }, at, `the button leads to it in ${l.steps.length} steps`, null, l.result, { handed: true });
    // Two parts of the app with the same address behind another front part: the screen can be in both.
    const own = ways.find((w) => w.file === last.file && w.name === l.api); if (own && own.bits.length > 1) for (const w of ways) if (w.file !== own.file && w.verb === own.verb && w.bits.length === own.bits.length && w.bits[0].is !== own.bits[0].is && JSON.stringify(w.bits.slice(1)) === JSON.stringify(own.bits.slice(1))) call(f, w, at, 'the same address in another part of the app', null, 'best guess', { handed: true });
  }

  // An address or an action that one part of a screen gives to another part: <Photos uploadUrl={...} />
  const props = (f) => { const out = []; if (/\.[cm]?[jt]sx$/.test(f.path)) for (const m of f.bare.matchAll(/<([A-Z][\w.]*)(?=[\s/>])/g)) { let depth = 0, k = m.index + m[0].length; const from = k; for (; k < f.bare.length && k - from < 8000; k += 1) { const c = f.bare[k]; if (c === '{') depth += 1; else if (c === '}') depth -= 1; else if (c === '>' && !depth && f.bare[k - 1] !== '=') break; } let d = 0, start = 0; const body = f.bare.slice(from, k); for (const x of body.matchAll(/([\w$-]+)\s*=\s*\{|[{}]/g)) { if (x[1]) { if (!d) { start = x.index + x[0].length; let q = 1, e = start; for (; e < body.length && q; e += 1) if (body[e] === '{') q += 1; else if (body[e] === '}') q -= 1; out.push({ comp: m[1], name: x[1], value: f.code.slice(from + start, from + e - 1), from: from + start, to: from + e - 1 }); } d += 1; } else d += x[0] === '{' ? 1 : -1; } } return out; };
  const propsOf = new Map(); const propsIn = (f) => propsOf.get(f.path) ?? propsOf.set(f.path, props(f)).get(f.path);
  const word = (n) => new RegExp(`(?<![\\w$.])(?:(?:this\\.)?props\\.)?${n.replace(/\$/g, '\\$')}(?![\\w$])`, 'g');
  const handOn = (f, name, c, depth, seen) => { // `name` holds the address or action in this file
    // A value that is made from it has the same address in it.
    const holds = new Set([name]); for (const m of f.code.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*([^;\n]{0,300})/g)) if ([...holds].some((h) => word(h).test(m[2]))) holds.add(m[1]);
    for (const p of propsIn(f)) { const h = [...holds].find((x) => word(x).test(p.value)); if (!h || depth > 5) continue; const s = meaning(f, p.comp), g = s && here.get(s.file); const k = g && `${g.path}\0${p.name}`; if (!g || g === f || seen.has(k)) continue; seen.add(k);
      const uses2 = [...g.bare.matchAll(word(p.name))], inside = [...g.code.matchAll(new RegExp(`\\$\\{\\s*${p.name}\\b`, 'g'))]; const at = inside[0] ?? uses2.find((m) => /^\s*(\(|[),}])/.test(g.bare.slice(m.index + p.name.length)) && !/^\s*,?\s*[\w,\s:]*\}\s*(:|\))/.test(g.bare.slice(m.index + p.name.length, m.index + 400))) ?? uses2.at(-1); if (!at || uses2.length + inside.length < 2) continue;
      if (![...calls.keys()].some((x) => x.startsWith(`${g.path}\0${c.to}\0`))) call(g, { file: c.to, name: c.name, line: c.to_line }, at.index, /^\s*\(/.test(g.bare.slice(at.index + p.name.length)) ? 'calls it; another file gives it' : 'gets it from another file', p.name, 'best guess', { handed: true });
      handOn(g, p.name, c, depth + 1, seen); }
  };
  for (const c of [...calls.values()]) { const f = here.get(c.file); if (!f || !/\.[cm]?[jt]sx$/.test(c.file)) continue; const pos = f.text.split('\n').slice(0, c.line - 1).join('\n').length, text = f.code.split('\n')[c.line - 1] ?? '';
    const held = actionFiles.has(`${c.to}\0${c.name}`) ? c.word : text.match(/\b(?:const|let)\s+(\w+)\s*=/)?.[1] ?? null; const seen = new Set();
    if (held) handOn(f, held, c, 0, seen);
    for (const p of propsIn(f)) if (!held && p.from <= pos + text.length && p.to >= pos && p.value.includes(String(c.word))) { const s = meaning(f, p.comp), g = s && here.get(s.file); if (g && g !== f && !seen.has(g.path)) { seen.add(g.path); const at = [...g.bare.matchAll(word(p.name))], ins = g.code.search(new RegExp(`\\$\\{\\s*${p.name}\\b`)); if (at.length + (ins < 0 ? 0 : 1) > 1) { if (![...calls.keys()].some((x) => x.startsWith(`${g.path}\0${c.to}\0`))) call(g, { file: c.to, name: c.name, line: c.to_line }, ins < 0 ? at.at(-1).index : ins, 'gets it from another file', p.name, 'best guess', { handed: true }); handOn(g, p.name, c, 1, seen); } } }
  }

  // A part that many screens use with their own action (a form, a button) belongs to none of them.
  const given = new Map(); for (const [k, c] of calls) if (c.handed && c.word) { const g = `${c.file}\0${c.word}`; given.set(g, (given.get(g) ?? new Map()).set(c.to, k)); }
  for (const m of given.values()) if (m.size > 3) for (const k of [...calls].filter(([, c]) => c.handed && c.word && given.get(`${c.file}\0${c.word}`) === m).map(([x]) => x)) calls.delete(k);

  // ---------- a file that sends a request to the code behind it, and a page that is opened by the server ----------
  const add = (f, target, at, how, word, sure = 'proven') => { if (!target || target === f.path || !paths.has(target)) return; const k = `${f.path}\0${target}`, old = more.get(k); if (!old || (old.sure !== 'proven' && sure === 'proven')) more.set(k, { file: f.path, to: target, line: line(f, at), how, sure, word }); };
  for (const l of names.links) more.set(`${l.file}\0${l.to}`, l);
  for (const a of addresses) if (a.from !== a.file && here.has(a.from)) { const f = here.get(a.from); const at = f.text.split('\n').slice(0, a.at - 1).join('\n').length + (a.at > 1 ? 1 : 0); add(f, a.file, at, `sends ${a.name} to it`, null); }
  const pages = [...paths].filter((p) => /\.(erb|haml|slim|blade\.php|html?|jinja2?|twig|hbs|ejs|njk|cshtml|gohtml|tmpl|leex|heex)$|\.(jbuilder|builder|mustache|pug)$/.test(p));
  const page = (tail, near) => { const l = pages.filter((p) => p === tail || p.endsWith(`/${tail}`)); if (l.length < 2) return l[0]; const s = l.filter((p) => p.startsWith(near)); return s.length === 1 ? s[0] : null; };
  const railsPage = (base, name, part) => { const d = posix.dirname(name), b = `${part ? '_' : ''}${posix.basename(name)}`; return pages.filter((p) => p.startsWith(posix.join(base, d, `${b}.`))); };
  for (const f of files) {
    if (f.lang === 'ruby' || f.lang === 'erb') {
      const c = f.path.match(/^(.*?)app\/controllers\/(.+)_controller\.rb$/), v = f.path.match(/^(.*?app\/views\/)(.+)\/[^/]+$/), base = c ? `${c[1]}app/views` : v ? v[1] : `${f.path.match(/^(.*?)app\//)?.[1] ?? ''}app/views`, own = c?.[2] ?? v?.[2];
      const show = (n, part, at, how) => { const p = n.includes('/') ? railsPage(base, n, part) : own ? railsPage(base, `${own}/${n}`, part) : []; for (const x of p) add(f, x, at, how, posix.basename(n)); return p.length; };
      for (const m of f.code.matchAll(/\brender(?:_to_string)?\s*\(?\s*(?:(partial|template|action|layout):\s*|:(partial|template|action)\s*=>\s*)?(?:['"]([\w/]+)['"]|:(\w+))/g)) show(m[3] ?? m[4], m[1] === 'partial' || m[2] === 'partial' || (!m[1] && !m[2] && f.lang === 'erb'), m.index + m[0].lastIndexOf(m[3] ?? m[4]), 'shows this page');
      if (c) for (const m of f.bare.matchAll(/^[ \t]*def\s+(\w+)/gm)) if (named.size && addresses.some((a) => a.file === f.path && a.action === m[1])) show(m[1], false, m.index + m[0].search(/\S/), 'shows the page with the same name');
    } else if (f.lang === 'php' || f.lang === 'blade') {
      for (const m of f.code.matchAll(/(?:\bview|\bmake|\bView::make|->view|->markdown|@include(?:If|When|Unless|First)?|@extends|@component|@each|\bloadView)\s*\(\s*(?:[^'"()]{0,80}?,\s*)?['"]([\w.:/-]+)['"]/g)) add(f, page(`views/${m[1].replace(/^.*::/, '').replaceAll('.', '/')}.blade.php`, posix.dirname(f.path)), m.index + m[0].lastIndexOf(m[1]), f.lang === 'php' ? 'shows this page' : 'puts this page inside', m[1]);
      if (f.lang === 'blade') for (const m of f.code.matchAll(/<x-([\w.-]+)/g)) add(f, page(`views/components/${m[1].replaceAll('.', '/')}.blade.php`, ''), m.index, 'puts this part inside', m[1]);
      for (const m of f.code.matchAll(/\bInertia::render\(\s*['"]([\w/.-]+)['"]|\binertia\(\s*['"]([\w/.-]+)['"]/g)) { const n = m[1] ?? m[2], l = [...paths].filter((p) => new RegExp(`/${n.replace(/[.]/g, '\\.')}\\.(vue|[jt]sx|svelte)$`).test(p)); if (l.length === 1) add(f, l[0], m.index + m[0].indexOf(n), 'shows this page', n); }
    } else if (f.lang === 'python') { for (const m of f.code.matchAll(/\b(?:render|render_template|render_to_string|get_template|TemplateResponse|template_name\s*=)\s*\(?\s*(?:[\w.]+\s*,\s*)?['"]([\w./-]+\.\w+)['"]/g)) add(f, page(`templates/${m[1]}`, posix.dirname(f.path)) ?? page(m[1], posix.dirname(f.path)), m.index + m[0].lastIndexOf(m[1]), 'shows this page', m[1]); } else if (f.lang === 'page') {
      for (const m of f.code.matchAll(/\{%-?\s*(?:extends|include|import|from)\s+['"]([\w./-]+)['"]/g)) add(f, page(`templates/${m[1]}`, posix.dirname(f.path)) ?? page(m[1], posix.dirname(f.path)), m.index + m[0].indexOf(m[1]), 'puts this page inside', m[1]);
      for (const m of f.code.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)=["']([^"'{}:?#]+)["']/g)) { const t = m[1].startsWith('/') ? [m[1].slice(1), `public${m[1]}`, `static${m[1]}`].find((x) => paths.has(x)) : posix.join(posix.dirname(f.path), m[1]); add(f, t, m.index + m[0].indexOf(m[1]), 'loads it', m[1]); }
    }
  }

  // A page names its script: {% static 'js/x.js' %}, data-controller="menu". A text names code: 'shop.tasks.clean'.
  for (const f of files) {
    if (f.lang === 'elixir') { const c = f.path.match(/([^/]+)_controller\.ex$/)?.[1]; if (c) for (const m of f.code.matchAll(/\brender\(\s*(?:conn\s*,\s*)?(?:"([\w/-]+)\.html"|:(\w+))/g)) { const n = m[1] ?? m[2], l = pages.filter((p) => new RegExp(`/${c}(_html)?/${n}\\.html\\.\\w+$`).test(p)); if (l.length === 1) add(f, l[0], m.index + m[0].lastIndexOf(n), 'shows this page', n); } }
    if (f.lang === 'php' || f.lang === 'blade') for (const m of f.code.matchAll(/(?<![\w>:])config\(\s*['"](\w+)\./g)) add(f, [...paths].find((p) => p === `config/${m[1]}.php` || p.endsWith(`/config/${m[1]}.php`)), m.index + m[0].indexOf(m[1]), 'loads its settings', m[1]);
  }
  // Spring names the page with a text, often kept in a constant: return "owners/details", new ModelAndView("owners/details")
  for (const f of of('java', 'kotlin')) if (!f.test && /@(Rest)?Controller\b|ModelAndView/.test(f.bare)) for (const m of f.code.matchAll(/"([\w-]+(?:\/[\w-]+)*)"/g)) { if (!m[1].includes('/') && !/\breturn\s*$|ModelAndView\(\s*$/.test(f.code.slice(0, m.index))) continue; const l = pages.filter((p) => /(^|\/)(templates|views|WEB-INF)\//.test(p) && p.replace(/\.\w+$/, '').endsWith(`/${m[1]}`)); if (l.length === 1) add(f, l[0], m.index + 1, 'shows this page', m[1]); }
  // ASP.NET shows the view with the name of the method: Views/Order/Detail.cshtml
  for (const f of of('csharp')) { const c = posix.basename(f.path).match(/^(\w+)Controller\.cs$/)?.[1]; if (!c) continue; for (const m of f.bare.matchAll(/\bpublic\s+[^;{=()]*?(\w+)\s*\([^)]*\)\s*\{/g)) { const open = m.index + m[0].length - 1, body = f.code.slice(open, past(f.bare, open)); for (const v of body.matchAll(/\b(?:Partial)?View\(\s*(?:"(\w+)")?/g)) { const l = pages.filter((p) => p.endsWith(`/Views/${c}/${v[1] ?? m[1]}.cshtml`)); if (l.length === 1) add(f, l[0], m.index + m[0].lastIndexOf(m[1]), 'shows this page', m[1]); } } }
  const ends3 = (tail) => { const l = [...paths].filter((p) => p === tail || p.endsWith(`/${tail}`)); return l.length === 1 ? l[0] : null; };
  for (const f of files) {
    if (/^(page|erb|blade)$/.test(f.lang)) {
      for (const m of f.code.matchAll(/\{%-?\s*static\s+['"]([\w./-]+)['"]|\b(?:asset|mix)\(\s*['"]([\w./-]+\.(?:js|css))['"]/g)) { const n = m[1] ?? m[2]; add(f, ends3(`static/${n}`) ?? ends3(`public/${n}`), m.index + m[0].indexOf(n), 'loads it', posix.basename(n)); }
      for (const m of f.code.matchAll(/data-controller=["']([\w\s-]+)["']|\bcontroller:\s*["']([\w\s-]+)["']/g)) for (const n of (m[1] ?? m[2]).split(/\s+/).filter(Boolean)) add(f, ends3(`controllers/${n.replaceAll('--', '/').replaceAll('-', '_')}_controller.js`), m.index + m[0].indexOf(n), 'loads it', n.split('-').pop());
    } else if (f.lang === 'python') for (const m of f.code.matchAll(/['"]([a-z_]\w*(?:\.\w+){2,})['"]/g)) { const s = m[1].split('.'); for (const n of [s.length, s.length - 1]) { const t = `${s.slice(0, n).join('/')}.py`; if (paths.has(t)) { add(f, t, m.index + 1, 'names it by its full path', s[n - 1]); break; } } }
  }

  // ---------- together ----------
  const order = (a, b) => a.file.localeCompare(b.file) || a.line - b.line;
  const seen = new Set();
  const unclear = notSure.filter((x) => { const k = `${x.file}\0${x.name}`; if (seen.has(k) || here.get(x.file)?.test) return false; seen.add(k); return !x.options.some((o) => (x.what === 'file' ? more.get(`${x.file}\0${o.to}`) : [...calls.values()].some((c) => c.file === x.file && c.to === o.to))?.sure === 'proven'); }).sort(order);
  const RULES = new Set([...JS, 'python', 'ruby', 'erb', 'php', 'blade', 'go', 'rust', 'csharp', 'razor', 'java', 'kotlin', 'scala', 'swift', 'dart', 'elixir', 'c', 'cpp', 'sql', 'proto', 'prisma', 'css', 'page', 'graphqls', 'graphql', 'gql']);
  const unread = {}; for (const f of map.files) { const l = languageOf(f.path); if (l && (!RULES.has(l) || !here.has(f.path))) unread[f.not_read ?? (RULES.has(l) ? 'could not be opened as text' : l)] = (unread[f.not_read ?? (RULES.has(l) ? 'could not be opened as text' : l)] ?? 0) + 1; }
  return {
    made: new Date().toISOString(),
    tables: tables.map(({ name, file, line: l, how }) => ({ name, file, line: l, how })),
    addresses: addresses.map((a) => ({ name: a.name, file: a.file, line: a.line, from: a.from, at: a.at, how: a.how })),
    uses: [...uses.values()].map((u) => ({ file: u.file, table: u.table, does: does(u.set), lines: [...u.lines.keys()].sort((a, b) => a - b), how: u.how, sure: u.sure, words: Object.fromEntries(u.lines) })).sort((a, b) => a.file.localeCompare(b.file) || a.table.localeCompare(b.table)),
    calls: [...calls.values()].sort(order), files: [...more.values()].sort(order), not_sure: unclear, unread,
    // For features.js, which goes on from here. It is not saved.
    ...(more2 ? { inside: { files, names, jsNames, meaning, addresses, named, tables } } : {}),
  };
}

/** Finds the links, adds what the AI said about the unclear ones, reads all a second time with other code, and saves them. */
export function writeLinks(project, map = buildMap(project), inventory = takeInventory(project, map)) {
  const r = withAnswers(project, findLinks(project, map, inventory));
  makeFolder(project);
  const file = path.join(folderOf(project), 'code-links.json');
  saveJson(file, r);
  const check = checkLinks(project, file);
  saveJson(file, { ...r, check });
  return { ...r, check };
}
export const totals = (r) => { const n = (l) => ({ proven: l.filter((x) => x.sure === 'proven').length, guess: l.filter((x) => x.sure !== 'proven').length }); return { tables: r.tables.length, addresses: r.addresses.length, uses: n(r.uses), calls: n(r.calls), files: n(r.files), not_sure: r.not_sure.length, unread: r.unread }; };

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try { const r = writeLinks(fs.realpathSync(process.argv[2])); console.log(JSON.stringify({ ...totals(r), check: { read: r.check.read, wrong: r.check.wrong.slice(0, 10), maybe_missed: r.check.missed.length } }, null, 1)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
