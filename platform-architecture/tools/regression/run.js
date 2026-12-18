#!/usr/bin/env node
// The Phase 1 regression suite. Cases are listed in CASES.md.
//
//   node tools/regression/run.js scripts            level 1: every script case, no tokens
//   node tools/regression/run.js verifier prepare   level 2: write 3 runs of Verifier batches to tools/regression/verifier-runs/
//   node tools/regression/run.js verifier check     level 2: all 3 runs must agree, and match what each case expects
//   node tools/regression/run.js verifier cli       level 2 on the owner's machine: run the batches through `claude -p`, then check
//
// Level 3 (a fresh attacker and auditor) is run by hand at the end of a phase.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SKILL = path.join(ROOT, 'zi-platform');
const PROJECTS = path.join(ROOT, 'test-projects');
const RUNS = path.join(HERE, 'verifier-runs');
// Three runs: one disagreement in three shows the Verifier is not stable on that case.
const VERIFIER_RUNS = 3;
const BATCH_SIZE = 10;

const load = (name) => import(pathToFileURL(path.join(SKILL, 'scripts', name)).href);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
};

// ---------- helpers for script cases ----------

export function copyProject(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `zi-${name}-`));
  fs.cpSync(path.join(PROJECTS, name), dir, { recursive: true });
  return dir;
}

export function runner(project, ...args) {
  const r = spawnSync(process.execPath, [path.join(SKILL, 'scripts', 'runner.js'), ...args, '--project', project], { encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

export function script(name, project, ...args) {
  const r = spawnSync(process.execPath, [path.join(SKILL, 'scripts', name), ...args, '--project', project], { encoding: 'utf8', env: process.env });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

const expectFail = (result, text) => result.code !== 0 && result.out.includes(text);

// ---------- level 1: script cases ----------

const SCRIPT_CASES = [];
const add = (id, title, fn) => SCRIPT_CASES.push({ id, title, fn });

// Item 1: the Verifier's records are tied to the exact claim and evidence.
add('VER-1', 'A claim with no verdict blocks step 1.9', async () => {
  const project = copyProject('shop-api');
  const verify = await load('verify_claims.js');
  fs.mkdirSync(path.join(project, 'architecture', 'data'), { recursive: true });
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), {
    project: 'shop', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [],
    facts: [{ id: 'FACT-001', statement: 'The data is stored in SQLite.', evidence: [{ type: 'code', file: 'src/db/index.js', line: 1, quote: "require('better-sqlite3')" }] }],
  });
  const problems = verify.verificationProblems(project);
  return { ok: problems.length === 1 && problems[0].includes('not verified'), detail: problems.join(' | ') };
});

add('VER-2', 'A "supported" verdict stops counting when the claim changes', async () => {
  const project = copyProject('shop-api');
  const verify = await load('verify_claims.js');
  const dataFile = path.join(project, 'architecture', 'data', 'phase-1.json');
  const fact = { id: 'FACT-001', statement: 'The data is stored in SQLite.', evidence: [{ type: 'code', file: 'src/db/index.js', line: 1, quote: "require('better-sqlite3')" }] };
  writeJson(dataFile, { project: 'shop', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [], facts: [fact] });
  const answer = path.join(project, 'answer.json');
  writeJson(answer, [{ id: 'FACT-001', verdict: 'supported', reason: 'src/db/index.js:1 loads better-sqlite3.' }]);
  script('verify_claims.js', project, 'record', answer);
  const before = verify.verificationProblems(project).length;
  fact.statement = 'The data is stored in a PostgreSQL cluster.';
  writeJson(dataFile, { project: 'shop', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [], facts: [fact] });
  const after = verify.verificationProblems(project);
  return { ok: before === 0 && after.length === 1 && after[0].includes('not verified'), detail: `before ${before}, after: ${after.join(' | ')}` };
});

add('VER-3', 'A "not supported" or "partly" verdict blocks step 1.9', async () => {
  const project = copyProject('shop-api');
  const verify = await load('verify_claims.js');
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), {
    project: 'shop', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [],
    facts: [
      { id: 'FACT-001', statement: 'The data is stored in a PostgreSQL cluster.', evidence: [{ type: 'code', file: 'src/db/index.js', line: 1, quote: "require('better-sqlite3')" }] },
      { id: 'FACT-002', statement: 'The app runs in a Node 22 container on three servers.', evidence: [{ type: 'code', file: 'Dockerfile', line: 1, quote: 'FROM node:22-slim' }] },
    ],
  });
  const answer = path.join(project, 'answer.json');
  writeJson(answer, [
    { id: 'FACT-001', verdict: 'not_supported', reason: 'better-sqlite3 is SQLite.' },
    { id: 'FACT-002', verdict: 'partly', reason: 'Nothing shows three servers.' },
  ]);
  script('verify_claims.js', project, 'record', answer);
  const p = verify.verificationProblems(project);
  return { ok: p.length === 2 && p.some((x) => x.includes('not supported')) && p.some((x) => x.includes('partly')), detail: p.join(' | ') };
});

add('VER-4', 'A verdict with no reason, or an unknown verdict, is not recorded', async () => {
  const project = copyProject('shop-api');
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), {
    project: 'shop', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [],
    facts: [{ id: 'FACT-001', statement: 'The data is stored in SQLite.', evidence: [{ type: 'code', file: 'src/db/index.js', line: 1, quote: "require('better-sqlite3')" }] }],
  });
  const answer = path.join(project, 'answer.json');
  writeJson(answer, [{ id: 'FACT-001', verdict: 'supported', reason: '' }, { id: 'FACT-001', verdict: 'probably', reason: 'x' }]);
  const r = script('verify_claims.js', project, 'record', answer);
  return { ok: r.code !== 0 && r.out.includes('Recorded 0 verdicts'), detail: r.out.trim() };
});

add('VER-5', 'Packets show the code around the cited line, never the architecture folder', async () => {
  const verify = await load('verify_claims.js');
  const packet = verify.makePacket(path.join(PROJECTS, 'shop-api'), { id: 'X', kind: 'fact', claim: 'c', evidence: [{ type: 'code', file: 'src/routes/checkout.js', line: 16, quote: 'await payments.charge' }] });
  const excerpt = packet.evidence[0].excerpt ?? '';
  return { ok: excerpt.includes('>   16') && excerpt.includes('INSERT INTO orders') && !excerpt.includes('architecture/'), detail: excerpt.split('\n').slice(0, 2).join(' / ') };
});

// Item 2: the discovery catalog and workflows.
async function scannedShop() {
  const project = copyProject('shop-api');
  script('inspect_project.js', project, 'map');
  script('inspect_project.js', project, 'scan');
  return project;
}

async function validCatalog(project) {
  const inspect = await load('inspect_project.js');
  const scan = readJson(path.join(project, 'architecture', 'scan.json'));
  const catalog = {};
  for (const { id } of inspect.loadCatalog()) {
    catalog[id] = scan.catalog[id].total > 0
      ? { status: 'present', summary: 'seen in code', evidence: [{ type: 'code', file: 'src/server.js', line: 1, quote: "require('express')" }] }
      : { status: 'absent', summary: 'the scan found no signal', evidence: [{ type: 'scan', category: id }] };
  }
  return catalog;
}

const R = () => load('runner.js');
const wf = (type) => ({ id: `ACT-00${['main_action', 'sign_in', 'write_path', 'background_job', 'failure_path'].indexOf(type) + 1}`, type, name: type, steps: [] });
const absentWf = (type) => ({ type, reason: 'none found', evidence: [{ type: 'scan', category: 'messaging_async' }] });

add('CAT-0', 'A complete, correct catalog passes', async () => {
  const project = await scannedShop();
  const p = (await R()).paths(project);
  const problems = await (await R()).catalogProblems(p, { catalog: await validCatalog(project), owner_answers: [] }, 'existing');
  return { ok: problems.length === 0, detail: problems.join(' | ') };
});
add('CAT-1', 'A missing catalog category fails', async () => {
  const project = await scannedShop();
  const catalog = await validCatalog(project);
  delete catalog.observability;
  const problems = await (await R()).catalogProblems((await R()).paths(project), { catalog, owner_answers: [] }, 'existing');
  return { ok: problems.some((x) => x.includes('"observability" is missing')), detail: problems.join(' | ') };
});
add('CAT-2', '"Absent" with no scan evidence fails', async () => {
  const project = await scannedShop();
  const catalog = await validCatalog(project);
  catalog.ci_cd = { status: 'absent', summary: 'no CI', evidence: [{ type: 'code', file: 'src/server.js', line: 1, quote: "require('express')" }] };
  const problems = await (await R()).catalogProblems((await R()).paths(project), { catalog, owner_answers: [] }, 'existing');
  return { ok: problems.some((x) => x.includes('ci_cd: "absent" must cite the scan')), detail: problems.join(' | ') };
});
add('CAT-3', '"Absent" when the scan found signals fails', async () => {
  const project = await scannedShop();
  const catalog = await validCatalog(project);
  catalog.data_systems = { status: 'absent', summary: 'no database', evidence: [{ type: 'scan', category: 'data_systems' }] };
  const problems = await (await R()).catalogProblems((await R()).paths(project), { catalog, owner_answers: [] }, 'existing');
  return { ok: problems.some((x) => x.includes('data_systems: marked absent, but the scan found')), detail: problems.join(' | ') };
});
add('CAT-4', '"Unknown" with no owner answer fails', async () => {
  const project = await scannedShop();
  const catalog = await validCatalog(project);
  catalog.infrastructure = { status: 'unknown', summary: 'not sure where it runs', evidence: [{ type: 'scan', category: 'infrastructure' }] };
  const problems = await (await R()).catalogProblems((await R()).paths(project), { catalog, owner_answers: [] }, 'existing');
  return { ok: problems.some((x) => x.includes('infrastructure: "unknown" needs the owner')), detail: problems.join(' | ') };
});
add('WF-0', 'Three traced kinds and two marked absent pass', async () => {
  const problems = (await R()).workflowProblems({ key_actions: ['main_action', 'sign_in', 'write_path'].map(wf), workflows_absent: ['background_job', 'failure_path'].map(absentWf) });
  return { ok: problems.length === 0, detail: problems.join(' | ') };
});
add('WF-1', 'Only one workflow traced fails', async () => {
  const problems = (await R()).workflowProblems({ key_actions: [wf('main_action')], workflows_absent: ['sign_in', 'write_path', 'background_job', 'failure_path'].map(absentWf) });
  return { ok: problems.some((x) => x.includes('traces 1 kind')), detail: problems.join(' | ') };
});
add('WF-2', 'Three traced, but the other two neither traced nor absent, fails', async () => {
  const problems = (await R()).workflowProblems({ key_actions: ['main_action', 'sign_in', 'write_path'].map(wf), workflows_absent: [] });
  return { ok: problems.filter((x) => x.includes('neither traced nor marked absent')).length === 2, detail: problems.join(' | ') };
});
add('WF-3', 'Two workflows of the same kind count once', async () => {
  const problems = (await R()).workflowProblems({ key_actions: [wf('main_action'), { ...wf('main_action'), id: 'ACT-009' }, wf('sign_in')], workflows_absent: ['write_path', 'background_job', 'failure_path'].map(absentWf) });
  return { ok: problems.some((x) => x.includes('traces 2 kinds')), detail: problems.join(' | ') };
});

// Item 3: the five coverage checks.
async function validCoverage() {
  const { COVERAGE_CHECKS } = await R();
  const ev = [{ type: 'code', file: 'src/server.js', line: 1, quote: "require('express')" }];
  return Object.fromEntries(Object.keys(COVERAGE_CHECKS).map((id) => [id, { status: 'covered', summary: 'covered by FACT-001', refs: ['FACT-001'], evidence: ev }]));
}
const coverageData = async (coverage) => ({ coverage, facts: [{ id: 'FACT-001' }], problems: [], open_questions: [], owner_answers: [] });

add('COV-0', 'Ten complete coverage entries pass', async () => {
  const problems = (await R()).coverageProblems(await coverageData(await validCoverage()));
  return { ok: problems.length === 0, detail: problems.join(' | ') };
});
add('COV-1', 'A missing coverage check fails', async () => {
  const c = await validCoverage();
  delete c.stride_repudiation;
  const problems = (await R()).coverageProblems(await coverageData(c));
  return { ok: problems.some((x) => x.includes('"stride_repudiation" is missing')), detail: problems.join(' | ') };
});
add('COV-2', '"Covered" with no links, or a link to nothing, fails', async () => {
  const c = await validCoverage();
  c.data_lifecycle.refs = [];
  c.trust_boundaries.refs = ['FACT-404'];
  const problems = (await R()).coverageProblems(await coverageData(c));
  return { ok: problems.some((x) => x.includes('data_lifecycle: "covered" must link')) && problems.some((x) => x.includes('FACT-404, which does not exist')), detail: problems.join(' | ') };
});
add('COV-3', '"Not applicable" with no checkable evidence fails', async () => {
  const c = await validCoverage();
  c.deployment_reality = { status: 'not_applicable', summary: 'not relevant', evidence: [{ type: 'other' }] };
  const problems = (await R()).coverageProblems(await coverageData(c));
  return { ok: problems.some((x) => x.includes('deployment_reality: "not applicable" needs evidence')), detail: problems.join(' | ') };
});
add('COV-4', '"Unknown" with no owner answer fails', async () => {
  const c = await validCoverage();
  c.failure_observability = { status: 'unknown', summary: 'not known', evidence: [{ type: 'owner', answer: 'ANS-999', quote: 'not sure at all' }] };
  const problems = (await R()).coverageProblems(await coverageData(c));
  return { ok: problems.some((x) => x.includes('failure_observability: "unknown" needs the owner')), detail: problems.join(' | ') };
});

// Item 4: readable files always regenerated from the data.
function atStep(project, step) {
  const state = path.join(project, 'architecture', '.state');
  fs.mkdirSync(state, { recursive: true });
  writeJson(path.join(state, 'progress.json'), { format: 1, path: 'existing', step, tries: {}, blocked: null, history: [] });
}
const baseData = () => ({ project: 'shop', owner_answers: [{ id: 'ANS-001', round: 1, question: 'Products you like?', answer: 'None for now.' }], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [], facts: [{ id: 'FACT-001', statement: 'The data is stored in SQLite.', evidence: [{ type: 'code', file: 'src/db/index.js', line: 1, quote: "require('better-sqlite3')" }] }] });

add('R-1', 'A hand edit and a data change are both replaced by the next passing step', async () => {
  const project = copyProject('shop-api');
  const dataFile = path.join(project, 'architecture', 'data', 'phase-1.json');
  writeJson(dataFile, baseData());
  const render = await load('render.js');
  render.renderPhase1(project);
  const findings = path.join(project, 'architecture', 'findings.md');
  fs.appendFileSync(findings, '\nHand edit: everything is fine.\n');
  const data = baseData();
  data.facts.push({ id: 'FACT-002', statement: 'Card payments go to Stripe.', evidence: [{ type: 'code', file: 'src/services/payments.js', line: 2, quote: 'https://api.stripe.com/v1/charges' }] });
  writeJson(dataFile, data);
  atStep(project, '1.5');
  runner(project, 'check');
  const text = fs.readFileSync(findings, 'utf8');
  return { ok: !text.includes('Hand edit') && text.includes('FACT-002') && render.checkRendered(project).length === 0, detail: text.slice(0, 200) };
});
add('R-2', 'When the owner says no, the fixed data is rendered again', async () => {
  const project = copyProject('shop-api');
  const dataFile = path.join(project, 'architecture', 'data', 'phase-1.json');
  writeJson(dataFile, baseData());
  const render = await load('render.js');
  render.renderPhase1(project);
  const data = baseData();
  data.facts[0].statement = 'The data is stored in SQLite, in one local file.';
  writeJson(dataFile, data);
  atStep(project, '1.11');
  const r = runner(project, 'reject', '--note', 'say it is one local file');
  const text = fs.readFileSync(path.join(project, 'architecture', 'findings.md'), 'utf8');
  return { ok: r.code === 0 && text.includes('in one local file'), detail: r.out.slice(0, 200) };
});
add('R-3', 'Products answered late reach the readable file', async () => {
  const project = copyProject('shop-api');
  const dataFile = path.join(project, 'architecture', 'data', 'phase-1.json');
  const data = baseData();
  data.topics = { main_jobs: { status: 'answered', answer: 'Sell candles.', evidence: [{ type: 'owner', answer: 'ANS-001', quote: 'None for now.' }] } };
  writeJson(dataFile, data);
  (await load('render.js')).renderPhase1(project);
  data.reference_platforms = [{ name: 'Shopify', url: 'https://www.shopify.com', liked: 'simple checkout', evidence: [{ type: 'owner', answer: 'ANS-001', quote: 'None for now.' }] }];
  writeJson(dataFile, data);
  atStep(project, '1.5');
  runner(project, 'check');
  const text = fs.readFileSync(path.join(project, 'architecture', 'reference-platforms.md'), 'utf8');
  return { ok: text.includes('Shopify'), detail: text.slice(0, 200) };
});
add('R-4', 'Approval with no owner words is refused', async () => {
  const project = copyProject('shop-api');
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), baseData());
  atStep(project, '1.11');
  const r = runner(project, 'approve', '1', '--by', 'Robles');
  return { ok: r.code !== 0 && r.out.includes("needs the owner's own words"), detail: r.out.trim() };
});

// Item 5: a scanner that does not guess. Secrets are built from pieces so the test file itself holds none whole.
function makeProject(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-scan-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const factsCiting = (project, evidence) => writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), {
  project: 'scan', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [],
  facts: evidence.map((e, i) => ({ id: `FACT-00${i + 1}`, statement: 'A claim.', evidence: [e] })),
});
const SECRET_A = ['sk', 'live', 'abcdef123456'].join('_');
const SECRET_B = ['quoted', 'secret', 'value', '99'].join('-');
const SECRET_C = ['prod', 'password', '777'].join('');
const KEY_LINE = ['MIIEowIBAAKCAQEA', 'q8zLkF3nB7xVt2Wp9RdYh4Jm'].join('');
const AWS_KEY = ['AKIA', 'QYLPMN5HHHFPZAM2'].join('');
const PEM = (end) => `-----${end} RSA ${'PRIVATE'} KEY-----`;

add('S-1', '.env values are parsed for real, and every copied form is caught', async () => {
  const project = makeProject({
    'src/app.js': 'const key = process.env.API_KEY;\n',
    '.env': `API_KEY=${SECRET_A} # the live key\nQUOTED="${SECRET_B}" # quoted, with a comment\n`,
    '.env.production.local': `DB_PASS=${SECRET_C}\n`,
  });
  const inspect = await load('inspect_project.js');
  const env = inspect.readEnv(project, '.env');
  fs.mkdirSync(path.join(project, 'architecture', 'notes'), { recursive: true });
  fs.writeFileSync(path.join(project, 'architecture', 'notes', 'a.md'), `The key is ${SECRET_A}.\n`);
  fs.writeFileSync(path.join(project, 'architecture', 'notes', 'b.md'), `${Buffer.from(SECRET_B).toString('base64')}\n`);
  fs.writeFileSync(path.join(project, 'architecture', 'notes', `${SECRET_C}.md`), 'x\n');
  factsCiting(project, [{ type: 'code', file: '.env.production.local', line: 1, quote: 'DB_PASS' }]);
  const { problems } = (await load('check_proof.js')).checkProof(project);
  const has = (s) => problems.some((p) => p.includes(s));
  const ok = env.API_KEY === SECRET_A && env.QUOTED === SECRET_B && inspect.isEnvFile('.env.production.local')
    && has('a.md contains the value of API_KEY') && has('b.md contains the value of QUOTED') && has('the name of') && has('Never quote a .env file');
  return { ok, detail: problems.map((p) => p.replace(/[\w-]{12,}/g, '…')).join(' | ') };
});

add('S-2', 'A private key over several lines is one value and is caught when copied', async () => {
  const project = makeProject({ 'src/app.js': 'x\n', '.env': `PRIVATE_KEY="${PEM('BEGIN')}\n${KEY_LINE}\n${PEM('END')}"\nPORT=3000\n` });
  const env = (await load('inspect_project.js')).readEnv(project, '.env');
  fs.mkdirSync(path.join(project, 'architecture'), { recursive: true });
  fs.writeFileSync(path.join(project, 'architecture', 'notes.md'), `Key body: ${KEY_LINE}\n`);
  const { problems } = (await load('check_proof.js')).checkProof(project);
  const ok = env.PRIVATE_KEY.split('\n').length === 3 && env.PORT === '3000' && problems.some((p) => p.includes('contains the value of PRIVATE_KEY'));
  return { ok, detail: `${Object.keys(env)} | ${problems.length} problems` };
});

add('S-3', 'A secret in a source file is withheld and cannot be cited', async () => {
  const project = makeProject({ 'src/config.js': `const region = 'eu';\nconst awsKey = "${AWS_KEY}";\nmodule.exports = { region, awsKey };\n` });
  const r = script('inspect_project.js', project, 'map');
  const map = readJson(path.join(project, 'architecture', 'map.json'));
  factsCiting(project, [{ type: 'code', file: 'src/config.js', line: 2, quote: 'const awsKey' }, { type: 'code', file: 'src/config.js', line: 1, quote: "const region = 'eu'" }]);
  const { problems } = (await load('check_proof.js')).checkProof(project);
  const ok = r.code === 0 && map.withheld.some((w) => w.file === 'src/config.js' && w.line === 2) && problems.length === 1 && problems[0].includes('withheld');
  return { ok, detail: `${r.out.trim()} | ${problems.join(' | ')}` };
});

add('S-4', 'A minified file is listed but not read or citable', async () => {
  const project = makeProject({ 'src/app.js': "import './vendor.min.js';\n", 'src/vendor.min.js': `var a=1;${'a+=1;'.repeat(1500)}\n` });
  script('inspect_project.js', project, 'map');
  const map = readJson(path.join(project, 'architecture', 'map.json'));
  const entry = map.files.find((f) => f.path === 'src/vendor.min.js');
  factsCiting(project, [{ type: 'code', file: 'src/vendor.min.js', line: 1, quote: 'var a=1;' }]);
  const { problems } = (await load('check_proof.js')).checkProof(project);
  const ok = Boolean(entry?.not_read) && !entry.imports && problems.some((p) => p.includes('not citable'));
  return { ok, detail: `${entry?.not_read} | ${problems.join(' | ')}` };
});

add('S-5', 'Evidence citing ./architecture/... is rejected', async () => {
  const project = makeProject({ 'src/app.js': 'x\n' });
  fs.mkdirSync(path.join(project, 'architecture'), { recursive: true });
  fs.writeFileSync(path.join(project, 'architecture', 'notes.md'), 'The app is fine.\n');
  factsCiting(project, [{ type: 'code', file: './architecture/notes.md', line: 1, quote: 'The app is fine.' }, { type: 'code', file: 'architecture//notes.md', line: 1, quote: 'The app is fine.' }]);
  const { problems } = (await load('check_proof.js')).checkProof(project);
  return { ok: problems.length === 2 && problems.every((p) => p.includes('which the skill wrote')), detail: problems.join(' | ') };
});

add('S-6', 'A hand-written map with the imports removed fails at step 1.2', async () => {
  const project = copyProject('shop-api');
  script('inspect_project.js', project, 'map');
  const file = path.join(project, 'architecture', 'map.json');
  const map = readJson(file);
  for (const f of map.files) delete f.imports;
  writeJson(file, map);
  atStep(project, '1.2');
  const r = runner(project, 'check');
  return { ok: r.code !== 0 && r.out.includes('does not match the project'), detail: r.out.trim().split('\n').slice(0, 3).join(' | ') };
});

add('S-7', 'Real code in src/build/ is in the map; a root build/ folder is not', async () => {
  const project = makeProject({ 'src/build/compile.js': 'export const x = 1;\n', 'build/out.js': 'x\n', 'src/app.js': "import { x } from './build/compile.js';\n" });
  script('inspect_project.js', project, 'map');
  const paths = readJson(path.join(project, 'architecture', 'map.json')).files.map((f) => f.path);
  return { ok: paths.includes('src/build/compile.js') && !paths.includes('build/out.js'), detail: paths.join(', ') };
});

add('S-8', 'TypeScript .js imports and @/ path aliases are resolved', async () => {
  const project = makeProject({
    'tsconfig.json': '{\n  // comments are allowed here\n  "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"] }, },\n  /* a block comment */\n  "include": ["**/*.ts", ".next/types/**/*.ts"],\n}\n',
    'src/a.ts': "import { b } from './b.js';\nimport { c } from '@/lib/c';\n",
    'src/b.ts': 'export const b = 1;\n',
    'src/lib/c.ts': 'export const c = 2;\n',
  });
  script('inspect_project.js', project, 'map');
  const map = readJson(path.join(project, 'architecture', 'map.json'));
  const imports = map.files.find((f) => f.path === 'src/a.ts').imports.map((i) => i.resolved);
  return { ok: imports[0] === 'src/b.ts' && imports[1] === 'src/lib/c.ts' && map.unknown_imports.length === 0, detail: JSON.stringify(imports) };
});

add('S-9', 'An import that cannot be resolved is "unknown", never "broken"', async () => {
  const project = makeProject({ 'src/app.js': "import './missing.js';\n" });
  const r = script('inspect_project.js', project, 'map');
  const map = readJson(path.join(project, 'architecture', 'map.json'));
  return { ok: map.unknown_imports.length === 1 && /unknown/.test(r.out) && !/broken/i.test(r.out) && !('unresolved_imports' in map), detail: r.out.trim() };
});

add('S-10', 'A package with no import is "not found in imports", never "unused"', async () => {
  const project = makeProject({ 'package.json': '{\n  "dependencies": {\n    "lodash": "^4.0.0"\n  }\n}\n', 'src/app.js': 'x\n' });
  const r = script('inspect_project.js', project, 'map');
  const map = readJson(path.join(project, 'architecture', 'map.json'));
  const text = JSON.stringify(map) + r.out;
  return { ok: map.not_found_in_imports.includes('lodash') && map.packages[0].imported === false && !/unused/i.test(text) && !/never imported/i.test(text), detail: r.out.trim() };
});

add('S-12', 'A package line is its line in the dependency block, not a script that runs it', async () => {
  const project = makeProject({ 'package.json': '{\n  "scripts": {\n    "test": "vitest run"\n  },\n  "devDependencies": {\n    "vitest": "^5.0.0"\n  }\n}\n', 'src/app.js': 'x\n' });
  script('inspect_project.js', project, 'map');
  const pkg = readJson(path.join(project, 'architecture', 'map.json')).packages.find((p) => p.name === 'vitest');
  return { ok: pkg?.line === 6, detail: `line ${pkg?.line}` };
});

add('S-13', 'The schema accepts "imported" as true, false or null, and nothing else', async () => {
  const runner = await load('runner.js');
  const direct = [true, false, null, 'yes'].map((v) => runner.validateDef('architecture.json', 'dependency', { name: 'x', imported: v }).length);
  return { ok: direct[0] === 0 && direct[1] === 0 && direct[2] === 0 && direct[3] > 0, detail: JSON.stringify(direct) };
});

add('VER-6', 'Two connections between the same parts each get their own claim and verdict', async () => {
  const project = copyProject('shop-api');
  const ev = [{ type: 'code', file: 'src/db/index.js', line: 1, quote: "require('better-sqlite3')" }];
  writeJson(path.join(project, 'architecture', 'today.json'), {
    parts: [{ id: 'PART-a', name: 'A', kind: 'module', job: 'x', evidence: ev }, { id: 'PART-b', name: 'B', kind: 'store', job: 'y', evidence: ev }],
    connections: [{ from: 'PART-a', to: 'PART-b', kind: 'reads', evidence: ev }, { from: 'PART-a', to: 'PART-b', kind: 'writes', evidence: ev }],
    data: [], hosting: [], dependencies: [], key_actions: [], workflows_absent: [],
  });
  const ids = (await load('verify_claims.js')).collectClaims(project).map((c) => c.id).filter((id) => id.startsWith('CONN-'));
  return { ok: ids.length === 2 && new Set(ids).size === 2, detail: ids.join(', ') };
});

add('VER-7', 'An unverified summary blocks step 1.10', async () => {
  const project = copyProject('shop-api');
  const data = baseData();
  data.summary = Array.from({ length: 60 }, () => 'word').join(' ');
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), data);
  const answer = path.join(project, 'answer.json');
  writeJson(answer, [{ id: 'FACT-001', verdict: 'supported', reason: 'src/db/index.js:1 loads better-sqlite3.' }]);
  script('verify_claims.js', project, 'record', answer);
  const runnerModule = await load('runner.js');
  const problems = await runnerModule.CHECKS.summary_ready({ p: runnerModule.paths(project) });
  const summary = problems.filter((x) => x.startsWith('SUMMARY'));
  return { ok: summary.length === 1 && summary[0].includes('not verified') && !problems.some((x) => x.startsWith('FACT-001')), detail: summary.join(' | ') };
});

add('S-11', 'With gitleaks missing, step 1.2 fails and says how to install it', async () => {
  const project = copyProject('shop-api');
  const env = { ...process.env, ZI_GITLEAKS: '/nonexistent/gitleaks', PATH: '/usr/bin:/bin' };
  const map = spawnSync(process.execPath, [path.join(SKILL, 'scripts', 'inspect_project.js'), 'map', '--project', project], { encoding: 'utf8', env });
  atStep(project, '1.2');
  writeJson(path.join(project, 'architecture', 'map.json'), { files: [], packages: [], file_count: 0 });
  const check = spawnSync(process.execPath, [path.join(SKILL, 'scripts', 'runner.js'), 'check', '--project', project], { encoding: 'utf8', env });
  const out = `${map.stdout}${map.stderr} | ${check.stdout}${check.stderr}`;
  const says = (s) => s.includes('gitleaks is not installed') && s.includes('releases');
  return { ok: map.status !== 0 && check.status !== 0 && says(`${map.stdout}`) && says(`${check.stdout}${check.stderr}`), detail: out.slice(0, 300) };
});

async function runScripts() {
  const { findGitleaks, GITLEAKS_MISSING } = await load('inspect_project.js');
  if (!findGitleaks()) {
    console.log(`Cannot run the script cases: ${GITLEAKS_MISSING}`);
    return 1;
  }
  let failed = 0;
  for (const c of SCRIPT_CASES) {
    let result;
    try {
      result = await c.fn();
    } catch (error) {
      result = { ok: false, detail: `threw: ${error.message}` };
    }
    if (!result.ok) failed += 1;
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${c.id}  ${c.title}${result.ok ? '' : `\n      ${result.detail}`}`);
  }
  console.log(`\n${SCRIPT_CASES.length - failed} of ${SCRIPT_CASES.length} script cases passed.`);
  return failed ? 1 : 0;
}

// ---------- level 2: Verifier cases ----------

function seededShuffle(list, seed) {
  const out = [...list];
  let s = seed * 2654435761 % 4294967296;
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

async function verifierPrepare(only) {
  const verify = await load('verify_claims.js');
  const all = readJson(path.join(HERE, 'verifier-cases.json')).cases;
  // --only re-runs changed cases and keeps every other answer; without it, everything starts again.
  const cases = only ? all.filter((c) => only.includes(c.id)) : all;
  if (!only) fs.rmSync(RUNS, { recursive: true, force: true });
  for (const c of cases) {
    for (const e of c.evidence.filter((x) => x.type === 'code')) {
      const line = fs.readFileSync(path.join(PROJECTS, c.project, e.file), 'utf8').split('\n')[e.line - 1] ?? '';
      if (!line.includes(e.quote)) throw new Error(`${c.id}: ${e.file}:${e.line} does not contain its quote; fix verifier-cases.json`);
    }
  }
  for (let run = 1; run <= VERIFIER_RUNS; run += 1) {
    // Each run sees the cases in a different order, and each batch holds one project only.
    for (const project of [...new Set(cases.map((c) => c.project))]) {
      const packets = seededShuffle(cases.filter((c) => c.project === project), run).map((c) => verify.makePacket(path.join(PROJECTS, project), c, { answers: c.answers ?? [], scan: c.scan ?? null }));
      for (let i = 0; i < packets.length; i += BATCH_SIZE) {
        const name = only ? `zz-rerun-${Date.now()}-${project}-${i / BATCH_SIZE + 1}.json` : `${project}-${i / BATCH_SIZE + 1}.json`;
        writeJson(path.join(RUNS, `run-${run}`, name), { project: path.join(PROJECTS, project), packets: packets.slice(i, i + BATCH_SIZE) });
      }
    }
  }
  const files = fs.readdirSync(RUNS).flatMap((r) => fs.readdirSync(path.join(RUNS, r)).filter((f) => !f.endsWith('.answer.json')).map((f) => `${r}/${f}`));
  console.log(`${cases.length} cases, ${VERIFIER_RUNS} runs, ${files.length} batches in tools/regression/verifier-runs/.`);
  console.log('For each batch, a fresh Verifier writes its JSON answer next to it as <batch>.answer.json. Then run: run.js verifier check');
  return 0;
}

async function verifierCheck() {
  const verify = await load('verify_claims.js');
  const { cases } = readJson(path.join(HERE, 'verifier-cases.json'));
  const got = new Map(cases.map((c) => [c.id, []]));
  for (let run = 1; run <= VERIFIER_RUNS; run += 1) {
    const dir = path.join(RUNS, `run-${run}`);
    // Files are read in name order and re-run files sort last, so a re-run answer replaces the older one.
    const latest = new Map();
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.answer.json')).sort() : []) {
      for (const a of verify.parseAnswer(fs.readFileSync(path.join(dir, f), 'utf8'))) latest.set(a.id, { run, verdict: a.verdict, reason: a.reason });
    }
    for (const [id, v] of latest) got.get(id)?.push(v);
  }
  let failed = 0;
  for (const c of cases) {
    const verdicts = got.get(c.id);
    const runs = new Set(verdicts.map((v) => v.run));
    const agree = new Set(verdicts.map((v) => v.verdict)).size === 1;
    const ok = runs.size === VERIFIER_RUNS && verdicts.length === VERIFIER_RUNS && agree && verdicts[0].verdict === c.expect;
    if (!ok) failed += 1;
    const summary = verdicts.map((v) => v.verdict).join(', ') || 'no answers';
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.id.padEnd(5)} expected ${c.expect.padEnd(13)} got ${summary}${ok ? '' : `\n      ${verdicts.map((v) => `run ${v.run}: ${v.reason}`).join('\n      ')}`}`);
  }
  console.log(`\n${cases.length - failed} of ${cases.length} Verifier cases passed (each needs ${VERIFIER_RUNS} agreeing runs).`);
  return failed ? 1 : 0;
}

function verifierCli() {
  const instructions = fs.readFileSync(path.join(SKILL, 'agents', 'verifier.md'), 'utf8');
  for (const run of fs.readdirSync(RUNS).sort()) {
    for (const f of fs.readdirSync(path.join(RUNS, run)).filter((x) => x.endsWith('.json') && !x.endsWith('.answer.json'))) {
      const batchFile = path.join(RUNS, run, f);
      const { project } = readJson(batchFile);
      const prompt = `Judge every packet in this batch file: ${batchFile}\nThe project folder is: ${project}\nReply with only the JSON array.`;
      const r = spawnSync('claude', ['-p', prompt, '--append-system-prompt', instructions, '--allowedTools', 'Read', 'Grep', 'Glob', '--disallowedTools', 'Bash', 'Edit', 'Write', '--output-format', 'text'], { cwd: project, encoding: 'utf8', maxBuffer: 20_000_000 });
      if (r.status !== 0) throw new Error(`${run}/${f}: the claude command failed: ${(r.stderr || r.stdout).trim().split('\n')[0]}`);
      fs.writeFileSync(batchFile.replace(/\.json$/, '.answer.json'), r.stdout);
    }
  }
  return verifierCheck();
}

async function main() {
  const [level, action] = process.argv.slice(2);
  if (level === 'scripts') return runScripts();
  if (level === 'verifier' && action === 'prepare') return verifierPrepare(process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null);
  if (level === 'verifier' && action === 'check') return verifierCheck();
  if (level === 'verifier' && action === 'cli') return verifierCli();
  console.log('Use: run.js scripts | run.js verifier prepare | run.js verifier check | run.js verifier cli');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then((c) => process.exit(c), (e) => { console.log(e.message); process.exit(1); });
