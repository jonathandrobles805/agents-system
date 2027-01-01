// kinds.js: puts every file of a project in one of eleven groups. The main purpose of the file decides.
// A script gives a group only when there is a clear sign, and keeps that sign. Every other file is "not sure", with a
// suggestion: the AI can read those (kinds_reading.js), and the owner decides the rest. Nothing is guessed in silence.
//   node kinds.js PROJECT                                     sort, check, and show what is not sure
//   node kinds.js PROJECT answer PLACE GROUP --said "WORDS"   the owner decides; PLACE is a file, or a folder with a / at its end
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ALWAYS_SKIP, buildMap, codeLanguage } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { checkKinds } from './kinds_check.js';
import { TEST } from './screens.js';
import { folderOf, makeFolder, readJson, saveJson } from './store.js';

export const KINDS = {
  UI: 'what people see and touch: screens, buttons, colors and layout',
  API: 'the doors into the server: every address that a screen or another program can call',
  Backend: 'the rules and the work of the business, and helpers for them',
  Database: 'where the app keeps its information: the tables, their changes and the connection',
  Security: 'who may come in and what they may do: sign-in, passwords, permissions and protection',
  Jobs: 'work that runs by itself, like a reminder that goes out every morning',
  'Outside services': 'connections to services of other companies, like payments and email',
  Content: 'words, pictures and ready-made designs',
  Settings: 'how the app is set up, built, started and put online, and tools for its makers',
  Tests: 'checks that the app still works, and what only those checks use',
  Documents: 'text for the people who work on the app or read about it',
};

// ---------- clues in the name and the place of a file ----------
const re = (...parts) => new RegExp(parts.join('|'), 'i');
const TESTS = re('(^|/)(tests?|testing|test-(helpers|utils?|support)|spec|specs|__tests__|__mocks__|__snapshots__|e2e|cypress|testdata|fixtures)/', '(^|/)conftest\\.py$', '(^|/)test_[^/]+\\.py$', '_test\\.(py|go|rb|dart|exs)$', '_spec\\.rb$', '[a-z]Tests?\\.(java|kt|cs|php|swift)$', '(^|/)(test-?setup|setup-?tests?|jest\\.setup|vitest\\.setup)\\.\\w+$');
const SETTINGS_FILE = re('(^|/)\\.[^/]+$', '(^|/)\\.(github|husky|vscode|circleci|gitlab|devcontainer|changeset|yarn|idea|docker)/', '\\.config\\.\\w+$', '(^|/)[\\w.-]*(docker-?compose|compose)[\\w.-]*\\.ya?ml$', '(^|/)(Dockerfile|Containerfile)[\\w.-]*$', '\\.dockerfile$', '(^|/)(Makefile|Procfile|Caddyfile|Jenkinsfile|Vagrantfile|Justfile|Rakefile|Gemfile|Brewfile|MANIFEST\\.in|CODEOWNERS|go\\.(mod|sum|work)|Cargo\\.(toml|lock)|composer\\.(json|lock)|package(-lock)?\\.json|bun\\.lockb?|pnpm-(lock|workspace)\\.yaml|[jt]sconfig[\\w.-]*\\.json|(requirements|constraints)[\\w.-]*\\.(txt|in)|pyproject\\.toml|setup\\.(py|cfg)|manage\\.py|wsgi\\.py|asgi\\.py|gunicorn[\\w.]*\\.py|components\\.json|(turbo|nx|lerna|vercel|netlify|renovate|biome|deno|firebase|app|eas|babel)\\.jsonc?)$', '(^|/)(settings|conf)\\.py$', '(^|/)settings/(__init__|base|common|defaults?|dev|develop|development|local|prod|production|staging|test|testing|docker)\\.py$', '\\.(ya?ml|toml|ini|cfg|conf|lock|service|tf|tfvars|hcl|nix|mk|cmake|plist|entitlements|gradle|properties|iss|spec|bat|ps1|sh|bash|cmd|patch|diff)$', '(^|/)(env|next-env\\.d|globals?\\.d|[\\w-]+-env\\.d)\\.ts$', '(^|/)configs?/[^/]+$', '(^|/)config/(initializers|environments|packages)/', '\\.(csproj|fsproj|vbproj|sln|slnx|props|targets|xcconfig|pbxproj|podspec|gemspec|cabal)$');
const TOOLS = re('^(scripts?|tools?|bin|extra|extras|ci|build|devops|deploy(ment)?|docker|infra|infrastructure|helm|k8s|benchmarks?|codemods?)/', '/(bin|tooling|docker)/', '^(?!.*(static|public|assets|resources)/).*/scripts/', '^tooling/');
const PICTURE = /\.(png|jpe?g|gif|svg|webp|avif|ico|icns|bmp|tiff?|woff2?|ttf|otf|eot|mp[34]|webm|mov|wav|ogg|psd|fig|sketch|lottie)$/i;
const STYLE = /\.(css|s[ac]ss|less|styl|pcss)$/i;
const SCREEN = /\.(tsx|jsx|vue|svelte|astro|ejs|hbs|mustache|pug|njk|liquid|j2|twig|erb|haml|slim|jsp|html?|xhtml|mjml|xib|storyboard)$|\.blade\.php$|\.(xaml|razor|cshtml)(\.(cs|vb))?$/i;
const WORDS = re('\\.(po|pot|mo|ftl|xlf|strings|arb|resx)$', '(^|/)(lang|langs|language|languages|locales?|i18n|translations?|messages|intl)/.*\\.(json|ya?ml|ts|js|php)$');
const DOCUMENT = re('\\.(mdx?|rst|adoc|textile)$', '(^|/)(LICEN[CS]E|COPYING|NOTICE|AUTHORS|CONTRIBUTORS|CHANGELOG|CHANGES|README|SECURITY|TODO)[^/]*$', '(^|/)(docs?|documentation)/.*\\.(txt|pdf|docx?|png|jpe?g|svg|gif|webp|ico|html?|css|csv|bat)$', '\\.(pdf|docx?|txt)$');
const TABLES = re('(^|/)(migrations?|knex_migrations|old_migrations|alembic|seeds?|seeders|prisma|drizzle|migrate)/', '\\.(sql|prisma|dbml|db|sqlite3?)$', '(^|/)(schema|schemas|models?|entities|entity|migrate|migration|seed)\\.(py|rb|go|rs|ts|js|java|kt|php|cs|ex)$', '(^|/)(models|entities)/[^/]+\\.(py|rb|php|java|kt|cs)$', '(^|/)(database|db)\\.(py|rb|go|rs|ts|js|php)$', '(^|/)(db|database)/[^/]+\\.(py|rb|go|rs|ts|js|php)$');
const DOOR = re('(^|/)route\\.[jt]s$', '(^|/)urls\\.py$', '(^|/)(routes?|router|routers|controllers?|endpoints?|middleware|middlewares|proxy|webhooks?)\\.(py|rb|go|rs|ts|js|mjs|php|ex)$', '(^|/)(api|routes?|routers?|controllers?|endpoints?|middlewares?|socket-handlers|sockets?|resolvers?|trpc|graphql)/.*\\.(py|rb|go|rs|ts|js|mjs|php|java|kt|cs|ex)$', '[-_.](router|routes|controller|middleware|resolver|socket-handler)\\.\\w+$', '[a-z](Controller|Resolver|Middleware)\\.\\w+$', '(^|/)views\\.py$', '(^|/)views/[^/]+\\.py$');
const GUARD_WORD = 'auth|authn|authz|oauth2?|sso|saml|oidc|login|logout|signin|sign-in|sessions?|passwords?|passwd|permissions?|roles?|rbac|acl|guards?|policy|policies|credentials?|crypto|encryption|encrypt|hashing|csrf|cors|csp|2fa|totp|two-factor|mfa|webauthn|passkeys?|captcha|rate-?limit(er|ing)?|security(-headers)?|identity|access|abilit(y|ies)|sanitiz\\w*|safe-\\w+|tokens?|jwt|ssrf|secrets?|bearer|same-origin|better-auth';
const GUARD = new RegExp(`(^|/)_?(${GUARD_WORD})(/|\\.\\w+$|[-_][\\w-]+\\.\\w+$)|[-_](auth|password|permissions?|guard|csrf|rate-limit(er)?|2fa|session)\\.\\w+$`, 'i');
const LOOK = re('(^|/)(components?|pages|screens|widgets|layouts?|hooks|composables|mixins|themes?|styles?|ui|frontend|public|static|wwwroot|www)/', '(^|/)use-?[A-Z-][\\w-]*\\.[jt]s$');
const DOOR_LIST = /\.(proto|graphql|gql|graphqls|wsdl|thrift)$/i;
const JOB = re('(^|/)(jobs?|cron|crons|crontab|schedulers?|workers?)\\.\\w+$', '[-_](jobs?|cron|worker|scheduler)\\.\\w+$', '[a-z](Job|Worker|Scheduler)\\.\\w+$');
const JOB_PLACE = /(^|\/)(jobs?|cron|crons|workers?|queues?|schedulers?|scheduled|background|tasks)\//i;
const SERVICE_PLACE = /(^|\/)(integrations?|gateways?|connectors?|third[-_]?party|external|vendors?|[\w-]*providers)\//i;
const WORK = /(^|\/)(services?|domain|usecases?|use-cases|interactors|business|actions|commandhandlers|event-?handlers?|domain-?event-?handlers|listeners|observers|validations?|validators?|rules)\//i;
const SITE = /(^|\/)(static|public|templates|views|resources|wwwroot|src|app|web)\//i;
const MAIL = /(^|\/)(e?mails?|mailers?|mailer|mail-templates|email-templates|sms)\//i;

// ---------- clues inside a file ----------
const SERVER_PACKAGE = /^(node:|fs$|path$|os$|net$|http$|https$|child_process$|stream$|dns$|server-only$|express|fastify|koa|hono|@hapi|@nestjs|pg$|postgres$|mysql|sqlite|better-sqlite|mongodb|mongoose|redis|ioredis|drizzle-orm|knex|typeorm|sequelize|@prisma|stripe$|nodemailer|resend$|@aws-sdk|bull|bullmq|socket\.io$|ws$)/;
const SCREEN_PACKAGE = /^(react|react-dom|vue|svelte|preact|solid-js|@angular\/core|next\/(link|image|font|navigation|dynamic|head)|framer-motion|lucide-react|styled-components|@emotion|tailwind|clsx|jquery|bootstrap|zustand|@radix-ui|@tanstack\/react)/;
const inside = {
  client: /^\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*|\/\/[^\n]*\n\s*)*["']use client["']/,
  actions: /^\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/,
  browser: /\b(document\.(querySelector|getElementById|addEventListener|createElement|body|cookie)|window\.(location|addEventListener|localStorage|matchMedia)|localStorage\.|customElements\.define|\$\(function|\$\(document\))/,
  draws: /\bhtml`\s*<|<!doctype html/i,
  page: /\bsvg`\s*<|(return|=>|[=(+])\s*[`'"]\s*<(!doctype|html|div|section|header|footer|nav|main|p|a|span|ul|form|button|svg)\b/i,
  screen: /\bvar body: some View\b|@Composable\b|extends (Stateless|Stateful|Consumer)Widget\b|:\s*(ContentPage|UserControl|Window|ContentView|Application)\b|extends (AppCompatActivity|Fragment)\b/,
  // The ways in which languages say "this describes stored data".
  stored: /<\s*(ApplicationRecord|ActiveRecord::Base)\b|\bextends\s+(Eloquent|Model|BaseModel|Authenticatable|Pivot)\b|\((\w+\.)?(Model|DeclarativeBase|SQLModel|AbstractUser)\b[^)]*\)\s*:|^\s*@(Entity|Table|Document)\b|^\s*\[(Table|Column)\(|#\[(derive\([^)]*(Queryable|Insertable|FromRow|DeriveEntityModel)|diesel|sea_orm)|\bgorm:"|\bdb:"\w+"|:\s*\w*DbContext\b|\bnew\s+(mongoose\.)?Schema\(|\buse Ecto\.Schema\b|\bBaseModel\.extend\b/m,
  job: /@(shared_task|app\.task|Scheduled|Cron)\b|\bBackgroundService\b|\bIHostedService\b|<\s*ApplicationJob\b|\bSidekiq::(Job|Worker)\b|\bcron\.schedule\(|\buse Oban\.Worker\b/,
  call: /\b(fetch|axios(\.\w+)?|got|requests\.\w+|urlopen|curl_(init|exec|setopt)|(?:http|https|client|session|httpClient|_?client|Http)\.(get|post|put|patch|request|send|Do|do|GetAsync|PostAsync\w*|SendAsync)|http\.New\w*Request\w*|Net::HTTP|HttpClient|reqwest|self\.(post|get|put))\s*[.(<{]/,
  address: /["'`]https:\/\/(?!localhost|127\.|www\.w3\.org|schemas?\.|json-schema|example|docs?\.|github\.com)[\w.-]+\.[a-z]{2,}/i,
  logic: /\b(if|for|while|switch|match|catch|except|rescue|return|await|yield)\b/g,
  styles: /\bcss`|["'`][^"'`\n]*\{[^}\n]*(color|padding|margin|display|font-size):[^}\n]+\}/,
};

// Names of outside services, as they stand in the lines that bring other code in, in any language.
const SERVICE = /\b(stripe|paypal|braintree|mollie|adyen|squareup|twilio|vonage|resend|nodemailer|sendgrid|postmark|mailgun|mailchimp|lettre|smtplib|phpmailer|actionmailer|aws-sdk|boto3|openai|anthropic|slack|discord|telegram|googleapis|google-cloud|firebase|algolia|cloudinary|pusher|onesignal|apns?2?|fcm|sentry|posthog|plaid|shopify|hubspot|zendesk)\b/i;
const count = (list) => { const n = new Map(); for (const k of list) n.set(k, (n.get(k) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); };
const folder = (f) => path.posix.dirname(f);

/** Map of file to { kind, why } when there is a clear sign, or { kind: null, suggest, why } when it is not sure. */
export function sortFiles(project, map, inventory) {
  const all = map.files.map((f) => f.path);
  const known = new Map(map.files.map((f) => [f.path, f]));
  const has = (id) => new Set((inventory.sections.find((s) => s.id === id)?.items ?? []).map((i) => i.file));
  const [tables, doors] = [has('tables'), has('apis')];
  const users = new Map();
  for (const f of map.files) for (const i of f.imports ?? []) if (i.resolved && i.resolved !== f.path) users.set(i.resolved, (users.get(i.resolved) ?? new Set()).add(f.path));
  const out = new Map();
  const sure = (f, kind, why) => { out.set(f, { kind, why }); return true; };
  const unsure = (f, suggest, why) => { out.set(f, { kind: null, suggest, why }); return true; };
  const text = (f) => { try { return fs.readFileSync(path.join(project, f), 'utf8').slice(0, 400_000); } catch { return ''; } };

  // 1. The name says it, in every language.
  const byName = (f) => {
    const code = codeLanguage(f);
    if (TEST.test(f) || TESTS.test(f)) return sure(f, 'Tests', 'its name or folder says it is a test');
    if (TABLES.test(f) && !SCREEN.test(f) && !/\.mdx?$/.test(f) && !(code && !tables.has(f) && /(^|\/)(models?|entities|entity|schemas?)(\.|\/)/i.test(f))) return sure(f, 'Database', tables.has(f) ? 'it makes tables' : 'its place or name is that of the database');
    if (PICTURE.test(f) && !/^(docs?|documentation)\//i.test(f)) return sure(f, 'Content', 'a picture, a font or a sound');
    if (DOCUMENT.test(f) && !SETTINGS_FILE.test(f) && !code) return /\.html?$/i.test(f) && SITE.test(f) ? unsure(f, 'Content', 'help or text pages that are part of the app') : sure(f, 'Documents', 'it is text for people');
    if (WORDS.test(f) && (!code || (text(f).match(inside.logic) ?? []).length < 3)) return sure(f, 'Content', 'words of the app, in one language');
    if (STYLE.test(f)) return sure(f, 'UI', 'colors and shapes of the screen');
    if (DOOR_LIST.test(f)) return sure(f, 'API', 'it describes the doors into the server');
    if (SETTINGS_FILE.test(f)) return sure(f, 'Settings', 'its name is that of a settings file');
    if (SCREEN.test(f)) {
      if (MAIL.test(f) && !/\.(vue|svelte)$/.test(f) && !/(page|settings?|list|form|panel|dialog)\b/i.test(path.posix.basename(f))) return /\.(tsx|jsx)$/.test(f) && !/(^|\/)e?mails?\//i.test(f) ? sure(f, 'UI', 'it draws a screen or a part of one') : sure(f, 'Content', 'the text of an email or message that the app sends');
      return TOOLS.test(f) && !users.has(f) ? sure(f, 'Settings', 'it is in a folder of tools for the makers') : sure(f, 'UI', 'it draws a screen or a part of one');
    }
    return false;
  };

  // 2. What stands in the code says it.
  const byCode = (f) => {
    const t = text(f), script = /\.(m|c)?[jt]s$/.test(f), imports = known.get(f).imports ?? [];
    const packages = imports.filter((i) => i.package || !i.resolved).map((i) => i.package ?? i.spec);
    const server = !script || packages.some((p) => SERVER_PACKAGE.test(p));
    const brought = [...packages, ...(t.match(/^\s*(import|from|use|using|require|require_once|include|extern crate)\b.*$|\brequire\([^)]*\)/gm) ?? [])].filter((l) => !/^\s*(import|from)?.*["'](\.|@\/|~\/)/.test(l));
    const door = doors.has(f) || (script && inside.actions.test(t));
    const makesTables = tables.has(f) || inside.stored.test(t);
    const guard = GUARD.test(`/${path.posix.basename(f)}`) || (GUARD.test(f) && !DOOR.test(f));
    if (TOOLS.test(f) && ![...(users.get(f) ?? [])].some((u) => !TOOLS.test(u) && !TESTS.test(u))) return sure(f, 'Settings', 'a tool for the makers: nothing in the app uses it');
    if (makesTables && door) return unsure(f, 'Database', 'it describes stored data, and it also answers addresses');
    if (makesTables) return sure(f, 'Database', 'it describes stored data');
    if (inside.screen.test(t)) return sure(f, 'UI', 'it draws a screen or a part of one');
    if (script && inside.client.test(t)) return sure(f, 'UI', 'it runs in the browser');
    if (door) return sure(f, 'API', doors.has(f) ? 'it answers an address' : 'the screens call it on the server');
    if (inside.job.test(t)) return sure(f, 'Jobs', 'the code says that it runs by itself');
    if (JOB.test(f) && !(script && LOOK.test(f))) return sure(f, 'Jobs', 'its name says that it runs by itself');
    if (guard && !(LOOK.test(f) && /tokens?/i.test(path.posix.basename(f)))) return sure(f, 'Security', 'its name or folder is about who may come in');
    const browser = script && !server && (inside.browser.test(t) || packages.some((p) => SCREEN_PACKAGE.test(p)));
    if (DOOR.test(f) && !browser) return script && !server && /\b(fetch|axios)\b/.test(t) ? unsure(f, 'UI', 'it calls the server, and it does not say from where') : sure(f, 'API', 'its name or folder is that of the doors into the server');
    if (!browser && brought.some((l) => SERVICE.test(l))) return sure(f, 'Outside services', 'it uses the tools of an outside service');
    if (!browser && inside.call.test(t) && inside.address.test(t)) return sure(f, 'Outside services', 'it calls an address of another company');
    if (script && inside.draws.test(t)) return sure(f, 'UI', 'it draws pages');
    if (script && !server && (inside.page.test(t) || inside.styles.test(t))) return sure(f, 'UI', 'it draws pages');
    if (browser) return sure(f, 'UI', 'it works with the page in the browser');
    if (script && !server && LOOK.test(f)) return sure(f, 'UI', 'its folder is that of the screens');
    // Below here a sign is weak: it gives a suggestion, not a group. Only two weak signs that agree are enough.
    const rows = imports.some((i) => tables.has(i.resolved) || out.get(i.resolved)?.kind === 'Database');
    if (JOB_PLACE.test(f)) return /\bShouldQueue\b/.test(t) ? sure(f, 'Jobs', 'it waits in a queue, in a folder for jobs') : unsure(f, 'Jobs', 'its folder sounds like work that runs by itself');
    if (WORK.test(f) && server) return sure(f, 'Backend', 'it runs on the server, in a folder for the work of the business');
    if (rows) return sure(f, 'Backend', 'it works with stored data by the rules of the app');
    if (SERVICE_PLACE.test(f)) return unsure(f, 'Outside services', 'its folder sounds like connections to others');
    if (/(^|\/)(models?|entities|entity|schemas?)(\.|\/)/i.test(f)) return unsure(f, 'Database', 'its name or folder sounds like stored data');
    const lines = t.split('\n').filter((l) => l.trim()).length;
    if (lines >= 30 && (t.match(inside.logic) ?? []).length <= lines / 60) return unsure(f, 'Content', 'it holds data or text, and hardly any work');
    return unsure(f, server ? 'Backend' : null, 'nothing in it says clearly what it is for');
  };

  const code = [], data = [];
  for (const f of all) if (!byName(f)) (codeLanguage(f) ? code : data).push(f);
  for (const f of code) byCode(f);
  for (const f of data) {
    if (TOOLS.test(f)) sure(f, 'Settings', 'it is in a folder of tools for the makers');
    else if (!f.includes('/') && /\.(jsonc?|json5|xml|js|cjs|mjs)$/.test(f)) sure(f, 'Settings', 'a settings file at the top of the project');
    else unsure(f, /(^|\/)(public|static|assets|wwwroot|www|data|resources)\//.test(f) ? 'Content' : null, 'it is not code, and its name does not say what it is for');
  }
  // A better suggestion for what is still open: what its neighbours are, or who uses it. A suggestion, never a decision.
  for (const [f, x] of out) {
    if (x.kind || x.suggest) continue;
    const near = count(all.filter((o) => o !== f && folder(o) === folder(f) && out.get(o).kind && !/Tests|Documents/.test(out.get(o).kind)).map((o) => out.get(o).kind))[0]?.[0];
    const by = count([...(users.get(f) ?? [])].map((u) => out.get(u).kind).filter((k) => k && k !== 'Tests'))[0]?.[0];
    x.suggest = by ?? near ?? 'Backend';
  }
  return out;
}

// ---------- saving, the owner's answers, and what is still open ----------
const at = (project, name) => path.join(folderOf(project), name);
const answers = (project) => readJson(at(project, 'kinds-answers.json')) ?? [];
const within = (f, place) => (place.endsWith('/') ? f.startsWith(place) : f === place);

/** Sorts the project: clear signs first, then what the AI read, and the owner's answers over both. Then a second count. */
export function sortProject(project, map = buildMap(project), inventory = takeInventory(project, map)) {
  makeFolder(project);
  const sorted = sortFiles(project, map, inventory);
  const read = readJson(at(project, 'kinds-ai.json')) ?? {};
  for (const [f, x] of sorted) {
    if (x.kind || !read[f]) continue;
    sorted.set(f, read[f].group ? { kind: read[f].group, why: read[f].purpose, by: 'AI' } : { kind: null, suggest: read[f].maybe, why: read[f].purpose, by: 'AI' });
  }
  for (const a of answers(project)) for (const [f, x] of sorted) {
    if (!within(f, a.place) || (a.only_not_sure && x.kind && x.by !== 'owner') || (a.place.endsWith('/') && !a.only_not_sure && /Tests|Documents/.test(x.kind))) continue;
    sorted.set(f, { kind: a.kind, why: 'the owner said so', by: 'owner' });
  }
  const groups = Object.fromEntries(Object.keys(KINDS).map((k) => [k, []]));
  const not_sure = {};
  for (const [f, x] of sorted) if (x.kind) groups[x.kind].push(f); else not_sure[f] = { suggest: x.suggest };
  saveJson(at(project, 'kinds.json'), {
    groups, not_sure, why: Object.fromEntries([...sorted].map(([f, x]) => [f, x.why])), by: Object.fromEntries([...sorted].filter(([, x]) => x.by).map(([f, x]) => [f, x.by])),
    left_out: (map.coverage?.left_out ?? []).filter((l) => l.path !== 'ignored by git'),
    left_out_everywhere: [...ALWAYS_SKIP], // folders of tools, and code that others wrote: also when the project saved them in git
  });
  return checkKinds(project, at(project, 'kinds.json'));
}

/** What is not sure, as few questions: a whole folder with one suggestion and nothing else in it is one question. */
export function openQuestions(project) {
  const data = readJson(at(project, 'kinds.json'));
  if (!data) return [];
  let rest = Object.entries(data.not_sure).map(([file, x]) => ({ file, suggestion: x.suggest, why: data.why[file] }));
  const others = Object.entries(data.groups).filter(([k]) => !/Tests|Documents/.test(k)).flatMap(([, files]) => files);
  const out = [];
  while (rest.length) {
    const one = rest[0];
    let place = one.file, same = [one];
    for (let d = path.posix.dirname(one.file); d !== '.'; d = path.posix.dirname(d)) {
      const here = rest.filter((x) => x.file.startsWith(`${d}/`));
      if (here.some((x) => x.suggestion !== one.suggestion) || others.some((f) => f.startsWith(`${d}/`))) break;
      if (here.length > same.length) { same = here; place = `${d}/`; }
    }
    out.push({ place, files: same.map((x) => x.file), suggestion: one.suggestion, why: one.why });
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
  const files = [...Object.values(data.groups).flat(), ...Object.keys(data.not_sure)];
  const spot = files.includes(place) || place.endsWith('/') ? place : `${place}/`;
  const hit = files.filter((f) => within(f, spot));
  if (!hit.length) throw new Error(`There is no file or folder ${place} in the project.`);
  const kept = answers(project).filter((a) => a.place !== spot);
  saveJson(at(project, 'kinds-answers.json'), [...kept, { place: spot, kind: name, only_not_sure: spot.endsWith('/') && hit.some((f) => data.not_sure[f]), said, when: new Date().toISOString() }]);
  return sortProject(project);
}

/** What the owner is told, in plain words: the groups with their size, a sentence and an example. */
export function table(project) {
  const { groups } = readJson(at(project, 'kinds.json'));
  const short = (list) => [...list].sort((a, b) => a.length - b.length)[0];
  return Object.entries(KINDS).map(([k, what]) => ({ kind: k, n: groups[k].length, what, example: short(groups[k].filter((f) => codeLanguage(f))) ?? short(groups[k]) ?? null }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [where, command, place, kind, ...rest] = process.argv.slice(2);
  try {
    if (!where || (command && command !== 'answer')) throw new Error('Usage: kinds.js PROJECT [answer PLACE GROUP --said "WORDS"]');
    const project = fs.realpathSync(where);
    const r = command ? answer(project, place ?? '', kind, rest[0] === '--said' ? rest[1] : '') : sortProject(project);
    if (r.wrong.length) throw new Error(`STOP: the sorting is not right. ${r.wrong.slice(0, 20).join('; ')}`);
    console.log(`${r.sorted} files have a group, ${r.not_sure} are not sure.`);
    for (const t of table(project)) console.log(`${t.kind} ${t.n}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
