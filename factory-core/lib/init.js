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
import { SECTION_ORDER, propose, packageNameSection, cmp, parentsOf } from './init/ladder.js';
import { gatherEvidence, ownerClaims } from './init/evidence.js';
import { isTest } from './impact.js';
import { isCode } from './map/coverage.js';

// Risk words, matched against whole words of a path segment ("auth-guard", "RbacGuard", "sessions/"; never "authority" or "tokens").
const RISK_WORDS = [
  ['auth', /^(?:auth|sessions?|login|logout|passwords?|permissions?|rbac|roles?|oauth|jwt)$/],
  ['payments', /^(?:payments?|billing|invoices?|charges?|stripe|refunds?)$/],
  ['secrets', /^(?:secrets?|credentials?|vault|kms)$/],
  ['migrations', /^migrations?$/],
];
// What impact's isTest calls a test, as patterns: a proposed folder rule never tags its tests.
const NOT_TESTS = ['!**/__tests__/**', '!**/__mocks__/**', '!**/e2e/**', '!**/test/**', '!**/tests/**', '!**/*.test.*', '!**/*.spec.*', '!**/*.e2e.*'];
const wordsOf = (seg) => seg.replace(/([a-z0-9])([A-Z])|([A-Z])([A-Z][a-z])/g, '$1$3 $2$4').toLowerCase().split(/[^a-z0-9]+/);

// Proposed risk rules for a section's code files (not tests, docs or images), by path words: a person reviews them, like the other proposals.
function riskProposals(files, given) {
  const found = new Map();
  for (const f of files.filter((x) => isCode(x) && !isTest(x))) {
    const segs = f.split('/');
    segs.forEach((seg, i) => {
      for (const [tag, re] of RISK_WORDS) {
        const word = wordsOf(seg).find((w) => re.test(w));
        if (!word || given.some((r) => r.tags.includes(tag) && matchesAny(f, r.paths))) continue;
        if (!found.has(tag)) found.set(tag, new Map());
        found.get(tag).set(i < segs.length - 1 ? `${segs.slice(0, i + 1).join('/')}/**` : f, word);
      }
    });
  }
  return [...found].sort(([a], [b]) => cmp(a, b)).map(([tag, m]) => {
    const dirs = [...m.keys()].filter((p) => p.endsWith('/**')).map((p) => p.slice(0, -2));
    const paths = [...m.keys()].filter((p) => !dirs.some((d) => p !== `${d}**` && p.startsWith(d))).sort(cmp);
    return { paths: [...paths, ...NOT_TESTS], tags: [tag], status: 'proposed', evidence: `path words: ${[...new Set(paths.map((p) => m.get(p)))].sort(cmp).join(', ')}` };
  });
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

// A provenance entry init worked out itself, and not a proposal a person accepted.
const initWrote = (e) => e.tier >= 1 && !(e.tier >= 3 && e.status === 'confirmed');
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
    ...(provenance?.entries || []).filter((e) => e.section && initWrote(e)),
    ...(Array.isArray(provenance?.removed) ? provenance.removed : []),
  ];
  for (const e of removed) {
    const still = existing.sections[e.section]?.paths;
    if (Array.isArray(still) && still.includes(e.pattern)) continue;
    const target = keptFolder(e.pattern) ?? (!/[*?]/.test(e.pattern) ? e.pattern : null);
    if (!target) continue;
    out.suppressed.add(target);
    if (!out.dropped.some((d) => d.pattern === e.pattern && d.section === e.section)) out.dropped.push({ pattern: e.pattern, section: e.section });
  }
  out.dropped.sort((a, b) => cmp(a.pattern, b.pattern) || cmp(a.section, b.section));
  return out;
}

// The whole ladder, in two passes: the second adds CODEOWNERS team majorities,
// which need to know where the first pass put each team's other folders.
function placeAll(files, ev, keep) {
  const base = { units: ev.units, suppressed: keep.suppressed, kept: keep.kept, importOf: ev.importOf, docTrue: ev.docTrue };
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
// At most 20 lines, what a person should look at first: files that could
// not be read (they explain what is missing), then the largest decisions.
// Overflow rolls up into parent folders.
const fileCount = (k) => `${k} file${k === 1 ? '' : 's'}`;
const REVIEW_LIMIT = 20;

function where(ev) {
  const file = ev.file || '';
  const loc = file && !file.endsWith('/') && !file.startsWith('**') ? ` (${file}${ev.line ? `:${ev.line}` : ''})` : '';
  return `${ev.note}${loc}`;
}

const depthOf = (p) => (p ? p.replace(/\/(\*\*?)?$/, '').split('/').length : 0);
const prefixOf = (p, depth) => p.replace(/\/(\*\*?)?$/, '').split('/').slice(0, depth).join('/');

function reviewItems({ entries, conflicts, unread, risks = [] }) {
  const items = [];
  for (const { section, rule } of risks) {
    const paths = rule.paths.filter((p) => !p.startsWith('!'));
    items.push({ kind: 'risk', path: '', files: paths.length, text: `proposed risk: ${rule.tags[0]} in ${section}: ${paths.length} path(s), e.g. ${paths.slice(0, 3).join(', ')} (${rule.evidence})` });
  }
  const byFile = new Map();
  for (const u of unread) {
    if (!byFile.has(u.file)) byFile.set(u.file, []);
    byFile.get(u.file).push(u);
  }
  for (const [file, list] of [...byFile].sort((a, b) => cmp(a[0], b[0]))) {
    const first = list[0];
    const text =
      list.length === 1
        ? `unread: ${file}${first.line ? `:${first.line}` : ''}: ${first.reason}`
        : `unread: ${file}: ${list.length} parts not read (first, line ${first.line ?? '?'}: ${first.reason})`;
    items.push({ kind: 'unread', path: '', files: Infinity, text });
  }
  const conflictPaths = new Set(conflicts.map((c) => c.path));
  for (const c of conflicts) {
    const over = c.over.map((o) => `${o.section} (${where(o.evidence[0])})`).join(', ');
    const note = c.note ? `; ${c.note}` : '';
    items.push({ kind: 'conflict', path: c.path, files: c.files, text: `conflict: ${c.path}/ (${fileCount(c.files)}) -> ${c.chosen.section} (${where(c.chosen.evidence[0])}) over ${over}${note}` });
  }
  const rootProposed = [];
  for (const e of entries) {
    if (e.status === 'unplaced') {
      const dir = e.pattern.endsWith('/*') ? e.pattern.slice(0, -2) : null;
      const text = dir
        ? `needs a section: ${dir}/ (${fileCount(e.files)} directly in it)`
        : `needs a section: ${e.pattern}${e.pattern.endsWith('/') ? ` (${fileCount(e.files)})` : ''}`;
      items.push({ kind: 'unplaced', path: e.pattern, files: e.files, text });
      continue;
    }
    if (e.status !== 'proposed' || !e.files) continue;
    const path = e.pattern.replace(/\/\*\*$/, '');
    if (conflictPaths.has(path)) continue;
    if (!e.pattern.includes('/')) {
      rootProposed.push(e);
      continue;
    }
    items.push({ kind: 'proposed', path: e.pattern, files: e.files, text: `proposed: ${path}/ (${fileCount(e.files)}) -> ${e.section}: ${where(e.evidence[0])}` });
  }
  if (rootProposed.length) {
    const names = rootProposed.map((e) => `${e.pattern} -> ${e.section}`);
    items.push({ kind: 'proposed', path: '', files: rootProposed.length, text: `proposed: ${rootProposed.length} root file(s) by file type: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ', ...' : ''}` });
  }
  return items;
}

export function reviewList(data) {
  let items = reviewItems(data).map((i) => ({ ...i, kinds: { [i.kind]: 1 }, depth: i.kind === 'unread' ? 0 : depthOf(i.path) }));
  const count = items.length;
  while (items.length > REVIEW_LIMIT) {
    const maxDepth = Math.max(...items.map((i) => i.depth));
    if (maxDepth <= 1) break;
    const groups = new Map();
    const rest = [];
    for (const i of items) {
      if (i.depth !== maxDepth) rest.push(i);
      else {
        const p = prefixOf(i.path, maxDepth - 1);
        groups.set(p, [...(groups.get(p) || []), i]);
      }
    }
    for (const [parent, list] of groups) {
      if (list.length === 1) {
        rest.push({ ...list[0], depth: maxDepth - 1 });
        continue;
      }
      const total = list.reduce((sum, i) => sum + i.files, 0);
      const kinds = {};
      for (const i of list) for (const [k, c] of Object.entries(i.kinds)) kinds[k] = (kinds[k] || 0) + c;
      const what = Object.entries(kinds).sort((a, b) => cmp(a[0], b[0])).map(([k, c]) => `${c} ${k}`).join(', ');
      rest.push({ path: parent, files: total, kinds, depth: maxDepth - 1, text: `review: ${parent}/ (${fileCount(total)}): ${what} - see ${PROVENANCE_FILE}` });
    }
    items = rest;
  }
  items.sort((a, b) => (b.files === a.files ? cmp(a.text, b.text) : b.files - a.files));
  if (items.length > REVIEW_LIMIT) items = [...items.slice(0, REVIEW_LIMIT - 1), { text: `... and ${items.length - REVIEW_LIMIT + 1} more (${PROVENANCE_FILE})` }];
  return { lines: items.map((i) => i.text), total: count };
}

// ---------- the files init writes ----------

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
  // Docs describe risky code without being it (MDX even counts as code).
  if (id !== 'knowledge') risk.push(...riskProposals(files.filter((f) => matchesAny(f, sectionPaths)), risk));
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
      'proposed (CODEOWNERS, file kinds and imports, names: a person should check these), unplaced (no evidence; not written). ' +
      'Accept a proposal by setting its status to "confirmed": init keeps it on the next run. "removed" lists patterns a person took out; init does not write them again. "ignored" lists folders proven vendored, added to "ignore". Tiers: 0 kept, 1 declared, 2 manifest, 3 CODEOWNERS, 4 file kinds and imports, 5 names.',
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

  const ev = gatherEvidence(files, reader(root));
  const result = placeAll(files, ev, keep);
  const sectionsDoc = sectionsDocument(result, useExisting ? existing.value : null, keep, ignore, vendored);
  const provDoc = provenanceDocument(result, ev.unread, keep.dropped, vendored);
  const cards = Object.fromEntries(SECTION_ORDER.map((s) => [s, card(s, result.paths[s], files)]));
  // Written by people after the first run: created when missing, never replaced.
  const peopleFiles = [
    ...SECTION_ORDER.map((s) => [`factory/cards/${s}.json`, json(cards[s])]),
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
    ];
    if (!diff.length) {
      log.push(`factory/sections.json, ${PROVENANCE_FILE}, the cards and the map inputs are up to date.`);
      return { log, ok: true };
    }
    log.push(`"factory init" would change ${diff.length} line(s). Run "factory init --force" to apply (a person's edits are kept):`);
    for (const l of diff) log.push(`  ${l}`);
    return { log, ok: false };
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
    else log.push(`kept     ${rel} (exists; init never replaces it)`);
  }
  for (const v of vendored) log.push(`ignored  ${v.pattern} (${v.evidence[0].note}: ${v.evidence[0].file})`);

  log.push('');
  log.push('Proposed sections (one level; add "children" later to go deeper):');
  for (const s of result.sectionIds) {
    const plain = result.paths[s].filter((p) => !p.startsWith('!'));
    const shown = plain.slice(0, 6).join(', ') + (plain.length > 6 ? `, ... (+${plain.length - 6} more)` : '');
    log.push(`  ${s.padEnd(10)} ${plain.length ? shown : '(nothing detected yet)'}`);
  }
  const counts = { confirmed: 0, proposed: 0, unplaced: 0 };
  for (const e of result.entries) counts[e.status]++;
  log.push('');
  log.push(`Placed: ${counts.confirmed} confirmed, ${counts.proposed} proposed, ${counts.unplaced} unplaced. Why each one: ${PROVENANCE_FILE}.`);
  const review = reviewList({ entries: result.entries, conflicts: result.conflicts, unread: ev.unread, risks: SECTION_ORDER.flatMap((section) => cards[section].risk.filter((r) => r.status === 'proposed').map((rule) => ({ section, rule }))) });
  if (review.lines.length) {
    log.push('');
    log.push(`To review (${review.total} item(s), largest first; "needs a section" must be added to factory/sections.json by a person):`);
    for (const l of review.lines) log.push(`  ${l}`);
  }
  log.push('');
  log.push('Add ".factory/" to your .gitignore: it holds per-job state such as .factory/scope.json.');
  log.push('');
  log.push('Next steps:');
  log.push('  factory init --check check the proposal is still what the evidence says (CI)');
  log.push('  factory sections     check every file belongs to exactly one section');
  log.push('  factory cards        check the cards');
  log.push('  factory map build    build the system map');
  return { log, ok: true };
}
