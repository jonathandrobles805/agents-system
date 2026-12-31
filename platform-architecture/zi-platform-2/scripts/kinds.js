// kinds.js: sorts every file of a project into one of eight groups, from what the file does.
// What a file mainly does decides. Each answer keeps its reason. When the clues disagree the file is "unclear": it gets a
// suggestion, and the owner decides. The owner's answers are kept and always win.
//   node kinds.js PROJECT                                     sort, check, and list what the owner must decide
//   node kinds.js PROJECT answer PLACE GROUP --said "WORDS"   PLACE is a file, or a folder with a / at its end
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ALWAYS_SKIP, buildMap, codeLanguage } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { checkKinds } from './kinds_check.js';
import { TEST } from './screens.js';
import { folderOf, makeFolder, readJson, saveJson } from './store.js';

export const KINDS = {
  UI: 'what people see and touch: screens, buttons, colors, pictures and the words on them',
  API: 'the doors into the server: every address that a screen or another program can call',
  Backend: 'the work behind the doors: the rules of the business, jobs, emails and outside services',
  Database: 'where the app keeps its information: the tables, their changes and the connection',
  Security: 'who may come in and what they may do: sign-in, passwords, permissions and protection',
  Settings: 'how the app is set up, built, started and put online, and tools for its makers',
  Tests: 'checks that the app still works, and what only those checks use',
  Documents: 'text for the people who work on the app or read about it',
};

// ---------- clues in the name and the place of a file ----------
const re = (...parts) => new RegExp(parts.join('|'), 'i');
const TESTS = re('(^|/)(tests?|testing|test-(helpers|utils?|support)|spec|specs|__tests__|__mocks__|__snapshots__|e2e|cypress|testdata|fixtures)/', '(^|/)conftest\\.py$', '(^|/)test_[^/]+\\.py$', '_test\\.(py|go|rb|dart|exs)$', '_spec\\.rb$', '[a-z]Tests?\\.(java|kt|cs|php|swift)$');
const SETTINGS_FILE = re('(^|/)\\.[^/]+$', '(^|/)\\.(github|husky|vscode|circleci|gitlab|devcontainer|changeset|yarn|idea|docker)/', '\\.config\\.\\w+$', '(^|/)[\\w.-]*(docker-?compose|compose)[\\w.-]*\\.ya?ml$', '(^|/)(Dockerfile|Containerfile)[\\w.-]*$', '\\.dockerfile$', '(^|/)(Makefile|Procfile|Caddyfile|Jenkinsfile|Vagrantfile|Justfile|Rakefile|Gemfile|Brewfile|MANIFEST\\.in|CODEOWNERS|go\\.(mod|sum|work)|Cargo\\.(toml|lock)|composer\\.(json|lock)|package(-lock)?\\.json|bun\\.lockb?|pnpm-(lock|workspace)\\.yaml|[jt]sconfig[\\w.-]*\\.json|(requirements|constraints)[\\w.-]*\\.(txt|in)|pyproject\\.toml|setup\\.(py|cfg)|manage\\.py|wsgi\\.py|asgi\\.py|gunicorn[\\w.]*\\.py|components\\.json|(turbo|nx|lerna|vercel|netlify|renovate|biome|deno|firebase|app|eas|babel)\\.jsonc?)$', '(^|/)(settings|conf)\\.py$', '(^|/)settings/(__init__|base|common|defaults?|dev|develop|development|local|prod|production|staging|test|testing|docker)\\.py$', '\\.(ya?ml|toml|ini|cfg|conf|lock|service|tf|tfvars|hcl|nix|mk|cmake|plist|entitlements|gradle|properties|iss|spec|bat|ps1|sh|bash|cmd|patch|diff)$', '(^|/)(env|next-env\\.d|globals?\\.d|[\\w-]+-env\\.d)\\.ts$', '(^|/)configs?/[^/]+$');
const TOOLS = re('^(scripts?|tools?|bin|extra|extras|ci|build|devops|deploy(ment)?|docker|infra|infrastructure|helm|k8s|benchmarks?|codemods?)/', '/(scripts|bin|tooling|docker)/', '^tooling/');
const PICTURE = /\.(png|jpe?g|gif|svg|webp|avif|ico|icns|bmp|tiff?|woff2?|ttf|otf|eot|mp[34]|webm|mov|wav|ogg|psd|fig|sketch|lottie)$/i;
const STYLE = /\.(css|s[ac]ss|less|styl|pcss)$/i;
const SCREEN = /\.(tsx|jsx|vue|svelte|astro|ejs|hbs|mustache|pug|njk|liquid|j2|twig|erb|haml|slim|cshtml|razor|jsp|html?|xhtml|mjml|xib|storyboard)$|\.blade\.php$/i;
const WORDS = re('\\.(po|pot|mo|ftl|xlf|strings|arb|resx)$', '(^|/)(lang|langs|language|languages|locales?|i18n|translations?|messages|intl)/.*\\.(json|ya?ml|ts|js|php)$');
const DOCUMENT = re('\\.(mdx?|rst|adoc|textile)$', '(^|/)(LICEN[CS]E|COPYING|NOTICE|AUTHORS|CONTRIBUTORS|CHANGELOG|CHANGES|README|SECURITY|TODO)[^/]*$', '(^|/)(docs?|documentation)/.*\\.(txt|pdf|docx?|png|jpe?g|svg|gif|webp|ico|html?|css|csv|bat)$', '\\.(pdf|docx?|txt)$');
const TABLES = re('(^|/)(migrations?|knex_migrations|old_migrations|alembic|seeds?|seeders|prisma|drizzle|migrate)/', '\\.(sql|prisma|dbml|db|sqlite3?)$', '(^|/)(schema|schemas|models?|entities|entity|migrate|migration|seed)\\.(py|rb|go|rs|ts|js|java|kt|php|cs|ex)$', '(^|/)(models|entities)/[^/]+\\.(py|rb|php|java|kt|cs)$', '(^|/)(database|db)\\.(py|rb|go|rs|ts|js|php)$', '(^|/)(db|database)/[^/]+\\.(py|rb|go|rs|ts|js|php)$');
const DOOR = re('(^|/)route\\.[jt]s$', '(^|/)urls\\.py$', '(^|/)(routes?|router|routers|controllers?|endpoints?|middleware|middlewares|proxy|webhooks?)\\.(py|rb|go|rs|ts|js|mjs|php|ex)$', '(^|/)(api|routes?|routers?|controllers?|endpoints?|middlewares?|socket-handlers|sockets?|resolvers?|trpc|graphql)/.*\\.(py|rb|go|rs|ts|js|mjs|php|java|kt|cs|ex)$', '[-_.](router|routes|controller|middleware|resolver|socket-handler)\\.\\w+$', '[a-z](Controller|Resolver|Middleware)\\.\\w+$', '(^|/)views\\.py$', '(^|/)views/[^/]+\\.py$');
const GUARD_WORD = 'auth|authn|authz|oauth2?|sso|saml|oidc|login|logout|signin|sign-in|sessions?|passwords?|passwd|permissions?|roles?|rbac|acl|guards?|policy|policies|credentials?|crypto|encryption|encrypt|hashing|csrf|cors|csp|2fa|totp|two-factor|mfa|webauthn|passkeys?|captcha|rate-?limit(er|ing)?|security(-headers)?|identity|access|abilit(y|ies)|sanitiz\\w*|safe-\\w+|tokens?|jwt|ssrf|secrets?|bearer|same-origin|better-auth';
const GUARD = new RegExp(`(^|/)_?(${GUARD_WORD})(/|\\.\\w+$|[-_][\\w-]+\\.\\w+$)|[-_](auth|password|permissions?|guard|csrf|rate-limit(er)?|2fa|session)\\.\\w+$`, 'i');
const LOOK = re('(^|/)(components?|pages|screens|widgets|layouts?|hooks|composables|mixins|themes?|styles?|assets|icons|ui|frontend|client|browser|stores?|public|static|wwwroot|templates|www)/', '(^|/)use-?[A-Z-][\\w-]*\\.[jt]s$');
const MAIL = /(^|\/)(e?mails?|mailers?|mailer|mail-templates|email-templates|sms)\//i;

// ---------- clues inside a file ----------
const SERVER_PACKAGE = /^(node:|fs$|path$|os$|net$|http$|https$|child_process$|stream$|dns$|server-only$|express|fastify|koa|hono|@hapi|@nestjs|pg$|postgres$|mysql|sqlite|better-sqlite|mongodb|mongoose|redis|ioredis|drizzle-orm|knex|typeorm|sequelize|@prisma|stripe$|nodemailer|resend$|@aws-sdk|bull|bullmq|socket\.io$|ws$)/;
const SCREEN_PACKAGE = /^(react|react-dom|vue|svelte|preact|solid-js|@angular\/core|next\/(link|image|font|navigation|dynamic|head)|framer-motion|lucide-react|styled-components|@emotion|tailwind|clsx|jquery|bootstrap|zustand|@radix-ui|@tanstack\/react)/;
const inside = {
  client: /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use client["']/,
  actions: /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/,
  browser: /\b(document\.(querySelector|getElementById|addEventListener|createElement|body|cookie)|window\.(location|addEventListener|localStorage|matchMedia)|localStorage\.|customElements\.define|\$\(function|\$\(document\))/,
  draws: /\bhtml`\s*<|<!doctype html/i,
  page: /\bsvg`\s*<|(return|=>|[=(+])\s*[`'"]\s*<(!doctype|html|div|section|header|footer|nav|main|p|a|span|ul|form|button|svg)\b/i,
  styles: /\bcss`|["'`][^"'`\n]*\{[^}\n]*(color|padding|margin|display|font-size):[^}\n]+\}/,
};

const count = (list) => { const n = new Map(); for (const k of list) n.set(k, (n.get(k) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); };
const BOTH = 'both the screens and the server use it';
const folder = (f) => path.posix.dirname(f);

/** One answer for every file: { kind, why } when it is sure, { kind, why, unclear: other } when the owner should decide. */
export function sortFiles(project, map, inventory) {
  const all = map.files.map((f) => f.path);
  const known = new Map(map.files.map((f) => [f.path, f]));
  const has = (id) => new Set((inventory.sections.find((s) => s.id === id)?.items ?? []).map((i) => i.file));
  const [tables, doors] = [has('tables'), has('apis')];
  const users = new Map();
  for (const f of map.files) for (const i of f.imports ?? []) if (i.resolved && i.resolved !== f.path) users.set(i.resolved, (users.get(i.resolved) ?? new Set()).add(f.path));
  const out = new Map();
  const put = (f, kind, why, unclear) => out.set(f, { kind, why, ...(unclear ? { unclear } : {}) });
  const later = [];
  for (const f of all) {
    // The name says it, whatever is inside.
    if (TEST.test(f) || TESTS.test(f)) { put(f, 'Tests', 'its name or folder says it is a test'); continue; }
    if (TABLES.test(f) && !SCREEN.test(f) && !/\.mdx?$/.test(f)) { if (!tables.has(f) && /(^|\/)(models?|entities|schemas?)(\.|\/)/i.test(f) && codeLanguage(f)) { later.push(f); continue; } put(f, 'Database', tables.has(f) ? 'it makes tables' : 'its place or name is that of the database'); continue; }
    if (/(^|\/)robots\.txt$/.test(f)) { put(f, 'UI', 'the website shows it to search engines'); continue; }
    if (DOCUMENT.test(f) && !SETTINGS_FILE.test(f) && !codeLanguage(f)) { put(f, 'Documents', 'it is text for people'); continue; }
    if (WORDS.test(f)) { put(f, 'UI', 'the words on the screen, in one language'); continue; }
    if (PICTURE.test(f)) { put(f, 'UI', 'a picture, a font or a sound'); continue; }
    if (STYLE.test(f)) { put(f, 'UI', 'colors and shapes of the screen'); continue; }
    if (SETTINGS_FILE.test(f)) { put(f, 'Settings', 'its name is that of a settings file'); continue; }
    if (SCREEN.test(f)) { if (MAIL.test(f) && !/\.(vue|svelte)$/.test(f)) put(f, 'Backend', 'the text of an email or message that the app sends'); else if (TOOLS.test(f) && !users.has(f)) put(f, 'Settings', 'it is in a folder of tools for the makers'); else put(f, 'UI', 'it draws a screen or a part of one'); continue; }
    later.push(f);
  }
  // What is left is code and data. Look inside, and at who uses it.
  const open = [];
  for (const f of later) {
    if (!codeLanguage(f)) { open.push(f); continue; }
    let text = '';
    try { text = fs.readFileSync(path.join(project, f), 'utf8').slice(0, 400_000); } catch { /* the name has to do */ }
    const packages = (known.get(f).imports ?? []).filter((i) => i.package || !i.resolved).map((i) => i.package ?? i.spec);
    const by = [...(users.get(f) ?? [])].filter((u) => out.get(u)?.kind !== 'Tests');
    const server = packages.some((p) => SERVER_PACKAGE.test(p));
    const script = /\.(m|c)?[jt]s$/.test(f);
    if (TOOLS.test(f) && !by.some((u) => !TOOLS.test(u))) { put(f, 'Settings', 'a tool for the makers: nothing in the app uses it'); continue; }
    if (tables.has(f) && (doors.has(f) || inside.actions.test(text))) { put(f, 'Database', 'it makes tables, and it also answers addresses', 'API'); continue; }
    if (tables.has(f)) { put(f, 'Database', 'it makes tables'); continue; }
    if (script && inside.client.test(text)) { put(f, 'UI', 'it runs in the browser'); continue; }
    if (script && inside.actions.test(text)) { put(f, 'API', 'the screens call it on the server'); continue; }
    if (!doors.has(f) && (GUARD.test(`/${path.posix.basename(f)}`) || (GUARD.test(f) && !DOOR.test(f)))) { put(f, 'Security', 'its name or folder is about who may come in'); continue; }
    if (doors.has(f) || (DOOR.test(f) && !(LOOK.test(f) && !server && script && packages.some((p) => SCREEN_PACKAGE.test(p))))) { put(f, 'API', doors.has(f) ? 'it answers an address' : 'its name or folder is that of the doors into the server'); continue; }
    if (script && inside.draws.test(text)) { put(f, 'UI', 'it draws pages'); continue; }
    if (script && !server && (inside.page.test(text) || inside.styles.test(text))) { put(f, 'UI', 'it draws pages'); continue; }
    if (script && !server && packages.some((p) => SCREEN_PACKAGE.test(p))) { put(f, 'UI', 'it uses the tools that draw screens'); continue; }
    if (script && !server && inside.browser.test(text)) { put(f, 'UI', 'it works with the page in the browser'); continue; }
    if (server) { put(f, 'Backend', 'it works on the server'); continue; }
    if ((known.get(f).imports ?? []).some((i) => tables.has(i.resolved) || out.get(i.resolved)?.kind === 'Database')) { put(f, 'Backend', 'it works with the database'); continue; }
    if (!script) { put(f, 'Backend', 'server code that is none of the other groups'); continue; }
    open.push(f);
  }
  // The group of most files in the same folder, or in the folder above when there are too few.
  const code = later.filter((f) => codeLanguage(f)), isCode = new Set(code);
  const first = new Map(code.filter((f) => out.has(f)).map((f) => [f, out.get(f).kind])); // only what a file says about itself
  const neighbours = (f) => {
    for (const d of [folder(f), folder(folder(f))]) {
      if (!d.includes('/')) return null;
      const sure = code.filter((x) => x !== f && x.startsWith(`${d}/`) && first.has(x)).map((x) => first.get(x));
      if (sure.length >= 3) { const [k, n] = count(sure)[0]; return n / sure.length >= 0.7 && (d === folder(f) || k === 'UI') ? k : null; }
    }
    return null;
  };
  // Helper code says little about itself: who uses it decides, also through other helpers.
  const sides = new Map(); // helper -> the groups that reach it
  const reach = (f) => {
    const found = new Set(), seen = new Set([f]), todo = [f];
    while (todo.length) for (const u of users.get(todo.pop()) ?? []) {
      if (seen.has(u)) continue;
      seen.add(u);
      const kind = first.get(u) ?? (isCode.has(u) ? null : out.get(u)?.kind);
      if (kind === null || kind === undefined) todo.push(u); else if (kind !== 'Tests') found.add(kind);
    }
    return found;
  };
  for (const f of open) if (codeLanguage(f)) sides.set(f, reach(f));
  for (const [f, by] of sides) {
    const near = neighbours(f);
    if (near && near !== 'Settings') put(f, near, 'it says nothing else about itself, and most files beside it are in this group');
    else if (!by.size) continue;
    else if (by.size === 1 && by.has('UI')) put(f, 'UI', 'only screens use it');
    else if (by.size === 1 && by.has('Settings')) put(f, 'Settings', 'only settings and tools use it');
    else if (by.has('UI') && LOOK.test(f)) put(f, 'UI', 'its folder is that of the screens, and screens use it');
    else put(f, 'Backend', by.has('UI') ? BOTH : 'the server uses it');
  }
  // One helper that both sides use is a shared helper. A whole folder of them is something else, and only the owner knows what.
  for (const [d, list] of Map.groupBy(code.filter((f) => out.get(f)?.why === BOTH), folder)) if (list.length >= 3 && list.length >= code.filter((x) => folder(x) === d).length / 2) for (const f of list) out.get(f).unclear = 'UI';
  for (const f of open) {
    if (out.has(f)) continue;
    const by = [...(users.get(f) ?? [])].map((u) => out.get(u)?.kind).filter((k) => k && k !== 'Tests');
    if (codeLanguage(f)) {
      if (LOOK.test(f)) put(f, 'UI', 'its folder is that of the screens');
      else put(f, 'Backend', 'code that is none of the other groups');
      continue;
    }
    // Data and unknown files: the files beside them say most.
    if (/(^|\/)(public|static|assets|wwwroot|www)\//.test(f)) { put(f, 'UI', 'the browser gets it'); continue; }
    if (TOOLS.test(f)) { put(f, 'Settings', 'it is in a folder of tools for the makers'); continue; }
    if (!f.includes('/')) { put(f, 'Settings', 'a file at the top of the project'); continue; }
    if (by.length) { put(f, count(by)[0][0], 'the files that use it are in this group'); continue; }
    const beside = count(all.filter((x) => x !== f && folder(x) === folder(f) && out.has(x)).map((x) => out.get(x).kind));
    if (beside.length === 1) put(f, beside[0][0], 'every file beside it is in this group');
    else put(f, beside[0]?.[0] ?? 'Backend', 'nothing in it or around it says what it is for', beside[1]?.[0] ?? 'Settings');
  }
  return out;
}

// ---------- saving, the owner's answers, and what is still open ----------
const at = (project, name) => path.join(folderOf(project), name);
const answers = (project) => readJson(at(project, 'kinds-answers.json')) ?? [];
const within = (f, place) => (place.endsWith('/') ? f.startsWith(place) : f === place);

/** Sorts the project, puts the owner's answers over it, saves it, and has it counted a second time. */
export function sortProject(project, map = buildMap(project), inventory = takeInventory(project, map)) {
  makeFolder(project);
  const sorted = sortFiles(project, map, inventory);
  for (const a of answers(project)) for (const [f, x] of sorted) {
    if (!within(f, a.place) || (a.only_unclear && !x.unclear) || (a.place.endsWith('/') && !a.only_unclear && /Tests|Documents/.test(x.kind))) continue;
    sorted.set(f, { kind: a.kind, why: 'the owner said so', by: 'owner' });
  }
  const groups = Object.fromEntries(Object.keys(KINDS).map((k) => [k, []]));
  for (const [f, x] of sorted) groups[x.kind].push(f);
  saveJson(at(project, 'kinds.json'), {
    groups, unclear: Object.fromEntries([...sorted].filter(([, x]) => x.unclear).map(([f, x]) => [f, { or: x.unclear }])),
    why: Object.fromEntries([...sorted].map(([f, x]) => [f, x.why])), left_out: (map.coverage?.left_out ?? []).filter((l) => l.path !== 'ignored by git'),
    left_out_everywhere: [...ALWAYS_SKIP], // folders of tools, and code that others wrote: also when the project saved them in git
  });
  return checkKinds(project, at(project, 'kinds.json'));
}

/** The unclear files as few questions: a folder where all of them have the same two answers is one question. */
export function openQuestions(project) {
  const data = readJson(at(project, 'kinds.json'));
  if (!data) return [];
  const kindOf = new Map(Object.entries(data.groups).flatMap(([k, files]) => files.map((f) => [f, k])));
  const list = Object.entries(data.unclear).map(([file, x]) => ({ file, kind: kindOf.get(file), or: x.or, why: data.why[file] }));
  const key = (x) => `${x.kind} ${x.or} ${x.why}`;
  const out = [];
  let rest = list;
  while (rest.length) {
    const one = rest[0];
    let place = one.file;
    let same = [one];
    for (let d = path.posix.dirname(one.file); d !== '.'; d = path.posix.dirname(d)) {
      const here = list.filter((x) => x.file.startsWith(`${d}/`));
      // Never wider than what the question is about: every file of code there that is not a test must be unclear.
      const others = [...kindOf].filter(([f, k]) => f.startsWith(`${d}/`) && !/Tests|Documents/.test(k) && !data.unclear[f]);
      if (!here.every((x) => key(x) === key(one)) || others.length) break;
      if (here.length > same.length) { same = here; place = `${d}/`; }
    }
    if (same.length === 1) {
      const d = path.posix.dirname(one.file);
      const here = rest.filter((x) => path.posix.dirname(x.file) === d && key(x) === key(one));
      if (d !== '.' && here.length > 1 && list.filter((x) => x.file.startsWith(`${d}/`)).length === here.length) { same = here; place = `${d}/`; }
    }
    out.push({ place, files: same.map((x) => x.file), suggestion: one.kind, or: one.or, why: one.why });
    rest = rest.filter((x) => !same.includes(x));
  }
  return out.sort((a, b) => b.files.length - a.files.length);
}

export function answer(project, place, kind, said) {
  const name = Object.keys(KINDS).find((k) => k.toLowerCase() === String(kind).toLowerCase());
  if (!name) throw new Error(`There is no group called ${kind}. The groups are: ${Object.keys(KINDS).join(', ')}.`);
  if (!said?.trim()) throw new Error('Only the owner answers: ask first, then add --said "THEIR WORDS".');
  const data = readJson(at(project, 'kinds.json'));
  if (!data) throw new Error('The files are not sorted yet: run discover.js first.');
  const files = Object.values(data.groups).flat();
  const spot = files.includes(place) || place.endsWith('/') ? place : `${place}/`;
  const hit = files.filter((f) => within(f, spot));
  if (!hit.length) throw new Error(`There is no file or folder ${place} in the project.`);
  const kept = answers(project).filter((a) => a.place !== spot);
  saveJson(at(project, 'kinds-answers.json'), [...kept, { place: spot, kind: name, only_unclear: spot.endsWith('/') && hit.some((f) => data.unclear[f]), said, when: new Date().toISOString() }]);
  return sortProject(project);
}

/** What the owner is told, in plain words: the groups with their size, a sentence and an example. */
export function table(project) {
  const { groups, why } = readJson(at(project, 'kinds.json'));
  const plain = (list) => [...list].sort((a, b) => a.length - b.length);
  return Object.entries(KINDS).map(([k, what]) => ({ kind: k, n: groups[k].length, what, example: plain(groups[k].filter((f) => codeLanguage(f)))[0] ?? plain(groups[k])[0] ?? null, why: why[groups[k][0]] }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [where, command, place, kind, ...rest] = process.argv.slice(2);
  try {
    if (!where || (command && command !== 'answer')) throw new Error('Usage: kinds.js PROJECT [answer PLACE GROUP --said "WORDS"]');
    const project = fs.realpathSync(where);
    const r = command ? answer(project, place ?? '', kind, rest[0] === '--said' ? rest[1] : '') : sortProject(project);
    if (r.wrong.length) throw new Error(`STOP: the sorting is not right. ${r.wrong.slice(0, 20).join('; ')}`);
    console.log(`${r.sorted} files sorted, each in one group.`);
    for (const t of table(project)) console.log(`${t.kind} ${t.n}`);
    const open = openQuestions(project);
    console.log(open.length ? `${open.length} to decide: ${open.map((q) => `${q.place} (${q.suggestion} or ${q.or})`).join('; ')}` : 'Nothing is left to decide.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
