// `factory init`: creates factory/ in the target repository with a FIRST
// PROPOSAL of sections (one level only), one card per section, and the empty
// map inputs. Nothing is overwritten unless --force is given.
//
// Paths are proposed from folder names (up to two folder levels deep). A
// folder whose name matches no rule is left unassigned and listed in the log
// as "needs a section", so a person decides instead of the script guessing.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { listFiles } from './repo.js';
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
  '**/*.lock',
  '**/*.log',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
];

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

// Folder name -> section. Exact (lower-case) name match only.
const FOLDER_KEYWORDS = {
  ui: ['components', 'pages', 'views', 'screens', 'ui', 'frontend', 'client', 'styles', 'public', 'hooks', 'layouts', 'assets', 'app-ui'],
  api: ['api', 'routes', 'controllers', 'endpoints', 'handlers', 'graphql', 'contracts'],
  backend: ['services', 'server', 'backend', 'domain', 'jobs', 'workers', 'queues'],
  data: ['db', 'database', 'prisma', 'migrations', 'models', 'repositories', 'schema', 'seeds'],
  security: ['auth', 'security', 'permissions', 'policies'],
  platform: ['.github', 'infra', 'deploy', 'docker', 'config', 'scripts', 'terraform', 'k8s', '.circleci', '.husky'],
  quality: ['test', 'tests', '__tests__', 'e2e', 'cypress', 'spec', 'playwright'],
  knowledge: ['docs', 'doc', 'documentation', 'adr'],
};

const KEYWORD_TO_SECTION = new Map();
for (const s of SECTION_ORDER) for (const k of FOLDER_KEYWORDS[s]) if (!KEYWORD_TO_SECTION.has(k)) KEYWORD_TO_SECTION.set(k, s);

// Root-level files (no folder) -> section.
const ROOT_FILE_RULES = [
  { section: 'platform', test: (f) => /^(Dockerfile.*|docker-compose.*\.ya?ml|compose\.ya?ml|Makefile|Procfile)$/.test(f) },
  { section: 'platform', test: (f) => /^(package\.json|tsconfig.*\.json|jsconfig\.json|\.nvmrc|\.node-version|\.npmrc|\.editorconfig|\.gitignore|\.gitattributes|\.dockerignore)$/.test(f) },
  { section: 'platform', test: (f) => /\.config\.[cm]?[jt]s$/.test(f) || /^\.(eslintrc|prettierrc|babelrc|stylelintrc)/.test(f) || /^\.env\.(example|sample|template)$/.test(f) },
  { section: 'knowledge', test: (f) => /\.md$/i.test(f) || /^LICENSE/i.test(f) },
];

const TEST_PATTERNS = ['**/*.test.*', '**/*.spec.*'];

function sectionForName(name) {
  return KEYWORD_TO_SECTION.get(name.toLowerCase()) || null;
}

// Works out the proposed paths. Returns { paths: {section: [...]}, unassigned: [...] }.
export function proposeSections(files) {
  const paths = Object.fromEntries(SECTION_ORDER.map((s) => [s, []]));
  const unassigned = [];

  // Folder tree, two levels: top -> { files: bool, children: Map(child -> bool hasDeeper) }
  const tops = new Map();
  const rootFiles = [];
  for (const f of files) {
    const parts = f.split('/');
    if (parts.length === 1) {
      rootFiles.push(f);
      continue;
    }
    const top = parts[0];
    if (!tops.has(top)) tops.set(top, { direct: [], children: new Set() });
    const t = tops.get(top);
    if (parts.length === 2) t.direct.push(f);
    else t.children.add(parts[1]);
  }

  const isTestFile = (f) => /\.(test|spec)\.[^/]+$/.test(f);

  for (const [top, info] of [...tops].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const topSection = sectionForName(top);
    if (topSection) {
      const own = [`${top}/**`];
      for (const child of [...info.children].sort()) {
        const cs = sectionForName(child);
        if (cs && cs !== topSection) {
          paths[cs].push(`${top}/${child}/**`);
          own.push(`!${top}/${child}/**`);
        }
      }
      paths[topSection].push(...own);
      continue;
    }
    // Top folder has no rule: look one level down.
    for (const child of [...info.children].sort()) {
      const cs = sectionForName(child);
      if (cs) paths[cs].push(`${top}/${child}/**`);
      else unassigned.push(`${top}/${child}/`);
    }
    const loose = info.direct.filter((f) => !isTestFile(f));
    if (loose.length) unassigned.push(`${top}/ (files directly in it: ${loose.slice(0, 3).join(', ')}${loose.length > 3 ? ', ...' : ''})`);
  }

  for (const f of rootFiles.sort()) {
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
  const files = listFiles(root, DEFAULT_IGNORE).filter((f) => !f.startsWith('factory/') && !f.startsWith('.claude/'));
  const { paths, unassigned } = proposeSections(files);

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
    ignore: DEFAULT_IGNORE,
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
