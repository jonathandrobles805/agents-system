// ends.js: where the links of a project start and end: its tables, and the addresses its server answers. No AI.
//
// It begins with what inventory.js found and adds what that does not read: the ways in which Rails, Laravel, Entity
// Framework, Diesel, Ecto, GORM and others write a table, and Rails, Laravel, Django, Flask, Go, Rust, ASP.NET, Phoenix and
// gRPC write an address. A table keeps its `models`: the classes that stand for it in the code.
import path from 'node:path';
import { lineOf } from './links.js';

const { posix } = path;
export const snake = (s) => s.replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase();
export const camel = (s) => s.replace(/(^|[_/-])([a-z\d])/g, (_, a, b) => (a === '/' ? '::' : '') + b.toUpperCase());
const ODD = { person: 'people', child: 'children', man: 'men', woman: 'women', news: 'news', series: 'series', status: 'statuses', datum: 'data', medium: 'media', index: 'indices', matrix: 'matrices', equipment: 'equipment', information: 'information', media: 'media', metadata: 'metadata' };
export const plural = (s) => s.replace(/[A-Za-z]+$/, (w) => ODD[w.toLowerCase()] ?? (/[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/.test(w) ? `${w}es` : `${w}s`));
export const single = (s) => s.replace(/[A-Za-z]+$/, (w) => Object.keys(ODD).find((k) => ODD[k] === w) ?? (/ies$/.test(w) ? `${w.slice(0, -3)}y` : /(ss|x|ch|sh|us)es$/.test(w) ? w.slice(0, -2) : /(ss|us|is)$/.test(w) ? w : w.replace(/s$/, '')));
const join = (...p) => `/${p.filter(Boolean).join('/')}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');

/** The place after the bracket that closes the one at `from`. */
export function past(text, from) {
  const pair = { '(': ')', '{': '}', '[': ']' }, open = text[from], close = pair[open];
  let depth = 0;
  for (let k = from; k < text.length; k += 1) if (text[k] === open) depth += 1; else if (text[k] === close) { depth -= 1; if (!depth) return k + 1; }
  return text.length;
}
/** The parts between commas, only on the top level. `bare` has the same length and no text between quotes. */
export function split(code, bare) {
  const out = []; let depth = 0, from = 0;
  for (let k = 0; k <= code.length; k += 1) { if ('([{'.includes(bare[k] ?? 'x')) depth += 1; else if (')]}'.includes(bare[k] ?? 'x')) depth -= 1; if (k === code.length || (bare[k] === ',' && !depth)) { out.push(code.slice(from, k).trim()); from = k + 1; } }
  return out;
}
const text = (s) => s?.match(/^\s*(?:[rbfu@$]{0,2})(['"`])([\s\S]*?)\1/)?.[2] ?? null;

// ---------- tables ----------
export function findTables(files, inventory, names) {
  const tables = new Map(), here = new Map(files.map((f) => [f.path, f])), of = (...l) => files.filter((f) => l.includes(f.lang));
  const add = (name, f, line, how) => { if (name && !tables.has(name)) tables.set(name, { name, file: f, line, how, models: [] }); return tables.get(name); };
  for (const t of inventory.sections.find((s) => s.id === 'tables')?.items ?? []) {
    const isClass = /class|Python model|Java entity|TypeORM|Mongoose|Prisma/.test(t.how);
    add(t.name, t.file, t.line, t.how);
    if (isClass && t.how !== 'Prisma') tables.get(t.name).models.push({ name: t.name, file: t.file });
  }
  // The name in the database, where the code has another one for the same table.
  const alias = (t, n) => { if (n && n !== t.name) (t.aliases ??= []).push(n); };
  for (const t of tables.values()) {
    const f = here.get(t.file); if (!f) continue; const part = f.code.split('\n').slice(t.line - 1, t.line + 400).join('\n');
    if (t.how === 'Prisma') alias(t, part.slice(0, part.indexOf('\n}')).match(/@@map\(\s*(?:name:\s*)?"(\w+)"/)?.[1]);
    else if (t.how === 'Python model') { const body = part.split(/\n(?=class\s)/)[0]; alias(t, body.match(/__tablename__\s*(?::[^=]*)?=\s*['"](\w+)['"]/)?.[1] ?? body.match(/\bdb_table\s*=\s*['"](\w+)['"]/)?.[1] ?? `${posix.basename(posix.dirname(t.file))}_${t.name.toLowerCase()}`); } else if (/Java entity|TypeORM/.test(t.how)) { const up = f.code.split('\n').slice(Math.max(0, t.line - 1), t.line + 8).join('\n'); alias(t, up.match(/@Table\([^)]*?name\s*=\s*"(\w+)"/)?.[1] ?? up.match(/@Entity\(\s*['"](\w+)['"]/)?.[1] ?? up.match(/tableName\s*=\s*"(\w+)"/)?.[1] ?? snake(t.name)); }
  }
  const model = (table, name, file, line, how) => { const t = tables.get(table) ?? (how ? add(table, file, line, how) : null); if (t && !t.models.some((m) => m.name === name && m.file === file)) t.models.push({ name, file }); return t; };
  const live = (list) => list.filter((f) => !f.test);

  // Laravel and Rails write tables in steps: play them in order, only the way forward.
  const steps = live(of('php', 'ruby')).filter((f) => /(^|\/)(migrations?|migrate)\//.test(f.path) && !/old_migrations/.test(f.path)).sort((a, b) => posix.basename(a.path).localeCompare(posix.basename(b.path)));
  const now = new Map();
  for (const f of steps) {
    const back = f.code.search(/\bfunction\s+down\b|^\s*def\s+(self\.)?down\b/m), open = back < 0 || f.lang !== 'php' ? -1 : f.bare.indexOf('{', back), forward = back < 0 ? f.code : open < 0 ? f.code.slice(0, back) : f.code.slice(0, open) + f.code.slice(open, past(f.bare, open)).replace(/[^\n]/g, ' ') + f.code.slice(past(f.bare, open)); // the way back can stand first
    for (const m of forward.matchAll(/(?:Schema::(?:connection\([^)]*\)->)?|\$schema->|^\s*)(create|dropIfExists|drop|rename|create_table|drop_table|rename_table)\s*\(?\s*(?:['":])(\w+)['"]?(?:\s*,\s*['":](\w+))?/gm)) {
      if (/^(create|drop|dropIfExists|rename)$/.test(m[1]) !== (f.lang === 'php')) continue;
      if (m[1].startsWith('create')) { if (!now.has(m[2])) now.set(m[2], [f.path, lineOf(f.text, m.index + m[0].search(/\S/))]); } else { const old = now.get(m[2]); now.delete(m[2]); if (m[1].startsWith('rename') && m[3] && old) now.set(m[3], old); }
    }
  }
  if (!files.some((f) => /(^|\/)db\/schema\.rb$/.test(f.path))) for (const [n, [f, l]] of now) add(n, f, l, 'a step that makes the table');
  for (const f of live(of('elixir'))) for (const m of f.code.matchAll(/\bcreate\s+(?:if_not_exists\s+)?table\(\s*:(\w+)/g)) add(m[1], f.path, lineOf(f.text, m.index), 'Ecto');
  for (const f of of('rust')) for (const m of f.code.matchAll(/\btable!\s*\{\s*(?:use[^;]*;\s*)*(?:#\[[^\]]*\]\s*)*(?:\w+\.)?(\w+)\s*\(/g)) { const l = lineOf(f.text, m.index + m[0].lastIndexOf(m[1])); const t = add(m[1], f.path, l, 'Diesel'); t.schema = f.path; }

  // A program that makes its own tables: CREATE TABLE stands in a text of the code.
  if (!tables.size) for (const f of live(files.filter((x) => /^(go|python|javascript|typescript|rust|java|kotlin|csharp|php|ruby|swift|dart)$/.test(x.lang)))) for (const m of f.code.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?(\w+)["`\]]?\s*\(/gi)) if (f.bare[m.index] === ' ') add(m[1], f.path, lineOf(f.text, m.index), 'SQL in the code');

  // The classes that stand for a table.
  const parents = (lang, re, roots) => { // every class that comes, step by step, from a root
    const up = new Map();
    for (const f of of(lang)) for (const m of f.bare.matchAll(re)) if (!f.test) up.set(m[1].split('::').pop(), { file: f.path, line: lineOf(f.text, m.index + m[0].search(/\S/)), up: m[2].split(/::|\\/).pop(), at: m.index });
    const is = (n, seen = new Set()) => { const x = up.get(n); return Boolean(x) && !seen.has(n) && (roots.test(x.up) || is(x.up, seen.add(n))); };
    return [...up].filter(([n]) => is(n)).map(([name, x]) => ({ name, ...x }));
  };
  for (const c of parents('ruby', /^\s*class\s+([A-Z][\w:]*)\s*<\s*([A-Z][\w:]*)/gm, /^(ApplicationRecord|Base)$/)) {
    const f = here.get(c.file); if (/Controller|Mailer|Job|Channel|Serializer$/.test(c.name) || /^(ApplicationRecord)$/.test(c.name) || !/ApplicationRecord|ActiveRecord::Base/.test(f.bare) && !tables.has(plural(snake(c.name)))) continue;
    model(f.code.match(/self\.table_name\s*=\s*['":](\w+)/)?.[1] ?? plural(snake(c.name)), c.name, c.file);
  }
  for (const c of parents('php', /^\s*(?:abstract\s+|final\s+|readonly\s+)*class\s+(\w+)\s+extends\s+([\w\\]+)/gm, /^(Model|Authenticatable|Pivot|MorphPivot)$/)) {
    const own = here.get(c.file).code.match(/\$table\s*=\s*['"](\w+)['"]/)?.[1]; const name = own ?? [plural(snake(c.name)), snake(c.name)].find((n) => tables.has(n)); if (name) model(name, c.name, c.file);
  }
  for (const f of of('rust')) for (const m of f.code.matchAll(/#\[(?:diesel\(\s*table_name\s*=\s*(?:\w+::)*(\w+)|table_name\s*=\s*"(\w+)")[\s\S]{0,400}?\bstruct\s+(\w+)/g)) model(m[1] ?? m[2], m[3], f.path);
  for (const f of of('go')) { for (const m of f.code.matchAll(/func\s*\(\s*(?:\w+\s+)?\*?(\w+)\s*\)\s*TableName\(\)\s*string\s*\{\s*return\s*"([\w.]+)"/g)) model(m[2].split('.').pop(), m[1], f.path, lineOf(f.text, m.index), 'GORM'); if (!f.test) for (const m of f.code.matchAll(/\.AutoMigrate\(/g)) for (const x of f.code.slice(m.index, past(f.bare, m.index + m[0].length - 1)).matchAll(/&(?:\w+\.)?(\w+)\{/g)) { const def = files.find((g) => g.lang === 'go' && !g.test && new RegExp(`^type\\s+${x[1]}\\s+struct`, 'm').test(g.bare)); if (def && ![...tables.values()].some((t) => t.models.some((y) => y.name === x[1]))) model(plural(snake(x[1])), x[1], def.path, names.defs.get(def.path).get(x[1]), 'GORM'); } }
  // Entity Framework: DbSet<Order> Orders, or ToTable("orders") in the settings of that class.
  const net = live(of('csharp')).filter((f) => !f.made && !/(^|\/)Migrations\//.test(f.path));
  const named = new Map();
  for (const f of net) {
    for (const m of f.code.matchAll(/IEntityTypeConfiguration<(\w+)>/g)) { const t = f.code.slice(m.index).match(/\.ToTable\(\s*(?:name:\s*)?"(\w+)"/); if (t) named.set(m[1], [t[1], f.path, lineOf(f.text, m.index + t.index)]); }
    for (const m of f.code.matchAll(/\.Entity<(\w+)>\(/g)) { const t = f.code.slice(m.index, m.index + 600).match(/\.ToTable\(\s*(?:name:\s*)?"(\w+)"/); if (t && !/\.Entity</.test(f.code.slice(m.index + 8, m.index + t.index))) named.set(m[1], [t[1], f.path, lineOf(f.text, m.index + t.index)]); }
  }
  // Two classes with one name: the one whose place is most like the place of the settings.
  const alike = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i += 1; return i; };
  const classAt = (n, from) => net.filter((f) => names.defs.get(f.path).has(n)).map((f) => f.path).sort((a, b) => alike(b, from) - alike(a, from))[0];
  for (const f of net) if (/DbContext\b/.test(f.bare)) for (const m of f.bare.matchAll(/\bDbSet<(\w+)>\s+(\w+)/g)) { const [n, file, l] = named.get(m[1]) ?? [m[2], f.path, lineOf(f.text, m.index)]; const t = add(n, file, l, 'Entity Framework'); (t.sets ??= []).push(m[2]); if (classAt(m[1], f.path)) model(n, m[1], classAt(m[1], f.path)); }
  for (const [c, [n, file, l]] of named) { add(n, file, l, 'Entity Framework'); if (classAt(c, file)) model(n, c, classAt(c, file)); }
  for (const f of live(of('elixir'))) { const s = f.code.match(/\bschema\s+"(\w+)"\s+do/); const n = f.bare.match(/\bdefmodule\s+([\w.]+)/)?.[1]; if (s && n) model(s[1], n, f.path, lineOf(f.text, s.index), 'Ecto'); }
  for (const f of live(of('javascript', 'typescript'))) for (const m of f.code.matchAll(/\bsequelize\.define(?:<[^>]*>)?\(\s*['"](\w+)['"]|\b(\w+)\.init\(\s*\{[\s\S]*?\bsequelize\b[\s\S]{0,200}?(?:tableName|modelName):\s*['"](\w+)['"]/g)) model(m[1] ?? m[3], m[2] ?? m[1], f.path, lineOf(f.text, m.index), 'Sequelize');
  return [...tables.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- addresses ----------
// { name: 'GET /x', verb, path, file: where the work behind it starts, line, from: where the address is written, at, call: its short name in the code, part: true when more stands before it }
export function findAddresses(files, inventory, names, meaning) {
  const out = [], here = new Map(files.map((f) => [f.path, f])), of = (...l) => files.filter((f) => l.includes(f.lang) && !f.test && !f.made);
  const add = (verb, p, file, line, from, at, more = {}) => { if (file && here.has(file)) out.push({ name: `${verb} ${p}`, verb, path: p, file, line: line || 1, from, at, ...more }); };
  const lineIn = (file, re) => { const f = here.get(file), i = f ? f.bare.search(re) : -1; return i < 0 ? 0 : lineOf(f.text, i + f.bare.slice(i).search(/\S/)); };

  // ---------- Rails ----------
  for (const f of of('ruby').filter((x) => /(^|\/)config\/routes(\.rb|\/.*\.rb)$/.test(x.path))) {
    const base = f.path.replace(/config\/routes.*$/, '');
    // One instruction can go on over several lines.
    const rows = []; let open = 0;
    f.code.split('\n').forEach((l, i) => { const b = f.bare.split('\n')[i]; if (/^\s*(get|post|put|patch|delete|match|resources?|namespace|end|root|member|collection)\b/.test(l)) open = 0; if (open > 0 || (rows.length && /(,|=>|\\)\s*$/.test(rows.at(-1).text))) rows.at(-1).text += ` ${l.trim()}`; else rows.push({ text: l.trim(), line: i + 1 }); for (const c of b) if ('({['.includes(c)) open += 1; else if (')}]'.includes(c)) open -= 1; if (open < 0) open = 0; });
    const stack = [{ path: '', module: '', as: '' }];
    const opt = (s, k) => s.match(new RegExp(`(?:\\b${k}:|:${k}\\s*=>)\\s*(?:['":](\\w[\\w/]*)|(\\[[^\\]]*\\]|%i\\[[^\\]]*\\]))`));
    const list = (s) => (s ?? '').match(/\w+/g)?.filter((x) => x !== 'i') ?? [];
    const send = (verb, p, ctrl, action, at, call) => { const file = `${base}app/controllers/${ctrl}_controller.rb`; add(verb, join(p.replace(/\(\.?:format\)/g, '')), file, lineIn(file, new RegExp(`^\\s*def\\s+${action}\\b`, 'm')) || lineIn(file, /^\s*class\s/m), f.path, at, { call: call?.replace(/^_|_$/g, ''), action, how: 'Rails' }); };
    for (const { text: s, line } of rows) {
      const top = stack.at(-1); const block = /\bdo\s*(\|[^|]*\|)?\s*$/.test(s);
      if (/^end\b/.test(s)) { if (stack.length > 1) stack.pop(); continue; }
      const word = s.match(/^(\w+)/)?.[1];
      let next = { ...top, member: false, collection: false, res: top.res };
      if (word === 'namespace') { const n = s.match(/namespace\s*\(?\s*['":]([\w/]+)/)?.[1] ?? ''; next = { path: join(top.path, opt(s, 'path')?.[1] ?? n), module: `${top.module}${n}/`, as: `${top.as}${n.replaceAll('/', '_')}_` }; } else if (word === 'scope') { const p = s.match(/^scope\s*\(?\s*['"]([^'"]*)['"]/)?.[1] ?? s.match(/\bpath:\s*['"]([^'"]*)/)?.[1] ?? ''; const mod = opt(s, 'module')?.[1]; next = { ...top, path: join(top.path, p), module: mod ? `${top.module}${mod}/` : top.module, as: opt(s, 'as')?.[1] ? `${top.as}${opt(s, 'as')[1]}_` : top.as }; } else if (word === 'member') next = { ...top, inMember: true }; else if (word === 'collection') next = { ...top, inCollection: true }; else if (word === 'resources' || word === 'resource') {
        const many = word === 'resources'; const head = s.replace(/^resources?\s*\(?\s*/, ''); const ns = head.match(/^(?::\w+|['"][\w/]+['"])(?:\s*,\s*(?::\w+(?!\s*=>)|['"][\w/]+['"]))*/)?.[0].match(/[\w/]+/g) ?? [];
        const only = opt(s, 'only'), except = opt(s, 'except');
        for (const n of ns) {
          const one = many ? single(n) : n, ctrl = `${top.module}${opt(s, 'controller')?.[1] ?? (many ? n : plural(n))}`, seg = opt(s, 'path')?.[1] ?? n, p = join(top.path, seg), key = s.match(/\bparam:\s*:(\w+)/)?.[1] ?? 'id', item = many ? `${p}/:${key}` : p, call = opt(s, 'as')?.[1] ?? n, oneCall = opt(s, 'as')?.[1] ? single(opt(s, 'as')[1]) : one, pre = top.as;
          const does = { index: ['GET', p, `${pre}${call}`], create: ['POST', p, `${pre}${call}`], new: ['GET', `${p}/new`, `new_${pre}${oneCall}`], edit: ['GET', `${item}/edit`, `edit_${pre}${oneCall}`], show: ['GET', item, `${pre}${oneCall}`], update: ['PATCH', item, `${pre}${oneCall}`], destroy: ['DELETE', item, `${pre}${oneCall}`] };
          if (!many) delete does.index;
          for (const [a, [v, q, c]] of Object.entries(does)) if ((!only || list(only[1] ?? only[2]).includes(a)) && !(except && list(except[1] ?? except[2]).includes(a))) send(v, q, ctrl, a, line, c);
          next = { ...top, path: many ? `${p}/:${one}_id` : p, as: `${pre}${oneCall}_`, res: { ctrl, item, base: p, one: oneCall, many: call, pre }, inMember: false, inCollection: false };
        }
      } else if (word === 'root') { const to = s.match(/['"]([\w/]+)#(\w+)['"]/); if (to) send('GET', top.path || '/', `${top.module}${to[1]}`, to[2], line, `${top.as}root`); } else if (/^(get|post|put|patch|delete|match)$/.test(word ?? '')) {
        const p = s.match(/^\w+\s*\(?\s*(?:['"]([^'"]*)['"]|:(\w+))/); if (p) {
          const to = s.match(/(?:=>|\bto:|:to\s*=>)\s*['"]([\w/]+)#(\w+)['"]/), raw = p[1] ?? p[2], a = opt(s, 'action')?.[1], c = opt(s, 'controller')?.[1], r = top.res;
          const inItem = top.inMember || /\bon:\s*:member/.test(s), inAll = top.inCollection || /\bon:\s*:collection/.test(s);
          const where = r && inItem ? join(r.item, raw) : r && inAll ? join(r.base, raw) : join(top.path, raw), plain = raw.replace(/\([^)]*\)/g, '').split('/').filter((x) => x && !x.startsWith(':')).join('_').replace(/[^\w]/g, '_');
          const named = opt(s, 'as')?.[1], call = r && inItem ? `${named ?? plain}_${r.pre}${r.one}` : r && inAll ? `${named ?? plain}_${r.pre}${r.many}` : `${top.as}${named ?? plain}`;
          const ctrl = to?.[1] ?? c ?? (r && (inItem || inAll || r) ? null : raw.split('/')[0]), act = to?.[2] ?? a ?? raw.split('/').pop().replace(/\W.*/, '');
          if (!/\bredirect\b/.test(s) && (ctrl || r)) send(word === 'match' ? 'ANY' : word.toUpperCase(), where, ctrl ? `${top.module}${ctrl}` : r.ctrl, act, line, call);
        }
      }
      if (block) stack.push(next);
    }
  }

  // ---------- Laravel ----------
  for (const f of of('php').filter((x) => /\bRoute::/.test(x.bare))) {
    const means = names.phpNames.get(f.path), groups = [];
    const first = /(^|\/)routes\/api\.php$/.test(f.path) ? 'api' : '';
    const chainOf = (from, to) => { const c = f.code.slice(from, to); return { space: c.match(/(?:->|::)namespace\(\s*['"]([\w\\]+)/)?.[1] ?? c.match(/['"]namespace['"]\s*=>\s*['"]([\w\\]+)/)?.[1] ?? '', path: (c.match(/(?:->|::)prefix\(\s*['"]([^'"]*)/) ?? c.match(/['"]prefix['"]\s*=>\s*['"]([^'"]*)/))?.[1] ?? '', as: (c.match(/(?:->|::)name\(\s*['"]([^'"]*)/) ?? c.match(/['"]as['"]\s*=>\s*['"]([^'"]*)/))?.[1] ?? '', ctrl: c.match(/(?:->|::)controller\(\s*([\w\\]+)::class/)?.[1] }; };
    for (const m of f.bare.matchAll(/(?:->|::)group\s*\(/g)) { const open = m.index + m[0].length - 1, end = past(f.bare, open), body = f.bare.indexOf('{', open); if (body < 0 || body > end) continue; const start = Math.max(f.bare.lastIndexOf(';', m.index), f.bare.lastIndexOf('{', m.index), f.bare.lastIndexOf('}', m.index)) + 1; groups.push({ from: body, to: past(f.bare, body), ...chainOf(start, body) }); }
    for (const m of f.bare.matchAll(/(?:\bRoute::|->)(get|post|put|patch|delete|options|any|match|view|resource|apiResource)\s*\(/g)) {
      const start = Math.max(f.bare.lastIndexOf(';', m.index), f.bare.lastIndexOf('{', m.index), f.bare.lastIndexOf('}', m.index)) + 1; if (!/\bRoute::/.test(f.bare.slice(start, m.index + 8))) continue;
      const open = m.index + m[0].length - 1, end = past(f.bare, open); let args = split(f.code.slice(open + 1, end - 1), f.bare.slice(open + 1, end - 1)); if (m[1] === 'match') args = args.slice(1);
      const raw = text(args[0]); if (raw === null) continue;
      const over = groups.filter((g) => g.from < m.index && m.index < g.to), own = chainOf(start, m.index), rest = f.code.slice(end, f.bare.indexOf(';', end) + 1), p = join(first, ...over.map((g) => g.path), own.path, raw), call = `${over.map((g) => g.as).join('')}${rest.match(/->name\(\s*['"]([^'"]+)/)?.[1] ?? ''}`;
      const uses = (args[1] ?? '').match(/['"]uses['"]\s*=>\s*((?:\[[^\]]*\])|['"][^'"]+['"])/)?.[1], as = (args[1] ?? '').match(/['"]as['"]\s*=>\s*['"]([^'"]+)/)?.[1];
      const at = lineOf(f.text, m.index), h = uses ?? args[1] ?? '', cls = h.match(/([\w\\]+)::class/)?.[1] ?? h.match(/^\s*['"]([\w\\]+)(?:@|['"])/)?.[1] ?? over.findLast((g) => g.ctrl)?.ctrl ?? own.ctrl, act = h.match(/::class\s*,\s*['"](\w+)/)?.[1] ?? h.match(/@(\w+)/)?.[1] ?? (h.match(/^\s*['"](\w+)['"]\s*$/)?.[1] ?? '__invoke');
      const file = /^\s*(static\s+)?(fn|function)\b/.test(h) || m[1] === 'view' ? f.path : cls ? means?.(`\\${[...over.map((g) => g.space).filter(Boolean), own.space, cls].filter(Boolean).join('\\')}`) ?? means?.(cls) ?? [...files].find((x) => x.lang === 'php' && x.path.endsWith(`/Controllers/${cls.replaceAll('\\', '/')}.php`))?.path : null;
      const line = file === f.path ? at : lineIn(file, new RegExp(`function\\s+${act}\\b`));
      if (/esource/.test(m[1])) for (const [a, v, q] of [['index', 'GET', ''], ['store', 'POST', ''], ['create', 'GET', '/create'], ['show', 'GET', '/{id}'], ['edit', 'GET', '/{id}/edit'], ['update', 'PUT', '/{id}'], ['destroy', 'DELETE', '/{id}']]) { const l = lineIn(file, new RegExp(`function\\s+${a}\\b`)); if (l) add(v, join(p, q), file, l, f.path, at, { call: `${over.map((g) => g.as).join('')}${raw.replaceAll('/', '.')}.${a}`, how: 'Laravel' }); } else add(/^(any|match|view)$/.test(m[1]) ? 'ANY' : m[1].toUpperCase(), p, file, line, f.path, at, { call: as ? `${over.map((g) => g.as).join('')}${as}` : rest.includes('->name(') ? call : undefined, how: 'Laravel' });
    }
  }

  // ---------- Django and Flask ----------
  const py = of('python');
  const rows1 = new Map(), rowsOf = (f) => rows1.get(f.path) ?? rows1.set(f.path, f.code.split('\n')).get(f.path);
  const imported = (f, word) => { // the file that a name in this Python file comes from
    if (!/^\w+$/.test(word)) return null;
    for (const i of f.imports) { if (!i.resolved) continue; const l = rowsOf(f).slice(i.line - 1, i.line + 40).join('\n').match(/^\s*from\s+([.\w]+)\s+import\s*(\([^)]*\)|[^\n]*)/); if (l && new RegExp(`\\b${word}\\b`).test(l[2]) && (posix.basename(i.resolved, '.py') === word || !f.imports.some((x) => x !== i && x.line === i.line && posix.basename(x.resolved ?? '', '.py') === word))) return i.resolved; if (!l && new RegExp(`\\bimport\\s+[\\w., ]*\\b${word}\\b`).test(rowsOf(f)[i.line - 1] ?? '')) return i.resolved; }
    return null;
  };
  const defines = (file, n, depth = 0) => { const f = here.get(file); if (!f || depth > 4 || !/^\w+$/.test(n)) return null; if (new RegExp(`^(?:async\\s+)?(?:def|class)\\s+${n}\\b|^${n}\\s*[:=]`, 'm').test(f.bare)) return file; const next = imported(f, n); return next ? defines(next, n, depth + 1) : f.path.endsWith('__init__.py') ? f.imports.map((i) => i.resolved).filter(Boolean).map((r) => (r !== file && here.get(r) && new RegExp(`^(?:async\\s+)?(?:def|class)\\s+${n}\\b`, 'm').test(here.get(r).bare) ? r : null)).find(Boolean) ?? null : null; };
  const handler = (f, h) => { if (!/^[\w.]+\s*(\(|$)/.test(h.trim())) return null; const w = h.replace(/\.as_view\b[\s\S]*|\(.*$/, '').trim().split('.'); const n = w.at(-1); const file = w.length > 1 ? (imported(f, w.at(-2)) ?? null) : f.path; const real = file && defines(file, n); return real ? { file: real, line: lineIn(real, new RegExp(`^(?:async\\s+)?(?:def|class)\\s+${n}\\b`, 'm')), name: n } : null; };
  const django = py.filter((f) => /\b(urlpatterns|_urls\s*=)/.test(f.bare) && /\b(re_path|path|url)\(/.test(f.bare));
  if (django.length) {
    const before = new Map(), rows = new Map();
    for (const f of django) {
      const lists = [...f.bare.matchAll(/^(\w+)\s*(?::[^=\n]+)?\+?=\s*(?:\w+\()?\[/gm)].map((m) => ({ name: m[1], from: m.index, to: past(f.bare, m.index + m[0].length - 1) }));
      rows.set(f.path, []); const inner = [];
      for (const m of f.bare.matchAll(/(?<![\w.])(re_path|path|url)\(/g)) { const open = m.index + m[0].length - 1, end = past(f.bare, open), a = split(f.code.slice(open + 1, end - 1), f.bare.slice(open + 1, end - 1)), p = text(a[0]); if (p === null || !a[1]) continue; if (/^include\(\s*\(?\s*\[/.test(a[1])) { inner.push({ from: m.index, to: end, p }); continue; } const front2 = inner.filter((x) => x.from < m.index && m.index < x.to).map((x) => x.p); const inc = a[1].match(/^include\(\s*(?:['"]([\w.]+)['"]|\(?\s*([\w.]+))/); const list = lists.find((l) => l.from < m.index && m.index < l.to)?.name; rows.get(f.path).push({ p: [...front2, p].join('/'), h: a[1], inc, list, at: lineOf(f.text, m.index), call: a.find((x) => /^name\s*=/.test(x))?.match(/['"]([^'"]+)/)?.[1] }); if (inc) { const mod = inc[1] ? files.find((x) => x.path === `${inc[1].replaceAll('.', '/')}.py` || x.path.endsWith(`/${inc[1].replaceAll('.', '/')}.py`))?.path : inc[2].includes('.') ? imported(f, inc[2].split('.')[0]) : null; const key = mod ? `${mod}\0urlpatterns` : `${f.path}\0${inc[2]}`; before.set(key, [...(before.get(key) ?? []), [f.path, list ?? 'urlpatterns', p]]); } }
    }
    const pre = (key, depth = 0) => { const b = before.get(key); return !b || depth > 5 ? [''] : b.flatMap(([file, list, p]) => pre(`${file}\0${list}`, depth + 1).map((x) => join(x, p))); };
    for (const f of django) for (const r of rows.get(f.path)) { if (r.inc) continue; const h = handler(f, r.h); for (const b of pre(`${f.path}\0${r.list ?? 'urlpatterns'}`)) add('ANY', join(b, r.p.replace(/(^|\/)\^/g, '$1').replace(/\$(?=\/|$)/g, '').replace(/\(\?P<(\w+)>(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, '<$1>')), h?.file ?? f.path, h?.line ?? r.at, f.path, r.at, { call: r.call, how: 'Django', part: !h }); }
  }
  for (const f of py) {
    const prints = new Map([...f.code.matchAll(/^(\w+)\s*(?::[^=\n]+)?=\s*(?:\w+\.)?(?:Blueprint|APIRouter)\(\s*(?:['"](\w+)['"])?([^\n]*)/gm)].map((m) => [m[1], { name: m[2], path: m[3].match(/(?:url_)?prefix\s*=\s*['"]([^'"]*)/)?.[1] ?? '' }]));
    for (const m of f.code.matchAll(/^[ \t]*@(\w+)\.(route|get|post|put|patch|delete)\(\s*r?['"]([^'"]*)['"]([^\n]*)[\s\S]{0,600}?^[ \t]*(?:async\s+)?def\s+(\w+)/gm)) { const b = prints.get(m[1]); const v = m[2] === 'route' ? (m[4].match(/['"](GET|POST|PUT|PATCH|DELETE)['"]/g) ?? ['ANY']).map((x) => x.replace(/['"]/g, '')) : [m[2].toUpperCase()]; for (const one of v) add(one, join(b?.path, m[3]), f.path, lineOf(f.text, m.index + m[0].length), f.path, lineOf(f.text, m.index + m[0].search(/\S/)), { call: b?.name ? `${b.name}.${m[5]}` : m[5], how: 'Python route', part: !b?.path && m[1] !== 'app' }); }
    for (const m of f.bare.matchAll(/\b(?:add_url_rule|register_view)\(/g)) { const open = m.index + m[0].length - 1, c = f.code.slice(open, past(f.bare, open)), h = c.match(/\b([\w.]+)\.as_view\(\s*['"](\w+)['"]/), bp = c.match(/^\(\s*(\w+)/)?.[1], w = h && handler(f, h[1]); for (const p of c.match(/['"]\/[^'"]*['"]/g) ?? []) add('ANY', p.slice(1, -1), w?.file ?? f.path, w?.line ?? lineOf(f.text, m.index), f.path, lineOf(f.text, m.index), { call: h && `${prints.get(bp)?.name ?? bp}.${h[2]}`, how: 'Flask', part: true }); }
  }

  // ---------- Go ----------
  const method = (lang, name) => names.methodAt(lang, name);
  for (const f of of('go')) {
    const pre = new Map(); for (const m of f.code.matchAll(/(\w+)\s*:?=\s*(\w+)\.Group\(\s*"([^"]*)"/g)) pre.set(m[1], join(pre.get(m[2]), m[3]));
    const word = (n) => { for (const g of files) if (g.lang === 'go' && posix.dirname(g.path) === posix.dirname(f.path)) { const m = g.code.match(new RegExp(`\\b${n}\\s*(?:string\\s*)?=\\s*"([^"]*)"`)); if (m) return m[1]; } return null; };
    for (const m of f.bare.matchAll(/\b(\w+)\.(Handle|HandleFunc|GET|POST|PUT|PATCH|DELETE|Any|Get|Post|Put|Patch|Delete|All)\(/g)) {
      const open = m.index + m[0].length - 1, end = past(f.bare, open), a = split(f.code.slice(open + 1, end - 1), f.bare.slice(open + 1, end - 1)); if (a.length < 2) continue;
      if (/^"[A-Z]+"$/.test(a[0]) && a.length > 2) a.unshift(a.splice(0, 2).join(' + " " + '));
      const parts = a[0].split('+').map((x) => x.trim()), read = parts.map((x) => text(x) ?? word(x)); if (read.some((x) => x === null)) continue;
      const [, v, p] = read.join('').match(/^\s*(?:([A-Z]+)\s+)?(\/.*)$/) ?? (/^""$/.test(a[0]) && pre.has(m[1]) ? [0, null, ''] : []); if (p === undefined) continue;
      const h = [...a.at(/^(Handle|HandleFunc|Get|Post|Put|Patch|Delete|All|Any)$/.test(m[2]) || a.length === 2 ? 1 : -1).matchAll(/(?:(\w+)\.)?(\w+)(?=\s*(?:[),]|$))/g)].map((x) => x[2]).filter((x) => x !== 'nil'); const inline = /\bfunc\s*\(/.test(a[1]);
      const own = h.find((n) => names.methods.get(`go\0${n}`)?.has(f.path) || names.defs.get(f.path).has(n)), reach = (n) => method('go', n) ?? names.links.find((l) => l.file === f.path && l.sure === 'proven' && l.word.split('.').pop() === n)?.to, far = h.map(reach).find(Boolean);
      const file = inline || own || !far ? f.path : far, n = own ?? h.find((x) => reach(x) === far);
      add(/^(Handle|HandleFunc|Any|All)$/.test(m[2]) ? v ?? f.code.slice(end, end + 60).match(/^\.Methods\(\s*(?:http\.Method|")(\w+)/)?.[1]?.toUpperCase() ?? 'ANY' : m[2].toUpperCase(), join(pre.get(m[1]), p), file, inline || !n ? lineOf(f.text, m.index) : names.methods.get(`go\0${n}`)?.get(file) ?? names.defs.get(file).get(n), f.path, lineOf(f.text, m.index), { how: 'Go', part: !pre.has(m[1]) && !/^(mux|http|app|e|r|router)$/.test(m[1]) });
    }
  }

  // ---------- Rust ----------
  for (const f of of('rust')) {
    for (const m of f.code.matchAll(/#\[(get|post|put|patch|delete|head)\(\s*"([^"]*)"[^\]]*\)\][\s\S]{0,400}?\bfn\s+(\w+)/g)) add(m[1].toUpperCase(), join(m[2].split('?')[0]), f.path, lineOf(f.text, m.index + m[0].length), f.path, lineOf(f.text, m.index), { how: 'Rust', part: true });
    const scopes = [...f.code.matchAll(/\.service\(\s*web::scope\(\s*"([^"]*)"/g)].map((m) => ({ path: m[1], from: m.index, to: past(f.bare, m.index + 8) }));
    for (const m of f.bare.matchAll(/\.(route|service)\(/g)) { const open = m.index + m[0].length - 1, end = past(f.bare, open), c = f.code.slice(open + 1, end - 1), p = c.match(/^\s*(?:web::resource\(\s*)?"([^"]*)"/)?.[1]; if (p === undefined) continue; for (const x of c.matchAll(/\b(get|post|put|patch|delete)\(\s*\)?(?:\.to\(\s*)?([\w:]+)?/g)) { const n = x[2]?.split('::').pop(); const every = files.filter((g) => g.lang === 'rust' && !g.test && names.defs.get(g.path).has(n)), near = every.filter((g) => names.links.some((l) => l.file === f.path && l.to === g.path && l.sure === 'proven')), list = near.length ? near : every; const to = list.length === 1 ? list[0].path : f.path; add(x[1].toUpperCase(), join(...scopes.filter((y) => y.from < m.index && m.index < y.to).map((y) => y.path), p), to, names.defs.get(to).get(n) ?? lineOf(f.text, m.index), f.path, lineOf(f.text, m.index), { how: 'Rust', part: list.length !== 1 }); } }
  }

  // ---------- ASP.NET ----------
  for (const f of of('csharp')) {
    const cls = f.bare.match(/\bclass\s+(\w+?)(?:Controller)?\b/)?.[1] ?? '', at0 = f.bare.search(/\bclass\s/), base = f.bare.match(/\bclass\s+\w+(?:\([^)]*\))?\s*:\s*(\w+)/)?.[1], parent = base && files.find((x) => x.lang === 'csharp' && names.defs.get(x.path).has(base) && /\[Route\(/.test(x.code)), routeOf = (x) => x?.code.slice(0, Math.max(x.bare.search(/\bclass\s/), 0)).match(/\[Route\(\s*"([^"]*)"/)?.[1], top = routeOf(f) ?? routeOf(parent);
    const put = (s) => s?.replace(/\[controller\]/gi, cls.toLowerCase()).replace(/\{version:apiVersion\}/, '{version}');
    if (/Controller(Base)?\b|\[ApiController\]/.test(f.bare)) for (const m of f.code.matchAll(/\[Http(Get|Post|Put|Patch|Delete)(?:\(\s*(?:"([^"]*)")?[^)]*\))?\][\s\S]{0,700}?\bpublic\s+[^;{=]*?(\w+)\s*\(/g)) { const own = m[2] ?? m[0].match(/\[Route\(\s*"([^"]*)"/)?.[1] ?? ''; add(m[1].toUpperCase(), /^[~/]/.test(own) ? own.replace(/^~/, '') : join(put(top), own.replace(/\[action\]/gi, m[3].toLowerCase())), f.path, lineOf(f.text, m.index + m[0].length), f.path, lineOf(f.text, m.index), { how: 'ASP.NET' }); }
    const pre = new Map(); for (const m of f.code.matchAll(/(\w+)\s*=\s*(\w+)[^;=]*?\.MapGroup\(\s*"([^"]*)"/g)) pre.set(m[1], join(pre.get(m[2]), m[3]));
    for (const m of f.bare.matchAll(/(\w+)\s*\.\s*Map(Get|Post|Put|Patch|Delete)\(/g)) { const open = m.index + m[0].length - 1, end = past(f.bare, open), a = split(f.code.slice(open + 1, end - 1), f.bare.slice(open + 1, end - 1)), p = text(a[0]); if (p === null || a.length < 2) continue; const n = a[1].match(/^(?:\w+\.)*(\w+)$/)?.[1], own = n && lineIn(f.path, new RegExp(`\\b${n}\\s*(?:<[^>]*>)?\\(`)); add(m[2].toUpperCase(), join(pre.get(m[1]), p), f.path, own || lineOf(f.text, m.index), f.path, lineOf(f.text, m.index), { how: 'ASP.NET' }); }
  }

  // ---------- Java, written as functions: .GET("/orders", this::list) ----------
  for (const f of of('java', 'kotlin')) for (const m of f.bare.matchAll(/\.(GET|POST|PUT|PATCH|DELETE)\(/g)) { const open = m.index + m[0].length - 1, end = past(f.bare, open), a = split(f.code.slice(open + 1, end - 1), f.bare.slice(open + 1, end - 1)), n = a[1]?.match(/^(?:\w+|this)::(\w+)$/)?.[1]; if (!n) continue; const word = /^\w+$/.test(a[0]) ? f.code.match(new RegExp(`\\b${a[0]}\\s*=\\s*"([^"]*)"`))?.[1] : text(a[0]); if (word === null || word === undefined) continue; add(m[1], join(word), f.path, lineIn(f.path, new RegExp(`\\b${n}\\s*\\([^;]*?\\)\\s*(?:throws[^{]+)?\\{`)) || lineOf(f.text, m.index), f.path, lineOf(f.text, m.index), { how: 'Spring' }); }

  // ---------- Phoenix ----------
  for (const f of of('elixir').filter((x) => /router\.ex$/.test(x.path))) { const st = []; f.code.split('\n').forEach((l, i) => { const s = l.match(/^\s*scope\s+"([^"]*)"(?:\s*,\s*([\w.]+))?/); if (/\bdo\s*$/.test(l)) st.push(s ? { p: s[1], m: s[2] } : { p: '', m: '' }); else if (/^\s*end\b/.test(l)) st.pop(); const r = l.match(/^\s*(get|post|put|patch|delete|live)\s+"([^"]*)",\s*([\w.]+)(?:,\s*:(\w+))?/); if (r) { const mod = [...st.map((x) => x.m), r[3]].filter(Boolean).join('.'); const to = files.find((x) => x.lang === 'elixir' && names.defs.get(x.path).has(mod)); add(r[1] === 'live' ? 'GET' : r[1].toUpperCase(), join(...st.map((x) => x.p), r[2]), to?.path, to && (lineIn(to.path, new RegExp(`^\\s*def\\s+${r[4]}\\b`, 'm')) || 1), f.path, i + 1, { how: 'Phoenix' }); } }); }

  // ---------- gRPC: the call is a method, and the work is the method with that name on the server ----------
  for (const f of files.filter((x) => x.lang === 'proto')) for (const s of f.code.matchAll(/\bservice\s+(\w+)\s*\{/g)) {
    const end = past(f.code, s.index + s[0].length - 1);
    for (const m of f.code.slice(s.index, end).matchAll(/\brpc\s+(\w+)\s*\([^)]*\)\s*returns\s*\([^)]*\)\s*(\{)?/g)) {
      const at = s.index + m.index, body = m[2] ? f.code.slice(at, past(f.code, at + m[0].length - 1)) : '', web = body.match(/\b(get|post|put|patch|delete):\s*"([^"]*)"/);
      const impl = [['go', m[1]], ['csharp', m[1]], ['java', m[1][0].toLowerCase() + m[1].slice(1)], ['rust', snake(m[1])], ['ruby', snake(m[1])], ['php', m[1]]].flatMap(([l, n]) => [...(names.methods.get(`${l}\0${n}`) ?? [])].filter(([p]) => !here.get(p).test && !here.get(p).made && !/[Cc]lient|[Mm]ock/.test(p))).filter(([p]) => here.get(p).lang !== 'csharp' || /\boverride\b/.test(here.get(p).bare.split('\n').slice(names.methods.get(`csharp\0${m[1]}`).get(p) - 2, names.methods.get(`csharp\0${m[1]}`).get(p)).join(' ')));
      // More than one: the one that takes this request, and not a method that only hands it on to one with the same name.
      const takes = impl.filter(([p, l]) => here.get(p).text.split('\n').slice(l - 1, l + 3).join(' ').includes(`${m[1]}Request`)), some = takes.length ? takes : impl;
      const door = some.length > 1 ? some.filter(([p]) => !new RegExp(`\\.${m[1]}\\([^()]*\\breq(uest)?(\\.\\w+)?\\s*\\)`).test(here.get(p).bare)) : some;
      const [to, line] = door.length === 1 ? door[0] : [f.path, lineOf(f.text, at)];
      out.push({ name: `${s[1]}.${m[1]}`, verb: 'CALL', path: null, file: to, line, from: f.path, at: lineOf(f.text, at), rpc: m[1], service: s[1], how: 'gRPC', ...(door.length > 1 ? { several: door.map(([p]) => p) } : {}) });
      if (web) out.push({ name: `${web[1].toUpperCase()} ${web[2]}`, verb: web[1].toUpperCase(), path: web[2], file: to, line, from: f.path, at: lineOf(f.text, at), how: 'gRPC' });
    }
  }
  // Express, Hono, Fastify: a router gets the front part of its addresses where it is put into the app.
  const put = new Map();
  for (const f of of('javascript', 'typescript')) for (const m of f.code.matchAll(/([\w$]+)?\s*\.(use|route|register)\(\s*(?:(['"`])([^'"`]*)\3\s*,\s*)?((?:[\w$.]+(?:\([^()]*\))?\s*,\s*)*)(?:require\(\s*(['"][^'"]+['"])\s*\)|([\w$]+))\s*(?:\(\)\s*)?(?:,\s*\{[^}]*?\bprefix\s*:\s*['"`]([^'"`]*)['"`][^}]*\})?\s*[),]/g)) { const s = m[6] ? meaning(f, m[6]) : m[7] && meaning(f, m[7]); if (s && s.file !== f.path && !(s.file in put)) put.set(s.file, { by: f.path, front: m[4] ?? m[8] ?? '' }); }
  for (const f of of('javascript', 'typescript')) for (const m of f.code.matchAll(/\bpath\s*:\s*['"`](\/[^'"`]*)['"`]\s*,\s*(?:route|router|routes|handler)\s*:\s*([\w$]+)/g)) { const s = meaning(f, m[2]); if (s && s.file !== f.path) put.set(s.file, { by: f.path, front: m[1] }); }
  const front = (file, seen = new Set()) => { const p = put.get(file); return !p || seen.has(file) ? '' : join(front(p.by, seen.add(file)), p.front); };
  // router.route('/x').get(...).post(...)
  for (const f of of('javascript', 'typescript')) for (const m of f.code.matchAll(/\b([\w$]*[rR]outer|app)\s*\.\s*route\(\s*['"`]([^'"`]*)['"`]\s*\)/g)) for (let k = m.index + m[0].length, n; (n = f.bare.slice(k).match(/^\s*\.\s*(get|post|put|patch|delete|all)\(/)); ) { add(n[1].toUpperCase(), put.has(f.path) ? join(front(f.path), m[2]) : join(m[2]), f.path, lineOf(f.text, k + n[0].search(/\S/)), f.path, lineOf(f.text, k + n[0].search(/\S/)), { how: 'server route', part: !put.has(f.path) && m[1] !== 'app' }); k = past(f.bare, k + n[0].length - 1); }
  // What inventory.js found and was not found here in the same place.
  const known = new Set(out.map((a) => `${a.from}\0${a.at}`));
  const mine = new Set(out.filter((a) => /Django|Flask|Python/.test(a.how)).map((a) => a.from));
  for (const a of inventory.sections.find((s) => s.id === 'apis')?.items ?? []) { const [verb, ...rest] = a.name.split(' '); const p = rest.join(' '); if (!known.has(`${a.file}\0${a.line}`) && !mine.has(a.file) && here.has(a.file)) {
      const router = a.how === 'server route', on = router && /\b(app|server|mainApp|fastify)\s*\.\s*\w+\(/.test(here.get(a.file).code.split('\n')[a.line - 1]), full = router && put.has(a.file) && p.startsWith('/') ? join(front(a.file), p) : p;
      out.push({ name: `${verb} ${full}`, verb, path: full.startsWith('/') ? full : null, file: a.file, line: a.line, from: a.file, at: a.line, how: a.how, part: router && !on && !put.has(a.file), ...(/tRPC|GraphQL/.test(a.how) ? { operation: p } : {}) });
    } }
  // One address that is written twice (two groups, two versions) is one address.
  const seen = new Set();
  return out.filter((a) => { const k = `${a.name}\0${a.file}\0${a.call ?? ''}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
