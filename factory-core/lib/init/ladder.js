// The evidence ladder: merges every claim about a folder and decides its
// section. From highest to lowest:
//
//   0  kept from the existing factory/sections.json (a person's edit)
//   1  declared architecture: Backstage catalog, Structurizr, dependency-cruiser, ArchUnit
//   2  manifests: a unit's dependencies (react -> ui, @docusaurus/core -> knowledge, ...),
//      fixed file kinds (tests, documentation, build files at the root)
//   3  CODEOWNERS: team names, and a team's other folders
//   4  file kinds and imports: mostly .tsx files, only documents, imports react
//   5  folder and package names
//
// Tiers 0-2 are written as "confirmed", 3-5 as "proposed". A higher tier wins;
// every disagreement between claims is kept as a conflict for the review list.
// A unit (a folder with a manifest) takes in everything inside it. A folder
// with no evidence stays unplaced: it is never folded into a code section.
// Documentation files belong to knowledge at any depth, and every code
// section excludes them, except in the listed exceptions.

import { matchesAny, globToRegex } from '../glob.js';

// ---------- file kinds (GitHub Linguist style, at any depth) ----------
// Documentation files, by the last part of their path (Linguist's
// documentation.yml). Written as glob tails: knowledge owns "**/<tail>" and
// every code section excludes it.
const DOC_TAILS = [
  '*.md', '*.mdx', '*.markdown', '*.rst', '*.adoc',
  'README', 'README.txt', 'CHANGELOG', 'CHANGELOG.txt', 'LICENSE', 'LICENSE.txt', 'LICENSE-*', 'LICENCE', 'NOTICE', 'AUTHORS',
];
const TAIL_RE = DOC_TAILS.map((t) => [t, globToRegex(t)]);

// Folders whose doc files belong to the folder's own section, with the reason.
// The factory's own config and agent prompts are platform files.
const FIXED_DOC_EXCEPTIONS = [
  { folder: '.claude', section: 'platform', reason: 'agent prompts and skills are platform files' },
  { folder: 'factory', section: 'platform', reason: "the factory's own config" },
  { folder: '.cursor', section: 'platform', reason: 'agent rules and prompts are platform files' },
  { folder: '.codex', section: 'platform', reason: 'agent rules and prompts are platform files' },
  { folder: '.agents', section: 'platform', reason: 'agent rules and prompts are platform files' },
];

function docTail(file) {
  const base = file.slice(file.lastIndexOf('/') + 1);
  for (const [t, re] of TAIL_RE) if (re.test(base)) return t;
  return null;
}

// NestJS names its end-to-end tests app.e2e-spec.ts.
export const isTestFile = (f) => /\.(test|spec|e2e-spec)\.[^/]+$/.test(f);
export const FRONTEND_FILE = /\.(jsx|tsx|vue|svelte)$/;

// ---------- folder and package names (tier 5, except fixed folders) ----------
// Some names are reliable anywhere ("migrations", "__tests__"); others only
// mean something when no section is decided above them ("components",
// "routes"). Inside a section only listed switches happen: "routes" inside a
// backend becomes api, but "api" inside a UI stays UI (its API client).

const STRONG = [
  { section: 'quality', names: ['test', 'tests', '__tests__', 'e2e', 'cypress', 'playwright', 'spec', 'specs'], inside: null },
  { section: 'knowledge', names: ['docs', 'doc', 'documentation', 'adr', 'adrs', 'contributing', 'contribute', 'contributors', 'wiki'], inside: null },
  { section: 'data', names: ['migrations', 'prisma', 'db', 'database', 'seeds', 'seeders'], inside: [null, 'api', 'backend', 'security'] },
  { section: 'security', names: ['auth', 'security', 'permissions', 'policies', 'encryption'], inside: [null, 'api', 'backend', 'data'] },
];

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
  // Translation data is what users read, wherever it is kept.
  { section: 'ui', names: ['i18n', 'locales', 'locale', 'translations'], inside: [null, 'backend', 'api', 'platform'] },
];

const KNOWLEDGE_NAME = /(^|[-_.])(docs?|documentation|release-notes|releasenotes|changelogs?|adrs?)$/;

function looksFrontend(dir) {
  const names = [...dir.children.keys()].map((n) => n.toLowerCase());
  if (names.some((n) => ['components', 'pages', 'views', 'screens', 'layouts'].includes(n))) return true;
  const { code, front } = dir.stats;
  return front > 0 && front * 4 >= code;
}

// Folder names that are facts, not guesses: Linguist's documentation folders
// (at any depth), and folders whose location a tool fixes (at the root).
// These are tier 2 (confirmed); every other name is tier 5 (proposed).
const DOC_FOLDERS = ['docs', 'doc', 'documentation'];
const TOOL_FOLDERS = ['.github', '.gitlab', '.circleci', '.husky', '.devcontainer', '.vscode', '.idea', '.cursor', '.codex', '.agents'];

function fixedFolder(node, inherited) {
  const name = node.name.toLowerCase();
  if (DOC_FOLDERS.includes(name) && inherited !== 'knowledge') return { section: 'knowledge', note: 'documentation folder (Linguist documentation pattern)' };
  if (TOOL_FOLDERS.includes(name) && inherited === null && node.parent.path === '') return { section: 'platform', note: `tool config folder ${node.name}/` };
  return null;
}

function folderSection(node, inherited) {
  const name = node.name.toLowerCase();
  for (const rule of STRONG) {
    if (rule.section === inherited) continue;
    if (rule.inside && !rule.inside.includes(inherited)) continue;
    if (rule.names.includes(name)) return rule.section;
  }
  // Doc-name variants ("release-notes", "changelogs") at the top, or anywhere
  // when the folder holds nothing but documents and images: a GitHub action
  // called release-notes is code.
  const docsOnly = node.stats.code === node.stats.asset;
  if (inherited !== 'knowledge' && (inherited === null || docsOnly) && KNOWLEDGE_NAME.test(name)) return 'knowledge';
  for (const rule of WEAK) {
    if (rule.section === inherited || !rule.inside.includes(inherited)) continue;
    if (rule.names.includes(name)) return rule.section;
  }
  // "hooks" means React hooks only next to frontend code. Git hooks, Claude
  // hooks and server hooks are not UI.
  if (name === 'hooks' && inherited === null && looksFrontend(node.parent)) return 'ui';
  return null;
}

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
  { section: 'backend', tokens: ['server', 'backend', 'core', 'shared', 'common', 'lib', 'crdt', 'utils', 'service', 'services', 'worker', 'workers', 'engine', 'domain', 'sdk', 'plugins', 'functions'] },
];

// The section a package's name (or its folder's name) proposes, or null.
export function packageNameSection(dir, pkgName) {
  const base = dir.split('/').pop();
  const name = (pkgName || '').replace(/^@[^/]+\//, '');
  const tokens = new Set(`${name} ${base}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  for (const rule of PACKAGE_RULES) if (rule.tokens.some((t) => tokens.has(t))) return rule.section;
  return null;
}

// ---------- root files ----------
// tier 2: the file is itself a build manifest, tool config or documentation;
// tier 4: only its file type says what it is.
const ROOT_FILE_RULES = [
  { section: 'platform', tier: 2, note: 'container, build or ownership file', test: (f) => /^(Dockerfile.*|.*\.Dockerfile|docker-compose.*\.ya?ml|compose\.ya?ml|Makefile|Procfile|CODEOWNERS|.*\.sh)$/.test(f) },
  { section: 'platform', tier: 2, note: 'build manifest', test: (f) => /^(package\.json|tsconfig.*\.json|jsconfig\.json|nx\.json|project\.json|lerna\.json|turbo\.json|pnpm-workspace\.yaml|knip\.jsonc?|Cargo\.toml|go\.mod|go\.work|go\.sum|pyproject\.toml|setup\.py|setup\.cfg|pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|gradle\.properties|gradlew(\.bat)?|foundry\.toml|remappings\.txt)$/.test(f) },
  { section: 'platform', tier: 2, note: 'tool config file', test: (f) => /\.(config|workspace)\.[cm]?[jt]s$/.test(f) || /^jest\.preset\.[cm]?js$/.test(f) || /^\.env\.(example|sample|template)$/.test(f) },
  // Root dotfiles are tool configuration: .eslintrc, .prettierrc, .nvmrc, .yarnrc.yml, .gitignore, ...
  { section: 'platform', tier: 2, note: 'tool dotfile', test: (f) => /^\.[^/]+$/.test(f) },
  { section: 'knowledge', tier: 2, note: 'documentation file', test: (f) => /\.(md|mdx|rst|adoc|markdown)$/i.test(f) || /^(README|LICENSE|LICENCE|NOTICE|AUTHORS|CHANGELOG)/i.test(f) },
  { section: 'knowledge', tier: 4, note: 'text or image file', test: (f) => /\.(txt|png|jpe?g|gif|svg|webp)$/i.test(f) },
  // Any other root file in a config format.
  { section: 'platform', tier: 4, note: 'config-format file', test: (f) => /\.(json|jsonc|ya?ml|toml|ini)$/i.test(f) },
];

// ---------- the ladder ----------
export const SECTION_ORDER = ['ui', 'api', 'backend', 'data', 'security', 'platform', 'quality', 'knowledge'];
const CONFIRMED_MAX_TIER = 2;
const MAX_DEPTH = 6;
const TEST_PATTERNS = ['**/*.test.*', '**/*.spec.*', '**/*.e2e-spec.*'];
// Container and shell files: platform wherever they sit.
const PLATFORM_FILES = ['**/Dockerfile', '**/Dockerfile.*', '**/*.Dockerfile', '**/docker-compose*.yml', '**/docker-compose*.yaml', '**/compose.yml', '**/compose.yaml', '**/*.sh'];
const ASSET_FILE = /\.(png|jpe?g|gif|svg|webp|ico|pdf|txt|csv|drawio|excalidraw)$/i;
const SQL_FILE = /\.sql$/i;

// Migration folders, by content, at any depth: a folder named migration(s),
// db/migrate, alembic/versions, one of two or more numbered .sql files, or one
// with a _journal.json (in it or in its meta/). Outermost only.
const MIGRATION_DIR = /(^|\/)(migrations?|db\/migrate|alembic\/versions)$/i;
export function migrationDirs(files) {
  const found = new Set();
  const numbered = new Map();
  for (const f of files) {
    for (const d of parentsOf(f)) if (MIGRATION_DIR.test(d)) found.add(d);
    const dir = f.slice(0, Math.max(f.lastIndexOf('/'), 0));
    const base = f.slice(f.lastIndexOf('/') + 1);
    if (base === '_journal.json' && dir) found.add(dir.endsWith('/meta') ? dir.slice(0, -5) : dir === 'meta' ? '' : dir);
    if (/^\d{4,}_[^/]*\.sql$/i.test(base)) numbered.set(dir, (numbered.get(dir) || 0) + 1);
  }
  for (const [d, n] of numbered) if (n >= 2) found.add(d);
  found.delete('');
  return [...found].filter((d) => !parentsOf(d).some((p) => found.has(p))).sort(cmp);
}

const statusOf = (tier) => (tier <= CONFIRMED_MAX_TIER ? 'confirmed' : 'proposed');
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// The folders above a path, outermost first: "a/b/c" -> ["a", "a/b"].
export function parentsOf(p) {
  const out = [];
  for (let i = p.indexOf('/'); i !== -1; i = p.indexOf('/', i + 1)) out.push(p.slice(0, i));
  return out;
}
const under = (f, dir) => f.startsWith(dir + '/');

function buildTree(files, isCovered) {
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
  // Counts per folder, bottom-up: code = files that need a folder's section
  // (not tests, not documentation), and how many of them are of each kind.
  const fill = (node) => {
    const s = { all: 0, code: 0, front: 0, sql: 0, asset: 0, docs: 0 };
    for (const f of node.files) {
      s.all++;
      if (isCovered(f)) {
        if (!isTestFile(f)) s.docs++;
        continue;
      }
      s.code++;
      if (FRONTEND_FILE.test(f)) s.front++;
      if (SQL_FILE.test(f)) s.sql++;
      if (ASSET_FILE.test(f)) s.asset++;
    }
    for (const c of node.children.values()) {
      const cs = fill(c);
      for (const k of Object.keys(s)) s[k] += cs[k];
    }
    node.stats = s;
    return s;
  };
  fill(root);
  return root;
}

function sortedChildren(node) {
  return [...node.children.values()].sort((a, b) => cmp(a.name, b.name));
}

function walkFiles(node, fn) {
  for (const f of node.files) fn(f);
  for (const c of sortedChildren(node)) walkFiles(c, fn);
}

// opts:
//   units      [{ root, name, manifests }]
//   claims     [{ path, section, tier, evidence }]  (tiers 0 to 3)
//   suppressed Set of folders and root files a person removed from init's proposal
//   kept       { section: [pattern] } patterns a person wrote, kept as written
//   importOf   (file) -> { section, spec, line } | null   (the import pass)
//   docTrue    [{ glob, line, file }]   .gitattributes linguist-documentation
//   fileSection (file) -> { section, evidence } | null   (route, server-only and auth files)
//   configRefs Map top-level folder -> evidence: a root config file points into it
export function propose(files, opts = {}) {
  const { units = [], claims = [], suppressed = new Set(), kept = {}, importOf = null, docTrue = [], fileSection = null, configRefs = new Map() } = opts;
  const extraSections = Object.keys(kept).filter((s) => !SECTION_ORDER.includes(s));
  for (const c of claims) if (!SECTION_ORDER.includes(c.section) && !extraSections.includes(c.section)) extraSections.push(c.section);
  const sectionIds = [...SECTION_ORDER, ...extraSections];
  const paths = Object.fromEntries(sectionIds.map((s) => [s, []]));
  const entries = new Map(); // `${section}\0${pattern}` -> entry
  const unplaced = [];
  const conflicts = [];
  const exceptions = [];

  // Documentation outside the exception folders is covered by knowledge's
  // own patterns, wherever it is.
  const exceptionFolders = FIXED_DOC_EXCEPTIONS.map((e) => e.folder);
  const docTrueRe = docTrue.map((d) => d.glob);
  const isDoc = (f) => (docTail(f) !== null || matchesAny(f, docTrueRe)) && !exceptionFolders.some((d) => under(f, d));
  const isCovered = (f) => isTestFile(f) || isDoc(f);
  const tree = buildTree(files, isCovered);

  const unitAt = new Map(units.map((u) => [u.root, u]));
  const claimsAt = new Map();
  for (const c of claims) claimsAt.set(c.path, [...(claimsAt.get(c.path) || []), c]);
  // Folders above an explicit claim: the walk goes as deep as the claim, past MAX_DEPTH.
  const claimAncestors = new Set([...claimsAt.keys()].flatMap(parentsOf));
  const explicitAncestors = new Set(claimAncestors);
  const migrations = new Set(migrationDirs(files));
  for (const d of migrations) for (const p of parentsOf(d)) claimAncestors.add(p);
  const deeper = (node, depth) => depth < MAX_DEPTH || claimAncestors.has(node.path);
  // Folders that hold units: their units decide, not the container's files.
  const unitAncestors = new Set(units.flatMap((u) => parentsOf(u.root)));

  // Tier 4: what the files in a folder are, and what their code imports.
  const importStats = new Map();
  const importsIn = (node) => {
    if (!importOf) return null;
    if (importStats.has(node.path)) return importStats.get(node.path);
    const counts = {};
    const samples = {};
    let total = 0;
    walkFiles(node, (f) => {
      if (isCovered(f)) return;
      const hit = importOf(f);
      if (!hit) return;
      total++;
      counts[hit.section] = (counts[hit.section] || 0) + 1;
      (samples[hit.section] ||= []).length < 3 && samples[hit.section].push({ file: f, line: hit.line, note: `imports ${hit.spec}` });
    });
    const r = { counts, samples, total };
    importStats.set(node.path, r);
    return r;
  };
  const kindClaim = (node, unit) => {
    const s = node.stats;
    if (!s.code || unitAncestors.has(node.path) || explicitAncestors.has(node.path)) return null;
    if (s.docs > 0 && s.code === s.asset) {
      return { section: 'knowledge', tier: 4, evidence: [{ file: `${node.path}/`, note: `only documents and images (${s.docs + s.asset} files)` }] };
    }
    const imp = importsIn(node);
    if (imp && imp.total >= 2) {
      const [best, n] = Object.entries(imp.counts).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]))[0];
      // Most files that import a known package agree, and they are at least
      // a third of the folder's code: a few React files do not make a folder UI.
      const codeFiles = s.code - s.asset;
      if (n * 5 >= imp.total * 3 && n * 3 >= codeFiles) {
        return { section: best, tier: 4, evidence: [{ file: `${node.path}/`, note: `${n} of ${codeFiles} code files import ${best} packages` }, ...imp.samples[best]] };
      }
    }
    // A unit with a quarter of frontend files is a frontend package; a plain
    // folder needs a majority.
    if (unit ? looksFrontend(node) : s.front * 2 > s.code) {
      return { section: 'ui', tier: 4, evidence: [{ file: `${node.path}/`, note: `${s.front} of ${s.code} files are .tsx/.jsx/.vue/.svelte` }] };
    }
    if (s.code >= 2 && s.sql * 5 >= s.code * 4) {
      return { section: 'data', tier: 4, evidence: [{ file: `${node.path}/`, note: `${s.sql} of ${s.code} files are .sql` }] };
    }
    return null;
  };

  // Every claim about a folder, best first.
  const decide = (node, inherited) => {
    const list = [];
    const blocked = suppressed.has(node.path);
    for (const c of claimsAt.get(node.path) || []) if (!blocked || c.tier === 0) list.push(c);
    if (!blocked) {
      const unit = unitAt.get(node.path);
      if (unit && inherited === null) {
        const s = packageNameSection(unit.root, unit.name);
        if (s) list.push({ section: s, tier: 5, evidence: [{ file: unit.manifests[0], note: `package name "${unit.name || unit.root.split('/').pop()}"` }] });
      }
      // A migration folder is data wherever it is, even inside a UI.
      if (migrations.has(node.path) && !['data', 'quality', 'knowledge'].includes(inherited)) list.push({ section: 'data', tier: 2, evidence: [{ file: `${node.path}/`, note: 'migration folder (by name or content)' }] });
      const fixed = fixedFolder(node, inherited);
      if (fixed) list.push({ section: fixed.section, tier: 2, evidence: [{ file: `${node.path}/`, note: fixed.note }] });
      const k = fixed ? null : folderSection(node, inherited);
      if (k) list.push({ section: k, tier: 5, evidence: [{ file: `${node.path}/`, note: `folder name "${node.name}"` }] });
      if (inherited === null && !list.some((c) => c.tier <= 3)) {
        const c = kindClaim(node, unit);
        if (c) list.push(c);
      }
    }
    list.sort((a, b) => a.tier - b.tier);
    if (!list.length) return null;
    const winner = list[0];
    const others = [];
    for (const c of list.slice(1)) if (c.section !== winner.section && !others.some((o) => o.section === c.section)) others.push(c);
    return { winner, others };
  };

  const memo = new Map();
  const anyAssigned = (node, depth) => {
    if (!memo.has(node.path)) {
      const found = claimAncestors.has(node.path) || sortedChildren(node).some((c) => c.stats.code && (decide(c, null) || (!unitAt.has(c.path) && deeper(c, depth) && anyAssigned(c, depth + 1))));
      memo.set(node.path, found);
    }
    return memo.get(node.path);
  };

  const entryAt = new Map(); // folder or root file -> its entry
  const addEntry = (section, pattern, tier, evidence) => {
    const key = `${section}\0${pattern}`;
    if (!entries.has(key)) {
      entries.set(key, { pattern, section, status: statusOf(tier), tier, evidence, files: 0 });
      paths[section].push(pattern);
    }
    return entries.get(key);
  };
  const addUnplaced = (pattern, files, reason) => unplaced.push({ pattern, section: null, status: 'unplaced', tier: null, evidence: [{ file: pattern, note: reason }], files });

  const visit = (node, depth, ancestors) => {
    const inherited = ancestors.length ? ancestors[ancestors.length - 1].section : null;
    for (const child of sortedChildren(node)) {
      // Only tests and documentation: their own patterns already cover them.
      if (!child.stats.code) continue;
      const d = decide(child, inherited);
      let w = d?.winner || null;
      // Never switch back to a section decided further up: that pattern would
      // be cancelled by the exclusion above it.
      if (w && ancestors.some((a) => a.section === w.section)) {
        if (w.section !== inherited && w.tier <= 3) {
          conflicts.push({ path: child.path, files: child.stats.all, chosen: { section: inherited, tier: ancestors[ancestors.length - 1].tier, evidence: [{ file: `${ancestors[ancestors.length - 1].path}/`, note: 'inside it' }] }, over: [w], note: `cannot return to ${w.section} inside ${inherited}` });
        }
        w = null;
      }
      if (w) {
        entryAt.set(child.path, addEntry(w.section, `${child.path}/**`, w.tier, w.evidence));
        if (inherited) paths[inherited].push(`!${child.path}/**`);
        // A person's kept placement is their decision: not listed again.
        if (d.others.length && w.tier > 0) conflicts.push({ path: child.path, files: child.stats.all, chosen: w, over: d.others });
        if (deeper(child, depth)) visit(child, depth + 1, [...ancestors, { section: w.section, path: child.path, tier: w.tier }]);
        continue;
      }
      if (inherited) {
        if (deeper(child, depth)) visit(child, depth + 1, ancestors);
        continue;
      }
      // Nothing decided yet. A unit with no evidence (often only a manifest and
      // config) is platform by default, proposed whole for a person to check:
      // a package never ends up unowned.
      if (unitAt.has(child.path)) {
        entryAt.set(child.path, addEntry('platform', `${child.path}/**`, 5, [{ file: unitAt.get(child.path).manifests[0], note: 'a package with no evidence for another section' }]));
        continue;
      }
      if (deeper(child, depth) && anyAssigned(child, depth + 1)) {
        visit(child, depth + 1, ancestors);
        const loose = child.files.filter((f) => !isCovered(f));
        if (loose.length) addUnplaced(`${child.path}/*`, loose.length, 'files directly in this folder');
        continue;
      }
      // A top-level folder with no other evidence: a dot folder or one a root config file points into holds tool files.
      const tool = depth === 1 && !suppressed.has(child.path) && (child.name.startsWith('.') ? { file: `${child.path}/`, note: 'dot folder' } : configRefs.get(child.path));
      if (tool) entryAt.set(child.path, addEntry('platform', `${child.path}/**`, 5, [tool]));
      else addUnplaced(`${child.path}/`, child.stats.code, 'no evidence');
    }
  };
  visit(tree, 1, []);

  // Root files.
  for (const f of [...tree.files].sort()) {
    // A root file a person placed (or confirmed) is kept as written, below: no rule proposes it again.
    if (isTestFile(f) || suppressed.has(f) || Object.values(kept).some((l) => l.includes(f))) continue;
    const rule = ROOT_FILE_RULES.find((r) => r.test(f));
    if (rule) entryAt.set(f, addEntry(rule.section, f, rule.tier, [{ file: f, note: rule.note }]));
    else if (!isDoc(f)) addUnplaced(f, 1, 'no rule for this root file');
  }

  // Inside folders placed as ui, files whose own evidence says otherwise
  // (fileSection), proposed. A folder of two or more code files that all agree
  // moves whole; the rest move by file name under the folder their name shares
  // (apps/web/src/features/**/actions.ts), so a new file there lands the same
  // way. A name glob is written only where every file of that name agrees.
  const nearestFolderEntry = (f) => entryAt.get(parentsOf(f).findLast((p) => entryAt.has(p))) ?? null;
  if (fileSection) {
    const ownerOf = new Map(files.filter((f) => !isCovered(f) && !entryAt.has(f)).map((f) => [f, nearestFolderEntry(f)]));
    const hits = new Map();
    for (const [f, o] of ownerOf) {
      const c = o?.section === 'ui' && fileSection(f, o.pattern.slice(0, -3));
      // Never back to a section decided further up: its exclusion would cancel the pattern.
      if (c && c.section !== 'ui' && !parentsOf(f).some((p) => entryAt.get(p)?.section === c.section)) hits.set(f, c);
    }
    const nodeAt = (path) => path.split('/').reduce((n, part) => n.children.get(part), tree);
    const agree = (dir, section, owner) => {
      let ok = true;
      walkFiles(nodeAt(dir), (f) => (ok &&= isCovered(f) || (hits.get(f)?.section === section && ownerOf.get(f) === owner)));
      return ok;
    };
    const codeIn = (dir) => {
      const out = [];
      walkFiles(nodeAt(dir), (f) => isCovered(f) || out.push(f));
      return out;
    };
    const moves = new Map(); // pattern -> { section, owner, evidence, files }
    const move = (pattern, list) => {
      const c = hits.get(list[0]);
      if (!moves.has(pattern)) moves.set(pattern, { section: c.section, owner: ownerOf.get(list[0]), evidence: c.evidence, files: [] });
      moves.get(pattern).files.push(...list);
    };
    const left = [];
    for (const [f, c] of hits) {
      const owner = ownerOf.get(f);
      const top = parentsOf(f).find((d) => d.length > owner.pattern.length - 3 && codeIn(d).length >= 2 && agree(d, c.section, owner));
      if (top) move(`${top}/**`, [f]);
      else left.push(f);
    }
    const base = (f) => f.slice(f.lastIndexOf('/') + 1);
    const byName = (list) => {
      const dir = parentsOf(list[0]).findLast((d) => list.every((f) => f.startsWith(`${d}/`)));
      const { section } = hits.get(list[0]);
      const same = codeIn(dir).filter((f) => base(f) === base(list[0]));
      if (same.every((f) => hits.get(f)?.section === section && ownerOf.get(f) === ownerOf.get(list[0]))) return move(`${dir}/**/${base(list[0])}`, list);
      if (list.length === 1) return move(list[0], list);
      // Split by the next folder down; a file directly in dir is tried on its own.
      for (const part of Object.values(Object.groupBy(list, (f) => (f.slice(dir.length + 1).includes('/') ? f.slice(dir.length + 1).split('/')[0] : f)))) byName(part);
    };
    for (const list of Object.values(Object.groupBy(left, (f) => `${ownerOf.get(f).pattern}\0${hits.get(f).section}\0${base(f)}`))) byName(list);
    for (const [pattern, m] of [...moves].sort((a, b) => cmp(a[0], b[0]))) {
      if (suppressed.has(pattern.replace(/\/\*\*$/, ''))) continue;
      paths[m.owner.section].push(`!${pattern}`);
      if (kept[m.section]?.includes(pattern)) continue;
      const e = addEntry(m.section, pattern, 4, m.evidence);
      if (pattern.endsWith('/**')) entryAt.set(pattern.slice(0, -3), e);
      else for (const f of m.files) entryAt.set(f, e);
    }
  }

  // Container and shell files go to platform, as a pattern under the folder that placed them, so a
  // new one there lands the same way. A folder a person placed keeps its own.
  const platformDirs = new Set();
  for (const f of files) {
    const p = !isTestFile(f) && !entryAt.has(f) && PLATFORM_FILES.find((q) => matchesAny(f, [q]));
    const o = p && nearestFolderEntry(f);
    if (!o || o.section === 'platform' || o.tier === 0) continue;
    const dir = o.pattern.slice(0, -3);
    paths[o.section].push(`!${dir}/${p}`);
    entryAt.set(f, addEntry('platform', `${dir}/${p}`, 2, [{ file: f, note: 'container or shell file' }]));
    platformDirs.add(dir);
  }
  for (const [d, e] of entryAt) if (e.tier === 0 && e.section !== 'platform' && [...platformDirs].some((x) => d.startsWith(`${x}/`))) paths.platform.push(`!${d}/**`);

  // The factory's own config and the agents' definitions are platform files.
  // (scope-guard still blocks section agents from writing them.)
  entryAt.set('factory', addEntry('platform', 'factory/**', 2, [{ file: 'factory/', note: "the factory's own config" }]));
  entryAt.set('.claude', addEntry('platform', '.claude/**', 2, [{ file: '.claude/', note: 'agent definitions, prompts and skills' }]));

  // Patterns a person wrote, kept as written.
  const keptEntries = [];
  for (const [s, list] of Object.entries(kept)) {
    for (const p of list) {
      if (p.startsWith('!')) paths[s].push(p);
      else keptEntries.push(addEntry(s, p, 0, [{ file: 'factory/sections.json', note: 'kept: written by a person' }]));
    }
  }

  // Tests live with quality wherever they are; everyone else excludes them.
  for (const p of TEST_PATTERNS) addEntry('quality', p, 2, [{ file: p, note: 'test file name' }]);


  // ---------- documentation at any depth ----------
  const docFiles = files.filter((f) => !isTestFile(f) && isDoc(f));
  const tails = [...new Set(docFiles.map(docTail).filter(Boolean))];
  tails.sort((a, b) => DOC_TAILS.indexOf(a) - DOC_TAILS.indexOf(b));
  const plainOf = (s) => paths[s].filter((p) => !p.startsWith('!'));
  const folderPatternsOf = (s) => plainOf(s).map((p) => /^([^*?]+)\/\*\*$/.exec(p)?.[1]).filter(Boolean);

  // A UI unit whose routes are .mdx pages keeps its .mdx files.
  const mdxKeep = new Set();
  for (const dir of folderPatternsOf('ui')) {
    const routes = docFiles.filter((f) => under(f, dir) && f.endsWith('.mdx') && /\/(pages|app|routes)\//.test(f.slice(dir.length)));
    if (!routes.length) continue;
    mdxKeep.add(dir);
    exceptions.push({ pattern: `${dir}/**/*.mdx`, section: 'ui', reason: '.mdx files are pages of this UI', evidence: routes.slice(0, 3).map((file) => ({ file, note: '.mdx route' })) });
  }
  for (const e of FIXED_DOC_EXCEPTIONS) exceptions.push({ pattern: `${e.folder}/**`, section: e.section, reason: e.reason, evidence: [] });

  if (tails.length || docTrue.length) {
    for (const t of tails) addEntry('knowledge', `**/${t}`, 2, [{ file: `**/${t}`, note: 'documentation file (Linguist documentation pattern)' }]);
    for (const d of docTrue) addEntry('knowledge', d.glob, 2, [{ file: d.file, line: d.line, note: 'linguist-documentation' }]);
    for (const f of exceptionFolders) paths.knowledge.push(`!${f}/**`);
    for (const dir of mdxKeep) paths.knowledge.push(`!${dir}/**/*.mdx`);
  }
  // Every other section excludes documentation. Where a section keeps some
  // documentation (an exception), it excludes it folder by folder instead of
  // everywhere, so the exception stays in.
  const keepsFor = (s, t) => [...(s === 'platform' ? exceptionFolders : []), ...(s === 'ui' && t === '*.mdx' ? mdxKeep : [])];
  for (const s of sectionIds) {
    if (s === 'knowledge' || !plainOf(s).length) continue;
    for (const t of tails) {
      const keeps = keepsFor(s, t);
      if (!keeps.length) {
        paths[s].push(`!**/${t}`);
        continue;
      }
      for (const dir of folderPatternsOf(s)) {
        if (keeps.some((k) => dir === k || under(dir, k))) continue;
        if (docFiles.some((f) => under(f, dir) && docTail(f) === t)) paths[s].push(`!${dir}/**/${t}`);
      }
    }
    for (const d of docTrue) paths[s].push(`!${d.glob}`);
  }
  for (const s of sectionIds) {
    if (s === 'quality' || !plainOf(s).length) continue;
    paths[s].push(...TEST_PATTERNS.map((p) => `!${p}`));
  }

  // Keep plain patterns before exclusions, without duplicates.
  for (const s of sectionIds) {
    const plain = [...new Set(paths[s].filter((p) => !p.startsWith('!')))];
    const excl = [...new Set(paths[s].filter((p) => p.startsWith('!')))];
    paths[s] = [...plain, ...excl];
  }

  // ---------- how many files each entry owns ----------
  for (const f of files) {
    let e = null;
    if (isTestFile(f)) e = entries.get(`quality\0${TEST_PATTERNS.find((p) => matchesAny(f, [p]))}`);
    else {
      const folder = nearestFolderEntry(f);
      if (entryAt.has(f)) e = entryAt.get(f);
      else if (isDoc(f) && !(folder && (folder.section === 'knowledge' || (folder.section === 'ui' && f.endsWith('.mdx') && [...mdxKeep].some((d) => under(f, d)))))) {
        e = entries.get(`knowledge\0**/${docTail(f)}`) || null;
        if (!e) for (const d of docTrue) if (matchesAny(f, [d.glob])) e = entries.get(`knowledge\0${d.glob}`);
      } else e = folder || keptEntries.find((k) => matchesAny(f, [k.pattern])) || null;
    }
    if (e) e.files++;
  }

  const out = [...entries.values(), ...unplaced].sort((a, b) => cmp(a.pattern, b.pattern) || cmp(a.section || '', b.section || ''));
  conflicts.sort((a, b) => cmp(a.path, b.path));
  exceptions.sort((a, b) => cmp(a.pattern, b.pattern));
  return { paths, sectionIds, entries: out, conflicts, exceptions };
}
