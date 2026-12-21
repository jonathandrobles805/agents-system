#!/usr/bin/env node
// parts.js: split the code into parts so that each gets its own Reader (step 1.4), check what each Reader wrote
// (step 1.4b), and merge the parts into architecture/today.json (step 1.4c).
//
//   node parts.js propose     write architecture/data/reading-plan.json from map.json (edit it if a split is wrong)
//   node parts.js status      list the parts, and which have a Reader's file
//   node parts.js check ID    check one part's Reader file, without using one of the step's tries
//   node parts.js merge       build architecture/today.json from the parts and the workflow file
//
// Every command takes --project DIR (default: the current folder).
//
// Why per part: one Reader for a large project reads the main path well and skims the rest. A Reader that owns a
// small part, and must answer the same four questions for it, cannot skip the corners where failures hide.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { behaviourScopeProblems, effectProblems, plainProblems } from './scope.js';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// A part over 120 files is split by its next folder level: one Reader cannot read more with care in one context.
const MAX_PART_FILES = 120;
// A folder under 6 files joins its parent's part, so tiny folders do not each cost a Reader.
const MIN_PART_FILES = 6;
// More than 30 parts means 30 Readers; past that the cost grows faster than what is found. The owner can raise it.
const MAX_PARTS = 30;

// Files every part must account for: code, schemas, queries and the files that build and deploy the system.
// Markdown, locale JSON and images are optional to read.
const MUST_READ = new Set(['javascript', 'typescript', 'python', 'go', 'rust', 'ruby', 'java', 'php', 'sql', 'prisma', 'yaml', 'docker', 'toml', 'shell', 'terraform']);
export const BEHAVIOUR_KINDS = ['outside_call_failure', 'fakeable_input', 'surviving_state', 'never_deleted'];
export const WORKFLOWS_FILE = 'WORKFLOWS.json';

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function files(project) {
  const a = path.join(project, 'architecture');
  return { map: path.join(a, 'map.json'), plan: path.join(a, 'data', 'reading-plan.json'), dir: path.join(a, 'data', 'areas'), today: path.join(a, 'today.json'), notes: path.join(a, 'data', 'reader-notes.json') };
}

export const mustRead = (f) => MUST_READ.has(f.language) && !f.not_read;
const slug = (dir) => (dir === '' ? 'root' : dir.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) || 'root';

// ---------- propose ----------

export function propose(map) {
  const all = map.files.filter(mustRead).map((f) => f.path);
  // Split any group that is too large by its next folder level. Files directly in the folder stay together.
  const split = (dir, list, max) => {
    if (list.length <= max) return [{ dir, files: list }];
    const here = [];
    const below = new Map();
    for (const f of list) {
      const rest = dir ? f.slice(dir.length + 1) : f;
      const i = rest.indexOf('/');
      if (i < 0) here.push(f);
      else {
        const sub = dir ? `${dir}/${rest.slice(0, i)}` : rest.slice(0, i);
        if (!below.has(sub)) below.set(sub, []);
        below.get(sub).push(f);
      }
    }
    if (!below.size) return [{ dir, files: list }];
    const out = [];
    for (const [sub, l] of below) {
      if (l.length < MIN_PART_FILES) here.push(...l);
      else out.push(...split(sub, l, max));
    }
    if (here.length) out.push({ dir: dir || '', files: here, rest: true });
    return out;
  };
  // Then pack neighbouring folders with the same parent into one part while they fit, so that many small route
  // folders become a few Readers. If that still leaves too many parts, allow larger parts and try again.
  const pack = (groups, max) => {
    const byParent = new Map();
    for (const g of groups) {
      const parent = g.rest ? g.dir : g.dir.split('/').slice(0, -1).join('/');
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent).push(g);
    }
    const out = [];
    for (const [parent, list] of byParent) {
      let current = null;
      for (const g of list.sort((x, y) => x.dir.localeCompare(y.dir))) {
        if (current && current.files.length + g.files.length <= max) {
          current.files.push(...g.files);
          current.dirs.push(g.dir);
        } else {
          current = { dir: g.dir, dirs: [g.dir], files: [...g.files], rest: g.rest, parent };
          out.push(current);
        }
      }
    }
    for (const g of out) if (g.dirs.length > 1) Object.assign(g, { dir: g.parent, rest: false, packed: g.dirs });
    return out;
  };
  let max = MAX_PART_FILES;
  let groups = pack(split('', all, max), max);
  while (groups.length > MAX_PARTS && max < all.length) {
    max = Math.ceil(max * 1.25);
    groups = pack(split('', all, max), max);
  }
  const used = new Set();
  return {
    about: 'One part per Reader. Every file the map marks as code, schema or build config is in exactly one part. Edit names, merge or split parts if the split does not follow how the system works; then run runner.js check.',
    max_parts: MAX_PARTS,
    parts: groups.map((g) => {
      // A packed part is named by the folders in it (up to three), so its id says what a Reader will find there.
      const short = g.packed ? g.packed.map((d) => (d === g.dir ? 'base' : d.split('/').pop())) : [];
      const label = g.packed ? `${g.dir}-${short.slice(0, 3).join('-')}${short.length > 3 ? '-more' : ''}` : g.dir;
      let id = `AREA-${slug(label)}${g.rest ? '-rest' : ''}`;
      for (let n = 2; used.has(id); n += 1) id = `AREA-${slug(g.dir)}-${n}`;
      used.add(id);
      const name = g.packed ? `${g.packed.map((d) => d.split('/').pop() || 'root').join(', ')} (in ${g.dir || 'the root'})` : g.dir ? `${g.dir}${g.rest ? ' (files not in a sub-part)' : ''}` : 'Project root';
      return { id, name, files: g.files.sort() };
    }),
  };
}

// ---------- checks ----------

export function planProblems(project) {
  const f = files(project);
  const map = readJson(f.map);
  const plan = readJson(f.plan);
  if (!map) return ['architecture/map.json is missing. Run step 1.2 first.'];
  if (!plan) return ['architecture/data/reading-plan.json is missing. Run: parts.js propose'];
  const problems = [];
  const owner = new Map();
  const ids = new Set();
  for (const part of plan.parts ?? []) {
    if (!/^AREA-[a-z0-9-]+$/.test(part.id ?? '')) problems.push(`reading-plan.json: "${part.id}" is not a part id like AREA-src-lib.`);
    if (ids.has(part.id)) problems.push(`reading-plan.json: ${part.id} is listed twice.`);
    ids.add(part.id);
    if (!(part.files ?? []).length) problems.push(`reading-plan.json: ${part.id} has no files.`);
    for (const file of part.files ?? []) {
      if (owner.has(file)) problems.push(`reading-plan.json: ${file} is in both ${owner.get(file)} and ${part.id}. Each file belongs to one part.`);
      owner.set(file, part.id);
    }
  }
  const known = new Set(map.files.map((x) => x.path));
  for (const file of owner.keys()) if (!known.has(file)) problems.push(`reading-plan.json: ${file} is not in the map.`);
  const missing = map.files.filter(mustRead).map((x) => x.path).filter((x) => !owner.has(x));
  if (missing.length) problems.push(`reading-plan.json: ${missing.length} code or build files are in no part, for example ${missing.slice(0, 5).join(', ')}.`);
  const limit = plan.max_parts ?? MAX_PARTS;
  if ((plan.parts ?? []).length > limit) problems.push(`reading-plan.json: ${plan.parts.length} parts, more than ${limit}. Merge related parts, or raise max_parts with the owner's agreement.`);
  return problems;
}

// What one Reader wrote for its part. The schema is checked by the runner; this checks what the schema cannot.
export function areaProblems(project, part, area) {
  const problems = [];
  const label = `areas/${part.id}.json`;
  if (area.area !== part.id) problems.push(`${label}: "area" says ${area.area}, not ${part.id}.`);
  const accounted = new Set([...(area.files_read ?? []), ...(area.files_skipped ?? []).map((s) => s.file)]);
  const unread = part.files.filter((file) => !accounted.has(file));
  if (unread.length) problems.push(`${label}: ${unread.length} of the part's files are neither read nor skipped with a reason, for example ${unread.slice(0, 4).join(', ')}.`);
  const own = new Set((area.parts ?? []).map((x) => x.id));
  for (const kind of BEHAVIOUR_KINDS) {
    if (!(area.behaviour ?? []).some((b) => b.kind === kind)) {
      problems.push(`${label}: no answer for "${kind.replaceAll('_', ' ')}". Answer it, or add one item with "none": true that says why there is none, with proof.`);
    }
  }
  const ids = new Set();
  for (const b of area.behaviour ?? []) {
    if (ids.has(b.id)) problems.push(`${label}: ${b.id} is used twice.`);
    ids.add(b.id);
    if (!own.has(b.part)) problems.push(`${label}: ${b.id} is about ${b.part}, which this part does not list in "parts".`);
    if (!(b.evidence ?? []).some((e) => e.type === 'code')) problems.push(`${label}: ${b.id} has no file and line as proof.`);
    problems.push(...behaviourScopeProblems(project, b, part.files).map((x) => `${label}: ${x}`));
  }
  problems.push(...effectProblems(area.effects, area.behaviour).map((x) => `${label}: ${x}`));
  for (const x of area.effects ?? []) if (!own.has(x.part)) problems.push(`${label}: ${x.id} is about ${x.part}, which this part does not list in "parts".`);
  for (const x of area.parts ?? []) problems.push(...plainProblems(`${label}: ${x.id} name`, x.name), ...plainProblems(`${label}: ${x.id} job`, x.job));
  for (const x of area.connections ?? []) problems.push(...plainProblems(`${label}: ${x.from} -> ${x.to}`, x.what));
  for (const x of area.hosting ?? []) problems.push(...plainProblems(`${label}: hosting`, x.what));
  return problems;
}

// ---------- merge ----------

// Dependencies come from the map, not from a Reader: the map already knows each package's line and its importers.
function dependencies(project, map) {
  const lineOf = (file, line) => {
    try {
      return fs.readFileSync(path.join(project, file), 'utf8').split('\n')[line - 1]?.trim() ?? '';
    } catch {
      return '';
    }
  };
  const health = new Map((readJson(path.join(project, 'architecture', 'data', 'dependency-health.json'))?.packages ?? []).map((h) => [h.key, h]));
  const firstImport = new Map();
  for (const f of map.files) {
    for (const i of f.imports ?? []) if (i.package && !firstImport.has(i.package)) firstImport.set(i.package, { file: f.path, line: i.line });
  }
  return map.packages.map((p) => {
    const evidence = [];
    const declared = lineOf(p.file, p.line);
    if (declared.length >= 6) evidence.push({ type: 'code', file: p.file, line: p.line, quote: declared });
    const use = firstImport.get(p.name);
    if (p.imported && use) {
      const text = lineOf(use.file, use.line);
      if (text.length >= 6) evidence.push({ type: 'code', file: use.file, line: use.line, quote: text });
    }
    const h = health.get(`${p.file}#${p.name}`);
    const healthField = h ? { health: { status: h.status, reason: h.reason, ...(h.latest ? { latest: String(h.latest) } : {}), ...(h.last_publish ? { last_publish: String(h.last_publish) } : {}), ...(h.evidence ? { evidence: h.evidence } : {}) } } : {};
    return { name: p.name, ...(p.version ? { version: String(p.version) } : {}), imported: p.imported ?? null, ...(evidence.length ? { evidence } : {}), ...healthField };
  });
}

// A note is a sentence (ask_owner) or an object (guesses, conflicts, problems seen). Spreading a string would turn
// it into one key per letter, so a sentence is kept whole under "text".
const note = (n, from) => (typeof n === 'string' ? { text: n, from } : { ...n, from });

// What today.json must hold, built from the parts and the workflows. runner.js compares it with the file, so a
// sentence changed after the merge cannot be shown with a verdict it never earned.
export function buildToday(project) {
  const f = files(project);
  const map = readJson(f.map);
  const plan = readJson(f.plan);
  const workflows = readJson(path.join(f.dir, WORKFLOWS_FILE));
  if (!map || !plan) throw new Error('map.json or reading-plan.json is missing.');
  if (!workflows) throw new Error(`architecture/data/areas/${WORKFLOWS_FILE} is missing. The workflow Reader writes it (step 1.4c).`);
  const parts = new Map();
  const connections = [];
  const data = new Map();
  const hosting = [];
  const behaviour = [];
  const effects = [];
  const notes = { guesses: [], conflicts: [], problems_seen: [], ask_owner: [] };
  for (const part of plan.parts) {
    const area = readJson(path.join(f.dir, `${part.id}.json`));
    if (!area) throw new Error(`architecture/data/areas/${part.id}.json is missing.`);
    // The same store or outside service is often listed by several parts. Keep one, with every part's proof.
    for (const p of area.parts) {
      const seen = parts.get(p.id);
      if (!seen) parts.set(p.id, { ...p, evidence: [...(p.evidence ?? [])] });
      else seen.evidence.push(...(p.evidence ?? []).filter((e) => !seen.evidence.some((x) => JSON.stringify(x) === JSON.stringify(e))));
    }
    connections.push(...area.connections);
    for (const d of area.data) if (!data.has(`${d.store}/${d.name}`)) data.set(`${d.store}/${d.name}`, d);
    hosting.push(...area.hosting);
    behaviour.push(...area.behaviour);
    effects.push(...(area.effects ?? []));
    for (const key of Object.keys(notes)) notes[key].push(...(area.notes?.[key] ?? []).map((n) => note(n, part.id)));
  }
  for (const key of Object.keys(notes)) notes[key].push(...(workflows.notes?.[key] ?? []).map((n) => note(n, 'workflows')));
  const today = {
    kind: 'today',
    project: path.basename(path.resolve(project)),
    note: `Merged by parts.js from ${plan.parts.length} parts, each read by its own Reader, and the workflow Reader.`,
    parts: [...parts.values()],
    connections,
    data: [...data.values()],
    dependencies: dependencies(project, map),
    hosting,
    key_actions: workflows.key_actions ?? [],
    workflows_absent: workflows.workflows_absent ?? [],
    behaviour,
    effects,
  };
  return { today, notes };
}

export function mergeProblems(project) {
  const f = files(project);
  if (!readJson(f.plan) || !readJson(f.today)) return [];
  try {
    return JSON.stringify(readJson(f.today)) === JSON.stringify(JSON.parse(JSON.stringify(buildToday(project).today))) ? [] : ['today.json does not match the parts it was built from. Correct the file in architecture/data/areas/, then run: parts.js merge'];
  } catch (error) {
    return [`today.json cannot be compared with its parts: ${error.message}`];
  }
}

export function merge(project) {
  const { today, notes } = buildToday(project);
  writeJson(files(project).today, today);
  writeJson(files(project).notes, notes);
  return today;
}

// ---------- one part's check ----------

async function checkOne(project, id) {
  const f = files(project);
  const plan = readJson(f.plan);
  const part = plan?.parts.find((x) => x.id === id);
  if (!part) return console.log(`No part "${id}" in reading-plan.json.`), 1;
  const file = path.join(f.dir, `${id}.json`);
  if (!fs.existsSync(file)) return console.log(`areas/${id}.json does not exist yet.`), 1;
  let area;
  try {
    area = readJson(file);
  } catch (error) {
    return console.log(`areas/${id}.json is not valid JSON: ${error.message}`), 1;
  }
  const { validate } = await import('./runner.js');
  const { checkProof } = await import('./check_proof.js');
  const errors = validate('area.json', area, `areas/${id}.json`);
  const problems = errors.length ? errors : [...areaProblems(project, part, area), ...checkProof(project, { only: [`areas/${id}.json`] }).problems];
  problems.forEach((x) => console.log(`FAIL  ${x}`));
  console.log(problems.length ? `${problems.length} problems in areas/${id}.json.` : `PASS  areas/${id}.json`);
  return problems.length ? 1 : 0;
}

// ---------- command line ----------

async function main(argv) {
  const [command] = argv;
  const i = argv.indexOf('--project');
  const project = path.resolve(i >= 0 ? argv[i + 1] : '.');
  const f = files(project);
  if (command === 'propose') {
    const map = readJson(f.map);
    if (!map) return console.log('architecture/map.json is missing. Run step 1.2 first.'), 1;
    if (fs.existsSync(f.plan) && !argv.includes('--force')) return console.log('reading-plan.json already exists. Edit it, or run propose --force to start over.'), 1;
    const plan = propose(map);
    writeJson(f.plan, plan);
    for (const p of plan.parts) console.log(`${p.id}: ${p.files.length} files`);
    console.log(`${plan.parts.length} parts written to architecture/data/reading-plan.json.${plan.parts.length > MAX_PARTS ? ` That is more than ${MAX_PARTS}: merge related parts.` : ''}`);
    return 0;
  }
  if (command === 'status') {
    const plan = readJson(f.plan);
    if (!plan) return console.log('No reading plan yet. Run: parts.js propose'), 1;
    for (const p of plan.parts) console.log(`${fs.existsSync(path.join(f.dir, `${p.id}.json`)) ? 'READ   ' : 'WAITING'} ${p.id} (${p.files.length} files)`);
    console.log(`${fs.existsSync(path.join(f.dir, WORKFLOWS_FILE)) ? 'READ   ' : 'WAITING'} workflows (${WORKFLOWS_FILE})`);
    return 0;
  }
  if (command === 'check') {
    // Readers run side by side; each checks its own file here, so their fixes do not use up runner.js tries.
    return checkOne(project, argv[1]);
  }
  if (command === 'merge') {
    try {
      const today = merge(project);
      console.log(`today.json written: ${today.parts.length} parts, ${today.connections.length} connections, ${today.data.length} data stores, ${today.behaviour.length} behaviour answers, ${today.key_actions.length} workflows.`);
      return 0;
    } catch (error) {
      console.log(error.message);
      return 1;
    }
  }
  console.log('Use: parts.js propose | status | merge [--project DIR]');
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
export { SKILL_DIR };
