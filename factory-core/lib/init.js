// `factory init`: creates factory/ in the target repository with a FIRST
// PROPOSAL of sections (one level only), one card per section, and the empty
// map inputs. Nothing is overwritten unless --force is given.
//
// Paths are proposed from folder names, looking up to six folder levels deep,
// and from workspace package names in a monorepo. A folder whose name matches
// no rule is left unassigned and listed in the log as "needs a section", so a
// person decides instead of the script guessing. The proposal never puts one
// file in two sections.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isGitRepo, listFiles } from './repo.js';
import { matchesAny } from './glob.js';
import { DEFAULT_RISK_TAGS } from './sections.js';
import { DEFAULT_IGNORED_EVENTS } from './map/extract.js';
import { COCHANGE_DEFAULTS } from './map/cochange.js';

export const DEFAULT_IGNORE = [
  '**/node_modules/**',
  '**/dist/**',
  '**/build/**',
  '**/out/**',
  '**/coverage/**',
  '**/.next/**',
  '**/.cache/**',
  // Vendored and generated code: not written by the team, and full of strings
  // that look like routes and calls.
  '.yarn/**',
  '**/vendor/**',
  '**/*.min.js',
  '**/*.bundle.js',
  '**/__generated__/**',
  '**/*.snap',
  '**/*.lock',
  '**/*.log',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
];

// Folder names alone are no proof that code is not the team's own (gap 4):
// Mercur's seller app lives in packages/vendor, Grafana's build tooling in
// pkg/build. In a git repository, untracked build output is already left out
// by .gitignore, and the map's classifier skips only on evidence. So these
// are ignored only when there is no git to tell tracked from generated.
export const FOLDER_NAME_IGNORES = ['**/dist/**', '**/build/**', '**/out/**', '**/vendor/**', '**/__generated__/**'];

export function defaultIgnore(root) {
  return isGitRepo(root) ? DEFAULT_IGNORE.filter((p) => !FOLDER_NAME_IGNORES.includes(p)) : DEFAULT_IGNORE;
}

const SECTION_ORDER = ['ui', 'api', 'backend', 'data', 'security', 'platform', 'quality', 'knowledge'];

const DESCRIPTIONS = {
  ui: 'What users see and use: pages, components, client-side state and data fetching, forms, translations, accessibility.',
  api: 'The API layer: routes, handlers, request and response shapes, error format, versioning.',
  backend: 'Business logic: services, domain rules, background jobs and queues, third-party integrations.',
  data: 'Data: schema and migrations, queries and repositories, indexes, seed data.',
  security: 'Login, permissions, secrets handling.',
  platform: 'Build, CI/CD, configuration and feature flags, deployment, infrastructure.',
  quality: 'Tests of every kind: unit, integration, end-to-end, contract.',
  knowledge: 'Documentation: decisions, API docs, changelog, runbooks.',
};

const PURPOSES = {
  ui: 'Owns everything the user sees and interacts with.',
  api: 'Owns the API contract: what each endpoint accepts and returns.',
  backend: 'Owns business logic and background work behind the API.',
  data: 'Owns the database schema, migrations and data access.',
  security: 'Owns authentication, authorization and secrets.',
  platform: 'Owns build, CI/CD, configuration and deployment.',
  quality: 'Owns the test suites and test tooling.',
  knowledge: 'Owns documentation and recorded decisions.',
};

const SKILLS = {
  ui: 'ui-patterns',
  api: 'api-conventions',
  backend: 'backend-patterns',
  data: 'db-migrations',
  security: 'security-audit',
  platform: 'platform-ops',
  quality: 'testing',
  knowledge: 'docs',
};

const CONSUMES = {
  ui: ['api'],
  api: ['backend', 'security'],
  backend: ['data'],
};

// ---------- folder rules ----------
//
// A folder's name proposes a section. Some names are reliable anywhere
// ("migrations", "__tests__", "docs"); others only mean something when no
// section has been decided above them yet ("components", "routes", "config").
// Inside a section, only a short list of switches is allowed, e.g. "routes"
// inside a backend folder becomes api, but "api" inside a UI folder stays UI
// (that is the UI's API client, not the API).

// Reliable names, with the sections they may override.
const STRONG = [
  { section: 'quality', names: ['test', 'tests', '__tests__', 'e2e', 'cypress', 'playwright', 'spec', 'specs'], inside: null },
  { section: 'knowledge', names: ['docs', 'doc', 'documentation', 'adr', 'adrs'], inside: null },
  { section: 'data', names: ['migrations', 'prisma', 'db', 'database', 'seeds', 'seeders'], inside: [null, 'api', 'backend', 'security'] },
  { section: 'security', names: ['auth', 'security', 'permissions', 'policies', 'encryption'], inside: [null, 'api', 'backend', 'data'] },
];

// Names that only count where nothing is decided yet (inside: null), or in
// the listed sections.
const WEAK = [
  { section: 'ui', names: ['components', 'pages', 'views', 'screens', 'ui', 'frontend', 'client', 'styles', 'public', 'layouts', 'assets', 'app-ui', 'web', 'webapp'], inside: [null] },
  { section: 'api', names: ['api', 'routes', 'controllers', 'endpoints', 'handlers', 'graphql', 'contracts', 'resolvers'], inside: [null, 'backend'] },
  { section: 'backend', names: ['services', 'server', 'backend', 'domain', 'jobs', 'workers', 'queues'], inside: [null, 'api'] },
  { section: 'data', names: ['models', 'repositories', 'schema', 'schemas', 'entities'], inside: [null, 'api', 'backend'] },
  {
    section: 'platform',
    names: ['.github', '.gitlab', '.circleci', '.husky', '.githooks', 'githooks', 'git-hooks', 'infra', 'infrastructure', 'deploy', 'deployment', 'docker', 'terraform', 'k8s', 'helm', 'scripts', 'bin', 'tools', 'tooling', 'config', '.vscode', '.devcontainer', '.idea', '.cursor', '.codex', '.agents'],
    inside: [null],
  },
  // A server's own config folder is still configuration.
  { section: 'platform', names: ['config'], inside: ['backend', 'api'] },
];

const KNOWLEDGE_NAME = /(^|[-_.])(docs?|documentation|release-notes|releasenotes|changelogs?|adrs?)$/;
const FRONTEND_FILE = /\.(jsx|tsx|vue|svelte)$/;

function folderSection(node, inherited) {
  const name = node.name.toLowerCase();
  for (const rule of STRONG) {
    if (rule.section === inherited) continue;
    if (rule.inside && !rule.inside.includes(inherited)) continue;
    if (rule.names.includes(name)) return rule.section;
  }
  if (inherited === null && KNOWLEDGE_NAME.test(name)) return 'knowledge';
  for (const rule of WEAK) {
    if (rule.section === inherited || !rule.inside.includes(inherited)) continue;
    if (rule.names.includes(name)) return rule.section;
  }
  // "hooks" means React hooks only next to frontend code. Git hooks, Claude
  // hooks and server hooks are not UI.
  if (name === 'hooks' && inherited === null && node.parent && looksFrontend(node.parent)) return 'ui';
  return null;
}

function looksFrontend(dir) {
  const names = [...dir.children.keys()].map((n) => n.toLowerCase());
  if (names.some((n) => ['components', 'pages', 'views', 'screens', 'layouts'].includes(n))) return true;
  let total = 0;
  let front = 0;
  walkFiles(dir, (f) => {
    total++;
    if (FRONTEND_FILE.test(f)) front++;
  });
  return front > 0 && front * 4 >= total;
}

function walkFiles(dir, fn) {
  for (const f of dir.files) fn(f);
  for (const c of dir.children.values()) walkFiles(c, fn);
}

// ---------- workspace packages ----------

const PACKAGE_RULES = [
  { section: 'quality', tokens: ['e2e', 'test', 'tests', 'testing', 'playwright', 'cypress'] },
  { section: 'knowledge', tokens: ['docs', 'doc', 'documentation'] },
  {
    section: 'platform',
    tokens: ['eslint', 'prettier', 'vite', 'webpack', 'rollup', 'esbuild', 'babel', 'tsconfig', 'config', 'configs', 'ci', 'actions', 'electron', 'build', 'tooling', 'tools', 'scripts', 'infra', 'deploy'],
  },
  { section: 'ui', tokens: ['client', 'web', 'webapp', 'ui', 'components', 'component', 'frontend', 'mobile', 'react', 'design', 'storybook', 'views', 'widgets', 'app'] },
  { section: 'api', tokens: ['api', 'gateway', 'graphql', 'bff'] },
  { section: 'data', tokens: ['db', 'database', 'prisma', 'schema', 'migrations', 'models'] },
  { section: 'backend', tokens: ['server', 'backend', 'core', 'shared', 'common', 'lib', 'crdt', 'service', 'services', 'worker', 'workers', 'engine', 'domain', 'sdk', 'plugins', 'functions'] },
];

export function packageSection(dir, pkgName, node) {
  const base = dir.split('/').pop();
  const name = (pkgName || '').replace(/^@[^/]+\//, '');
  const tokens = new Set(`${name} ${base}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  for (const rule of PACKAGE_RULES) if (rule.tokens.some((t) => tokens.has(t))) return rule.section;
  if (node && looksFrontend(node)) return 'ui';
  return null;
}

function readJsonSafe(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

// Workspace package folders: package.json "workspaces", pnpm-workspace.yaml,
// lerna.json, or (when none is declared) packages/* and apps/* with a package.json.
export function detectPackages(root, files) {
  const patterns = [];
  const rootPkg = readJsonSafe(join(root, 'package.json'));
  const ws = rootPkg?.workspaces;
  if (Array.isArray(ws)) patterns.push(...ws);
  else if (ws && Array.isArray(ws.packages)) patterns.push(...ws.packages);
  if (existsSync(join(root, 'pnpm-workspace.yaml'))) {
    const text = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');
    for (const m of text.matchAll(/^\s*-\s*['"]?([^'"\n#]+?)['"]?\s*$/gm)) if (!m[1].startsWith('!')) patterns.push(m[1]);
  }
  const lerna = readJsonSafe(join(root, 'lerna.json'));
  if (lerna && Array.isArray(lerna.packages)) patterns.push(...lerna.packages);
  if (!patterns.length) patterns.push('packages/*', 'apps/*');

  const dirs = files
    .filter((f) => f.endsWith('/package.json'))
    .map((f) => f.slice(0, -'/package.json'.length))
    .filter((d) => matchesAny(d, patterns.map((p) => p.replace(/\/$/, ''))));
  return [...new Set(dirs)].sort().map((dir) => ({ dir, name: readJsonSafe(join(root, dir, 'package.json'))?.name || null }));
}

// ---------- root files ----------

const ROOT_FILE_RULES = [
  { section: 'platform', test: (f) => /^(Dockerfile.*|.*\.Dockerfile|docker-compose.*\.ya?ml|compose\.ya?ml|Makefile|Procfile|CODEOWNERS)$/.test(f) },
  { section: 'platform', test: (f) => /^(package\.json|tsconfig.*\.json|jsconfig\.json|nx\.json|project\.json|lerna\.json|turbo\.json|pnpm-workspace\.yaml|knip\.jsonc?)$/.test(f) },
  { section: 'platform', test: (f) => /\.config\.[cm]?[jt]s$/.test(f) || /^jest\.preset\.[cm]?js$/.test(f) || /^\.env\.(example|sample|template)$/.test(f) },
  // Root dotfiles are tool configuration: .eslintrc, .prettierrc, .nvmrc, .yarnrc.yml, .gitignore, ...
  { section: 'platform', test: (f) => /^\.[^/]+$/.test(f) },
  { section: 'knowledge', test: (f) => /\.(md|mdx|txt|rst)$/i.test(f) || /^(LICENSE|LICENCE|NOTICE|AUTHORS)/i.test(f) || /\.(png|jpe?g|gif|svg|webp)$/i.test(f) },
  // Any other root file in a config format.
  { section: 'platform', test: (f) => /\.(json|jsonc|ya?ml|toml|ini)$/i.test(f) },
];

const TEST_PATTERNS = ['**/*.test.*', '**/*.spec.*'];
const MAX_DEPTH = 6;

function buildTree(files) {
  const root = { name: '', path: '', parent: null, children: new Map(), files: [] };
  for (const f of files) {
    const parts = f.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node.children.has(parts[i])) {
        const path = node.path ? `${node.path}/${parts[i]}` : parts[i];
        node.children.set(parts[i], { name: parts[i], path, parent: node, children: new Map(), files: [] });
      }
      node = node.children.get(parts[i]);
    }
    node.files.push(f);
  }
  return root;
}

// Works out the proposed paths. Returns { paths: {section: [...]}, unassigned: [...] }.
export function proposeSections(files, { packages = [] } = {}) {
  const paths = Object.fromEntries(SECTION_ORDER.map((s) => [s, []]));
  const unassigned = [];
  const tree = buildTree(files);
  const packageAt = new Map(packages.map((p) => [p.dir, p]));
  const isTestFile = (f) => /\.(test|spec)\.[^/]+$/.test(f);

  // The section a folder gets, given the section decided above it (or null).
  const decide = (node, inherited) => {
    const pkg = packageAt.get(node.path);
    if (pkg && inherited === null) return packageSection(pkg.dir, pkg.name, node);
    return folderSection(node, inherited);
  };

  // Does anything inside this folder get a section, if nothing above it has one?
  const memo = new Map();
  const anyAssigned = (node, depth) => {
    if (memo.has(node.path)) return memo.get(node.path);
    let found = false;
    for (const c of node.children.values()) {
      if (decide(c, null) || (depth < MAX_DEPTH && anyAssigned(c, depth + 1))) {
        found = true;
        break;
      }
    }
    memo.set(node.path, found);
    return found;
  };

  // ancestors: the sections decided on the way down, nearest last.
  const visit = (node, depth, ancestors) => {
    const inherited = ancestors.length ? ancestors[ancestors.length - 1].section : null;
    for (const child of [...node.children.values()].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      let section = decide(child, inherited);
      // Never switch back to a section decided further up: that pattern would
      // be cancelled by the exclusion above it.
      if (section && ancestors.some((a) => a.section === section)) section = null;
      if (section) {
        paths[section].push(`${child.path}/**`);
        if (inherited) paths[inherited].push(`!${child.path}/**`);
        if (depth < MAX_DEPTH) visit(child, depth + 1, [...ancestors, { section, path: child.path }]);
        continue;
      }
      if (inherited) {
        if (depth < MAX_DEPTH) visit(child, depth + 1, ancestors);
        continue;
      }
      // Nothing decided yet: look deeper, or report the whole folder.
      if (depth < MAX_DEPTH && anyAssigned(child, depth + 1)) {
        visit(child, depth + 1, ancestors);
        const loose = child.files.filter((f) => !isTestFile(f));
        if (loose.length) {
          unassigned.push(`${child.path}/ (files directly in it: ${loose.slice(0, 3).join(', ')}${loose.length > 3 ? ', ...' : ''})`);
        }
      } else if (!child.files.every(isTestFile) || child.children.size) {
        unassigned.push(`${child.path}/`);
      }
    }
  };
  visit(tree, 1, []);

  for (const f of tree.files.sort()) {
    if (isTestFile(f)) continue;
    const rule = ROOT_FILE_RULES.find((r) => r.test(f));
    if (rule) paths[rule.section].push(f);
    else unassigned.push(f);
  }

  // The factory's own config and the agents' definitions are platform files.
  // (scope-guard still blocks section agents from writing them.)
  paths.platform.push('factory/**', '.claude/**');

  // Tests live with quality wherever they are; everyone else excludes them.
  paths.quality.push(...TEST_PATTERNS);
  for (const s of SECTION_ORDER) {
    if (s === 'quality' || !paths[s].some((p) => !p.startsWith('!'))) continue;
    paths[s].push(...TEST_PATTERNS.map((p) => `!${p}`));
  }

  // Keep plain patterns before exclusions, without duplicates.
  for (const s of SECTION_ORDER) {
    const plain = [...new Set(paths[s].filter((p) => !p.startsWith('!')))];
    const excl = [...new Set(paths[s].filter((p) => p.startsWith('!')))];
    paths[s] = [...plain, ...excl];
  }
  return { paths, unassigned };
}

function card(id, sectionPaths, files) {
  const risk = [];
  const plain = sectionPaths.filter((p) => !p.startsWith('!'));
  if (id === 'security' && plain.length) risk.push({ paths: plain, tags: ['auth'] });
  if (id === 'data' && files.some((f) => /(^|\/)migrations\//.test(f))) {
    risk.push({ paths: ['**/migrations/**'], tags: ['migrations'] });
  }
  if (id === 'platform' && files.some((f) => /(^|\/)\.env[^/]*$/.test(f))) {
    risk.push({ paths: ['**/.env*'], tags: ['secrets'] });
  }
  return {
    section: id,
    owner_agent: `${id}-agent`,
    purpose: PURPOSES[id],
    skills: [SKILLS[id]],
    verify: ['npm test'],
    contracts: [],
    consumes: CONSUMES[id] || [],
    co_change: [],
    invariants: [],
    risk,
  };
}

export function init(root, { force = false } = {}) {
  const log = [];
  // factory/ and .claude/ are always platform (added in proposeSections), so
  // they are not scanned: a ".claude/hooks" folder must not be read as UI hooks.
  const ignore = defaultIgnore(root);
  const files = listFiles(root, ignore).filter((f) => !f.startsWith('factory/') && !f.startsWith('.claude/'));
  const packages = detectPackages(root, files);
  const { paths, unassigned } = proposeSections(files, { packages });
  if (packages.length) log.push(`Found ${packages.length} workspace package(s); each is proposed as a whole folder.`);

  const write = (rel, value) => {
    const full = join(root, rel);
    if (existsSync(full) && !force) {
      log.push(`skipped  ${rel} (already exists; use --force to replace)`);
      return;
    }
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, JSON.stringify(value, null, 2) + '\n');
    log.push(`created  ${rel}`);
  };

  write('factory/sections.json', {
    version: 1,
    ignore,
    risk_tags: DEFAULT_RISK_TAGS,
    aliases: {},
    sections: Object.fromEntries(SECTION_ORDER.map((s) => [s, { description: DESCRIPTIONS[s], paths: paths[s] }])),
  });
  for (const s of SECTION_ORDER) write(`factory/cards/${s}.json`, card(s, paths[s], files));
  write('factory/map/declared.json', []);
  write('factory/map/consumers.json', []);
  write('factory/map/settings.json', { ignored_events: DEFAULT_IGNORED_EVENTS, cochange: COCHANGE_DEFAULTS });

  log.push('');
  log.push('Proposed sections (one level; add "children" later to go deeper):');
  for (const s of SECTION_ORDER) {
    const plain = paths[s].filter((p) => !p.startsWith('!'));
    log.push(`  ${s.padEnd(10)} ${plain.length ? plain.join(', ') : '(nothing detected yet)'}`);
  }
  if (unassigned.length) {
    log.push('');
    log.push('Not assigned. A person should add each one to a section in factory/sections.json:');
    for (const u of unassigned) log.push(`  needs a section: ${u}`);
  }
  log.push('');
  log.push('Add ".factory/" to your .gitignore: it holds per-job state such as .factory/scope.json.');
  log.push('');
  log.push('Next steps:');
  log.push('  factory sections     check every file belongs to exactly one section');
  log.push('  factory cards        check the cards');
  log.push('  factory map build    build the system map');
  return { log };
}
