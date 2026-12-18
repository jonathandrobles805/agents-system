// Part 1: sections.
//
// factory/sections.json names the sections of the platform and the paths each
// one owns. It starts with ONE level. Any section can later get "children"
// with the same shape, and everything below keeps working: a file then belongs
// to the deepest section whose paths match it, written as "ui.forms".

import { configPath, listFiles, readJson } from './repo.js';
import { matchesAny } from './glob.js';

const ID = /^[a-z][a-z0-9-]*$/;
export const DEFAULT_RISK_TAGS = ['auth', 'payments', 'migrations', 'secrets', 'pii', 'infra'];

export function loadSections(root) {
  const path = configPath(root, 'sections.json');
  const raw = readJson(path);
  if (raw === undefined) {
    throw new Error(`No factory/sections.json in ${root}. Run "factory init" first.`);
  }
  const errors = validateSections(raw);
  if (errors.length) {
    const e = new Error(`factory/sections.json is invalid:\n  - ${errors.join('\n  - ')}`);
    e.errors = errors;
    throw e;
  }
  return buildTree(raw);
}

export function validateSections(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object') return ['the file must hold a JSON object'];
  if (raw.version !== 1) errors.push('"version" must be 1');
  for (const k of Object.keys(raw)) {
    if (!['version', 'ignore', 'risk_tags', 'risk_reviewers', 'aliases', 'sections'].includes(k)) {
      errors.push(`unknown top-level field "${k}" (valid: version, ignore, risk_tags, risk_reviewers, aliases, sections)`);
    }
  }
  if (raw.ignore !== undefined && !isStringArray(raw.ignore)) {
    errors.push('"ignore" must be a list of path patterns');
  }
  if (raw.risk_tags !== undefined && !isStringArray(raw.risk_tags)) {
    errors.push('"risk_tags" must be a list of words');
  }
  const reviewers = raw.risk_reviewers;
  if (reviewers !== undefined && (typeof reviewers !== 'object' || Array.isArray(reviewers) || !Object.values(reviewers).every((v) => typeof v === 'string'))) {
    errors.push('"risk_reviewers" must map a risk tag to a reviewer, e.g. {"auth": "security"}');
  }
  if (raw.aliases !== undefined) {
    if (typeof raw.aliases !== 'object' || Array.isArray(raw.aliases)) {
      errors.push('"aliases" must map an import prefix to a folder, e.g. {"@/": "src/"}');
    }
  }
  if (!raw.sections || typeof raw.sections !== 'object' || Array.isArray(raw.sections)) {
    errors.push('"sections" must be an object of section id -> { "paths": [...] }');
    return errors;
  }
  if (!Object.keys(raw.sections).length) errors.push('"sections" is empty');
  const walk = (obj, prefix) => {
    for (const [id, node] of Object.entries(obj)) {
      const full = prefix ? `${prefix}.${id}` : id;
      if (!ID.test(id)) errors.push(`section id "${full}" must be lowercase letters, digits and dashes`);
      if (!node || typeof node !== 'object') {
        errors.push(`section "${full}" must be an object`);
        continue;
      }
      if (!isStringArray(node.paths)) errors.push(`section "${full}" needs "paths": a list of path patterns`);
      if (node.description !== undefined && typeof node.description !== 'string') {
        errors.push(`section "${full}": "description" must be text`);
      }
      const known = new Set(['paths', 'description', 'children']);
      for (const k of Object.keys(node)) {
        if (!known.has(k)) errors.push(`section "${full}" has an unknown field "${k}"`);
      }
      if (node.children !== undefined) {
        if (typeof node.children !== 'object' || Array.isArray(node.children)) {
          errors.push(`section "${full}": "children" must be an object of sub-sections`);
        } else {
          walk(node.children, full);
        }
      }
    }
  };
  walk(raw.sections, '');
  return errors;
}

function isStringArray(v) {
  return Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length > 0);
}

function buildTree(raw) {
  const nodes = new Map();
  const make = (obj, parent) =>
    Object.entries(obj).map(([id, node]) => {
      const full = parent ? `${parent.id}.${id}` : id;
      const n = {
        id: full,
        name: id,
        depth: parent ? parent.depth + 1 : 1,
        parent: parent ? parent.id : null,
        description: node.description || '',
        paths: node.paths,
        children: [],
      };
      nodes.set(full, n);
      n.children = node.children ? make(node.children, n) : [];
      return n;
    });
  const top = make(raw.sections, null);
  return {
    top,
    nodes,
    ignore: raw.ignore || [],
    riskTags: raw.risk_tags || DEFAULT_RISK_TAGS,
    riskReviewers: raw.risk_reviewers || {},
    aliases: raw.aliases || {},
  };
}

// Which section owns a file. Walks down the tree: at each level exactly one
// sibling may match. Returns { section, problem } where problem is null,
// "unmapped" or { overlap: [ids] }.
export function classify(tree, file) {
  let level = tree.top;
  let owner = null;
  while (level.length) {
    const hits = level.filter((n) => matchesAny(file, n.paths));
    if (hits.length > 1) return { section: owner, problem: { overlap: hits.map((h) => h.id) } };
    if (hits.length === 0) break;
    owner = hits[0];
    level = owner.children;
  }
  if (!owner) return { section: null, problem: 'unmapped' };
  return { section: owner.id, problem: null };
}

// True when `section` is `allowed` or sits underneath it ("ui.forms" is inside "ui").
export function isWithin(section, allowed) {
  return section === allowed || section.startsWith(allowed + '.');
}

// The full Part 1 check: every file belongs to exactly one section, children
// stay inside their parent, and no pattern is dead.
export function checkSections(root) {
  const tree = loadSections(root);
  const files = listFiles(root, tree.ignore);
  const errors = [];
  const warnings = [];
  const owners = new Map();

  for (const f of files) {
    const { section, problem } = classify(tree, f);
    if (problem === 'unmapped') errors.push(`${f}: belongs to no section`);
    else if (problem) errors.push(`${f}: matches more than one section (${problem.overlap.join(', ')})`);
    else owners.set(f, section);
  }

  for (const n of tree.nodes.values()) {
    if (n.parent) {
      const parent = tree.nodes.get(n.parent);
      for (const f of files) {
        if (matchesAny(f, n.paths) && !matchesAny(f, parent.paths)) {
          errors.push(`${f}: matches sub-section "${n.id}" but not its parent "${parent.id}"`);
        }
      }
    }
    if (!n.paths.filter((p) => !p.startsWith('!')).length) {
      warnings.push(`section "${n.id}" has no paths yet`);
      continue;
    }
    for (const p of n.paths) {
      if (p.startsWith('!')) continue;
      if (!files.some((f) => matchesAny(f, [p]))) {
        warnings.push(`section "${n.id}": pattern "${p}" matches no file`);
      }
    }
  }

  warnings.push(...proposedWarnings(root, tree));

  const counts = {};
  for (const s of owners.values()) counts[s] = (counts[s] || 0) + 1;
  return { errors, warnings, counts, fileCount: files.length, tree, owners };
}

// `factory init` records why it wrote each pattern in factory/init-provenance.json.
// While some of its proposals are not confirmed by a person, say so.
function proposedWarnings(root, tree) {
  let prov;
  try {
    prov = readJson(configPath(root, 'init-provenance.json'));
  } catch {
    return ['factory/init-provenance.json is not valid JSON'];
  }
  if (!prov || !Array.isArray(prov.entries)) return [];
  const open = prov.entries.filter((e) => e && e.status === 'proposed' && tree.nodes.get(e.section)?.paths.includes(e.pattern));
  if (!open.length) return [];
  const sample = open.slice(0, 3).map((e) => `${e.pattern} -> ${e.section}`).join(', ');
  return [
    `${open.length} placement(s) proposed by "factory init" are not confirmed yet (${sample}${open.length > 3 ? ', ...' : ''}). ` +
      'Settle each one with "factory review place:<pattern> confirm" or "move <section>", then run "factory setup".',
  ];
}
