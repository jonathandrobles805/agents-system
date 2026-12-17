#!/usr/bin/env node
// Checks the zi-platform build against PLAN.md. Run it after every file.
//
//   node tools/check_skill.js              check the build so far
//   node tools/check_skill.js --final      also require every planned file (Stage 6)
//   node tools/check_skill.js --self-test  prove that it catches bad builds
//   node tools/check_skill.js --fingerprint  print the plan's fingerprint
//
// Exit code: 0 = pass, 1 = problems found.
// It proves that records and answers exist. It cannot judge whether an answer is wise.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const QUESTIONS = ['need', 'then_what', 'fit', 'later', 'undo', 'simpler'];

// An answer this short cannot name a real part and say something about it.
const MIN_ANSWER_WORDS = 5;

// Limits from Anthropic's skill authoring best practices (PLAN.md section 11).
const MAX_SKILL_LINES = 500;
const MAX_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;
const CONTENTS_NEEDED_ABOVE_LINES = 100;
const MIN_EVALS = 3;

const read = (file) => fs.readFileSync(file, 'utf8');

function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full, base);
    return [path.relative(base, full).split(path.sep).join('/')];
  });
}

function section(plan, number) {
  const start = plan.search(new RegExp(`^## ${number}\\. `, 'm'));
  if (start < 0) return '';
  const rest = plan.slice(start + 3);
  const end = rest.search(/^## \d+\. /m);
  return end < 0 ? rest : rest.slice(0, end);
}

// Ticked boxes and the current stage are progress, so they do not change the fingerprint.
function fingerprint(plan) {
  const fixed = plan
    .replace(/\r\n/g, '\n')
    .replace(/^- \[[ xX]\]/gm, '- [ ]')
    .replace(/^Current stage:.*$/m, 'Current stage:');
  return crypto.createHash('sha256').update(fixed).digest('hex');
}

function parsePlan(plan) {
  const stages = new Map();
  for (const block of section(plan, 10).split(/^### Stage /m).slice(1)) {
    const stage = Number(block.match(/^\d+/)?.[0]);
    for (const m of block.matchAll(/^- \[[ xX]\] `([^`]+)`$/gm)) stages.set(m[1], stage);
  }
  const lastChange = [...section(plan, 13).matchAll(/^\| (\d+\.\d+) \|.*\| ([^|]*) \|$/gm)].at(-1);
  return {
    stages,
    rules: new Set([...section(plan, 3).matchAll(/^\| (R\d+) \|/gm)].map((m) => m[1])),
    version: plan.match(/^Version: (.+)$/m)?.[1].trim(),
    approved: /^Status: Approved$/m.test(plan) && /^Approved by: \S/m.test(plan),
    currentStage: Number(plan.match(/^Current stage: \**(\d+)/m)?.[1]),
    lastChange: lastChange && { version: lastChange[1], approvedBy: lastChange[2].trim() },
  };
}

function checkPlan(plan, text, record, problems) {
  if (!plan.approved) problems.push('PLAN.md: the owner has not approved it.');
  if (!plan.currentStage) problems.push('PLAN.md: no "Current stage" found in section 10.');
  if (!plan.stages.size) problems.push('PLAN.md: no planned files found in section 10.');
  if (!plan.rules.size) problems.push('PLAN.md: no rules found in section 3.');
  if (plan.lastChange?.version !== plan.version) {
    problems.push(`PLAN.md: version ${plan.version} has no entry at the end of the change log.`);
  } else if (!plan.lastChange.approvedBy) {
    problems.push(`PLAN.md: version ${plan.version} has no approver in the change log.`);
  }
  if (record.plan?.version !== plan.version) {
    problems.push(`build-record.json: made for plan ${record.plan?.version}, but the plan is ${plan.version}.`);
  }
  if (record.plan?.fingerprint !== fingerprint(text)) {
    problems.push('PLAN.md: the text changed since it was approved. Undo it, or get a new version approved.');
  }
}

function checkRecord(file, entry, plan, problems) {
  if (!entry) {
    problems.push(`${file}: no entry in build-record.json. Fill it in before writing the file.`);
    return;
  }
  if (!Array.isArray(entry.rules) || entry.rules.length === 0) {
    problems.push(`${file}: the record names no rules. List the rules it serves, such as R30.`);
  } else {
    for (const rule of entry.rules) {
      if (!plan.rules.has(rule)) problems.push(`${file}: ${rule} is not a rule in PLAN.md section 3.`);
    }
  }
  for (const question of QUESTIONS) {
    const answer = String(entry.six_questions?.[question] ?? '').trim();
    if (!answer) problems.push(`${file}: the "${question}" question has no answer.`);
    else if (answer.split(/\s+/).length < MIN_ANSWER_WORDS) {
      problems.push(`${file}: the "${question}" answer is too short to name a real part or reason: "${answer}".`);
    }
  }
  if (!String(entry.tested_by ?? '').trim()) problems.push(`${file}: the record does not say how it is tested.`);
}

function checkContent(skillDir, file, problems) {
  const full = path.join(skillDir, file);
  const text = read(full);
  if (!text.trim()) problems.push(`${file}: the file is empty.`);
  if (file.endsWith('.json')) {
    try {
      JSON.parse(text);
    } catch (error) {
      problems.push(`${file}: not valid JSON. ${error.message}`);
    }
  }
  if (file.endsWith('.js')) {
    const result = spawnSync(process.execPath, ['--check', full], { encoding: 'utf8' });
    if (result.status !== 0) problems.push(`${file}: does not parse. ${result.stderr.trim().split('\n').at(0)}`);
  }
  if (/\b(scripts|references|schemas|agents|templates|evals)\\\w/.test(text)) {
    problems.push(`${file}: uses a backslash in a path. Use forward slashes.`);
  }
  if (file.startsWith('references/')) {
    const lines = text.split('\n').length;
    if (lines > CONTENTS_NEEDED_ABOVE_LINES && !/^## Contents$/m.test(text)) {
      problems.push(`${file}: ${lines} lines and no "## Contents" section.`);
    }
  }
}

function checkSkillMd(skillDir, files, problems) {
  if (!files.includes('SKILL.md')) return;
  const text = read(path.join(skillDir, 'SKILL.md'));
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    problems.push('SKILL.md: must start with a --- block that holds the name and description.');
    return;
  }
  const [, header, body] = match;
  const name = header.match(/^name:\s*(.+)$/m)?.[1].trim() ?? '';
  const description = header.match(/^description:\s*(.+)$/m)?.[1].trim().replace(/^"(.*)"$/, '$1') ?? '';
  if (!/^[a-z0-9-]+$/.test(name) || name.length > MAX_NAME_LENGTH || /claude|anthropic/.test(name)) {
    problems.push(`SKILL.md: the name "${name}" breaks the naming rules in PLAN.md section 11.`);
  }
  if (!description || /^[>|]/.test(description)) {
    problems.push('SKILL.md: the description is missing. Write it on one line.');
  } else if (description.length > MAX_DESCRIPTION_LENGTH) {
    problems.push(`SKILL.md: the description has ${description.length} characters. The limit is ${MAX_DESCRIPTION_LENGTH}.`);
  }
  const lines = body.split('\n').length;
  if (lines >= MAX_SKILL_LINES) problems.push(`SKILL.md: the body has ${lines} lines. It must be under ${MAX_SKILL_LINES}.`);
  for (const file of files.filter((f) => /^(references|agents)\//.test(f))) {
    if (!body.includes(`(${file})`)) problems.push(`SKILL.md: does not link directly to ${file}.`);
  }
}

export function check(root, { final = false } = {}) {
  const problems = [];
  const planFile = path.join(root, 'PLAN.md');
  const recordFile = path.join(root, 'tools', 'build-record.json');
  const skillDir = path.join(root, 'zi-platform');
  for (const file of [planFile, recordFile]) {
    if (!fs.existsSync(file)) return { problems: [`${path.relative(root, file)}: not found.`], files: [] };
  }
  let record;
  try {
    record = JSON.parse(read(recordFile));
  } catch (error) {
    return { problems: [`build-record.json: not valid JSON. ${error.message}`], files: [] };
  }
  const text = read(planFile);
  const plan = parsePlan(text);
  const entries = record.files ?? {};
  const files = listFiles(skillDir).sort();

  checkPlan(plan, text, record, problems);
  for (const file of files) {
    const stage = plan.stages.get(file);
    if (stage === undefined) {
      problems.push(`${file}: not in the plan. Remove it, or get a plan change approved.`);
      continue;
    }
    if (stage > plan.currentStage) problems.push(`${file}: belongs to Stage ${stage}, but the current stage is ${plan.currentStage}.`);
    checkRecord(file, entries[file], plan, problems);
    checkContent(skillDir, file, problems);
  }
  for (const file of Object.keys(entries)) {
    if (!plan.stages.has(file)) problems.push(`build-record.json: ${file} is not a planned file.`);
  }
  const waiting = files.filter((file) => entries[file] && !String(entries[file].owner_yes ?? '').trim());
  if (waiting.length > 1) {
    problems.push(`One file at a time: ${waiting.join(', ')} are all waiting for the owner's yes.`);
  }
  checkSkillMd(skillDir, files, problems);
  if (final) {
    for (const file of plan.stages.keys()) if (!files.includes(file)) problems.push(`${file}: planned but not built.`);
    for (const file of waiting) problems.push(`${file}: still waiting for the owner's yes.`);
    if (files.filter((f) => f.startsWith('evals/')).length < MIN_EVALS) problems.push(`evals/: fewer than ${MIN_EVALS} tests.`);
  }
  return { problems, files, waiting, planned: plan.stages.size };
}

// Each case starts from a copy of a good build, breaks one thing, and names the message it must cause.
function selfTest(root) {
  const good = {
    rules: ['R30'],
    six_questions: Object.fromEntries(QUESTIONS.map((q) => [q, 'A real answer that names runner.js and why'])),
    tested_by: 'self-test',
    owner_yes: 'yes',
  };
  const edit = (dir, file, change) => {
    const full = path.join(dir, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, change(fs.existsSync(full) ? read(full) : ''));
  };
  const editRecord = (dir, change) => edit(dir, 'tools/build-record.json', (text) => {
    const record = JSON.parse(text);
    change(record);
    return JSON.stringify(record);
  });
  // Moves the copy to a stage without touching its fingerprint, so later files can be tested.
  const atStage = (dir, stage) => edit(dir, 'PLAN.md', (t) => t.replace(/^Current stage:.*$/m, `Current stage: **${stage}**`));
  const addFile = (dir, file, content, changes = {}) => {
    edit(dir, `zi-platform/${file}`, () => content);
    editRecord(dir, (r) => { r.files[file] = { ...structuredClone(good), ...changes }; });
  };
  const skill = (name, description, body) => `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`;

  const cases = [
    ['a good build passes', () => {}, null],
    ['a good SKILL.md passes', (d) => { atStage(d, 2); addFile(d, 'SKILL.md', skill('zi-platform', 'Designs platforms.', 'Run it.')); }, null],
    ['ticking a box passes', (d) => edit(d, 'PLAN.md', (t) => t.replace('- [ ]', '- [x]')), null],
    ['a file that is not in the plan', (d) => edit(d, 'zi-platform/extra.md', () => 'x'), 'not in the plan'],
    ['a file from a later stage', (d) => addFile(d, 'scripts/validate.js', 'export {};\n'), 'belongs to Stage 4'],
    ['a file with no record', (d) => edit(d, 'zi-platform/evals/existing-project.json', () => '{}'), 'no entry in build-record'],
    ['a blank second-order answer', (d) => addFile(d, 'evals/existing-project.json', '{}', { six_questions: { ...good.six_questions, then_what: ' ' } }), '"then_what" question has no answer'],
    ['a lazy second-order answer', (d) => addFile(d, 'evals/existing-project.json', '{}', { six_questions: { ...good.six_questions, later: 'It scales' } }), 'too short'],
    ['no rules named', (d) => addFile(d, 'evals/existing-project.json', '{}', { rules: [] }), 'names no rules'],
    ['a rule that does not exist', (d) => addFile(d, 'evals/existing-project.json', '{}', { rules: ['R99'] }), 'R99 is not a rule'],
    ['two files waiting for the owner', (d) => { addFile(d, 'evals/existing-project.json', '{}', { owner_yes: '' }); addFile(d, 'evals/broken-architecture.json', '{}', { owner_yes: '' }); }, 'One file at a time'],
    ['the plan changed quietly', (d) => edit(d, 'PLAN.md', (t) => t.replace('Optimize the entire system', 'Optimize some of the system')), 'changed since it was approved'],
    ['a new version with no change log entry', (d) => edit(d, 'PLAN.md', (t) => t.replace(/^Version: .*$/m, 'Version: 9.9')), 'no entry at the end of the change log'],
    ['a plan that is not approved', (d) => edit(d, 'PLAN.md', (t) => t.replace('Status: Approved', 'Status: Draft')), 'has not approved'],
    ['broken JSON', (d) => addFile(d, 'evals/existing-project.json', '{'), 'not valid JSON'],
    ['a script that does not parse', (d) => { atStage(d, 2); addFile(d, 'scripts/runner.js', 'const = ;'); }, 'does not parse'],
    ['a reserved skill name', (d) => { atStage(d, 2); addFile(d, 'SKILL.md', skill('claude-helper', 'Text.', 'x')); }, 'breaks the naming rules'],
    ['a description that is too long', (d) => { atStage(d, 2); addFile(d, 'SKILL.md', skill('zi-platform', 'x'.repeat(1025), 'x')); }, 'has 1025 characters'],
    ['a SKILL.md that is too long', (d) => { atStage(d, 2); addFile(d, 'SKILL.md', skill('zi-platform', 'Text.', 'x\n'.repeat(500))); }, 'must be under 500'],
    ['a reference that is not linked', (d) => { atStage(d, 2); addFile(d, 'SKILL.md', skill('zi-platform', 'Text.', 'x')); addFile(d, 'agents/reader.md', 'x'); }, 'does not link directly to agents/reader.md'],
    ['a long reference with no contents', (d) => { atStage(d, 2); addFile(d, 'references/phase-1-discover.md', 'x\n'.repeat(120)); }, 'no "## Contents"'],
    ['a backslash path', (d) => { atStage(d, 2); addFile(d, 'agents/reader.md', 'See scripts\\runner.js'); }, 'forward slashes'],
    ['missing files in the final check', () => {}, 'planned but not built', { final: true }],
  ];

  let failed = 0;
  for (const [label, breakIt, expected, options] of cases) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-skill-'));
    try {
      fs.mkdirSync(path.join(dir, 'tools'));
      const plan = read(path.join(root, 'PLAN.md'));
      fs.writeFileSync(path.join(dir, 'PLAN.md'), plan);
      const record = { plan: { version: parsePlan(plan).version, fingerprint: fingerprint(plan) }, files: {} };
      fs.writeFileSync(path.join(dir, 'tools', 'build-record.json'), JSON.stringify(record));
      atStage(dir, 1);
      addFile(dir, 'evals/idea-only.json', '{}');
      breakIt(dir);
      const { problems } = check(dir, options);
      const ok = expected === null ? problems.length === 0 : problems.some((p) => p.includes(expected));
      if (!ok) failed += 1;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${expected === null ? '' : 'catches '}${label}`);
      if (!ok) console.log(`      expected ${expected ?? 'no problems'}, got: ${problems.join(' | ') || 'no problems'}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(`\n${cases.length - failed} of ${cases.length} self-tests passed.`);
  return failed === 0;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const unknown = args.filter((a) => !['--final', '--self-test', '--fingerprint'].includes(a));
if (unknown.length) {
  console.error(`Unknown option: ${unknown.join(', ')}. Use --final, --self-test or --fingerprint.`);
  process.exit(1);
} else if (args.includes('--fingerprint')) {
  console.log(fingerprint(read(path.join(root, 'PLAN.md'))));
} else if (args.includes('--self-test')) {
  process.exit(selfTest(root) ? 0 : 1);
} else {
  const { problems, files, waiting = [], planned = 0 } = check(root, { final: args.includes('--final') });
  for (const problem of problems) console.log(`FAIL  ${problem}`);
  console.log(`${problems.length ? 'FAILED' : 'PASSED'}: ${files.length} of ${planned} files built, ${problems.length} problems.`);
  if (waiting.length) console.log(`Waiting for the owner's yes: ${waiting.join(', ')}`);
  process.exit(problems.length ? 1 : 0);
}
