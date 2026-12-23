// `factory init`: creates factory/ in the target repository with a first
// version of sections.json (one level only), one card per section, and the
// empty map inputs. sections.json is worked out again only with --force
// (keeping a person's edits); cards and map inputs are written by people, so
// init only creates the missing ones. `init --check` writes nothing and exits
// 1 when the result would change.
//
// Each folder is placed by the best evidence there is (lib/init/ladder.js):
// the existing sections.json, declared architecture (Backstage catalog,
// Structurizr, dependency-cruiser, ArchUnit), build manifests of every
// ecosystem (and what a unit depends on), CODEOWNERS, file kinds and imports,
// and last folder names. Why each pattern was written is recorded in
// factory/init-provenance.json. A folder with no evidence is left unplaced
// and listed for a person; the proposal never puts one file in two sections.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isGitRepo, listFiles } from './repo.js';
import { matchesAny } from './glob.js';
import { createClassifier, readAttributes, workspaceDirs } from './map/classify.js';
import { DEFAULT_RISK_TAGS } from './sections.js';
import { DEFAULT_IGNORED_EVENTS } from './map/extract.js';
import { COCHANGE_DEFAULTS } from './map/cochange.js';
import { SECTION_ORDER, propose, packageNameSection, cmp, parentsOf, migrationDirs } from './init/ladder.js';
import { gatherEvidence, ownerClaims } from './init/evidence.js';
import { isTest } from './impact.js';
import { isCode } from './map/coverage.js';
import { readDecisions, staleNotes } from './decisions.js';

// Risk words, matched against whole words of a path segment ("auth-guard", "RbacGuard", "sessions/"; never "authority" or "tokens").
const RISK_WORDS = [
  ['auth', /^(?:auth|sessions?|login|logout|passwords?|permissions?|rbac|roles?|oauth|jwt)$/],
  ['payments', /^(?:payments?|billing|invoices?|charges?|stripe|refunds?|licen[cs]es?|licensing|entitlements?|subscriptions?)$/],
  ['secrets', /^(?:secrets?|credentials?|vault|kms|env|crypto|encrypt(?:ion)?|decrypt(?:ion)?|signatures?)$/],
  ['migrations', /^migrations?$/],
];
// Generated files carry a marker in their first lines (as GitHub Linguist reads them).
const GENERATED = /@generated\b|Code generated .* DO NOT EDIT/;
const isGenerated = (text) => GENERATED.test((text || '').split('\n', 5).join('\n'));
// What impact's isTest calls a test, as patterns: a proposed folder rule never tags its tests.
const NOT_TESTS = ['!**/__tests__/**', '!**/__mocks__/**', '!**/e2e/**', '!**/test/**', '!**/tests/**', '!**/*.test.*', '!**/*.spec.*', '!**/*.e2e.*'];
const wordsOf = (seg) => seg.replace(/([a-z0-9])([A-Z])|([A-Z])([A-Z][a-z])/g, '$1$3 $2$4').toLowerCase().split(/[^a-z0-9]+/);

// Proposed risk rules for a section's code files (not tests, docs or images), by path words and by
// what a file says (riskOf): a person reviews them, like the other proposals.
function riskProposals(files, given, riskOf, read, migrations) {
  const found = new Map();
  const add = (tag, f, pattern, why) => {
    if (given.some((r) => r.tags.includes(tag) && matchesAny(f, r.paths))) return;
    if (!found.has(tag)) found.set(tag, new Map());
    found.get(tag).set(pattern, why);
  };
  for (const f of files.filter((x) => isCode(x) && !isTest(x) && !isGenerated(read(x)))) {
    // A migration records old changes: it is tagged migrations only, whatever its name says.
    const migration = migrations.some((d) => f.startsWith(`${d}/`));
    const segs = f.split('/');
    segs.forEach((seg, i) => {
      for (const [tag, re] of RISK_WORDS) {
        const word = wordsOf(seg).find((w) => re.test(w));
        if (word && (!migration || tag === 'migrations')) add(tag, f, i < segs.length - 1 ? `${segs.slice(0, i + 1).join('/')}/**` : f, ['path words', word]);
      }
    });
    if (!migration) for (const [tag, kind, what] of riskOf(f)) add(tag, f, f, [kind, what]);
  }
  return [...found].sort(([a], [b]) => cmp(a, b)).map(([tag, m]) => {
    const dirs = [...m.keys()].filter((p) => p.endsWith('/**')).map((p) => p.slice(0, -2));
    const paths = [...m.keys()].filter((p) => !dirs.some((d) => p !== `${d}**` && p.startsWith(d))).sort(cmp);
    const why = Object.entries(Object.groupBy(paths.map((p) => m.get(p)), ([kind]) => kind)).sort(([a], [b]) => cmp(a, b));
    return { paths: [...paths, ...NOT_TESTS], tags: [tag], status: 'proposed', evidence: why.map(([kind, l]) => `${kind}: ${[...new Set(l.map(([, w]) => w))].sort(cmp).join(', ')}`).join('; ') };
  });
}

// The commands that prove a section works, with the lockfile's package
// manager: the test script of each package holding the section's files, run
// in that package; the root script only when none of them has one. Knowledge
// runs a docs check (validate, check, lint) or says there is none.
const LOCKFILES = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['package-lock.json', 'npm']];
const NO_VERIFY = 'echo "no test script found: write the command that proves this section works" && exit 1';
const NO_DOCS_CHECK = 'echo "no docs check found (no validate, check or lint script): knowledge has nothing to run"';
const RUN_IN = {
  pnpm: (u, s) => `pnpm --filter ${u.name || `./${u.root}`} run ${s}`,
  yarn: (u, s) => (u.name ? `yarn workspace ${u.name} run ${s}` : `yarn --cwd ${u.root} run ${s}`),
  bun: (u, s) => `bun run --filter ${u.name || `./${u.root}`} ${s}`,
  npm: (u, s) => `npm run ${s} --workspace ${u.root}`,
};
function verifier(root, units) {
  const pm = LOCKFILES.find(([f]) => existsSync(join(root, f)))?.[1] ?? 'npm';
  const scriptsIn = (dir) => readJsonFile(join(root, dir, 'package.json')).value?.scripts || {};
  const pick = (scripts, names) => names.find((n) => typeof scripts[n] === 'string');
  const packages = units.map((u) => ({ ...u, scripts: scriptsIn(u.root) }));
  return (id, owned) => {
    const names = id === 'knowledge' ? ['validate', 'check', 'lint'] : ['test:unit', 'test'];
    const own = packages.filter((u) => pick(u.scripts, names) && owned.some((f) => f.startsWith(`${u.root}/`)));
    if (own.length) return [...new Set(own.map((u) => RUN_IN[pm](u, pick(u.scripts, names))))].sort(cmp);
    const top = pick(scriptsIn(''), id === 'knowledge' ? ['docs:check', 'check:docs', 'docs:validate', 'lint:docs'] : names);
    return [top ? `${pm} run ${top}` : id === 'knowledge' ? NO_DOCS_CHECK : NO_VERIFY];
  };
}

// Proposed contracts: ORM model files are data's, route handlers, routers and API specs are api's.
const CONTRACTS = {
  data: [['orm-models', 'ORM model files', (f) => /\.prisma$|\.entity\.[cm]?[jt]s$|(^|\/)models\.py$/.test(f)]],
  api: [
    ['routes', 'route handlers and routers', (f, ev) => ev.fileSection(f)?.section === 'api'],
    ['api-specs', 'OpenAPI and GraphQL specs', (f) => /(^|\/)(openapi|swagger)[^/]*\.(json|ya?ml)$|\.(graphql|gql)$/.test(f)],
  ],
};
function contractsOf(id, files, ev) {
  return (CONTRACTS[id] || []).map(([cid, note, test]) => ({ id: cid, files: files.filter((f) => !isTest(f) && test(f, ev)), status: 'proposed', evidence: note })).filter((c) => c.files.length);
}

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

const PROVENANCE_FILE = 'factory/init-provenance.json';

// Folder names alone are no proof that code is not the team's own (gap 4):
// Mercur's seller app lives in packages/vendor, Grafana's build tooling in
// pkg/build. In a git repository, untracked build output is already left out
// by .gitignore, and the map's classifier skips only on evidence. So these
// are ignored only when there is no git to tell tracked from generated, and
// never when a declared workspace member has that name.
const FOLDER_NAME_IGNORES = ['**/dist/**', '**/build/**', '**/out/**', '**/vendor/**', '**/__generated__/**'];

function defaultIgnore(root, files) {
  if (isGitRepo(root)) return DEFAULT_IGNORE.filter((p) => !FOLDER_NAME_IGNORES.includes(p));
  const members = workspaceDirs(root, files);
  return DEFAULT_IGNORE.filter((p) => !FOLDER_NAME_IGNORES.includes(p) || !members.some((d) => matchesAny(`${d}/x`, [p])));
}

// Folders the map's classifier proves vendored (vendor/modules.txt beside
// go.mod, composer's vendor/, vendor/<domain>/, bower_components/): not the
// team's code, so they are ignored rather than placed. A person overrides it
// with -linguist-vendored in .gitattributes, as for the map.
function vendoredFolders(root, files) {
  const classify = createClassifier({ files, attrs: readAttributes(root, files), workspaces: workspaceDirs(root, files) });
  const found = new Map(); // folder -> evidence
  for (const f of files) {
    const r = classify(f);
    const ev = r.reason === 'vendored-proven' && r.evidence[0];
    if (!ev || ev.rule.startsWith('gitattributes')) continue;
    // The proof file (vendor/modules.txt) or folder (vendor/github.com/) shares the vendored folder with f.
    const a = f.split('/');
    const b = ev.detail.split('/');
    let n = 0;
    while (n < a.length - 1 && n < b.length - 1 && a[n] === b[n]) n++;
    const folder = a.slice(0, n).join('/');
    if (!found.has(folder)) found.set(folder, { file: ev.detail, note: `vendored (${ev.rule})` });
  }
  const folders = [...found.keys()].filter((d) => ![...found.keys()].some((o) => o !== d && d.startsWith(o + '/'))).sort(cmp);
  return folders.map((d) => ({ pattern: `${d}/**`, evidence: [found.get(d)] }));
}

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

export { packageNameSection as packageSection, propose as proposeSections };

// ---------- reading the repository ----------

function reader(root) {
  return (rel) => {
    try {
      return readFileSync(join(root, rel), 'utf8');
    } catch {
      return null;
    }
  };
}

function readJsonFile(path) {
  if (!existsSync(path)) return { value: null, text: null };
  const text = readFileSync(path, 'utf8');
  try {
    return { value: JSON.parse(text), text };
  } catch (err) {
    return { value: null, text, error: err.message.split('\n')[0] };
  }
}

// A provenance entry init worked out itself, and not a proposal a person accepted by hand.
// One a decision settled is worked out again too: the decision is applied again after it.
const initWrote = (e) => Boolean(e.decision) || (e.tier >= 1 && !(e.tier >= 3 && e.status === 'confirmed'));
const keptFolder = (p) => /^([^*?!]+)\/\*\*$/.exec(p)?.[1];

// Tier 0: what a person wrote in the existing sections.json. A pattern init
// wrote itself (recorded in the provenance file) is worked out again; any
// other pattern is a person's edit and is kept. A proposal a person accepted
// (status set to "confirmed") is kept too. A pattern init wrote that a person
// removed is not written again.
function keptFromExisting(existing, provenance) {
  const out = { claims: [], kept: {}, suppressed: new Set(), descriptions: {}, children: {}, dropped: [] };
  if (!existing || typeof existing.sections !== 'object' || !existing.sections) return out;
  const prov = new Map();
  const provPatterns = new Set();
  for (const e of provenance?.entries || []) {
    if (!e.section) continue;
    prov.set(`${e.section}\0${e.pattern}`, e);
    provPatterns.add(e.pattern);
  }
  for (const e of provenance?.exceptions || []) provPatterns.add(e.pattern);
  const generatedExclusion = (q) => provPatterns.has(q) || /^\*\*\/[^/]+$/.test(q) || /^[^*?]+\/\*\*\/[^/]+$/.test(q);
  for (const [s, node] of Object.entries(existing.sections)) {
    if (!Array.isArray(node?.paths)) continue;
    if (typeof node.description === 'string') out.descriptions[s] = node.description;
    if (node.children && typeof node.children === 'object') out.children[s] = node.children;
    for (const p of node.paths) {
      if (p.startsWith('!')) {
        if (!generatedExclusion(p.slice(1))) (out.kept[s] ||= []).push(p);
        continue;
      }
      const e = prov.get(`${s}\0${p}`);
      if (e && initWrote(e)) continue;
      const folder = keptFolder(p);
      if (folder) {
        out.claims.push({ path: folder, section: s, tier: 0, evidence: [{ file: 'factory/sections.json', note: `kept: ${p} in ${s}` }] });
        continue;
      }
      (out.kept[s] ||= []).push(p);
    }
  }
  // Removed by a person: written by init before (or removed earlier), and no
  // longer in its section. Recorded in the provenance file, so it stays removed.
  const removed = [
    ...(provenance?.entries || []).filter((e) => e.section && initWrote(e) && !e.decision),
    ...(Array.isArray(provenance?.removed) ? provenance.removed : []),
  ];
  for (const e of removed) {
    const still = existing.sections[e.section]?.paths;
    if (Array.isArray(still) && still.includes(e.pattern)) continue;
    const target = keptFolder(e.pattern) ?? e.pattern;
    out.suppressed.add(target);
    if (!out.dropped.some((d) => d.pattern === e.pattern && d.section === e.section)) out.dropped.push({ pattern: e.pattern, section: e.section });
  }
  out.dropped.sort((a, b) => cmp(a.pattern, b.pattern) || cmp(a.section, b.section));
  return out;
}

// The whole ladder, in two passes: the second adds CODEOWNERS team majorities,
// which need to know where the first pass put each team's other folders.
function placeAll(files, ev, keep) {
  const base = { units: ev.units, suppressed: keep.suppressed, kept: keep.kept, importOf: ev.importOf, docTrue: ev.docTrue, fileSection: ev.fileSection, configRefs: ev.configRefs };
  const fixed = [...keep.claims, ...ev.claims];
  const first = propose(files, { ...base, claims: [...fixed, ...ownerClaims(ev.owners, ev.dirs, null)] });
  if (!ev.owners) return first;
  const folderEntries = new Map();
  for (const e of first.entries) {
    const m = e.section && /^([^*?]+)\/\*\*$/.exec(e.pattern);
    if (m) folderEntries.set(m[1], e);
  }
  const placedAt = (folder) => folderEntries.get([...parentsOf(folder), folder].findLast((p) => folderEntries.has(p))) ?? null;
  return propose(files, { ...base, claims: [...fixed, ...ownerClaims(ev.owners, ev.dirs, placedAt)] });
}

// ---------- the review list ----------
// Every item, with the id `factory review` takes, in the order a person should
// look at them: sections that own nothing, what has no section, what could not
// be read, placements, risk rules and contracts, and migration tags last.
// Largest first in each group. An item a decision settled is kept, marked.
const fileCount = (k) => `${k} file${k === 1 ? '' : 's'}`;
const ref = (pattern) => (/[/*]/.test(pattern) ? `place:${pattern}` : `root:${pattern}`);
const riskId = (section, rule) => `risk:${section}:${rule?.tags?.join?.('+')}`;
const contractId = (section, c) => `contract:${section}:${c?.id}`;

function where(ev) {
  const file = ev.file || '';
  const loc = file && !file.endsWith('/') && !file.startsWith('**') ? ` (${file}${ev.line ? `:${ev.line}` : ''})` : '';
  return `${ev.note}${loc}`;
}

function reviewItems({ entries, conflicts, unread, cards, empty }, decisions) {
  const settledBy = (id, confirmed) => decisions.get(id)?.action ?? (confirmed ? 'confirmed' : undefined);
  const items = empty.map((i) => ({ rank: 0, files: 0, ...i, settled: settledBy(i.id) }));
  for (const e of entries.filter((x) => x.status === 'unplaced')) {
    const dir = e.pattern.endsWith('/*') ? e.pattern.slice(0, -2) : null;
    const text = dir ? `needs a section: ${dir}/ (${fileCount(e.files)} directly in it)` : `needs a section: ${e.pattern}${e.pattern.endsWith('/') ? ` (${fileCount(e.files)})` : ''}`;
    items.push({ rank: 1, files: e.files, id: ref(e.pattern), text, settled: e.decision, unit: { kind: 'needs', named: e.pattern } });
  }
  for (const [file, list] of Map.groupBy(unread, (u) => u.file)) {
    const first = list[0];
    const text =
      list.length === 1
        ? `unread: ${file}${first.line ? `:${first.line}` : ''}: ${first.reason}`
        : `unread: ${file}: ${list.length} parts not read (first, line ${first.line ?? '?'}: ${first.reason})`;
    items.push({ rank: 2, files: 0, id: `evidence:${file}`, text, settled: settledBy(`evidence:${file}`) });
  }
  const conflictPaths = new Set(conflicts.map((c) => `${c.path}/**`));
  for (const c of conflicts) {
    const over = c.over.map((o) => `${o.section} (${where(o.evidence[0])})`).join(', ');
    const id = entries.some((e) => e.pattern === `${c.path}/**`) ? ref(`${c.path}/**`) : `conflict:${c.path}`;
    items.push({ rank: 3, files: c.files, id, unit: { kind: 'conflict', section: c.chosen.section }, text: `conflict: ${c.path}/ (${fileCount(c.files)}) -> ${c.chosen.section} (${where(c.chosen.evidence[0])}) over ${over}${c.note ? `; ${c.note}` : ''}`, settled: settledBy(id) });
  }
  for (const e of entries.filter((x) => (x.status === 'proposed' || x.decision) && x.section && x.files && !conflictPaths.has(x.pattern))) {
    items.push({ rank: 3, files: e.files, id: ref(e.pattern), text: `proposed: ${e.section}: ${e.pattern} (${fileCount(e.files)}; ${where(e.evidence[0])})`, settled: e.decision, unit: { kind: 'proposal', section: e.section, reason: e.evidence[0]?.note ?? '' } });
  }
  for (const [section, card] of Object.entries(cards)) {
    // Rules of one tag in one section (init's own and a proposed one) are one item: a decision settles them all.
    for (const [id, rules] of Map.groupBy(Array.isArray(card?.risk) ? card.risk : [], (r) => riskId(section, r))) {
      const all = rules.flatMap((r) => r?.paths || []);
      const plain = all.filter((p) => !p.startsWith('!'));
      const evidence = rules.map((r) => r?.evidence).filter(Boolean).join('; ') || 'no evidence written';
      const text = `${rules.some((r) => r?.status === 'proposed') ? 'proposed risk' : 'risk'}: ${id.split(':')[2]} in ${section}: ${plain.join(', ')}${all.length > plain.length ? ` (and ${all.length - plain.length} exclusions)` : ''}; ${evidence}`;
      items.push({ rank: id.endsWith(':migrations') ? 5 : 4, files: plain.length, id, text, paths: plain, settled: settledBy(id, rules.every((r) => r?.status === 'confirmed')) });
    }
    for (const c of Array.isArray(card?.contracts) ? card.contracts : []) {
      const text = `${c.status === 'proposed' ? 'proposed contract' : 'contract'}: ${c.id} in ${section}: ${(c.files || []).join(', ')}; ${c.evidence ?? 'no evidence written'}`;
      items.push({ rank: 4, files: (c.files || []).length, id: contractId(section, c), text, paths: c.files || [], settled: settledBy(contractId(section, c), c.status === 'confirmed') });
    }
  }
  items.sort((a, b) => a.rank - b.rank || b.files - a.files || cmp(a.text, b.text));
  return items.map(({ rank, files, unit, ...i }) => {
    if (unit) unitOf.set(i, { ...unit, files });
    return i;
  });
}

// ---------- the cap: at most 20 items, batches that list every member ----------
// A list over the cap is folded, coarser at each level, until it fits: sibling folders
// with no section and proposals of one section and reason (1), then one batch per
// section or top folder (2), then per kind (3). A large unit (20 files or more) is never
// batched; if that is still too many, only the largest units stay alone (4), and the
// batch id says how large its members are ("~<files>": fewer than that).
// A batch id names its members by rule, so "factory review <batch id>" finds them again.
const unitOf = new WeakMap();
const LARGE = 20;
const slug = (s) => s.replace(/[^\w./-]+/g, '-').replace(/^-|-$/g, '');
function unit(i) {
  if (unitOf.has(i)) return unitOf.get(i);
  const files = Number(/\((\d+) files?\b/.exec(i.text)?.[1] ?? 0);
  const named = /^needs a section: (\S+)/.exec(i.text)?.[1];
  return named ? { kind: 'needs', named, files } : { kind: i.id ? i.id.split(':')[0] : 'fix', files };
}
function parentOf(p) {
  if (p.endsWith('/*')) return p.slice(0, -1);
  const s = p.replace(/\/$/, '');
  return s.includes('/') ? s.slice(0, s.lastIndexOf('/') + 1) : './';
}
function batchKey(i, level, large = LARGE) {
  const u = unit(i);
  if (u.files >= large) return null;
  if (level === 4) return batchKey(i, 3, Infinity) && `${batchKey(i, 3, Infinity)}~${large}`;
  if (u.kind === 'needs') return [null, `batch:needs:${parentOf(u.named)}`, `batch:needs-under:${parentOf(u.named).split('/')[0]}/`, 'batch:needs'][level];
  if (u.kind === 'proposal') return level === 1 ? `batch:place:${u.section}:${slug(u.reason)}` : `batch:place:${u.section}`;
  if (level === 1) return null;
  return u.kind === 'conflict' ? `batch:conflict:${u.section}` : `batch:${u.kind}`;
}
function patternsOf(i) {
  if (i.paths) return i.paths;
  const named = i.id ? /^(?:place|root|conflict):(.+)$/.exec(i.id)?.[1] : unit(i).named;
  if (!named) return [];
  if (named === './') return ['*'];
  if (named.endsWith('/')) return [`${named}**`];
  return i.id?.startsWith('conflict:') ? [`${named}/**`] : [named];
}
function batchItem(key, list) {
  const files = list.reduce((n, i) => n + unit(i).files, 0);
  const members = list.map((i) => i.id ?? i.text);
  const named = members.map((m) => m.replace(/^(place|root|conflict):/, '')).join(', ');
  const [, kind, section, reason] = key.replace(/~\d+$/, '').split(':');
  const u = unit(list[0]);
  const text =
    kind === 'needs' || kind === 'needs-under'
      ? `needs a section (${list.length} folders under ${section ?? 'the repo'}, ${fileCount(files)}): ${named}`
      : kind === 'place'
        ? `proposed: ${section}: accept the ${list.length} proposals for ${section} (${fileCount(files)}; ${reason ? u.reason : 'several reasons'}): ${named}`
        : kind === 'conflict'
          ? `conflict: ${list.length} folders (${fileCount(files)}) -> ${section}: ${named}`
          : kind === 'fix'
            ? `${list.length} items to fix by hand: ${members.join(' | ')}`
            : `${kind}: ${list.length} items: ${named}`;
  return { id: kind === 'fix' ? null : key, text, members, paths: [...new Set(list.flatMap(patternsOf))] };
}
export function capReview(items, max = 20) {
  let out = items;
  const fold = (level, large) => [...Map.groupBy(items, (i, n) => batchKey(i, level, large) ?? n)].map(([key, list]) => (list.length > 1 ? batchItem(key, list) : list[0]));
  for (let level = 1; out.length > max && level <= 3; level++) out = fold(level);
  const sizes = items.map((i) => unit(i).files).filter((n) => n >= LARGE).sort((a, b) => b - a);
  for (let keep = sizes.length - 1; out.length > max && keep >= 0; keep--) out = fold(4, sizes[keep] + 1);
  return out;
}
// The unsettled items a batch id stands for, at whichever level it was made.
export function batchMembers(id, items) {
  const large = /~(\d+)$/.exec(id)?.[1];
  return items.filter((i) => !i.settled && i.id && (large ? batchKey(i, 4, Number(large)) === id : [1, 2, 3].some((l) => batchKey(i, l) === id)));
}

// ---------- a person's decisions, applied after the proposals ----------
// A placement: confirmed, moved (the old owner then excludes it, so no file is
// in two sections) or dropped (its files go back to the folder around them).
function applyPlacements({ entries, paths }, decisions) {
  const without = (s, p) => (paths[s] = paths[s].filter((x) => x !== p));
  for (const e of entries) {
    const d = decisions.get(ref(e.pattern));
    if (!d) continue;
    // An unplaced folder ("dir/") is placed whole.
    const p = e.pattern.endsWith('/') ? `${e.pattern}**` : e.pattern;
    if (d.action === 'move' && !paths[d.to]) throw new Error(`factory/decisions.json: ${d.item} moves to "${d.to}", which is not a section`);
    // Exclusions the old owner holds under a moved folder gave those files to another section: they move with it.
    const under = d.action === 'move' && e.section && p.endsWith('/**') ? paths[e.section].filter((x) => x.startsWith(`!${p.slice(0, -2)}`) && !paths[d.to].includes(x.slice(1))) : [];
    if (d.action !== 'confirm' && e.section) without(e.section, p);
    if (d.action === 'drop') for (const s of Object.keys(paths)) without(s, `!${p}`);
    if (d.action === 'move') {
      for (const x of under) if (!paths[d.to].includes(x)) paths[d.to].push(x);
      if (e.section && paths[e.section].some((x) => !x.startsWith('!'))) paths[e.section].push(`!${p}`);
      without(d.to, `!${p}`);
      paths[d.to].unshift(p);
      e.section = d.to;
    }
    e.decision = d.action;
    if (e.status !== 'unplaced' || d.action === 'move') e.status = d.action === 'drop' ? 'dropped' : 'confirmed';
  }
}

// A card's risk rules and contracts: confirmed, dropped, or with single paths taken out.
function applyToCard(card, section, decisions) {
  const settle = (list, key, idOf) =>
    list.flatMap((x) => {
      const d = decisions.get(idOf(section, x));
      if (!d || !Array.isArray(x?.[key])) return [x];
      const kept = d.action === 'drop_paths' ? x[key].filter((p) => !d.paths.includes(p)) : x[key];
      return d.action === 'drop' || !kept.some((p) => !p.startsWith('!')) ? [] : [{ ...x, [key]: kept, status: 'confirmed' }];
    });
  const out = { ...card };
  if (Array.isArray(card.risk)) out.risk = settle(card.risk, 'paths', riskId);
  if (Array.isArray(card.contracts)) out.contracts = settle(card.contracts, 'files', contractId);
  return out;
}

// ---------- the files init writes ----------

function card(id, sectionPaths, files, ev, verifyOf, read) {
  const owned = files.filter((f) => matchesAny(f, sectionPaths));
  const risk = [];
  const plain = sectionPaths.filter((p) => !p.startsWith('!'));
  if (id === 'security' && plain.length) risk.push({ paths: plain, tags: ['auth'] });
  const migrations = migrationDirs(files);
  if (id === 'data' && migrations.length) {
    const other = migrations.filter((d) => !/(^|\/)migrations$/.test(d)).map((d) => `${d}/**`);
    risk.push({ paths: [...(other.length < migrations.length ? ['**/migrations/**'] : []), ...other], tags: ['migrations'] });
  }
  if (id === 'platform' && files.some((f) => /(^|\/)\.env[^/]*$/.test(f))) {
    risk.push({ paths: ['**/.env*'], tags: ['secrets'] });
  }
  // Docs describe risky code without being it (MDX even counts as code).
  if (id !== 'knowledge') risk.push(...riskProposals(owned, risk, ev.riskOf, read, migrations));
  return {
    section: id,
    owner_agent: `${id}-agent`,
    purpose: PURPOSES[id],
    skills: [SKILLS[id]],
    verify: verifyOf(id, owned),
    contracts: contractsOf(id, files, ev),
    consumes: CONSUMES[id] || [],
    co_change: [],
    invariants: [],
    risk,
  };
}

function sectionsDocument(result, existing, keep, ignore, vendored) {
  const sections = {};
  for (const s of result.sectionIds) {
    const node = { description: keep.descriptions[s] ?? DESCRIPTIONS[s] ?? '', paths: result.paths[s] };
    if (keep.children[s]) node.children = keep.children[s];
    sections[s] = node;
  }
  return {
    version: 1,
    ignore: [...new Set([...(Array.isArray(existing?.ignore) ? existing.ignore : ignore), ...vendored.map((v) => v.pattern)])],
    risk_tags: Array.isArray(existing?.risk_tags) ? existing.risk_tags : DEFAULT_RISK_TAGS,
    aliases: existing?.aliases && typeof existing.aliases === 'object' ? existing.aliases : {},
    sections,
  };
}

function provenanceDocument(result, unread, removed, ignored) {
  return {
    version: 1,
    about:
      'Why "factory init" wrote each pattern of factory/sections.json. status: confirmed (kept edits, declared architecture, manifests, fixed file kinds), ' +
      'proposed (CODEOWNERS, file kinds and imports, names: a person should check these), unplaced (no evidence; not written), dropped. ' +
      '"decision" marks an entry a person settled with "factory review" (factory/decisions.json); init applies it again on every run. Accepting a proposal by setting its status to "confirmed" by hand also keeps it. "removed" lists patterns a person took out; init does not write them again. "ignored" lists folders proven vendored, added to "ignore". Tiers: 0 kept, 1 declared, 2 manifest, 3 CODEOWNERS, 4 file kinds and imports, 5 names.',
    entries: result.entries,
    conflicts: result.conflicts,
    exceptions: result.exceptions,
    unread,
    removed,
    ignored,
  };
}

const json = (v) => JSON.stringify(v, null, 2) + '\n';

// The lines that differ between a file on disk and what init would write.
function diffLines(rel, before, after) {
  if (before === null) return [`+ ${rel} (does not exist yet)`];
  if (before === after) return [];
  const a = before.split('\n');
  const b = after.split('\n');
  const changed = [...b.filter((l) => !a.includes(l)).map((l) => `+ ${rel}: ${l.trim()}`), ...a.filter((l) => !b.includes(l)).map((l) => `- ${rel}: ${l.trim()}`)];
  return changed.length ? changed : [`~ ${rel}: the same lines in another order`];
}

export function init(root, { force = false, check = false } = {}) {
  const log = [];
  // factory/ and .claude/ are always platform (added by the ladder), so they
  // are not scanned: a ".claude/hooks" folder must not be read as UI hooks.
  const listed = listFiles(root, DEFAULT_IGNORE.filter((p) => !FOLDER_NAME_IGNORES.includes(p)));
  const ignore = defaultIgnore(root, listed);
  const vendored = vendoredFolders(root, listed);
  const skip = [...ignore, ...vendored.map((v) => v.pattern)];
  const files = listed.filter((f) => !f.startsWith('factory/') && !f.startsWith('.claude/') && !matchesAny(f, skip));
  const sectionsPath = join(root, 'factory/sections.json');
  const provPath = join(root, PROVENANCE_FILE);
  const existing = readJsonFile(sectionsPath);
  const prov = readJsonFile(provPath);
  if (existing.error) log.push(`warning: factory/sections.json is not valid JSON (${existing.error}); it is not used as evidence.`);
  if (prov.error) log.push(`warning: ${PROVENANCE_FILE} is not valid JSON (${prov.error}); every pattern in sections.json counts as a person's edit.`);
  const useExisting = force || check;
  const keep = keptFromExisting(useExisting ? existing.value : null, prov.value);

  const decisions = readDecisions(root);
  const read = reader(root);
  const ev = gatherEvidence(files, read);
  const result = placeAll(files, ev, keep);
  applyPlacements(result, decisions);
  const sectionsDoc = sectionsDocument(result, useExisting ? existing.value : null, keep, ignore, vendored);
  const provDoc = provenanceDocument(result, ev.unread, keep.dropped, vendored);
  const verifyOf = verifier(root, ev.units);
  // A card is a person's once written: decisions are applied to it as it is on disk.
  const onDisk = Object.fromEntries(SECTION_ORDER.map((s) => [s, readJsonFile(join(root, `factory/cards/${s}.json`))]));
  const cards = Object.fromEntries(SECTION_ORDER.map((s) => [s, onDisk[s].text === null ? card(s, result.paths[s], files, ev, verifyOf, read) : onDisk[s].value]));
  for (const s of SECTION_ORDER) if (cards[s]) cards[s] = applyToCard(cards[s], s, decisions);
  const decided = SECTION_ORDER.filter((s) => cards[s] && onDisk[s].value && json(cards[s]) !== json(onDisk[s].value));
  const empty = [
    ...(SECTION_ORDER.some((s) => [cards[s]?.verify].flat().includes(NO_VERIFY)) ? [{ id: null, text: 'verify: no test script in package.json; write each card\'s "verify" command' }] : []),
    ...result.sectionIds.filter((s) => !result.entries.some((e) => e.section === s && e.files)).map((s) => ({ id: `empty:${s}`, text: `empty: ${s} owns no files yet` })),
  ];
  const items = reviewItems({ entries: result.entries, conflicts: result.conflicts, unread: ev.unread, empty, cards }, decisions);
  const review = items.filter((i) => !i.settled);
  // A moved unplaced folder comes back as a person's own pattern ("dir/**"), under the id it had.
  const known = new Set([...items.map((i) => i.id), ...result.entries.flatMap((e) => [ref(e.pattern), ref(e.pattern.replace(/\*\*$/, ''))])]);
  const stale = staleNotes(decisions, known, (id) => !id.startsWith('unread:'));
  // Written by people after the first run: created when missing, never replaced.
  const peopleFiles = [
    ...SECTION_ORDER.map((s) => [`factory/cards/${s}.json`, json(cards[s] ?? {})]),
    ['factory/map/declared.json', json([])],
    ['factory/map/consumers.json', json([])],
    ['factory/map/settings.json', json({ ignored_events: DEFAULT_IGNORED_EVENTS, cochange: COCHANGE_DEFAULTS })],
  ];
  const missing = peopleFiles.filter(([rel]) => !existsSync(join(root, rel)));

  if (check) {
    const diff = [
      ...diffLines('factory/sections.json', existing.text, json(sectionsDoc)),
      ...diffLines(PROVENANCE_FILE, prov.text, json(provDoc)),
      ...missing.flatMap(([rel, text]) => diffLines(rel, null, text)),
      ...decided.flatMap((s) => diffLines(`factory/cards/${s}.json`, onDisk[s].text, json(cards[s]))),
    ];
    if (!diff.length) {
      log.push(`factory/sections.json, ${PROVENANCE_FILE}, the cards and the map inputs are up to date.`);
      return { log, ok: true, items, review, stale };
    }
    log.push(`"factory init" would change ${diff.length} line(s). Run "factory init --force" to apply (a person's edits are kept):`);
    for (const l of diff) log.push(`  ${l}`);
    return { log, ok: false, items, review, stale };
  }

  const write = (rel, text) => {
    const full = join(root, rel);
    if (existsSync(full) && !force) {
      log.push(`skipped  ${rel} (already exists; use --force to replace)`);
      return;
    }
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
    log.push(`created  ${rel}`);
  };

  if (ev.units.length) {
    const kinds = {};
    for (const u of ev.units) for (const k of u.kinds) kinds[k] = (kinds[k] || 0) + 1;
    log.push(`Found ${ev.units.length} workspace package(s) and module(s) in manifests (${Object.entries(kinds).sort().map(([k, n]) => `${k} ${n}`).join(', ')}); each is placed as a whole folder.`);
  }
  const sectionsExisted = existsSync(sectionsPath);
  write('factory/sections.json', json(sectionsDoc));
  // The provenance belongs to the sections.json it explains: written with it.
  if (!sectionsExisted || force) write(PROVENANCE_FILE, json(provDoc));
  for (const [rel, text] of peopleFiles) {
    if (missing.some(([m]) => m === rel)) write(rel, text);
    else log.push(`kept     ${rel} (exists; init writes only a person's decisions into it)`);
  }
  for (const s of decided) writeFileSync(join(root, `factory/cards/${s}.json`), json(cards[s]));
  for (const v of vendored) log.push(`ignored  ${v.pattern} (${v.evidence[0].note}: ${v.evidence[0].file})`);

  log.push('');
  log.push('Proposed sections (one level; add "children" later to go deeper):');
  for (const s of result.sectionIds) {
    const plain = result.paths[s].filter((p) => !p.startsWith('!'));
    const shown = plain.slice(0, 6).join(', ') + (plain.length > 6 ? `, ... (+${plain.length - 6} more)` : '');
    log.push(`  ${s.padEnd(10)} ${plain.length ? shown : '(nothing detected yet)'}`);
  }
  const counts = { confirmed: 0, proposed: 0, unplaced: 0, dropped: 0 };
  for (const e of result.entries) counts[e.status]++;
  log.push('');
  log.push(`Placed: ${counts.confirmed} confirmed, ${counts.proposed} proposed, ${counts.unplaced} unplaced, ${counts.dropped} dropped. Why each one: ${PROVENANCE_FILE}.`);
  for (const n of stale) log.push(`warning: ${n}`);
  if (review.length) {
    log.push('');
    log.push(`To review (${review.length} item(s); settle each with "factory review <id> <action>"):`);
    for (const i of review) log.push(`  ${i.id ? `${i.id}  ` : ''}${i.text}`);
  }
  log.push('');
  log.push('Add ".factory/" to your .gitignore: it holds per-job state such as .factory/scope.json.');
  log.push('');
  log.push('Next steps:');
  log.push('  factory init --check check the proposal is still what the evidence says (CI)');
  log.push('  factory sections     check every file belongs to exactly one section');
  log.push('  factory cards        check the cards');
  log.push('  factory map build    build the system map');
  return { log, ok: true, items, review, stale };
}
