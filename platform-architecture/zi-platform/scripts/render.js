#!/usr/bin/env node
// render.js: turns the checked data into the .md files people read. Nobody edits those files by hand (decision D4,
// rule R9): change the data, then render again.
//
//   node render.js phase-1    write the Phase 1 files that have data (the current folder, or --project DIR)
//   node render.js check      exit 1 if a rendered file was edited by hand or no longer matches its data
//
// It adds nothing and changes nothing: every line comes from today.json or data/phase-1.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as gapsLoaded from './gaps.js';

const NOTICE = (sources) => `<!-- Made by zi-platform render.js from ${sources.join(' and ')}. Do not edit by hand: change the data and render again. -->\n\n`;
const TOPIC_TITLES = {
  main_jobs: 'Main jobs people do',
  users_now_and_in_3_years: 'Users now and in 3 years',
  must_feel_instant: 'What must feel instant',
  if_it_is_down: 'What happens if it is down',
  private_data: 'What data is private',
  changes_most_often: 'What changes most often',
  budget_laws_and_what_must_stay: 'Budget, laws and what must stay',
};
const SOURCE_WORDS = { answered: 'Owner', from_code: 'Code', unknown: 'Unknown (owner)' };

const VERDICT_WORDS = { supported: 'yes', partly: 'PARTLY', not_supported: 'NO' };
let verdicts = {};
const verified = (id) => VERDICT_WORDS[verdicts[id]?.verdict] ?? 'not yet';

const cell = (text) => String(text ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const proof = (list) => (list ?? []).map((e) => (e.type === 'code' ? `\`${e.file}:${e.line}\`` : e.type === 'scan' ? `scan of ${e.category}` : `owner ${e.answer}`)).join(', ') || 'none';

function table(headers, rows) {
  if (!rows.length) return '_None._\n';
  return [`| ${headers.join(' | ')} |`, `|${headers.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n') + '\n';
}

function readJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

// ---------- one function per file ----------

function inventory(today, map) {
  const parts = new Map(today.parts.map((p) => [p.id, p.name]));
  const name = (id) => parts.get(id) ?? id;
  let out = `# What exists today\n\n${today.project}. Everything here is proven by the code; each row names the file and line.\n\n`;
  if (map) out += `The map covers ${map.file_count} files and ${map.packages.length} packages.\n\n`;
  out += `## Parts\n\n${table(['ID', 'Name', 'Kind', 'Job', 'Proof'], today.parts.map((p) => [p.id, p.name, p.kind, p.job, proof(p.evidence)]))}`;
  out += `\n## Connections\n\n${table(['From', 'To', 'How', 'What', 'Proof'], today.connections.map((c) => [name(c.from), name(c.to), c.kind, c.what ?? '', proof(c.evidence)]))}`;
  out += `\n## Data\n\n${table(['Name', 'Kind', 'Kept in', 'Fields', 'Private', 'Proof'], today.data.map((d) => [d.name, d.kind, name(d.store), (d.fields ?? []).join(', '), d.private ? 'yes' : '', proof(d.evidence)]))}`;
  out += `\n## Dependencies\n\n${table(['Package', 'Version', 'Imported', 'Proof'], today.dependencies.map((d) => [d.name, d.version ?? '', d.imported === true ? 'yes' : d.imported === false ? 'not found in imports' : 'unknown', proof(d.evidence)]))}`;
  out += `\n## Hosting\n\n${table(['What', 'Proof'], today.hosting.map((h) => [h.what, proof(h.evidence)]))}`;
  for (const action of today.key_actions) {
    out += `\n## Workflow (${String(action.type ?? 'workflow').replaceAll('_', ' ')}): ${action.name}\n\n`;
    if (action.why_this_one) out += `${action.why_this_one}\n\n`;
    out += action.steps.map((s, i) => `${i + 1}. **${name(s.part)}**: ${s.what} (${proof(s.evidence)}; verified: ${verified(`${action.id}.${i + 1}`)})`).join('\n') + '\n';
  }
  if (today.behaviour?.length) {
    const titles = { outside_call_failure: 'When an outside call fails', fakeable_input: 'What a caller can fake', surviving_state: 'State that outlives a request', never_deleted: 'What is never deleted' };
    for (const [kind, title] of Object.entries(titles)) {
      const rows = today.behaviour.filter((b) => b.kind === kind && !b.none);
      if (rows.length) out += `\n## ${title}\n\n${table(['ID', 'Part', 'What happens', 'Proof', 'Verified'], rows.map((b) => [b.id, name(b.part), `${b.unknown ? '(unknown) ' : ''}${b.statement}`, proof(b.evidence), verified(b.id)]))}`;
    }
  }
  if (today.workflows_absent?.length) {
    out += `\n## Workflows this project does not have\n\n${table(['Kind', 'Why', 'Proof', 'Verified'], today.workflows_absent.map((w) => [w.type.replaceAll('_', ' '), w.reason, proof(w.evidence), verified(`WFABS-${w.type}`)]))}`;
  }
  return out;
}

function overview(data) {
  let out = `# Project overview\n\n${data.project}. What the owner wants, in the owner's words. Unknown means the owner said it is not known yet.\n\n`;
  out += table(['Topic', 'Answer', 'Source', 'Proof'], Object.keys(TOPIC_TITLES).filter((t) => data.topics?.[t]).map((t) => {
    const topic = data.topics[t];
    return [TOPIC_TITLES[t], topic.answer, SOURCE_WORDS[topic.status], proof(topic.evidence)];
  }));
  if (data.wishes?.length) {
    out += `\n## Wishes, not decisions\n\nThe owner asked for these. They are design choices, so they are weighed in Phase 3, not decided here.\n\n`;
    out += table(['ID', 'Wish', 'Proof'], data.wishes.map((w) => [w.id, w.statement, proof(w.evidence)]));
  }
  out += `\n## Owner answers\n\n${table(['ID', 'Asked', 'Answer'], data.owner_answers.map((a) => [a.id, a.question, a.answer]))}`;
  return out;
}

function references(data) {
  let out = `# Products the owner likes\n\nUp to three, with what the owner likes about each.\n\n`;
  out += table(['Product', 'Link', 'What the owner likes', 'Proof'], data.reference_platforms.map((r) => [r.name, r.url, r.liked, proof(r.evidence)]));
  return out;
}

function findings(data) {
  let out = `# Findings\n\nFacts with proof. "Verified" is the Verifier's verdict. Guesses and conflicts are in open-questions.md.\n\n${table(['ID', 'Fact', 'Proof', 'Verified'], data.facts.map((f) => [f.id, f.statement, proof(f.evidence), verified(f.id)]))}`;
  if (Object.keys(data.catalog ?? {}).length) {
    out += `\n## Discovery catalog\n\n${table(['Category', 'Status', 'Summary', 'Proof', 'Verified'], Object.entries(data.catalog).map(([id, c]) => [id.replaceAll('_', ' '), c.status, c.summary, proof(c.evidence), verified(`CAT-${id}`)]))}`;
  }
  if (Object.keys(data.coverage ?? {}).length) {
    out += `\n## Coverage checks\n\n${table(['Check', 'Status', 'Summary', 'Covered by', 'Verified'], Object.entries(data.coverage).map(([id, c]) => [id.replaceAll('_', ' '), c.status.replace('_', ' '), c.summary, (c.refs ?? []).join(', ') || proof(c.evidence), verified(`COV-${id}`)]))}`;
  }
  return out;
}

function openQuestions(data) {
  return `# Guesses and conflicts\n\nAn open question is asked again. Only the owner can resolve one or mark it unknown.\n\n${table(['ID', 'Kind', 'Question', 'Sides', 'Status', 'Settled by'], data.open_questions.map((q) => [q.id, q.kind, q.statement, (q.sides ?? []).join(' / '), q.status, q.resolution ? proof([q.resolution]) : '']))}`;
}

function assessment(data, gaps) {
  const where = (w) => (w.file ? `\`${w.file}${w.line ? `:${w.line}` : ''}\`` : w.area);
  let extra = '';
  if (gaps?.findings.length) {
    extra += `\n## Found by the Gap Hunters\n\nFresh agents looked only for what the rest of this file missed. Rejected findings are not shown.\n\n${table(['ID', 'Importance', 'Gap', 'What', 'Proof', 'Verified'], gaps.findings.map((f) => [f.id, f.importance, f.title, f.what, proof(f.evidence), verified(f.id)]))}`;
  }
  if (gaps?.sentence) extra += `\n## How much is still hidden\n\n${gaps.sentence}\n`;
  return assessmentTable(data, where) + extra;
}

function assessmentTable(data, where) {
  return `# Initial assessment\n\nProblems found in Phase 1. No fixes yet: those are designed in Phase 3. "Verified" is the Verifier's verdict.\n\n${table(['ID', 'Problem', 'Where', 'What it causes', 'How sure', 'Proof', 'Verified'], data.problems.map((p) => [p.id, p.title, where(p.where), p.effect, p.confidence, proof(p.evidence), verified(p.id)]))}`;
}

// ---------- rendering ----------

// The accepted Gap Hunter findings and the estimate, read the same way gaps.js reads them.
const gapsModule = gapsLoaded;
function gapsFor(project) {
  if (!gapsModule || !gapsModule.loadRounds(project).length) return null;
  return { findings: gapsModule.acceptedFindings(project), sentence: gapsModule.estimate(project).sentence };
}

function phase1Files(project) {
  const arch = path.join(project, 'architecture');
  const today = readJson(path.join(arch, 'today.json'));
  const map = readJson(path.join(arch, 'map.json'));
  const data = readJson(path.join(arch, 'data', 'phase-1.json'));
  verdicts = readJson(path.join(arch, 'data', 'verification.json'))?.verdicts ?? {};
  const files = {};
  if (today) files['current-system-inventory.md'] = NOTICE(['today.json', 'map.json']) + inventory(today, map);
  if (data) {
    if (Object.keys(data.topics ?? {}).length) files['project-overview.md'] = NOTICE(['data/phase-1.json']) + overview(data);
    if (data.reference_platforms?.length || Object.keys(data.topics ?? {}).length) files['reference-platforms.md'] = NOTICE(['data/phase-1.json']) + references(data);
    if (data.facts?.length || data.open_questions?.length || Object.keys(data.catalog ?? {}).length || Object.keys(data.coverage ?? {}).length) {
      files['findings.md'] = NOTICE(['data/phase-1.json']) + findings(data);
      files['open-questions.md'] = NOTICE(['data/phase-1.json']) + openQuestions(data);
    }
    if (data.problems?.length) files['initial-assessment.md'] = NOTICE(['data/phase-1.json', 'data/gaps/']) + assessment(data, gapsFor(project));
  }
  return files;
}

export function renderPhase1(project) {
  const arch = path.join(project, 'architecture');
  const files = phase1Files(project);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(arch, name), text);
  return Object.keys(files);
}

export function checkRendered(project) {
  const arch = path.join(project, 'architecture');
  const problems = [];
  for (const [name, text] of Object.entries(phase1Files(project))) {
    const file = path.join(arch, name);
    if (!fs.existsSync(file)) problems.push(`${name} has not been rendered. Run: render.js phase-1`);
    else if (fs.readFileSync(file, 'utf8') !== text) problems.push(`${name} was edited by hand or no longer matches its data. Change the data, then run: render.js phase-1`);
  }
  return problems;
}

function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--project');
  const project = path.resolve(at >= 0 ? argv[at + 1] : process.cwd());
  const command = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--project');
  if (!fs.existsSync(path.join(project, 'architecture'))) {
    console.log('No architecture/ folder here. Start with: runner.js init');
    return 1;
  }
  if (command === 'phase-1') {
    const written = renderPhase1(project);
    console.log(written.length ? `Rendered: ${written.join(', ')}` : 'Nothing to render yet.');
    return 0;
  }
  if (command === 'check') {
    const problems = checkRendered(project);
    problems.forEach((x) => console.log(`FAIL  ${x}`));
    console.log(problems.length ? `${problems.length} problems.` : 'Every rendered file matches its data.');
    return problems.length ? 1 : 0;
  }
  console.log('Commands: phase-1, check. Add --project DIR for another folder.');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
