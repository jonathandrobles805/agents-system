#!/usr/bin/env node
// runner.js: follows flow.json one step at a time, checks each step before moving on, and records the owner's approval.
//
//   node runner.js init --path existing|idea   start Phase 1 in the project (the current folder, or --project DIR)
//   node runner.js next                        say what the current step is and what to do
//   node runner.js check                       check the current step; move on if it passes
//   node runner.js missing                     list the topics and questions that still need the owner
//   node runner.js status                      where the project is, and whether approvals still hold
//   node runner.js reject --note "TEXT"        the owner said no at an approval step: record it and go back
//   node runner.js approve 1 --by NAME --said "WORDS"   after the owner typed their yes in the chat; records their words
//   node runner.js resume --by NAME --said "WORDS"      after the owner said to continue past three failed tries
//   node runner.js verify                      exit 1 if an approved file changed after approval
//
// Every command takes --project DIR (default: the current folder). Output is plain text for Claude and the owner.
// Exit code: 0 = done or passed, 1 = failed or refused, 2 = wrong command.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FLOW = JSON.parse(fs.readFileSync(path.join(SKILL_DIR, 'flow.json'), 'utf8'));

// One page of plain words is about 450 words; fewer than 40 cannot cover what was found.
const SUMMARY_MAX_WORDS = 450;
const SUMMARY_MIN_WORDS = 40;
// The owner's own rule: three questions at a time.
const MAX_QUESTIONS_PER_ROUND = 3;

// ---------- small helpers ----------

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const exists = (file) => fs.existsSync(file);
const now = () => new Date().toISOString();

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temp, file);
}

export function paths(project) {
  const arch = path.join(project, 'architecture');
  return {
    project,
    arch,
    progress: path.join(arch, '.state', 'progress.json'),
    approvals: path.join(arch, '.state', 'approvals.json'),
    data: path.join(arch, 'data', 'phase-1.json'),
    today: path.join(arch, 'today.json'),
    map: path.join(arch, 'map.json'),
    scan: path.join(arch, 'scan.json'),
  };
}

const stepById = (id) => FLOW.steps.find((s) => s.id === id);
const pick = (value, pathKind) => (value && typeof value === 'object' ? value[pathKind] : value);

// ---------- JSON Schema subset ----------
// Supports the parts the skill's schemas use: type, const, enum, required, properties, additionalProperties,
// items, minItems, maxItems, minLength, minProperties, minimum, pattern, oneOf and $ref (inside a file or to another schema).

const schemaCache = new Map();
function loadSchema(name) {
  if (!schemaCache.has(name)) schemaCache.set(name, readJson(path.join(SKILL_DIR, 'schemas', name)));
  return schemaCache.get(name);
}

function resolveRef(ref, fileName) {
  const [file, pointer = ''] = ref.split('#');
  const target = file || fileName;
  let node = loadSchema(target);
  for (const key of pointer.split('/').filter(Boolean)) node = node[key];
  if (!node) throw new Error(`schema reference ${ref} in ${fileName} points to nothing`);
  return { node, fileName: target };
}

const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : Number.isInteger(v) ? 'integer' : typeof v);

function check(schema, value, where, fileName, errors) {
  if (schema.$ref) {
    const { node, fileName: next } = resolveRef(schema.$ref, fileName);
    check(node, value, where, next, errors);
    // Keywords beside a $ref (such as minItems) also apply, as in JSON Schema 2020-12.
    const { $ref, description, ...rest } = schema;
    if (Object.keys(rest).length) check(rest, value, where, fileName, errors);
    return;
  }
  if (schema.oneOf) {
    const results = schema.oneOf.map((option) => {
      const found = [];
      check(option, value, where, fileName, found);
      return found;
    });
    const passing = results.filter((r) => r.length === 0).length;
    if (passing !== 1) {
      const closest = results.reduce((a, b) => (b.length < a.length ? b : a));
      errors.push(...(passing === 0 ? closest : [`${where}: matches more than one allowed shape`]));
    }
    return;
  }
  if (schema.const !== undefined && value !== schema.const) errors.push(`${where}: must be "${schema.const}"`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${where}: must be one of ${schema.enum.join(', ')}, not "${value}"`);
  if (schema.type) {
    const actual = typeOf(value);
    const types = [schema.type].flat();
    const ok = types.includes(actual) || (types.includes('number') && actual === 'integer');
    if (!ok) return errors.push(`${where}: must be ${types.map((x) => (x === 'array' ? 'a list' : `a ${x}`)).join(' or ')}, not ${actual}`);
  }
  if (typeof value === 'string') {
    if (schema.minLength && value.trim().length < schema.minLength) errors.push(`${where}: is empty or too short`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${where}: "${value}" does not have the required form (${schema.pattern})`);
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) errors.push(`${where}: must be at least ${schema.minimum}`);
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) errors.push(`${where}: needs at least ${schema.minItems}`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${where}: allows at most ${schema.maxItems}, has ${value.length}`);
    if (schema.items) value.forEach((item, i) => check(schema.items, item, `${where}[${i}]`, fileName, errors));
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${where}: missing "${key}"`);
    if (schema.minProperties && Object.keys(value).length < schema.minProperties) errors.push(`${where}: needs at least ${schema.minProperties} field`);
    for (const [key, item] of Object.entries(value)) {
      if (schema.properties?.[key]) check(schema.properties[key], item, `${where}.${key}`, fileName, errors);
      else if (schema.additionalProperties === false) errors.push(`${where}: has a field "${key}" that is not allowed`);
    }
  }
}

// Checks a value against one definition of a schema, such as architecture.json's "dependency".
export function validateDef(schemaName, def, value) {
  const errors = [];
  check({ $ref: `${schemaName}#/$defs/${def}` }, value, def, schemaName, errors);
  return errors;
}

export function validate(schemaName, value, label) {
  const errors = [];
  check(loadSchema(schemaName), value, label, schemaName, errors);
  return errors;
}

// ---------- other scripts, loaded when a check needs them ----------

async function sibling(name) {
  const file = path.join(SKILL_DIR, 'scripts', name);
  if (!exists(file)) throw new Error(`scripts/${name} is missing from the skill`);
  return import(pathToFileURL(file).href);
}

// ---------- state ----------

function loadProgress(p) {
  if (!exists(p.progress)) return null;
  return readJson(p.progress);
}

function saveProgress(p, progress, event, detail = '') {
  progress.history.push({ at: now(), step: progress.step, event, detail });
  writeJson(p.progress, progress);
}

function loadApprovals(p) {
  return exists(p.approvals) ? readJson(p.approvals) : { phases: {} };
}

function listArchFiles(p) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '.state') walk(full);
      } else out.push(path.relative(p.arch, full).split(path.sep).join('/'));
    }
  };
  if (exists(p.arch)) walk(p.arch);
  return out.sort();
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// D8: an approval covers the exact contents of the files. Any change, addition or removal ends it.
export function approvalChanges(p, phase) {
  const record = loadApprovals(p).phases[phase];
  if (!record) return null;
  const changes = [];
  const current = listArchFiles(p);
  for (const [file, hash] of Object.entries(record.files)) {
    const full = path.join(p.arch, file);
    if (!exists(full)) changes.push(`${file} was removed`);
    else if (sha(full) !== hash) changes.push(`${file} changed`);
  }
  for (const file of current) if (!(file in record.files)) changes.push(`${file} was added`);
  return changes;
}

// ---------- workflows and the catalog ----------

const WORKFLOW_TYPES = ['main_action', 'sign_in', 'write_path', 'background_job', 'failure_path'];
// At least three different kinds of workflow give a picture of the system beyond its one main path.
const MIN_WORKFLOWS = 3;

export function workflowProblems(today) {
  const problems = [];
  const traced = new Set(today.key_actions.map((a) => a.type));
  const absent = new Set((today.workflows_absent ?? []).map((w) => w.type));
  if (traced.size < MIN_WORKFLOWS) {
    problems.push(`today.json traces ${traced.size} kind${traced.size === 1 ? '' : 's'} of workflow (${[...traced].join(', ') || 'none'}). Trace at least ${MIN_WORKFLOWS} different kinds from: ${WORKFLOW_TYPES.join(', ')}.`);
  }
  for (const type of WORKFLOW_TYPES) {
    if (traced.has(type) && absent.has(type)) problems.push(`today.json: ${type} is both traced and marked absent.`);
    if (!traced.has(type) && !absent.has(type)) problems.push(`today.json: the ${type.replaceAll('_', ' ')} workflow is neither traced nor marked absent with evidence.`);
  }
  return problems;
}

export async function catalogProblems(p, data, pathKind) {
  const inspect = await sibling('inspect_project.js');
  const ids = inspect.loadCatalog().map((c) => c.id);
  const scan = pathKind === 'existing' && exists(p.scan) ? readJson(p.scan) : null;
  const answers = new Set((data.owner_answers ?? []).map((a) => a.id));
  const problems = [];
  for (const id of ids) {
    const entry = data.catalog?.[id];
    if (!entry) {
      problems.push(`catalog: "${id}" is missing. Mark it present, absent or unknown, with evidence (references/discovery-catalog.md).`);
      continue;
    }
    const kinds = new Set(entry.evidence.map((e) => e.type));
    if (entry.status === 'absent' && pathKind === 'existing') {
      if (!entry.evidence.some((e) => e.type === 'scan' && e.category === id)) problems.push(`catalog ${id}: "absent" must cite the scan: {"type": "scan", "category": "${id}"}.`);
      const found = scan?.catalog?.[id]?.total ?? 0;
      if (found > 0) problems.push(`catalog ${id}: marked absent, but the scan found ${found} signal${found === 1 ? '' : 's'} (first: ${scan.catalog[id].hits[0].file}:${scan.catalog[id].hits[0].line}). Look at them before marking it absent.`);
    }
    if (entry.status === 'unknown' && !entry.evidence.some((e) => e.type === 'owner' && answers.has(e.answer))) {
      problems.push(`catalog ${id}: "unknown" needs the owner's answer to the catalog's questions, cited as owner evidence.`);
    }
    if (entry.status === 'present' && !kinds.has('code') && !kinds.has('owner')) problems.push(`catalog ${id}: "present" needs code or owner evidence.`);
  }
  for (const id of Object.keys(data.catalog ?? {})) if (!ids.includes(id)) problems.push(`catalog: "${id}" is not a catalog category.`);
  return problems;
}

// The five coverage checks. STRIDE is split into its six threats, so none can hide behind the others.
export const COVERAGE_CHECKS = {
  data_lifecycle: 'How long each store keeps data, and what deletion really removes',
  trust_boundaries: 'Every way data comes in, who can write without signing in, and what the client controls, including fake data',
  failure_observability: 'What happens when each outside service fails, and how anyone would notice lost data',
  deployment_reality: 'What each environment runs, from which branch or tag, and what lives outside the repository',
  stride_spoofing: 'STRIDE spoofing: pretending to be another user or system',
  stride_tampering: 'STRIDE tampering: changing data or code without permission',
  stride_repudiation: 'STRIDE repudiation: doing something with no record of who did it',
  stride_information_disclosure: 'STRIDE information disclosure: data reaching someone who should not see it',
  stride_denial_of_service: 'STRIDE denial of service: making the platform unavailable',
  stride_elevation_of_privilege: 'STRIDE elevation of privilege: gaining rights one should not have',
  coupling: 'Which parts depend on each other so tightly that one cannot change without the other',
  duplicated_responsibilities: 'The same job done in more than one place, so the copies can drift apart',
  data_ownership: 'Which part owns each piece of data, and where more than one part writes it',
  scalability: 'What stops working first as users or data grow, and why',
  performance: 'Where the platform is slow or does heavy work on a path a user waits for',
  maintenance: 'What is hard to change, test or upgrade, and why',
};

// ---------- reference platforms (step 1.6b) ----------

export const researchSlug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function researchProblems(p, data) {
  const problems = [];
  const answers = new Set((data.owner_answers ?? []).map((a) => a.id));
  const dir = path.join(p.arch, 'data', 'research');
  for (const ref of data.reference_platforms ?? []) {
    const slug = researchSlug(ref.name);
    const file = path.join(dir, `${slug}.json`);
    const label = `research/${slug}.json`;
    if (!exists(file)) {
      problems.push(`${label} is missing: start a fresh Researcher (agents/researcher.md) for ${ref.name}.`);
      continue;
    }
    let r;
    try {
      r = readJson(file);
    } catch (error) {
      problems.push(`${label} is not valid JSON: ${error.message}`);
      continue;
    }
    const errors = validate('research.json', r, label);
    if (errors.length) {
      problems.push(...errors);
      continue;
    }
    if (r.platform !== ref.name) problems.push(`${label}: platform is "${r.platform}", not "${ref.name}".`);
    const kinds = new Set(r.sources.map((s) => s.kind));
    if (!kinds.has('official')) problems.push(`${label}: no official page among the sources. Read the product's own site or help pages first.`);
    if (!kinds.has('api_docs') && !r.no_api_docs) problems.push(`${label}: no API docs among the sources. Read them, or say in no_api_docs why there are none and where you searched.`);
    for (const w of r.workflows) if (!w.liked_because.some((e) => e.type === 'owner' && answers.has(e.answer))) problems.push(`${label} ${w.id}: liked_because must cite what the owner said (an owner answer).`);
    for (const d of r.differences) if (!d.owner_need.some((e) => e.type === 'owner' && answers.has(e.answer))) problems.push(`${label} ${d.id}: owner_need must cite the owner's own words about what they need.`);
    const items = [...r.workflows.flatMap((w) => w.steps.map((s) => ({ id: w.id, evidence: s.evidence }))), ...r.differences, ...r.seen, ...r.guesses];
    for (const item of items) if (!item.evidence.some((e) => e.type === 'web')) problems.push(`${label} ${item.id}: needs a web page as proof.`);
    const { quotedWordProblems } = await sibling('scope.js');
    for (const w of r.workflows) for (const s of w.steps) problems.push(...quotedWordProblems(`${label} ${w.id}`, s.what, s.evidence));
    for (const x of r.seen) problems.push(...quotedWordProblems(`${label} ${x.id}`, x.statement, x.evidence));
    for (const d of r.differences) problems.push(...quotedWordProblems(`${label} ${d.id}`, d.difference, [...d.evidence, ...d.owner_need]));
    for (const g of r.guesses) if (!/\b(probably|likely|may|might|appears|seems|suggests)\b/i.test(g.statement)) problems.push(`${label} ${g.id}: a guess must read as one ("probably", "likely"...), so no one takes it for something seen.`);
  }
  return problems;
}

// An unknown is not finished until someone owns it and there is a plan to answer it.
export function unknownProblems(label, item) {
  const problems = [];
  if (!String(item.who_resolves ?? '').trim()) problems.push(`${label}: unknown, but who_resolves does not say who will answer it.`);
  if (String(item.plan ?? '').trim().length < 10) problems.push(`${label}: unknown, but plan does not say how it will be answered.`);
  return problems;
}

// Every owner answer is judged clear or not. One that is unclear or contradictory needs a follow-up question,
// unless the owner then said they do not know (and that unknown has an owner and a plan).
export function clarityProblems(data) {
  const problems = [];
  const answers = data.owner_answers ?? [];
  const ids = new Set(answers.map((a) => a.id));
  const followed = new Set(answers.map((a) => a.follow_up_of).filter(Boolean));
  const unknownCites = new Set([
    ...Object.values(data.topics ?? {}).filter((t) => t.status === 'unknown').flatMap((t) => ownerEvidenceIds(t.evidence)),
    ...(data.open_questions ?? []).filter((q) => q.status === 'unknown').flatMap((q) => ownerEvidenceIds([q.resolution, ...(q.evidence ?? [])])),
  ]);
  for (const a of answers) {
    if (!a.clarity) problems.push(`${a.id}: say whether the answer is clear, unclear or contradictory (clarity).`);
    else if (a.clarity !== 'clear') {
      if (!String(a.clarity_reason ?? '').trim()) problems.push(`${a.id}: ${a.clarity}, but clarity_reason does not say why.`);
      if (!followed.has(a.id) && !unknownCites.has(a.id)) problems.push(`${a.id} is ${a.clarity}: ask a follow-up question (record it with follow_up_of: "${a.id}"), or let the owner mark it unknown.`);
    }
    if (a.follow_up_of && !ids.has(a.follow_up_of)) problems.push(`${a.id}: follows up ${a.follow_up_of}, which is not an answer.`);
  }
  return problems;
}

export function coverageProblems(data) {
  const problems = [];
  const ids = new Set([...(data.facts ?? []), ...(data.problems ?? []), ...(data.open_questions ?? [])].map((x) => x.id));
  const answers = new Set((data.owner_answers ?? []).map((a) => a.id));
  for (const [id, what] of Object.entries(COVERAGE_CHECKS)) {
    const entry = data.coverage?.[id];
    if (!entry) {
      problems.push(`coverage: "${id}" is missing (${what}).`);
      continue;
    }
    if (entry.status === 'covered') {
      if (!(entry.refs ?? []).length) problems.push(`coverage ${id}: "covered" must link the facts, problems or questions that cover it, in refs.`);
      for (const ref of entry.refs ?? []) if (!ids.has(ref)) problems.push(`coverage ${id}: links ${ref}, which does not exist.`);
    }
    if (entry.status === 'not_applicable' && !entry.evidence.some((e) => e.type === 'code' || e.type === 'scan' || e.type === 'owner')) {
      problems.push(`coverage ${id}: "not applicable" needs evidence the Verifier can check.`);
    }
    if (entry.status === 'unknown' && !entry.evidence.some((e) => e.type === 'owner' && answers.has(e.answer))) {
      problems.push(`coverage ${id}: "unknown" needs the owner's answer, cited as owner evidence.`);
    }
  }
  for (const id of Object.keys(data.coverage ?? {})) if (!(id in COVERAGE_CHECKS)) problems.push(`coverage: "${id}" is not a coverage check.`);
  return problems;
}

// ---------- the checks named in flow.json ----------

function loadData(p, problems) {
  if (!exists(p.data)) {
    problems.push('architecture/data/phase-1.json does not exist yet.');
    return null;
  }
  try {
    const data = readJson(p.data);
    problems.push(...validate('phase-1.json', data, 'phase-1.json'));
    return data;
  } catch (error) {
    problems.push(`architecture/data/phase-1.json is not valid JSON: ${error.message}`);
    return null;
  }
}

function duplicateIds(list, label, problems) {
  const seen = new Set();
  for (const item of list ?? []) {
    if (seen.has(item.id)) problems.push(`${label}: the ID ${item.id} is used twice.`);
    seen.add(item.id);
  }
}

function ownerEvidenceIds(evidence) {
  return (evidence ?? []).filter((e) => e.type === 'owner').map((e) => e.answer);
}

export const CHECKS = {
  path_chosen(ctx) {
    return ['existing', 'idea'].includes(ctx.progress.path) ? [] : ['No path chosen. Run: runner.js init --path existing, or --path idea.'];
  },

  async map_matches(ctx) {
    if (!exists(ctx.p.map)) return ['architecture/map.json does not exist. Run: inspect_project.js map'];
    const inspect = await sibling('inspect_project.js');
    return inspect.checkMap(ctx.p.project);
  },

  async scans_complete(ctx) {
    if (!exists(ctx.p.scan)) return ['architecture/scan.json does not exist. Run: inspect_project.js scan'];
    const inspect = await sibling('inspect_project.js');
    const health = await sibling('dependency_health.js');
    return [...inspect.checkScan(ctx.p.project), ...health.healthProblems(ctx.p.project)];
  },

  async areas_planned(ctx) {
    const parts = await sibling('parts.js');
    return parts.planProblems(ctx.p.project);
  },

  async areas_read(ctx) {
    const parts = await sibling('parts.js');
    const problems = parts.planProblems(ctx.p.project);
    if (problems.length) return problems;
    const f = parts.files(ctx.p.project);
    const plan = readJson(f.plan);
    for (const part of plan.parts) {
      const file = path.join(f.dir, `${part.id}.json`);
      if (!exists(file)) {
        problems.push(`areas/${part.id}.json is missing: start a fresh Reader for ${part.id} (agents/reader.md, part mode).`);
        continue;
      }
      let area;
      try {
        area = readJson(file);
      } catch (error) {
        problems.push(`areas/${part.id}.json is not valid JSON: ${error.message}`);
        continue;
      }
      const errors = validate('area.json', area, `areas/${part.id}.json`);
      problems.push(...(errors.length ? errors : parts.areaProblems(ctx.p.project, part, area)));
    }
    return problems;
  },

  async today_valid(ctx) {
    if (!exists(ctx.p.today)) {
      return ['architecture/today.json does not exist. The Reader must write it; its reply alone does not count (rule R25).'];
    }
    let today;
    try {
      today = readJson(ctx.p.today);
    } catch (error) {
      return [`architecture/today.json is not valid JSON: ${error.message}`];
    }
    const problems = validate('architecture.json', today, 'today.json');
    if (problems.length) return problems;
    if (today.kind !== 'today') problems.push(`today.json: kind must be "today", not "${today.kind}" (rule R11).`);
    const partIds = new Set(today.parts.map((x) => x.id));
    duplicateIds(today.parts, 'today.json parts', problems);
    const needsCode = (list, label) => list.forEach((item, i) => {
      if (!(item.evidence ?? []).some((e) => e.type === 'code')) {
        problems.push(`today.json ${label}[${i}] (${item.id ?? item.name ?? item.what}): no code evidence. Today holds only what the code proves.`);
      }
    });
    needsCode(today.parts, 'parts');
    needsCode(today.data, 'data');
    needsCode(today.hosting, 'hosting');
    needsCode(today.dependencies.filter((d) => d.imported), 'dependencies');
    for (const c of today.connections) {
      for (const end of [c.from, c.to]) if (!partIds.has(end)) problems.push(`today.json connection ${c.from} -> ${c.to}: ${end} is not a part.`);
    }
    for (const d of today.data) if (!partIds.has(d.store)) problems.push(`today.json data "${d.name}": store ${d.store} is not a part.`);
    problems.push(...workflowProblems(today));
    // The parts were checked when their Readers finished; the workflow Reader's steps are new here.
    const { plainProblems } = await sibling('scope.js');
    for (const a of today.key_actions ?? []) problems.push(...plainProblems(`today.json ${a.id} name`, a.name));
    for (const a of today.key_actions ?? []) a.steps.forEach((s, i) => problems.push(...plainProblems(`today.json ${a.id}.${i + 1}`, s.what)));
    for (const x of today.behaviour ?? []) if (!partIds.has(x.part)) problems.push(`today.json behaviour ${x.id}: ${x.part} is not a part.`);
    duplicateIds(today.behaviour ?? [], 'today.json behaviour', problems);
    // On the existing path today.json is built by parts.js merge; a hand-written one would skip the per-part Readers.
    if (ctx.progress?.path === 'existing' || exists(path.join(ctx.p.arch, 'data', 'reading-plan.json'))) {
      const parts = await sibling('parts.js');
      const plan = readJson(parts.files(ctx.p.project).plan);
      if (!plan) problems.push('today.json: there is no reading plan, so it was not built from per-part Readers. Go back to step 1.4.');
      else if (!String(today.note ?? '').startsWith('Merged by parts.js')) problems.push('today.json: not built by parts.js merge. Run: parts.js merge');
      else problems.push(...parts.mergeProblems(ctx.p.project));
    }
    for (const action of today.key_actions) {
      action.steps.forEach((s, i) => {
        if (!partIds.has(s.part)) problems.push(`${action.id} step ${i + 1}: ${s.part} is not a part.`);
        if (!(s.evidence ?? []).some((e) => e.type === 'code')) problems.push(`${action.id} step ${i + 1}: no file and line proves it.`);
      });
    }
    if (problems.length) return problems;
    const proof = await sibling('check_proof.js');
    return proof.checkProof(ctx.p.project, { only: ['today.json'] }).problems;
  },

  missing_listed(ctx) {
    printMissing(ctx.p, ctx.progress);
    return [];
  },

  topics_covered(ctx) {
    const problems = [];
    const data = loadData(ctx.p, problems);
    if (!data) return problems;
    const answers = new Map(data.owner_answers.map((a) => [a.id, a]));
    duplicateIds(data.owner_answers, 'owner_answers', problems);
    for (const [name, topic] of Object.entries(data.topics)) {
      const owner = ownerEvidenceIds(topic.evidence);
      for (const id of owner) if (!answers.has(id)) problems.push(`topic ${name}: ${id} is not in owner_answers.`);
      if (topic.status === 'from_code') {
        if (ctx.progress.path !== 'existing') problems.push(`topic ${name}: an idea has no code, so it cannot be answered from code.`);
        if (!topic.evidence.some((e) => e.type === 'code')) problems.push(`topic ${name}: marked from_code but cites no code.`);
      } else if (owner.length === 0) {
        problems.push(`topic ${name}: marked ${topic.status} but cites no owner answer. Only the owner can answer it or mark it unknown.`);
      }
    }
    problems.push(...clarityProblems(data));
    for (const [name, topic] of Object.entries(data.topics)) {
      if (topic.status === 'unknown') problems.push(...unknownProblems(`topic ${name}`, topic));
      if (name === 'decisions_that_must_stay' && topic.status !== 'unknown' && !(topic.items ?? []).length) {
        problems.push('topic decisions_that_must_stay: list each decision in items, with why it must stay.');
      }
    }
    const perRound = new Map();
    for (const a of data.owner_answers) perRound.set(a.round, (perRound.get(a.round) ?? 0) + 1);
    // A test run with a simulated owner asks everything in one round: the limit is for a real person's attention.
    for (const [round, count] of perRound) {
      if (!ctx.progress?.test_run && count > MAX_QUESTIONS_PER_ROUND) problems.push(`Round ${round} asked ${count} questions. The limit is ${MAX_QUESTIONS_PER_ROUND} per message.`);
    }
    return problems;
  },

  sorted(ctx) {
    const problems = [];
    const data = loadData(ctx.p, problems);
    if (!data) return problems;
    duplicateIds(data.facts, 'facts', problems);
    duplicateIds(data.open_questions, 'open_questions', problems);
    duplicateIds(data.wishes, 'wishes', problems);
    const open = data.open_questions.filter((q) => q.status === 'open');
    if (open.length) problems.push(`Still open, so ask the owner again or let the owner mark them unknown: ${open.map((q) => q.id).join(', ')}.`);
    for (const q of data.open_questions) {
      if (q.kind === 'conflict' && (q.sides ?? []).length < 2) problems.push(`${q.id}: a conflict needs both sides written down.`);
      if (q.status === 'resolved' && q.resolution?.type !== 'owner') problems.push(`${q.id}: resolved, but not by an owner answer.`);
      if (q.status === 'unknown' && !ownerEvidenceIds([q.resolution]).length) problems.push(`${q.id}: only the owner can mark it unknown; cite that answer in resolution.`);
      if (q.status === 'unknown') {
        if (typeof q.critical !== 'boolean') problems.push(`${q.id}: an unknown must say whether it is critical (critical: true or false).`);
        problems.push(...unknownProblems(q.id, q));
      }
    }
    return problems;
  },

  async problems_listed(ctx) {
    const problems = [];
    const data = loadData(ctx.p, problems);
    if (!data) return problems;
    problems.push(...(await catalogProblems(ctx.p, data, ctx.progress.path)));
    problems.push(...coverageProblems(data));
    duplicateIds(data.problems, 'problems', problems);
    for (const prob of data.problems) {
      if (prob.where.file && !exists(path.join(ctx.p.project, prob.where.file))) problems.push(`${prob.id}: ${prob.where.file} does not exist.`);
      if (ctx.progress.path === 'idea' && prob.where.file) problems.push(`${prob.id}: an idea has no files; use "area" instead.`);
    }
    return problems;
  },

  async proof(ctx) {
    const problems = [];
    loadData(ctx.p, problems);
    if (problems.length) return problems;
    const proof = await sibling('check_proof.js');
    problems.push(...proof.checkProof(ctx.p.project).problems);
    // A correction made in a part after the merge must reach today.json, which is what the owner reads.
    problems.push(...(await sibling('parts.js')).mergeProblems(ctx.p.project));
    if (problems.length) return problems;
    // Format first, then truth: every claim must be judged "supported" by a Verifier that did not write it.
    const verify = await sibling('verify_claims.js');
    return verify.verificationProblems(ctx.p.project);
  },

  async research_done(ctx) {
    const problems = [];
    const data = loadData(ctx.p, problems);
    if (!data) return problems;
    return await researchProblems(ctx.p, data);
  },

  async gaps_hunted(ctx) {
    const gaps = await sibling('gaps.js');
    const verify = await sibling('verify_claims.js');
    return gaps.gapProblems(ctx.p.project, { verificationProblems: verify.verificationProblems });
  },

  async summary_ready(ctx) {
    const problems = [];
    const data = loadData(ctx.p, problems);
    if (!data) return problems;
    const words = (data.summary ?? '').trim().split(/\s+/).filter(Boolean).length;
    if (words < SUMMARY_MIN_WORDS) problems.push(`The summary has ${words} words. Write at least ${SUMMARY_MIN_WORDS}.`);
    if (words > SUMMARY_MAX_WORDS) problems.push(`The summary has ${words} words. One page is at most ${SUMMARY_MAX_WORDS}.`);
    if (words < SUMMARY_MIN_WORDS || words > SUMMARY_MAX_WORDS) return problems;
    // The owner approves knowing how much is likely still hidden, in the script's words, not the AI's.
    const gaps = await sibling('gaps.js');
    if (gaps.loadRounds(ctx.p.project).length) {
      const { sentence } = gaps.estimate(ctx.p.project);
      if (!data.summary.includes(sentence)) problems.push(`The summary must include, word for word, the estimate from gaps.js estimate: "${sentence}"`);
    }
    // The summary is written after step 1.9, so it is a claim the Verifier has not yet seen. It must be checked here,
    // or the owner would be asked to approve a summary nobody verified.
    const verify = await sibling('verify_claims.js');
    return [...problems, ...verify.verificationProblems(ctx.p.project)];
  },

  approved(ctx) {
    const changes = approvalChanges(ctx.p, String(ctx.step.phase));
    if (changes === null) return ['Waiting for the owner to say yes in the chat.'];
    return changes.map((c) => `Approval no longer holds: ${c}.`);
  },
};

for (const step of FLOW.steps) {
  if (!CHECKS[step.check]) throw new Error(`flow.json step ${step.id} names an unknown check "${step.check}"`);
  for (const target of [step.next, step.on_fail, step.on_no].flatMap((t) => (t && typeof t === 'object' ? Object.values(t) : [t]))) {
    if (target && !target.startsWith('end-of-') && !stepById(target)) throw new Error(`flow.json step ${step.id} points to ${target}, which does not exist`);
  }
}

// ---------- commands ----------

function requireProgress(p) {
  const progress = loadProgress(p);
  if (!progress) {
    console.log('Phase 1 has not started here. Ask the owner whether anything is built, then run: runner.js init --path existing, or --path idea.');
    process.exit(1);
  }
  return progress;
}

function countCodeFiles(project) {
  let count = 0;
  const skip = new Set(['.git', 'node_modules', 'architecture', '.claude']);
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|jsx|ts|tsx|mjs|cjs|py|go|rs|rb|java|kt|php|cs|swift)$/.test(entry.name)) count += 1;
    }
  };
  walk(project);
  return count;
}

function init(p, args) {
  const choice = args.path;
  if (!['existing', 'idea'].includes(choice)) return fail('Use --path existing (something is built) or --path idea (nothing is built).');
  const progress = loadProgress(p);
  if (progress && progress.step !== '1.1') return fail(`Phase 1 already started here, at step ${progress.step}. Run: runner.js next`);
  const codeFiles = countCodeFiles(p.project);
  if (choice === 'idea' && codeFiles > 0) console.log(`Note: this folder has ${codeFiles} code files. Make sure the owner said nothing is built.`);
  if (choice === 'existing' && codeFiles === 0) return fail('This folder has no code files, so use --path idea, or run from the project folder (or pass --project DIR).');
  const fresh = { format: 1, path: choice, step: '1.1', tries: {}, blocked: null, history: [], ...(args['test-run'] ? { test_run: true } : {}) };
  if (!exists(p.data)) {
    writeJson(p.data, { project: path.basename(path.resolve(p.project)), owner_answers: [], topics: {}, reference_platforms: [], wishes: [], facts: [], open_questions: [], problems: [] });
  }
  fresh.step = pick(stepById('1.1').next, choice);
  saveProgress(p, fresh, 'init', `path ${choice}`);
  console.log(`Phase 1 started on the ${choice} path.`);
  return showNext(p, fresh);
}

function showNext(p, progress) {
  const changes = approvalChanges(p, '1');
  if (changes?.length) console.log(`WARNING: Phase 1 was approved, but ${changes.join('; ')}. The approval no longer holds; the owner must approve again.\n`);
  if (progress.blocked) {
    console.log(`STOP. Step ${progress.blocked.step} failed ${FLOW.max_tries} times. Tell the owner what failed and ask how to go on.`);
    console.log(`Last problems: ${progress.blocked.reason}`);
    console.log('Only the owner can continue, by running: runner.js resume --by NAME');
    return 1;
  }
  if (progress.step.startsWith('end-of-')) {
    console.log(`Phase ${progress.step.split('-').at(-1)} is approved. The next phase is not available in this version of the skill.`);
    return 0;
  }
  const step = stepById(progress.step);
  const phase = FLOW.phases.find((ph) => ph.phase === step.phase);
  console.log(`Step ${step.id}: ${step.title}`);
  console.log(`Who: ${step.who}`);
  console.log(`Do: ${step.do}`);
  if (step.writes.length) console.log(`Writes: ${step.writes.join(', ')}`);
  console.log(`Instructions: ${phase.reference}, section "Step ${step.id}"`);
  if (step.check === 'approved') console.log('Then stop and wait for the owner. Run approve only after the owner types yes, with their words in --said.');
  else console.log('When it is done, run: runner.js check');
  return 0;
}

async function runCheck(p, progress) {
  if (progress.blocked) return showNext(p, progress);
  if (progress.step.startsWith('end-of-')) return showNext(p, progress);
  const step = stepById(progress.step);
  const ctx = { p, progress, step };
  let problems;
  try {
    problems = await CHECKS[step.check](ctx);
  } catch (error) {
    problems = [`The check itself failed: ${error.message}`];
  }

  if (step.check === 'approved' && problems.length) {
    problems.forEach((x) => console.log(`WAIT  ${x}`));
    return 1;
  }
  if (problems.length === 0) {
    progress.tries[step.id] = 0;
    // Every passing step renders again, so the readable files never lag behind the data.
    await renderAll(p);
    const next = pick(step.next, progress.path);
    progress.step = next;
    saveProgress(p, progress, 'pass', step.id);
    console.log(`PASS  Step ${step.id}: ${step.title}`);
    return showNext(p, progress);
  }

  progress.tries[step.id] = (progress.tries[step.id] ?? 0) + 1;
  problems.forEach((x) => console.log(`FAIL  ${x}`));
  if (progress.tries[step.id] >= FLOW.max_tries) {
    progress.blocked = { step: step.id, reason: problems.slice(0, 3).join(' | ') };
    saveProgress(p, progress, 'blocked', `${problems.length} problems`);
    console.log('');
    return showNext(p, progress) || 1;
  }
  const back = pick(step.on_fail, progress.path) ?? step.id;
  progress.step = back;
  saveProgress(p, progress, 'fail', `${problems.length} problems`);
  console.log(`\nTry ${progress.tries[step.id]} of ${FLOW.max_tries} for step ${step.id}.${back !== step.id ? ` Back to step ${back}: ${stepById(back).title}.` : ' Fix the problems above, then run: runner.js check'}`);
  return 1;
}

function printMissing(p, progress) {
  const data = exists(p.data) ? readJson(p.data) : { topics: {}, open_questions: [] };
  const required = loadSchema('phase-1.json').properties.topics.required;
  const missing = required.filter((t) => !data.topics?.[t]);
  const open = (data.open_questions ?? []).filter((q) => q.status === 'open');
  if (missing.length === 0 && open.length === 0) {
    console.log('Nothing is missing. Every required topic is answered or marked unknown, and no question is open.');
    return;
  }
  if (missing.length) {
    console.log('Topics with no answer yet:');
    missing.forEach((t) => console.log(`  - ${t.replaceAll('_', ' ')}`));
    if (progress?.path === 'existing') console.log('First check whether the map, the scans or today.json already answer any of them; record those as from_code instead of asking.');
  }
  if (open.length) {
    console.log('Open questions to ask again:');
    open.forEach((q) => console.log(`  - ${q.id}: ${q.statement}`));
  }
  console.log(`Ask at most ${MAX_QUESTIONS_PER_ROUND} questions per message.`);
}

async function renderAll(p) {
  const render = await sibling('render.js');
  const written = render.renderPhase1(p.project);
  if (written.length) console.log(`Rendered: ${written.join(', ')}`);
  return render;
}

// Approval is the owner's typed answer in the chat (plan 1.4, decision D7). Claude records it with the owner's own words.
function ownerSaid(args, what) {
  const said = typeof args.said === 'string' ? args.said.trim() : '';
  if (!said) {
    console.log(`Refused: ${what} needs the owner's own words from the chat: --said "..."`);
    return null;
  }
  return said;
}

async function approve(p, progress, args) {
  const phase = args._[1];
  const meta = FLOW.phases.find((ph) => String(ph.phase) === phase);
  if (!meta) return fail(`Unknown phase "${phase}". Use: runner.js approve 1 --by NAME`);
  if (!args.by) return fail('Say who approves: --by NAME');
  const said = ownerSaid(args, `approving Phase ${phase}`);
  if (!said) return 1;
  if (progress.step !== meta.approval_step) return fail(`Phase ${phase} is at step ${progress.step}, not at its approval step ${meta.approval_step}. Finish the steps first.`);
  const recheck = FLOW.steps.filter((s) => s.phase === meta.phase && s.id !== meta.approval_step && !['path_chosen', 'missing_listed'].includes(s.check) && (!s.path || s.path === progress.path));
  for (const step of recheck) {
    const problems = await CHECKS[step.check]({ p, progress, step });
    if (problems.length) return fail(`Cannot approve: step ${step.id} no longer passes.\n${problems.map((x) => `  - ${x}`).join('\n')}`);
  }
  // Render once more and confirm it took, so the approval covers exactly what the owner reads.
  const render = await renderAll(p);
  const stale = render.checkRendered(p.project);
  if (stale.length) return fail(`Cannot approve: the readable files do not match the data.\n${stale.map((x) => `  - ${x}`).join('\n')}`);
  const approvals = loadApprovals(p);
  const files = Object.fromEntries(listArchFiles(p).map((f) => [f, sha(path.join(p.arch, f))]));
  approvals.phases[phase] = { by: args.by, said, at: now(), files };
  writeJson(p.approvals, approvals);
  progress.step = pick(stepById(meta.approval_step).next, progress.path);
  saveProgress(p, progress, 'approved', `phase ${phase} by ${args.by}`);
  console.log(`Phase ${phase} approved by ${args.by}. ${Object.keys(files).length} files are locked; changing any of them ends the approval.`);
  return 0;
}

async function reject(p, progress, args) {
  const step = stepById(progress.step);
  if (!step?.on_no) return fail(`Step ${progress.step} is not an approval step, so there is nothing to reject.`);
  if (!args.note) return fail('Record what the owner said is wrong: --note "TEXT"');
  progress.step = step.on_no;
  progress.tries[step.on_no] = 0;
  saveProgress(p, progress, 'owner said no', args.note);
  await renderAll(p);
  console.log(`Recorded: the owner said no ("${args.note}"). Fix it, then the proof and the summary are checked again.`);
  return showNext(p, progress);
}

async function resume(p, progress, args) {
  if (!progress.blocked) return fail('Nothing is blocked.');
  if (!args.by) return fail('Say who decides: --by NAME');
  if (!ownerSaid(args, 'resuming')) return 1;
  progress.tries[progress.blocked.step] = 0;
  progress.blocked = null;
  saveProgress(p, progress, 'resumed', `by ${args.by}`);
  return showNext(p, progress);
}

function status(p, progress) {
  console.log(`Path: ${progress.path}. Current step: ${progress.step}${progress.blocked ? ' (blocked, waiting for the owner)' : ''}.`);
  const approvals = loadApprovals(p).phases;
  for (const meta of FLOW.phases) {
    const changes = approvalChanges(p, String(meta.phase));
    if (changes === null) console.log(`Phase ${meta.phase} (${meta.name}): not approved.`);
    else if (changes.length) console.log(`Phase ${meta.phase} (${meta.name}): approved by ${approvals[meta.phase].by}, but no longer holds: ${changes.join('; ')}.`);
    else console.log(`Phase ${meta.phase} (${meta.name}): approved by ${approvals[meta.phase].by} on ${approvals[meta.phase].at}, unchanged since.`);
  }
  return 0;
}

function verify(p) {
  let broken = false;
  for (const meta of FLOW.phases) {
    const changes = approvalChanges(p, String(meta.phase));
    if (changes?.length) {
      broken = true;
      console.log(`Phase ${meta.phase}: ${changes.join('; ')}.`);
    }
  }
  console.log(broken ? 'An approval no longer holds.' : 'Every approval still holds.');
  return broken ? 1 : 0;
}

function fail(message) {
  console.log(message);
  return 1;
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const value = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[(i += 1)] : true;
      args[key] = value;
    } else args._.push(a);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const p = paths(path.resolve(typeof args.project === 'string' ? args.project : process.cwd()));
  const command = args._[0];
  switch (command) {
    case 'init': return init(p, args);
    case 'next': return showNext(p, requireProgress(p));
    case 'check': return runCheck(p, requireProgress(p));
    case 'missing': printMissing(p, loadProgress(p)); return 0;
    case 'status': return status(p, requireProgress(p));
    case 'approve': return approve(p, requireProgress(p), args);
    case 'reject': return reject(p, requireProgress(p), args);
    case 'resume': return resume(p, requireProgress(p), args);
    case 'verify': return verify(p);
    default:
      console.log('Commands: init, next, check, missing, status, reject, approve, resume, verify. See the top of runner.js.');
      return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code ?? 0), (error) => {
    console.log(`runner.js stopped: ${error.message}`);
    process.exit(1);
  });
}
