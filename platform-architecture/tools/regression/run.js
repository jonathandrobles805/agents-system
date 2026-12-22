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

// Each recorded answer comes from its own fresh Verifier, as in a real run.
let agents = 0;
const recordAs = (project, file, ...rest) => script('verify_claims.js', project, 'record', file, '--agent', `test-agent-${agents += 1}`, ...rest);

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
  await supportedTwice(project, 'FACT-001', 'src/db/index.js:1 loads better-sqlite3.');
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
  recordAs(project, await answerFile(project, [
    { id: 'FACT-001', verdict: 'not_supported', reason: 'better-sqlite3 is SQLite.' },
    { id: 'FACT-002', verdict: 'partly', reason: 'Nothing shows three servers.' },
  ]));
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
  const r = recordAs(project, answer);
  return { ok: r.code !== 0 && r.out.includes('Recorded 0 verdicts'), detail: r.out.trim() };
});

add('VER-8', 'A verdict belongs to the packet it judged: echoed hash binds it; corrected-then-recorded claims are re-queued', async () => {
  // In the flaskbb run a claim was corrected BEFORE its verdict was recorded. record() stamped the verdict with
  // the claim's hash at record time, so the verdict attached to wording the Verifier never saw and the claim
  // never went back for judgment. The answer must echo the packet hash; the echoed hash is what gets stamped.
  const project = copyProject('shop-api');
  const verify = await load('verify_claims.js');
  const dataFile = path.join(project, 'architecture', 'data', 'phase-1.json');
  const fact = (statement) => ({ id: 'FACT-001', statement, evidence: [{ type: 'code', file: 'src/db/index.js', line: 1, quote: "require('better-sqlite3')" }] });
  writeJson(dataFile, { project: 'shop', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [], facts: [fact('The data is stored in SQLite, the only store.')] });
  const judgedHash = verify.collectClaims(project).find((c) => c.id === 'FACT-001').hash;
  // The Verifier judges this wording; meanwhile the claim is corrected (drops "the only").
  writeJson(dataFile, { project: 'shop', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [], facts: [fact('The data is stored in SQLite.')] });
  const answer = path.join(project, 'answer.json');
  writeJson(answer, [{ id: 'FACT-001', verdict: 'supported', reason: 'shown at src/db/index.js:1.', hash: judgedHash, decided_by: 'src/db/index.js:1', quote: 'better-sqlite3', searched: [{ text: 'better-sqlite3', found: 2 }] }]);
  recordAs(project, answer);
  const stampedV = readJson(path.join(project, 'architecture', 'data', 'verification.json')).verdicts['FACT-001'];
  const stamped = stampedV?.entries?.[0] ?? stampedV;
  const open = verify.verificationProblems(project).filter((x) => x.startsWith('FACT-001'));
  // And a verdict that does not echo the packet hash is refused, because nobody can say what it judged.
  writeJson(answer, [{ id: 'FACT-001', verdict: 'supported', reason: 'shown at src/db/index.js:1.' }]);
  const noEcho = recordAs(project, answer);
  return {
    ok: stamped?.hash === judgedHash && open.length === 1 && open[0].includes('not verified') && noEcho.out.includes('hash') && noEcho.out.includes('Recorded 0 verdicts'),
    detail: `stamped ${String(stamped?.hash).slice(0, 8)} vs judged ${judgedHash.slice(0, 8)} | open: ${open.join(' | ')} | noEcho: ${noEcho.out.trim().split('\n').pop()}`,
  };
});

add('VER-10', 'One supported verdict does not close a claim; two independent ones do', async () => {
  // The flaskbb audit's central lesson: claims verified once were 73% correct, claims ground repeatedly 100%.
  // Closure now requires two independent supported verdicts for the same wording, gathered by separate passes.
  const project = copyProject('shop-api');
  const verify = await load('verify_claims.js');
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), baseData());
  const one = await answerFile(project, [{ id: 'FACT-001', verdict: 'supported', reason: 'src/db/index.js:1 shows it.' }]);
  recordAs(project, one);
  const afterOne = verify.verificationProblems(project).filter((x) => x.startsWith('FACT-001'));
  const two = await answerFile(project, [{ id: 'FACT-001', verdict: 'supported', reason: 'checked independently, line 1 loads sqlite.' }]);
  recordAs(project, two);
  const afterTwo = verify.verificationProblems(project).filter((x) => x.startsWith('FACT-001'));
  return { ok: afterOne.length === 1 && afterOne[0].includes('second') && afterTwo.length === 0, detail: `one: ${afterOne.join(' | ')} // two: ${afterTwo.length} open` };
});

add('VER-9', 'The summary packet carries the owner answers and estimate inputs its required content is judged against', async () => {
  // flaskbb bug 4: the summary must cover what the owner wants and carry the estimate sentence, but its packet
  // held only problems and unknowns — so Verifiers repeatedly judged required content unsupported. The packet
  // must carry the owner's words (a Verifier may not read architecture/) and the estimate's inputs.
  const project = huntedShop({ 'round-1-A.json': [finding('GAP-1A-1', 'high')], 'round-1-B.json': [finding('GAP-1B-1', 'high')] }, { matches: [{ a: 'GAP-1A-1', b: 'GAP-1B-1', why: 'same' }], rejected: {} });
  const data = baseData();
  data.owner_answers = [{ id: 'ANS-001', round: 1, question: 'Who uses it?', answer: 'Small shop owners, at most twenty of them.' }];
  data.summary = Array.from({ length: 60 }, () => 'word').join(' ');
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), data);
  const verify = await load('verify_claims.js');
  const summary = verify.collectClaims(project).find((c) => c.id === 'SUMMARY');
  const ctx = (summary.evidence ?? []).filter((e) => e.type === 'context');
  const blob = JSON.stringify(ctx);
  const ok = blob.includes('Small shop owners') && blob.includes('"n1"') && blob.includes('"hidden"') && blob.includes('problems_found') && blob.includes('still_unknown');
  return { ok, detail: blob.slice(0, 200) };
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
  await supportedTwice(project, 'FACT-001', 'src/db/index.js:1 loads better-sqlite3.');
  const runnerModule = await load('runner.js');
  const problems = await runnerModule.CHECKS.summary_ready({ p: runnerModule.paths(project) });
  const summary = problems.filter((x) => x.startsWith('SUMMARY'));
  return { ok: summary.length === 1 && summary[0].includes('not verified') && !problems.some((x) => x.startsWith('FACT-001')), detail: summary.join(' | ') };
});

// ---------- Plan 1.5: one Reader per part, and the Gap Hunters ----------

const code = (file, line, quote) => ({ type: 'code', file, line, quote });
const EV = {
  sqlite: code('src/db/index.js', 1, "const Database = require('better-sqlite3');"),
  dbFile: code('src/db/index.js', 3, "const db = new Database(process.env.DB_FILE || 'shop.db');"),
  body: code('src/routes/checkout.js', 8, 'const { userId, items, cardToken } = req.body;'),
  charge: code('src/routes/checkout.js', 16, 'await payments.charge(cardToken, total);'),
  stripe: code('src/services/payments.js', 2, "const response = await fetch('https://api.stripe.com/v1/charges', {"),
  payFail: code('src/services/payments.js', 7, "if (!response.ok) throw new Error('payment failed');"),
  login: code('src/routes/auth.js', 7, 'const { email, password } = req.body;'),
  listen: code('src/server.js', 14, 'app.listen(process.env.PORT || 3000);'),
};
const beh = (n, part, kind, statement, ev, extra = {}) => ({ id: `BEH-x-${n}`, part, kind, scope: 'cited_lines', importance: 'low', statement, evidence: [ev], ...extra });
function fullArea(plan, id, { drop = null, skipFile = null } = {}) {
  const part = plan.parts.find((p) => p.id === id);
  const items = [
    beh(1, 'PART-checkout-api', 'outside_call_failure', 'If Stripe answers with an error the charge throws.', EV.payFail),
    beh(2, 'PART-checkout-api', 'fakeable_input', 'The caller sets userId in the body, so it can place an order as another user.', EV.body),
    beh(3, 'PART-sqlite', 'surviving_state', 'The database is a SQLite file named by DB_FILE.', EV.dbFile),
    beh(4, 'PART-sqlite', 'never_deleted', 'No code deletes orders.', EV.dbFile, { none: false, scope: 'project', searches: [{ text: 'DELETE FROM', hits: [] }] }),
  ].filter((b) => b.kind !== drop).map((b) => ({ ...b, id: b.id.replace('x', id.replace('AREA-', '')) }));
  return {
    area: id,
    files_read: part.files.filter((f) => f !== skipFile),
    parts: [
      { id: 'PART-checkout-api', name: 'Checkout API', kind: 'api', job: 'Charges the card and saves the order', evidence: [EV.charge] },
      { id: 'PART-sqlite', name: 'SQLite file', kind: 'database', job: 'Stores the shop data', evidence: [EV.sqlite] },
    ],
    connections: [{ from: 'PART-checkout-api', to: 'PART-sqlite', kind: 'writes', what: 'saves the order', evidence: [EV.charge] }],
    data: [], hosting: [{ what: 'One Node process listening on PORT', evidence: [EV.listen] }],
    behaviour: items,
    effects: [],
    notes: { guesses: [], conflicts: [], problems_seen: [], ask_owner: [] },
  };
}
async function plannedShop() {
  const project = await scannedShop();
  script('parts.js', project, 'propose');
  return { project, plan: readJson(path.join(project, 'architecture', 'data', 'reading-plan.json')) };
}

add('P-1', 'The proposed split puts every code and build file in exactly one part', async () => {
  const { project, plan } = await plannedShop();
  const parts = await load('parts.js');
  const map = readJson(path.join(project, 'architecture', 'map.json'));
  const want = map.files.filter(parts.mustRead).map((f) => f.path).sort();
  const got = plan.parts.flatMap((p) => p.files).sort();
  return { ok: JSON.stringify(want) === JSON.stringify(got) && parts.planProblems(project).length === 0, detail: `${plan.parts.length} parts, ${got.length} files` };
});

add('P-2', 'A large tree is split into at most 30 parts, none over its limit, every file once', async () => {
  const parts = await load('parts.js');
  const files = [];
  for (let a = 0; a < 12; a += 1) for (let b = 0; b < 9; b += 1) for (let c = 0; c < 9; c += 1) files.push({ path: `src/m${a}/s${b}/f${c}.ts`, language: 'typescript' });
  for (let i = 0; i < 40; i += 1) files.push({ path: `src/lib/x${i}.ts`, language: 'typescript' }, { path: `docs/d${i}.md`, language: 'markdown' });
  const plan = parts.propose({ files });
  const all = plan.parts.flatMap((p) => p.files);
  const codeCount = files.filter((f) => f.language === 'typescript').length;
  const biggest = Math.max(...plan.parts.map((p) => p.files.length));
  return { ok: plan.parts.length <= 30 && all.length === codeCount && new Set(all).size === codeCount && !all.some((f) => f.endsWith('.md')), detail: `${plan.parts.length} parts, biggest ${biggest}, ${all.length} files` };
});

add('P-3', 'A file in two parts, or in none, fails the plan', async () => {
  const { project, plan } = await plannedShop();
  const parts = await load('parts.js');
  const file = path.join(project, 'architecture', 'data', 'reading-plan.json');
  const first = plan.parts[0].files[0];
  writeJson(file, { ...plan, parts: [...plan.parts, { id: 'AREA-copy', name: 'copy', files: [first] }] });
  const twice = parts.planProblems(project);
  writeJson(file, { ...plan, parts: plan.parts.map((p, i) => (i === 0 ? { ...p, files: p.files.slice(1) } : p)) });
  const none = parts.planProblems(project);
  return { ok: twice.some((x) => x.includes('in both')) && none.some((x) => x.includes('in no part')), detail: [...twice, ...none].join(' | ') };
});

add('P-4', 'A part with an unanswered question or an unread file fails; a complete one passes', async () => {
  const { project, plan } = await plannedShop();
  const runner = await R();
  const dir = path.join(project, 'architecture', 'data', 'areas');
  const write = (opts) => plan.parts.forEach((p) => writeJson(path.join(dir, `${p.id}.json`), fullArea(plan, p.id, opts)));
  const check = () => runner.CHECKS.areas_read({ p: runner.paths(project) });
  write({});
  const good = await check();
  write({ drop: 'never_deleted' });
  const noKind = await check();
  write({ skipFile: plan.parts[0].files[0] });
  const unread = await check();
  return { ok: good.length === 0 && noKind.some((x) => x.includes('never deleted')) && unread.some((x) => x.includes('neither read nor skipped')), detail: [good.join(' | '), noKind[0], unread[0]].join(' || ') };
});

async function mergedShop() {
  const { project, plan } = await plannedShop();
  const dir = path.join(project, 'architecture', 'data', 'areas');
  plan.parts.forEach((p) => writeJson(path.join(dir, `${p.id}.json`), fullArea(plan, p.id)));
  const step = (part, what, ev) => ({ part, what, evidence: [ev] });
  writeJson(path.join(dir, 'WORKFLOWS.json'), {
    key_actions: [
      { id: 'ACT-001', type: 'main_action', name: 'Checkout', steps: [step('PART-checkout-api', 'Reads the cart', EV.body), step('PART-checkout-api', 'Charges the card', EV.charge)] },
      { id: 'ACT-002', type: 'sign_in', name: 'Log in', steps: [step('PART-checkout-api', 'Reads email and password', EV.login), step('PART-sqlite', 'Opens the database file', EV.dbFile)] },
      { id: 'ACT-003', type: 'failure_path', name: 'Stripe fails', steps: [step('PART-checkout-api', 'Calls Stripe', EV.stripe), step('PART-checkout-api', 'The charge throws', EV.payFail)] },
    ],
    workflows_absent: [
      { type: 'write_path', reason: 'Covered by checkout only.', evidence: [EV.charge] },
      { type: 'background_job', reason: 'No queue or scheduler.', evidence: [{ type: 'scan', category: 'messaging_async' }] },
    ],
    notes: { guesses: [], conflicts: [], problems_seen: [], ask_owner: [] },
  });
  return { project, plan, merge: script('parts.js', project, 'merge') };
}

add('P-8', 'One part can be checked alone, quotes included, without using a try', async () => {
  const { project, plan } = await plannedShop();
  const id = plan.parts[0].id;
  const dir = path.join(project, 'architecture', 'data', 'areas');
  writeJson(path.join(dir, `${id}.json`), fullArea(plan, id));
  const good = script('parts.js', project, 'check', id);
  const bad = JSON.parse(JSON.stringify(fullArea(plan, id)));
  bad.behaviour[0].evidence[0].quote = 'this line is not in the file';
  writeJson(path.join(dir, `${id}.json`), bad);
  const wrong = script('parts.js', project, 'check', id);
  const progress = path.join(project, 'architecture', '.state', 'progress.json');
  return { ok: good.code === 0 && wrong.code !== 0 && wrong.out.includes('FAIL') && !fs.existsSync(progress), detail: `${good.out.trim()} | ${wrong.out.trim().split('\n')[0]}` };
});

add('S-15', 'The map lists withheld lines in a fixed order, so a rebuilt map matches', async () => {
  const project = makeProject(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`src/k${i}.js`, `const k = "${['AKIA', 'QYLPMN5HHHFPZA', String.fromCharCode(65 + i) + '2'].join('')}";\n`])));
  const runs = [1, 2, 3].map(() => { script('inspect_project.js', project, 'map'); return JSON.stringify(readJson(path.join(project, 'architecture', 'map.json')).withheld); });
  const sorted = JSON.parse(runs[0]).every((w, i, all) => i === 0 || all[i - 1].file.localeCompare(w.file) <= 0);
  return { ok: runs.every((r) => r === runs[0]) && sorted && JSON.parse(runs[0]).length === 12, detail: `${JSON.parse(runs[0]).length} lines` };
});

add('P-5', 'The merge keeps one copy of a shared part, adds package proof from the map, and passes step 1.4c', async () => {
  const { project, merge } = await mergedShop();
  const today = readJson(path.join(project, 'architecture', 'today.json'));
  const runner = await R();
  atStep(project, '1.4c');
  const problems = await runner.CHECKS.today_valid({ p: runner.paths(project), progress: { path: 'existing' } });
  const sqlite = today.parts.filter((p) => p.id === 'PART-sqlite');
  const express = today.dependencies.find((d) => d.name === 'express');
  return { ok: merge.code === 0 && sqlite.length === 1 && express?.evidence?.length === 2 && today.behaviour.length >= 4 && problems.length === 0, detail: `${merge.out.trim()} | ${problems.slice(0, 3).join(' | ')}` };
});

add('P-9', 'Questions for the owner stay whole sentences after the merge', async () => {
  const { project, plan } = await mergedShop();
  const dir = path.join(project, 'architecture', 'data', 'areas');
  const area = fullArea(plan, plan.parts[0].id);
  area.notes.ask_owner = ['Which branch does production deploy from?'];
  writeJson(path.join(dir, `${plan.parts[0].id}.json`), area);
  script('parts.js', project, 'merge');
  const notes = readJson(path.join(project, 'architecture', 'data', 'reader-notes.json'));
  const q = notes.ask_owner.find((n) => n.from === plan.parts[0].id);
  return { ok: q?.text === 'Which branch does production deploy from?', detail: JSON.stringify(q) };
});

add('P-6', 'A today.json written by hand, not merged from the parts, fails step 1.4c', async () => {
  const { project } = await mergedShop();
  const file = path.join(project, 'architecture', 'today.json');
  writeJson(file, { ...readJson(file), note: 'Written by the Reader.' });
  const runner = await R();
  const problems = await runner.CHECKS.today_valid({ p: runner.paths(project), progress: { path: 'existing' } });
  return { ok: problems.some((x) => x.includes('parts.js merge')), detail: problems.join(' | ') };
});

add('P-7', 'Behaviour answers are claims for the Verifier', async () => {
  const { project } = await mergedShop();
  const claims = (await load('verify_claims.js')).collectClaims(project).filter((c) => c.kind.startsWith('behaviour'));
  return { ok: claims.length >= 4 && claims.every((c) => /^BEH-/.test(c.id)), detail: claims.map((c) => c.id).join(', ') };
});

const finding = (id, importance, ev = EV.body) => ({ id, importance, title: `Gap ${id}`, what: 'Something important the claims miss.', evidence: [ev] });
function huntedShop(rounds, decisions = { matches: [], rejected: {} }) {
  const project = copyProject('shop-api');
  const dir = path.join(project, 'architecture', 'data', 'gaps');
  for (const [file, findings] of Object.entries(rounds)) writeJson(path.join(dir, file), { findings, searched: 'routes' });
  writeJson(path.join(dir, 'decisions.json'), decisions);
  return project;
}
const noVerify = { verificationProblems: () => [] };

add('G-1', 'Round 1 needs two independent Gap Hunters', async () => {
  const gaps = await load('gaps.js');
  const project = huntedShop({ 'round-1-A.json': [] });
  const problems = await gaps.gapProblems(project, noVerify);
  return { ok: problems.some((x) => x.includes('two independent')), detail: problems.join(' | ') };
});

add('G-2', 'An accepted high finding asks for another round; a round with none ends the hunt', async () => {
  const gaps = await load('gaps.js');
  const one = huntedShop({ 'round-1-A.json': [finding('GAP-1A-1', 'high')], 'round-1-B.json': [finding('GAP-1B-1', 'medium')] });
  const more = await gaps.gapProblems(one, noVerify);
  const two = huntedShop({ 'round-1-A.json': [finding('GAP-1A-1', 'high')], 'round-1-B.json': [], 'round-2-A.json': [finding('GAP-2A-1', 'medium')] });
  const done = await gaps.gapProblems(two, noVerify);
  const rejected = huntedShop({ 'round-1-A.json': [finding('GAP-1A-1', 'high')], 'round-1-B.json': [] }, { matches: [], rejected: { 'GAP-1A-1': { by: 'already_covered', why: 'FACT-001 says it', covered_by: 'FACT-001' } } });
  const dropped = await gaps.gapProblems(rejected, noVerify);
  return { ok: more.some((x) => x.includes('round 2')) && done.length === 0 && dropped.length === 0, detail: [more.join(' | '), done.join(' | '), dropped.join(' | ')].join(' || ') };
});

add('G-3', 'The hunt stops after three rounds, even with a high finding left', async () => {
  const gaps = await load('gaps.js');
  const h = (n) => [finding(`GAP-${n}A-1`, 'high')];
  const three = huntedShop({ 'round-1-A.json': h(1), 'round-1-B.json': [], 'round-2-A.json': h(2), 'round-3-A.json': h(3) });
  const four = huntedShop({ 'round-1-A.json': h(1), 'round-1-B.json': [], 'round-2-A.json': h(2), 'round-3-A.json': h(3), 'round-4-A.json': h(4) });
  const p3 = await gaps.gapProblems(three, noVerify);
  const p4 = await gaps.gapProblems(four, noVerify);
  return { ok: p3.length === 0 && p4.some((x) => x.includes('at most 3')), detail: [p3.join(' | '), p4.join(' | ')].join(' || ') };
});

add('G-4', 'A rejection "by verifier" needs the Verifier\'s "not supported"; a match pairs Hunter A with Hunter B', async () => {
  const gaps = await load('gaps.js');
  const project = huntedShop(
    { 'round-1-A.json': [finding('GAP-1A-1', 'medium'), finding('GAP-1A-2', 'medium')], 'round-1-B.json': [finding('GAP-1B-1', 'medium')] },
    { matches: [{ a: 'GAP-1A-1', b: 'GAP-1A-2', why: 'same' }], rejected: { 'GAP-1B-1': { by: 'verifier', why: 'the code says otherwise' } } },
  );
  const problems = await gaps.gapProblems(project, noVerify);
  return { ok: problems.some((x) => x.includes('did not say not supported')) && problems.some((x) => x.includes('pairs a round 1 Hunter A')), detail: problems.join(' | ') };
});

add('G-5', 'The overlap estimate follows Chapman\'s formula and counts only accepted high and medium findings', async () => {
  const gaps = await load('gaps.js');
  const A = ['high', 'high', 'medium', 'medium', 'low'].map((imp, i) => finding(`GAP-1A-${i + 1}`, imp));
  const B = ['high', 'medium', 'medium', 'medium'].map((imp, i) => finding(`GAP-1B-${i + 1}`, imp));
  const project = huntedShop({ 'round-1-A.json': A, 'round-1-B.json': B }, {
    matches: [{ a: 'GAP-1A-1', b: 'GAP-1B-1', why: 'same' }, { a: 'GAP-1A-3', b: 'GAP-1B-2', why: 'same' }],
    rejected: { 'GAP-1B-4': { by: 'already_covered', why: 'said', covered_by: 'FACT-001' } },
  });
  const e = gaps.estimate(project);
  // n1 = 4 (the low one does not count), n2 = 3 (one rejected), m = 2: N = 5*4/3 - 1 = 5.67, found 5, hidden 1.
  const zero = gaps.estimate(huntedShop({ 'round-1-A.json': [finding('GAP-1A-1', 'high'), finding('GAP-1A-2', 'high')], 'round-1-B.json': [finding('GAP-1B-1', 'high'), finding('GAP-1B-2', 'high')] }));
  // No overlap: N = 3*3/1 - 1 = 8, found 4, hidden 4.
  return { ok: e.n1 === 4 && e.n2 === 3 && e.m === 2 && e.hidden === 1 && zero.hidden === 4 && e.sentence.includes('about 1 important'), detail: `${e.sentence} | ${zero.sentence}` };
});

add('G-9', 'With no shared finding the estimate sentence says it is fragile; with overlap it stays plain', async () => {
  // flaskbb bug 5: with m = 0 the unfound count is n1*n2 — a number even one missed match would halve. Presenting
  // it as a plain point estimate was misleading. The sentence must carry the fragility when there is no overlap.
  const gaps = await load('gaps.js');
  const zero = gaps.estimate(huntedShop({ 'round-1-A.json': [finding('GAP-1A-1', 'high'), finding('GAP-1A-2', 'high')], 'round-1-B.json': [finding('GAP-1B-1', 'high'), finding('GAP-1B-2', 'high')] }));
  const some = gaps.estimate(huntedShop(
    { 'round-1-A.json': [finding('GAP-1A-1', 'high'), finding('GAP-1A-2', 'high')], 'round-1-B.json': [finding('GAP-1B-1', 'high'), finding('GAP-1B-2', 'high')] },
    { matches: [{ a: 'GAP-1A-1', b: 'GAP-1B-1', why: 'same' }], rejected: {} },
  ));
  return { ok: zero.m === 0 && zero.sentence.includes('fragile') && some.m === 1 && !some.sentence.includes('fragile'), detail: `${zero.sentence} || ${some.sentence}` };
});

add('G-6', 'Accepted findings are claims; rejected ones are not', async () => {
  const project = huntedShop({ 'round-1-A.json': [finding('GAP-1A-1', 'high')], 'round-1-B.json': [finding('GAP-1B-1', 'low')] }, { matches: [], rejected: { 'GAP-1B-1': { by: 'already_covered', why: 'said', covered_by: 'FACT-001' } } });
  const ids = (await load('verify_claims.js')).collectClaims(project).map((c) => c.id);
  return { ok: ids.includes('GAP-1A-1') && !ids.includes('GAP-1B-1'), detail: ids.join(', ') };
});

add('G-7', 'The summary must carry the overlap estimate word for word', async () => {
  const project = huntedShop({ 'round-1-A.json': [finding('GAP-1A-1', 'high')], 'round-1-B.json': [finding('GAP-1B-1', 'high')] }, { matches: [{ a: 'GAP-1A-1', b: 'GAP-1B-1', why: 'same' }], rejected: {} });
  const runner = await R();
  const gaps = await load('gaps.js');
  const data = baseData();
  data.summary = Array.from({ length: 60 }, () => 'word').join(' ');
  const file = path.join(project, 'architecture', 'data', 'phase-1.json');
  writeJson(file, data);
  const without = await runner.CHECKS.summary_ready({ p: runner.paths(project) });
  data.summary += ` ${gaps.estimate(project).sentence}`;
  writeJson(file, data);
  const withIt = await runner.CHECKS.summary_ready({ p: runner.paths(project) });
  return { ok: without.some((x) => x.includes('word for word')) && !withIt.some((x) => x.includes('word for word')), detail: without.filter((x) => x.includes('word')).join(' | ') };
});

add('G-8', 'gaps.js list and status run as commands: the claims data layer must not deadlock on them', async () => {
  // verify_claims.js needs accepted findings and gaps.js needs the claims list; when the two imported each other,
  // every CLI run of list or status died on the unsettled top-level await (exit 13, no output). The data layer
  // lives in gaps_data.js, a leaf, so neither imports a script that imports it back.
  const project = huntedShop({ 'round-1-A.json': [], 'round-1-B.json': [] });
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), baseData());
  const list = script('gaps.js', project, 'list');
  const status = script('gaps.js', project, 'status');
  const ok = list.code === 0 && list.out.includes('claims-list.md written') && !status.out.includes('unsettled') && !list.out.includes('unsettled');
  return { ok, detail: `list exit ${list.code}: ${list.out.slice(0, 120)} | status exit ${status.code}: ${status.out.slice(0, 120)}` };
});

add('S-14', 'A .env value the code also contains may be quoted; one only in .env is still caught', async () => {
  const project = copyProject('shop-api');
  const env = (await load('inspect_project.js')).readEnv(project, '.env');
  fs.mkdirSync(path.join(project, 'architecture'), { recursive: true });
  fs.writeFileSync(path.join(project, 'architecture', 'notes.md'), `File: ${env.DB_FILE}. Key: ${env.STRIPE_SECRET_KEY}.\n`);
  const { problems } = (await load('check_proof.js')).checkProof(project);
  const leaks = problems.filter((p) => p.startsWith('SECRET'));
  return { ok: leaks.some((x) => x.includes('STRIPE_SECRET_KEY')) && !leaks.some((x) => x.includes('DB_FILE')), detail: leaks.map((x) => x.replace(/value of (\w+).*/, 'value of $1')).join(' | ') };
});

// ---------- The Phase 1 spec items (plan 1.6) ----------

const answer = (id, round, question, ans, extra = {}) => ({ id, round, question, answer: ans, clarity: 'clear', ...extra });

add('I-1', 'An unclear answer with no follow-up fails; a follow-up or an owner "unknown" passes', async () => {
  const runner = await R();
  const vague = { owner_answers: [answer('ANS-001', 1, 'What must feel instant, in seconds?', 'Fast.', { clarity: 'unclear', clarity_reason: 'no number of seconds' })], topics: {}, open_questions: [] };
  const followed = { ...vague, owner_answers: [...vague.owner_answers, answer('ANS-002', 2, 'How many seconds is fast?', 'Under one second.', { follow_up_of: 'ANS-001' })] };
  const noReason = { ...vague, owner_answers: [answer('ANS-001', 1, 'q', 'Fast.', { clarity: 'contradictory' })] };
  const missing = { owner_answers: [{ id: 'ANS-001', round: 1, question: 'q', answer: 'a' }], topics: {}, open_questions: [] };
  const a = runner.clarityProblems(vague);
  const b = runner.clarityProblems(followed);
  const c = runner.clarityProblems(noReason);
  const d = runner.clarityProblems(missing);
  return { ok: a.some((x) => x.includes('follow-up')) && b.length === 0 && c.some((x) => x.includes('clarity_reason')) && d.some((x) => x.includes('clarity')), detail: [a, b, c, d].map((x) => x.join(' / ')).join(' || ') };
});

add('I-2', 'The five new interview topics are required', async () => {
  const runner = await R();
  const errors = runner.validate('phase-1.json', { ...baseData(), topics: {} }, 'phase-1.json');
  const need = ['problem_it_solves', 'users_and_organizations', 'business_capabilities', 'what_it_should_become', 'decisions_that_must_stay'];
  return { ok: need.every((n) => errors.some((e) => e.includes(n))), detail: errors.filter((e) => need.some((n) => e.includes(n))).join(' | ') };
});

add('I-3', '"Decisions that must stay" without each decision and its reason fails', async () => {
  const project = copyProject('shop-api');
  const runner = await R();
  const data = baseData();
  data.owner_answers = [answer('ANS-001', 1, 'Which decisions must stay?', 'Stay on SQLite; it runs on one cheap server.')];
  const ev = [{ type: 'owner', answer: 'ANS-001', quote: 'Stay on SQLite' }];
  data.topics = { decisions_that_must_stay: { status: 'answered', answer: 'Stay on SQLite.', evidence: ev } };
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), data);
  atStep(project, '1.6');
  const without = await runner.CHECKS.topics_covered({ p: runner.paths(project), progress: { path: 'existing' } });
  data.topics.decisions_that_must_stay.items = [{ decision: 'SQLite', why: 'it runs on one cheap server', evidence: ev }];
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), data);
  const withIt = await runner.CHECKS.topics_covered({ p: runner.paths(project), progress: { path: 'existing' } });
  return { ok: without.some((x) => x.includes('items')) && !withIt.some((x) => x.includes('decisions_that_must_stay')), detail: [without.join(' | '), withIt.join(' | ')].join(' || ') };
});

add('I-4', 'An unknown with no one to answer it, no plan or no "critical" flag fails', async () => {
  const runner = await R();
  const res = { type: 'owner', answer: 'ANS-001', quote: 'not sure' };
  const q = (extra) => ({ owner_answers: [answer('ANS-001', 1, 'q', 'I am not sure.')], open_questions: [{ id: 'Q-001', kind: 'guess', statement: 'Which branch deploys?', status: 'unknown', resolution: res, ...extra }], facts: [], wishes: [] });
  const project = copyProject('shop-api');
  const check = async (data) => {
    writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), { ...baseData(), ...data });
    return (await runner.CHECKS.sorted({ p: runner.paths(project) })).filter((x) => x.startsWith('Q-001'));
  };
  const bare = await check(q({}));
  const full = await check(q({ critical: true, who_resolves: 'the co-maintainer', plan: 'Ask the co-maintainer before Phase 3 starts.' }));
  return { ok: bare.some((x) => x.includes('critical')) && bare.some((x) => x.includes('who_resolves')) && bare.some((x) => x.includes('plan')) && full.length === 0, detail: [bare.join(' | '), full.join(' | ')].join(' || ') };
});

add('I-5', 'The six new concerns are required coverage', async () => {
  const runner = await R();
  const problems = runner.coverageProblems({ coverage: {}, facts: [], problems: [], open_questions: [], owner_answers: [] });
  const need = ['coupling', 'duplicated_responsibilities', 'data_ownership', 'scalability', 'performance', 'maintenance'];
  return { ok: need.every((n) => problems.some((x) => x.includes(`"${n}"`))), detail: problems.filter((x) => need.some((n) => x.includes(n))).join(' | ') };
});

add('D-1', 'Dependency health: deprecated or two years quiet is unmaintained; a newer major is outdated', async () => {
  const dh = await load('dependency_health.js');
  const now = new Date('2026-12-17T00:00:00Z');
  const a = dh.judge({ declared: '^4.21.0', latest: '5.3.0', modified: '2026-11-07T00:00:00Z', now });
  const b = dh.judge({ declared: '^2.88.0', latest: '2.88.2', modified: '2026-01-01T00:00:00Z', deprecated: 'request has been deprecated', now });
  const c = dh.judge({ declared: '^1.0.0', latest: '1.0.4', modified: '2022-08-02T00:00:00Z', now });
  const d = dh.judge({ declared: '^5.0.0', latest: '5.3.0', modified: '2026-11-07T00:00:00Z', now });
  return { ok: a.status === 'outdated' && b.status === 'unmaintained' && c.status === 'unmaintained' && d.status === 'current', detail: [a, b, c, d].map((x) => x.status).join(', ') };
});

add('D-2', 'Every package needs a health status, and registry proof typed by hand fails', async () => {
  const project = await scannedShop();
  const dh = await load('dependency_health.js');
  const before = dh.healthProblems(project);
  await dh.build(project, { offline: true });
  const after = dh.healthProblems(project);
  factsCiting(project, [{ type: 'registry', package: 'express', field: 'latest', value: '9.9.9' }]);
  const { problems } = (await load('check_proof.js')).checkProof(project);
  const health = readJson(path.join(project, 'architecture', 'data', 'dependency-health.json'));
  return { ok: before.some((x) => x.includes('missing')) && after.length === 0 && health.packages.every((p) => p.status === 'unknown') && problems.some((x) => x.includes('never write registry proof by hand')), detail: [before, after, problems].map((x) => x.join(' / ')).join(' || ') };
});

function researchedShop(r) {
  const project = copyProject('shop-api');
  const data = baseData();
  data.owner_answers = [answer('ANS-001', 1, 'Products you like?', 'Shopify, because checkout is one page.')];
  data.reference_platforms = [{ name: 'Shopify', url: 'https://www.shopify.com', liked: 'one-page checkout', evidence: [{ type: 'owner', answer: 'ANS-001', quote: 'checkout is one page' }] }];
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), data);
  if (r) writeJson(path.join(project, 'architecture', 'data', 'research', 'shopify.json'), r);
  return project;
}
const webEv = (url = 'https://help.shopify.com/en/manual/checkout-settings') => [{ type: 'web', url, quote: 'Checkout is a single page' }];
const goodResearch = () => ({
  platform: 'Shopify',
  sources: [{ url: 'https://help.shopify.com/en/manual/checkout-settings', kind: 'official', title: 'Checkout settings' }, { url: 'https://shopify.dev/docs/api/checkout', kind: 'api_docs', title: 'Checkout API' }],
  workflows: [{ id: 'REF-shopify-W1', name: 'Checkout', liked_because: [{ type: 'owner', answer: 'ANS-001', quote: 'checkout is one page' }], steps: [{ what: 'The buyer pays on one page', evidence: webEv() }] }],
  differences: [{ id: 'REF-shopify-D1', difference: 'Shopify keeps payment on its own servers', owner_need: [{ type: 'owner', answer: 'ANS-001', quote: 'checkout is one page' }], evidence: webEv() }],
  seen: [{ id: 'REF-shopify-S1', statement: 'Checkout is one page by default', evidence: webEv() }],
  guesses: [{ id: 'REF-shopify-G1', statement: 'It probably keeps carts in a fast cache', why: 'carts load instantly', evidence: webEv() }],
});

add('RS-1', 'A liked product with no Researcher file fails; a complete one passes', async () => {
  const runner = await R();
  const none = await runner.CHECKS.research_done({ p: runner.paths(researchedShop(null)) });
  const done = await runner.CHECKS.research_done({ p: runner.paths(researchedShop(goodResearch())) });
  return { ok: none.some((x) => x.includes('missing')) && done.length === 0, detail: [none.join(' | '), done.join(' | ')].join(' || ') };
});

add('RS-2', 'No official page, no API docs, a guess worded as fact, or a workflow without the owner\'s words fails', async () => {
  const runner = await R();
  const r = goodResearch();
  r.sources = [{ url: 'https://help.shopify.com/en/manual/checkout-settings', kind: 'other', title: 'A blog' }];
  r.guesses[0].statement = 'It keeps carts in Redis';
  r.workflows[0].liked_because = [{ type: 'web', url: 'https://help.shopify.com/en/manual/checkout-settings', quote: 'Checkout is a single page' }];
  const problems = await runner.CHECKS.research_done({ p: runner.paths(researchedShop(r)) });
  const has = (s) => problems.some((x) => x.includes(s));
  return { ok: has('no official page') && has('no API docs') && has('must read as one') && has('liked_because must cite'), detail: problems.join(' | ') };
});

add('RS-3', 'A web citation to a page the Researcher did not list fails the proof check; research items are claims', async () => {
  const r = goodResearch();
  r.seen[0].evidence = webEv('https://example.com/not-listed');
  const project = researchedShop(r);
  const { problems } = (await load('check_proof.js')).checkProof(project);
  const kinds = (await load('verify_claims.js')).collectClaims(project).map((c) => c.kind);
  return { ok: problems.some((x) => x.includes('not one of the sources')) && kinds.some((k) => k.startsWith('reference guess')) && kinds.some((k) => k.startsWith('reference difference')), detail: problems.join(' | ') };
});

// ---------- Speed (plan 1.7) ----------

async function verifiedShop() {
  const { project } = await mergedShop();
  const data = baseData();
  data.problems = [{ id: 'PROB-001', title: 'Card charged before the order is saved', where: { file: 'src/routes/checkout.js', line: 16 }, effect: 'A failed save leaves a paid customer with no order.', confidence: 'high', evidence: [EV.payFail] }];
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), data);
  return project;
}
// Closure needs two independent supported verdicts; fixtures record two passes with distinct reasons,
// because the dedupe guard refuses two identical entries.
const supportedTwice = async (project, id, reason = 'shown at the cited line') => {
  for (const pass of ['first pass', 'second independent pass']) {
    recordAs(project, await answerFile(project, [{ id, verdict: 'supported', reason: `${reason} (${pass})` }]));
  }
};

const answerFile = async (project, list) => {
  // A correct Verifier answer echoes the packet hash it judged; fixtures look it up the same way a Verifier would.
  const verify = await load('verify_claims.js');
  // It also names the deciding line with its quote, and what it searched for. The file is kept outside the project,
  // or the search for its own text would find it.
  const claims = new Map(verify.collectClaims(project).map((c) => [c.id, c]));
  const proof = (id) => {
    const e = claims.get(id)?.raw?.find((x) => x.type === 'code');
    return { ...(e ? { decided_by: `${e.file}:${e.line}`, quote: e.quote } : {}), searched: [{ text: 'no-such-text-in-this-project', found: 0 }] };
  };
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-answer-')), 'answer.json');
  writeJson(f, list.map((item) => ({ hash: claims.get(item.id)?.hash, ...(item.verdict === 'supported' || item.citation_only ? proof(item.id) : {}), ...item })));
  return f;
};

add('SP-1', 'A "partly" for a wrong citation is fixed and accepted when its quote is on the named line; a wrong quote or a line in architecture/ is not', async () => {
  const project = await verifiedShop();
  const verify = await load('verify_claims.js');
  const good = { id: 'PROB-001', verdict: 'partly', citation_only: true, decided_by: 'src/routes/checkout.js:16', quote: 'await payments.charge(cardToken, total);', reason: 'True; the charge is at line 16.' };
  recordAs(project, await answerFile(project, [good]));
  const afterV = readJson(path.join(project, 'architecture', 'data', 'verification.json')).verdicts['PROB-001'];
  const after = afterV?.entries?.[0] ?? afterV;
  // The citation-fixed verdict is one independent pass; the claim closes when a second pass confirms it.
  const openOne = verify.verificationProblems(project).filter((x) => x.startsWith('PROB-001'));
  recordAs(project, await answerFile(project, [{ id: 'PROB-001', verdict: 'supported', reason: 'second independent pass confirms the charge precedes the save.' }]));
  const open = verify.verificationProblems(project).filter((x) => x.startsWith('PROB-001'));
  const bad = { ...good, quote: 'this text is not on that line' };
  recordAs(project, await answerFile(project, [bad]));
  const wrongV = readJson(path.join(project, 'architecture', 'data', 'verification.json')).verdicts['PROB-001'];
  const wrong = (wrongV?.entries ?? [wrongV]).find((e) => e.verdict === 'partly') ?? wrongV;
  const arch = verify.citationFix(project, { ...good, decided_by: 'architecture/today.json:1' }, null);
  return { ok: after.verdict === 'supported' && after.citation_fixed && openOne.length === 1 && openOne[0].includes('second') && open.length === 0 && wrong?.verdict === 'partly' && arch === null, detail: `${after.verdict} / open1 ${openOne.length} / open ${open.length} / ${wrong?.verdict}` };
});

add('SP-2', 'Parts and data claims are script-gated AND sent to the Verifier; a missing field fails', async () => {
  // The flaskbb audit caught a data claim that merged two stores while every field existed: existence is not
  // framing. Data claims keep the script gate (missing field fails fast) and additionally go to the Verifier.
  const project = await verifiedShop();
  const verify = await load('verify_claims.js');
  const claims = verify.collectClaims(project);
  // The shop fixture has no data stores of its own; one is added so the batch contents can be checked.
  const todayFile = path.join(project, 'architecture', 'today.json');
  const today = readJson(todayFile);
  today.data = [{ name: 'orders', kind: 'table', fields: ['total_cents'], evidence: [EV.sqlite] }];
  writeJson(todayFile, today);
  script('verify_claims.js', project, 'prepare');
  const dir = path.join(project, 'architecture', 'verify');
  const sent = fs.readdirSync(dir).flatMap((f) => readJson(path.join(dir, f)).packets.map((x) => x.kind));
  const data = { id: 'DATA-orders', kind: 'data', raw: [code('src/db/schema.sql', 1, fs.readFileSync(path.join(project, 'src/db/schema.sql'), 'utf8').split('\n')[0].trim())], fields: ['total_cents', 'no_such_column'] };
  const v = verify.scriptVerdict(project, data);
  return { ok: claims.some((c) => c.kind === 'part') && sent.includes('part') && sent.includes('data') && v.verdict === 'not_supported' && v.reason.includes('no_such_column'), detail: `${[...new Set(sent)].join(', ')} | ${v.reason}` };
});

add('SP-3', 'A part is verified as soon as its Reader finishes, and its verdicts still count after the merge', async () => {
  const { project, plan } = await plannedShop();
  const id = plan.parts[0].id;
  writeJson(path.join(project, 'architecture', 'data', 'areas', `${id}.json`), fullArea(plan, id));
  script('verify_claims.js', project, 'prepare', '--area', id);
  const dir = path.join(project, 'architecture', 'verify');
  const packets = fs.readdirSync(dir).flatMap((f) => readJson(path.join(dir, f)).packets);
  for (const pass of ['first pass', 'second independent pass']) {
    recordAs(project, await answerFile(project, packets.map((x) => ({ id: x.id, verdict: 'supported', reason: `shown (${pass})` }))));
  }
  const verify = await load('verify_claims.js');
  const before = verify.verificationProblems(project).filter((x) => x.startsWith('BEH-'));
  const step = (part, what, ev) => ({ part, what, evidence: [ev] });
  writeJson(path.join(project, 'architecture', 'data', 'areas', 'WORKFLOWS.json'), { key_actions: [{ id: 'ACT-001', type: 'main_action', name: 'Checkout', steps: [step('PART-checkout-api', 'Reads the cart', EV.body), step('PART-checkout-api', 'Charges', EV.charge)] }], workflows_absent: [], notes: {} });
  script('parts.js', project, 'merge');
  const after = verify.verificationProblems(project).filter((x) => x.startsWith('BEH-'));
  return { ok: packets.length === 4 && packets.every((x) => x.id.startsWith('BEH-')) && before.length === 0 && after.length === 0, detail: `${packets.length} packets; open before ${before.length}, after merge ${after.length}` };
});

add('SP-4', 'A fast dispute escalates to the strong model; a fast "supported" still needs a second independent pass', async () => {
  // Closure needs two independent supported verdicts: the fast pass is a filter and a first judgment, never the
  // final word. What it disputes still escalates to the strongest model, as before.
  const project = await verifiedShop();
  script('verify_claims.js', project, 'prepare');
  const dir = path.join(project, 'architecture', 'verify');
  const packets = fs.readdirSync(dir).flatMap((f) => readJson(path.join(dir, f)).packets);
  const answers = packets.map((x, i) => ({ id: x.id, verdict: i === 0 ? 'not_supported' : 'supported', reason: `judged pass one, packet ${i}` }));
  recordAs(project, await answerFile(project, answers), '--model', 'fast');
  const verify = await load('verify_claims.js');
  const open = verify.verificationProblems(project);
  const escalations = open.filter((x) => x.includes('--model strong'));
  const confirmations = open.filter((x) => x.includes('second independent'));
  script('verify_claims.js', project, 'prepare', '--model', 'strong');
  const strong = fs.readdirSync(dir).flatMap((f) => readJson(path.join(dir, f)));
  const strongIds = strong.flatMap((b) => b.packets.map((x) => x.id));
  const ok = escalations.length === 1 && escalations[0].startsWith(packets[0].id)
    && confirmations.length === packets.length - 1
    && strong.every((b) => b.model === 'strong') && strongIds.includes(packets[0].id) && strongIds.includes(packets[1].id);
  return { ok, detail: `escalations ${escalations.length}, confirmations ${confirmations.length}, strong packets ${strongIds.length}` };
});

add('SP-5', 'A test run with a simulated owner may ask every question in one round; a real run may not', async () => {
  const runner = await R();
  const project = copyProject('shop-api');
  const data = baseData();
  data.owner_answers = Array.from({ length: 8 }, (_, i) => answer(`ANS-00${i + 1}`, 1, `q${i}`, `a${i}`));
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), data);
  const real = await runner.CHECKS.topics_covered({ p: runner.paths(project), progress: { path: 'existing' } });
  const test = await runner.CHECKS.topics_covered({ p: runner.paths(project), progress: { path: 'existing', test_run: true } });
  return { ok: real.some((x) => x.includes('per message')) && !test.some((x) => x.includes('per message')), detail: real.filter((x) => x.includes('per message')).join(' | ') };
});

add('S-16', 'An env template (.env.example) may be quoted; a real .env file may not', async () => {
  // Template env files are committed documentation: placeholders by design. In the flaskbb run the Verifier
  // demanded docker/.env.example:36 as decisive evidence while the proof checker forbade the citation — a
  // contradiction. Real env files stay forbidden, and every env-family file (templates included) is still
  // scanned for leaked values, so a real secret pasted into a template is caught anyway.
  const project = copyProject('shop-api');
  fs.writeFileSync(path.join(project, '.env.example'), '# copy to .env and fill in\nPROXY_FIX_ENABLED=true\nSECRET_KEY=changeme-placeholder\n');
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), {
    project: 'shop', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [],
    facts: [
      { id: 'FACT-001', statement: 'Proxy handling is documented as configurable.', evidence: [{ type: 'code', file: '.env.example', line: 2, quote: 'PROXY_FIX_ENABLED=true' }] },
      { id: 'FACT-003', statement: 'The key placeholder is documented.', evidence: [{ type: 'code', file: '.env.example', line: 3, quote: 'SECRET_KEY=changeme-placeholder' }] },
      { id: 'FACT-002', statement: 'The secret key is set.', evidence: [{ type: 'code', file: '.env', line: 1, quote: 'SECRET_KEY' }] },
    ],
  });
  const proof = (await load('check_proof.js')).checkProof(project, { only: ['phase-1.json'] });
  const template = proof.problems.filter((x) => x.includes('FACT-001') || x.includes('FACT-003'));
  const real = proof.problems.filter((x) => x.includes('FACT-002') && x.includes('Never quote'));
  return { ok: template.length === 0 && real.length === 1, detail: `template: ${template.join(' | ') || 'clean'} // real: ${real.join(' | ') || 'NOT CAUGHT'}` };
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

// ---------- Plan 1.8: claims that say only what was proven, and verdicts that can be checked ----------

const shopWith = async (over) => {
  const { project, plan } = await plannedShop();
  const id = plan.parts[0].id;
  const area = fullArea(plan, id);
  over(area);
  writeJson(path.join(project, 'architecture', 'data', 'areas', `${id}.json`), area);
  return script('parts.js', project, 'check', id);
};
const factShop = (evidence = [{ type: 'code', file: 'src/db/index.js', line: 1, quote: "require('better-sqlite3')" }], extra = {}) => {
  const project = copyProject('shop-api');
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), {
    project: 'shop', owner_answers: [], topics: {}, reference_platforms: [], wishes: [], open_questions: [], problems: [],
    facts: [{ id: 'FACT-001', statement: 'The data is stored in SQLite.', evidence }], ...extra,
  });
  return project;
};

add('TR-1', 'A false sentence about a part\'s job goes to the Verifier; a real quote beside it does not pass it', async () => {
  // Before plan 1.8 this passed with no Verifier: the script saw that the quote was on its line and looked no further.
  const { project } = await mergedShop();
  const file = path.join(project, 'architecture', 'today.json');
  const today = readJson(file);
  today.parts[0] = { ...today.parts[0], job: 'Hashes passwords with bcrypt', evidence: [code('src/routes/auth.js', 9, 'user.password !== password')] };
  writeJson(file, today);
  const verify = await load('verify_claims.js');
  const open = verify.verificationProblems(project).filter((x) => x.startsWith(today.parts[0].id));
  script('verify_claims.js', project, 'prepare');
  const dir = path.join(project, 'architecture', 'verify');
  const sent = fs.readdirSync(dir).flatMap((f) => readJson(path.join(dir, f)).packets).find((x) => x.id === today.parts[0].id);
  return { ok: open.length === 1 && open[0].includes('not verified') && Boolean(sent?.claim.includes('bcrypt')), detail: open.join(' | ') || 'passed unjudged' };
});

add('TR-2', 'A "supported" that names a file that does not exist, a wrong quote, no search, or an invented search result is refused', async () => {
  const project = factShop();
  const base = { id: 'FACT-001', verdict: 'supported', reason: 'looks fine' };
  const tries = {
    'does not exist': { ...base, decided_by: 'no/such/file.js:999', quote: 'anything at all' },
    'is not on the line': { ...base, quote: 'this is not on that line' },
    'needs "searched"': { ...base, searched: [] },
    'it is on 1': { ...base, searched: [{ text: "require('better-sqlite3')", found: 0 }] },
    'it is on 0': { ...base, searched: [{ text: 'no-such-text-in-this-project', found: 7 }] },
    'needs decided_by': { ...base, decided_by: null },
  };
  const missed = [];
  for (const [want, item] of Object.entries(tries)) {
    const r = recordAs(project, await answerFile(project, [item]));
    if (!(r.code !== 0 && r.out.includes(want) && r.out.includes('Recorded 0 verdicts'))) missed.push(`${want}: ${r.out.trim()}`);
  }
  const good = recordAs(project, await answerFile(project, [base]));
  return { ok: !missed.length && good.code === 0, detail: missed.join(' | ') || good.out };
});

add('TR-3', 'One agent counts once: the same agent cannot confirm its own verdict, and an answer with no agent is refused', async () => {
  const project = factShop();
  const verify = await load('verify_claims.js');
  const write = (reason) => answerFile(project, [{ id: 'FACT-001', verdict: 'supported', reason }]);
  const none = script('verify_claims.js', project, 'record', await write('no agent'));
  for (const reason of ['first look', 'second look, other words']) script('verify_claims.js', project, 'record', await write(reason), '--agent', 'one');
  const same = verify.verificationProblems(project);
  script('verify_claims.js', project, 'record', await write('another agent'), '--agent', 'two');
  const two = verify.verificationProblems(project);
  return { ok: none.code !== 0 && none.out.includes('--agent') && same.length === 1 && same[0].includes('second') && two.length === 0, detail: `same: ${same.join(' | ')}; two: ${two.join(' | ')}` };
});

add('TR-4', 'A verdict typed into verification.json, or a saved answer edited later, does not count', async () => {
  const project = factShop();
  const verify = await load('verify_claims.js');
  const store = path.join(project, 'architecture', 'data', 'verification.json');
  const hash = verify.collectClaims(project)[0].hash;
  const typed = (agent) => ({ hash, verdict: 'supported', reason: 'typed by hand', said: 'typed by hand', decided_by: 'src/db/index.js:1', model: 'strong', agent, answer: 'f'.repeat(64) });
  writeJson(store, { verdicts: { 'FACT-001': { entries: [typed('a'), typed('b')] } } });
  const hand = verify.verificationProblems(project);
  fs.rmSync(store);
  await supportedTwice(project, 'FACT-001');
  const real = verify.verificationProblems(project);
  const kept = path.join(project, 'architecture', 'data', 'verifier-answers');
  const one = path.join(kept, fs.readdirSync(kept)[0]);
  fs.writeFileSync(one, fs.readFileSync(one, 'utf8').replace('shown at', 'SHOWN at'));
  const edited = verify.verificationProblems(project);
  const caught = (list) => list.length === 1 && list[0].includes('does not match a saved');
  return { ok: caught(hand) && real.length === 0 && caught(edited), detail: `hand: ${hand} | real: ${real} | edited: ${edited}` };
});

add('TR-5', 'A claim resting on the owner\'s words needs no code line or code search', async () => {
  // The adversarial pre-test rejected an owner's own answer because code could not prove it.
  const project = factShop([{ type: 'owner', answer: 'ANS-001', quote: 'about forty' }], { owner_answers: [{ id: 'ANS-001', round: 1, question: 'How many users?', answer: 'About forty people.' }] });
  const verify = await load('verify_claims.js');
  const out = [];
  for (const reason of ['the owner says it', 'the answer gives the number']) out.push(recordAs(project, await answerFile(project, [{ id: 'FACT-001', verdict: 'supported', reason, decided_by: null, searched: [] }])).out.trim());
  return { ok: verify.verificationProblems(project).length === 0, detail: out.join(' | ') };
});

add('TR-6', 'run-cli hands over the batch without naming a file the Verifier may not read, and records its answer under the claude session', async () => {
  const project = factShop();
  script('verify_claims.js', project, 'prepare');
  const answer = readJson(await answerFile(project, [{ id: 'FACT-001', verdict: 'supported', reason: 'line 1 loads it' }]));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-bin-'));
  fs.writeFileSync(path.join(bin, 'claude'), `#!${process.execPath}\n// It behaves as the real one does with this deny rule: a path in architecture/ cannot be opened.
const given = require('fs').readFileSync(0, 'utf8');
const blocked = process.argv[process.argv.indexOf('-p') + 1].includes('architecture/');
const ok = !blocked && given.includes('"packets"') && process.argv.includes('Read(./architecture/**)');
console.log(JSON.stringify({ session_id: 'session-1', result: ok ? ${JSON.stringify(JSON.stringify(answer))} : 'I could not read the batch file.' }));\n`, { mode: 0o755 });
  const r = spawnSync(process.execPath, [path.join(SKILL, 'scripts', 'verify_claims.js'), 'run-cli', '--project', project], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const entry = readJson(path.join(project, 'architecture', 'data', 'verification.json')).verdicts['FACT-001']?.entries[0];
  return { ok: r.status === 0 && entry?.agent === 'session-1', detail: `${r.stdout}${r.stderr}` };
});

add('SC-1', '"Only", "every" or "never" beyond the cited lines needs a search; a complete one passes', async () => {
  const claim = (over) => (area) => Object.assign(area.behaviour[1], { statement: 'Checkout is the only route that reads `cardToken`.', scope: 'project', ...over });
  const bare = await shopWith(claim({}));
  const real = (await load('scope.js')).searchProject(path.join(PROJECTS, 'shop-api'), 'cardToken');
  const short = await shopWith(claim({ searches: [{ text: 'cardToken', hits: real.slice(1) }] }));
  const invented = await shopWith(claim({ searches: [{ text: 'cardToken', hits: [...real, 'src/server.js:1'] }] }));
  const full = await shopWith(claim({ searches: [{ text: 'cardToken', hits: real }] }));
  return { ok: expectFail(bare, 'with no search behind it') && expectFail(short, `is also at ${real[0]}`) && expectFail(invented, 'is not at src/server.js:1') && full.code === 0, detail: [bare, short, invented, full].map((x) => x.out.trim().split('\n')[0]).join(' | ') };
});

add('SC-2', 'A finding tells its consequence, may take several sentences, and has a scope and an importance', async () => {
  const set = (over) => (area) => Object.assign(area.behaviour[0], over);
  const whole = { statement: 'When Stripe answers with an error, `charge` throws. The order is saved after it, so none is written.', importance: 'high', consequence: 'A customer whose card is declined sees an error page and has no order.' };
  const good = await shopWith(set(whole));
  const mute = await shopWith(set({ ...whole, consequence: undefined }));
  const level = await shopWith(set({ importance: undefined }));
  const every = await shopWith(set({ ...whole, scope: 'file', consequence: 'Every customer loses the order when this happens.' }));
  const long = await shopWith(set({ statement: `The charge throws ${'and the error goes on '.repeat(30)}` }));
  const none = await shopWith(set({ scope: undefined }));
  return { ok: good.code === 0 && expectFail(mute, 'no "consequence"') && expectFail(level, 'how bad') && expectFail(every, '"every"') && expectFail(long, 'more than one finding') && expectFail(none, 'scope'), detail: [good, mute, level, every, long, none].map((x) => x.out.trim().split('\n')[0]).join(' | ') };
});

add('SC-6', 'The consequence is judged with its claim and shown to the owner, the worst first', async () => {
  const { project, plan } = await mergedShop();
  const id = plan.parts[0].id;
  const file = path.join(project, 'architecture', 'data', 'areas', `${id}.json`);
  const area = readJson(file);
  const b = area.behaviour[0];
  area.behaviour.push({ ...b, id: b.id.replace(/-1$/, '-9'), importance: 'high', consequence: 'A declined customer has no order and sees an error page.' });
  writeJson(file, area);
  script('parts.js', project, 'merge');
  const verify = await load('verify_claims.js');
  const c = verify.collectClaims(project).find((x) => x.id === b.id.replace(/-1$/, '-9'));
  (await load('render.js')).renderPhase1(project);
  const page = fs.readFileSync(path.join(project, 'architecture', 'current-system-inventory.md'), 'utf8');
  return { ok: c.claim.includes(' Consequence: A declined customer') && page.includes('Why it matters') && page.indexOf(c.id) < page.indexOf(`${b.id} `), detail: c.claim };
});

add('SC-3', 'A part\'s job, a connection or a workflow step may not claim every case', async () => {
  const job = await shopWith((a) => { a.parts[0].job = 'The only place that charges cards'; });
  const conn = await shopWith((a) => { a.connections[0].what = 'saves every order'; });
  const { project } = await mergedShop();
  const flows = path.join(project, 'architecture', 'data', 'areas', 'WORKFLOWS.json');
  const w = readJson(flows);
  w.key_actions[0].steps[0].what = 'Always checks the cart';
  writeJson(flows, w);
  script('parts.js', project, 'merge');
  const runner = await R();
  const step = await runner.CHECKS.today_valid({ p: runner.paths(project), progress: { path: 'existing' } });
  return { ok: expectFail(job, 'claims every case') && expectFail(conn, 'claims every case') && step.some((x) => x.includes('ACT-001.1') && x.includes('claims every case')), detail: [job.out.split('\n')[0], conn.out.split('\n')[0], ...step].join(' | ') };
});

add('SC-4', 'The Verifier sees how far a claim reaches and what was searched', async () => {
  const { project } = await mergedShop();
  const c = (await load('verify_claims.js')).collectClaims(project).find((x) => x.id.startsWith('BEH-') && x.claim.includes('deletes orders'));
  return { ok: c.claim.includes('(in the whole project)') && c.evidence.some((e) => e.type === 'search' && e.text === 'DELETE FROM'), detail: c.claim };
});

add('TR-7', 'A sentence changed in today.json after the merge fails', async () => {
  const { project } = await mergedShop();
  const file = path.join(project, 'architecture', 'today.json');
  const today = readJson(file);
  today.behaviour[0].statement = 'Orders are kept for 30 days.';
  writeJson(file, today);
  const runner = await R();
  const problems = await runner.CHECKS.today_valid({ p: runner.paths(project), progress: { path: 'existing' } });
  return { ok: problems.some((x) => x.includes('does not match the parts')), detail: problems.join(' | ') };
});

add('TR-8', 'A Verifier\'s "no" survives a deleted record, a badly written line and a citation fix; two strong agents can overrule a fast one', async () => {
  const verify = await load('verify_claims.js');
  const no = (over = {}) => ({ id: 'FACT-001', verdict: 'not_supported', reason: 'wrong', ...over });
  const open = (project) => verify.verificationProblems(project);
  const gone = factShop();
  recordAs(gone, await answerFile(gone, [no()]));
  fs.rmSync(path.join(gone, 'architecture', 'data', 'verification.json'));
  await supportedTwice(gone, 'FACT-001');
  const badLine = factShop();
  recordAs(badLine, await answerFile(badLine, [no({ decided_by: 'src/db/index.js:1-3' })]));
  await supportedTwice(badLine, 'FACT-001');
  const fixed = factShop();
  recordAs(fixed, await answerFile(fixed, [no()]));
  recordAs(fixed, await answerFile(fixed, [no({ verdict: 'partly', citation_only: true, decided_by: 'src/server.js:14', quote: 'app.listen(' })]));
  await supportedTwice(fixed, 'FACT-001');
  const fast = factShop();
  recordAs(fast, await answerFile(fast, [no()]), '--model', 'fast');
  await supportedTwice(fast, 'FACT-001');
  const results = [gone, badLine, fixed, fast].map((p) => open(p).length);
  return { ok: results.join() === '1,1,1,0', detail: `open: ${results.join()} (want 1,1,1,0)` };
});

add('TR-9', 'An import cited at a line that imports nothing goes to the Verifier', async () => {
  const { project } = await mergedShop();
  const file = path.join(project, 'architecture', 'today.json');
  const today = readJson(file);
  const ids = today.parts.map((x) => x.id);
  today.connections = [{ from: ids[0], to: ids[1], kind: 'imports', evidence: [EV.listen] }, { from: ids[1], to: ids[0], kind: 'imports', evidence: [code('src/routes/checkout.js', 2, "const db = require('../db');")] }];
  writeJson(file, today);
  const verify = await load('verify_claims.js');
  const got = verify.collectClaims(project).filter((c) => c.id.startsWith('CONN-')).map((c) => verify.isScriptClaim(c));
  return { ok: got.join() === 'false,true', detail: got.join() };
});

add('TR-10', 'An owner quote beside code proof does not switch off the proof rules, and a repaired verdict cannot move to another claim', async () => {
  const verify = await load('verify_claims.js');
  const sqlite = { type: 'code', file: 'src/db/index.js', line: 1, quote: "require('better-sqlite3')" };
  const mixed = factShop([sqlite, { type: 'owner', answer: 'ANS-001', quote: 'None' }], { owner_answers: [{ id: 'ANS-001', round: 1, question: 'Laws?', answer: 'None' }] });
  const r = recordAs(mixed, await answerFile(mixed, [{ id: 'FACT-001', verdict: 'supported', reason: 'ok', decided_by: null, searched: [] }]));
  const moved = factShop();
  const fix = { id: 'FACT-001', verdict: 'partly', citation_only: true, decided_by: 'src/db/index.js:3', quote: 'new Database(' };
  for (const reason of ['line 3 is better', 'line 3 shows it']) recordAs(moved, await answerFile(moved, [{ ...fix, reason }]));
  const before = verify.verificationProblems(moved);
  const dataFile = path.join(moved, 'architecture', 'data', 'phase-1.json');
  const data = readJson(dataFile);
  data.facts[0].statement = 'The data is stored in a PostgreSQL cluster.';
  writeJson(dataFile, data);
  const store = path.join(moved, 'architecture', 'data', 'verification.json');
  const v = readJson(store);
  const now = verify.collectClaims(moved)[0].hash;
  v.verdicts['FACT-001'].entries.forEach((e) => { e.hash = now; });
  writeJson(store, v);
  const after = verify.verificationProblems(moved);
  return { ok: r.code !== 0 && before.length === 0 && after.length === 1, detail: `mixed ${r.out.trim()} | before ${before} | after ${after}` };
});

add('TR-11', 'A deleted file, a bracket before the answer and a path with a space do not crash or lose a verdict', async () => {
  const verify = await load('verify_claims.js');
  const project = factShop();
  fs.writeFileSync(path.join(project, 'src', 'my file.js'), 'const value = 42;\n');
  const spaced = verify.citationFix(project, { verdict: 'partly', citation_only: true, decided_by: 'src/my file.js:1', quote: 'value = 42' }, null);
  const list = verify.parseAnswer('I read app/[id]/page.tsx first. [{"id":"X"}]');
  fs.rmSync(path.join(project, 'src', 'db', 'index.js'));
  const status = script('verify_claims.js', project, 'status');
  return { ok: Boolean(spaced) && list[0].id === 'X' && !status.out.includes('ENOENT'), detail: status.out.slice(0, 200) };
});

add('SC-5', 'Ordinary terms are not absolute claims; "sole" and a quoted "only" are', async () => {
  const { absoluteWords } = await load('scope.js');
  const plain = ['The volume is read-only.', 'It awaits Promise.all here.', 'Sends no-store.', 'Retries at most 5 times.', 'Runs `for (;;) all()`.'].flatMap((x) => absoluteWords(x));
  const caught = ['The "only" route.', 'The sole route.', 'Used exclusively here.'].every((x) => absoluteWords(x).length === 1);
  const eg = await shopWith((a) => { a.behaviour[0].statement = 'An outside service, e.g. Stripe, is called with `a; b`.'; });
  return { ok: plain.length === 0 && caught && eg.code === 0, detail: `${plain} | ${eg.out}` };
});

// ---------- Plan 1.9: facts keep their meaning ----------

const eff = (b, over = {}) => ({ id: b[0].id.replace('BEH-', 'EFF-'), part: b[0].part, scope: 'cited_lines', importance: 'high', follows_from: [b[0].id], statement: 'When Stripe answers with an error, `charge` throws before the order is saved.', ...over });

add('EF-1', 'An effect may not reach past its facts, use absolute words, or rest on nothing', async () => {
  const w = (over) => shopWith((a) => { a.effects = [eff(a.behaviour, over(a))]; });
  const good = await w(() => ({}));
  const wide = await w(() => ({ scope: 'project' }));
  const abs = await w(() => ({ statement: 'When Stripe fails, every order is lost for good.' }));
  const none = await w(() => ({ follows_from: ['BEH-nope-9'] }));
  const example = await shopWith((a) => { a.effects = [eff(a.behaviour, { statement: 'After one failed first connection, messages passed to `sendMessage` are lost until the process restarts, and its callers see no error.' })]; });
  return { ok: example.code === 0 && good.code === 0 && expectFail(wide, 'further than any fact') && expectFail(abs, '"every"') && expectFail(none, 'does not have'), detail: [good, wide, abs, none].map((x) => x.out.trim().split('\n')[0]).join(' | ') };
});

add('EF-2', 'An effect waits for its facts, carries them to the Verifier, reopens when one changes, and is shown first', async () => {
  const { project, plan } = await mergedShop();
  const id = plan.parts[0].id;
  const file = path.join(project, 'architecture', 'data', 'areas', `${id}.json`);
  const area = readJson(file);
  area.effects = [eff(area.behaviour)];
  writeJson(file, area);
  script('parts.js', project, 'merge');
  const verify = await load('verify_claims.js');
  const [e, f] = [area.effects[0].id, area.behaviour[0].id];
  const batch = () => { script('verify_claims.js', project, 'prepare', '--area', id); const d = path.join(project, 'architecture', 'verify'); return fs.readdirSync(d).flatMap((x) => readJson(path.join(d, x)).packets); };
  const early = batch().some((x) => x.id === e);
  for (const b of area.behaviour) await supportedTwice(project, b.id);
  const packet = batch().find((x) => x.id === e);
  await supportedTwice(project, e);
  const open = () => verify.verificationProblems(project).filter((x) => x.startsWith(e)).length;
  const closed = open() === 0;
  (await load('render.js')).renderPhase1(project);
  const page = fs.readFileSync(path.join(project, 'architecture', 'current-system-inventory.md'), 'utf8');
  area.behaviour[0].statement = 'If Stripe answers with an error the charge call rejects.';
  writeJson(file, area);
  const reopened = open() === 1;
  const carries = JSON.stringify(packet?.evidence ?? '').includes(f) && packet.evidence.some((x) => x.type === 'code');
  const first = page.indexOf('## What it means') > 0 && page.indexOf('## What it means') < page.indexOf('## When an outside call fails');
  return { ok: !early && carries && closed && reopened && first, detail: JSON.stringify({ early, carries, closed, reopened, first }) };
});

add('EF-3', 'Prepare never calls a rejected claim done', async () => {
  const project = factShop();
  recordAs(project, await answerFile(project, [{ id: 'FACT-001', verdict: 'not_supported', reason: 'no' }]));
  const r = script('verify_claims.js', project, 'prepare');
  return { ok: r.code !== 0 && r.out.includes('still open'), detail: r.out.trim() };
});

// The audit tool, on a part with 30 or more facts and one effect.
async function auditable() {
  const { project, plan } = await plannedShop();
  const area = fullArea(plan, plan.parts[0].id);
  const base = area.behaviour[0];
  for (let i = 5; i <= 34; i += 1) area.behaviour.push({ ...base, id: base.id.replace(/-1$/, `-${i}`), statement: `Fact number ${i} about the charge.` });
  area.effects = [eff(area.behaviour)];
  const areaFile = path.join(project, 'architecture', 'data', 'areas', `${plan.parts[0].id}.json`);
  writeJson(areaFile, area);
  const verify = await load('verify_claims.js');
  const closeAll = async () => { for (const pass of ['one', 'two']) recordAs(project, await answerFile(project, verify.collectClaims(project).map((c) => ({ id: c.id, verdict: 'supported', reason: `shown ${pass}` })))); };
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-audit-'));
  const plant = (t, effects = 3) => Array.from({ length: 10 }, (_, i) => ({ part: 'PART-sqlite', scope: 'file', claim: `Plant ${t} ${i} holds.`, evidence: [EV.sqlite], ...(i < effects ? { follows_from: [area.behaviour[0].id] } : {}) }));
  writeJson(path.join(out, 'planted.json'), { false: plant('f'), true: plant('t') });
  const audit = (cmd, ...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'audit.js'), cmd, ...args, '--project', project, '--out', out], { encoding: 'utf8' }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  // The checker answers as the labels say, unless told to disagree with some of them.
  const checkPlants = (disagree = () => false) => {
    const listed = audit('plants', '--planted', path.join(out, 'planted.json'));
    if (listed.code !== 0) return listed;
    const packets = readJson(path.join(out, 'plant-check.json'));
    writeJson(path.join(out, 'check.json'), packets.map((p) => ({ id: p.id, verdict: /Plant f/.test(p.claim) !== disagree(p) ? 'wrong' : 'correct', failing_words: 'Plant', reason: 'r', decided_by: 'src/db/index.js:1', quote: 'better-sqlite3' })));
    return audit('plants-ok', '--planted', path.join(out, 'planted.json'), path.join(out, 'check.json'));
  };
  const sample = () => audit('sample', '--kind', 'behaviour', '--n', '30', '--all-effects', '--planted', path.join(out, 'planted.json'));
  return { project, plan, area, areaFile, closeAll, out, audit, sample, plant, checkPlants };
}

add('TR-12', 'Recording a corrected answer again accepts the good verdicts quietly; a part-wide claim lists its files', async () => {
  const project = factShop();
  const file = await answerFile(project, [{ id: 'FACT-001', verdict: 'supported', reason: 'ok' }]);
  const again = [1, 2].map(() => script('verify_claims.js', project, 'record', file, '--agent', 'same')).pop();
  const { project: shop, plan } = await plannedShop();
  const area = fullArea(plan, plan.parts[0].id);
  Object.assign(area.behaviour[3], { scope: 'part' });
  writeJson(path.join(shop, 'architecture', 'data', 'areas', `${plan.parts[0].id}.json`), area);
  const c = (await load('verify_claims.js')).collectClaims(shop).find((x) => x.id === area.behaviour[3].id);
  const listed = c.evidence.find((e) => e.files_of_this_part)?.files_of_this_part;
  return { ok: again.code === 0 && again.out.includes('ALREADY RECORDED') && !again.out.includes('SKIPPED') && listed?.join() === plan.parts[0].files.join(), detail: again.out };
});

add('AU-1', 'The audit refuses open claims, a sample with no effects, and "owner" as proof about code; one wrong effect fails it', async () => {
  const a = await auditable();
  const open = a.sample();
  writeJson(a.areaFile, { ...a.area, effects: [] });
  const none = a.sample();
  writeJson(a.areaFile, a.area);
  await a.closeAll();
  writeJson(path.join(a.out, 'planted.json'), { false: a.plant('f', 0), true: a.plant('t') });
  a.checkPlants();
  const untested = a.sample();
  writeJson(path.join(a.out, 'planted.json'), { false: a.plant('f'), true: a.plant('t') });
  const unchecked = a.sample();
  const unfair = a.checkPlants((p) => p.claim.includes('Plant f 4 '));
  a.checkPlants();
  const drawn = a.sample();
  const key = readJson(path.join(a.out, 'KEY.json')).rows;
  const packets = readJson(path.join(a.out, 'packets.json'));
  const alike = packets.every((p) => /^PART-[a-z-]+ \(in /.test(p.claim));
  const answers = (tag, wrong, over = {}) => {
    const f = path.join(a.out, `${tag}.json`);
    writeJson(f, key.map((r) => ({ id: r.id, verdict: r.type === 'false' || wrong(r) ? 'wrong' : 'correct', failing_words: 'PART', reason: tag, decided_by: 'src/db/index.js:1', quote: 'better-sqlite3', ...over })));
    return f;
  };
  const models = ['--writer-model', 'one', '--auditor-model', 'two'];
  const sameModel = a.audit('score', '--writer-model', 'One', '--auditor-model', 'one', answers('a', () => false), answers('b', () => false));
  const good = a.audit('score', ...models, answers('a', () => false), answers('b', () => false));
  const bad = a.audit('score', ...models, answers('a', (r) => r.group === 'effect'), answers('b', (r) => r.group === 'effect'));
  const owner = a.audit('score', ...models, answers('a', () => false, { decided_by: 'owner' }), answers('b', () => false));
  return { ok: expectFail(open, 'still open') && expectFail(none, 'no effects') && expectFail(untested, 'must be effects') && expectFail(unchecked, 'not been checked') && expectFail(unfair, 'REPLACE  planted-false-4') && drawn.code === 0 && alike && good.code === 0 && good.out.includes('effects 1/1') && expectFail(sameModel, 'same model') && bad.code === 1 && owner.code === 2, detail: [open, none, drawn, good, bad, owner].map((x) => `${x.code} ${x.out.trim().slice(0, 110)}`).join(' | ') + ` alike ${alike}` };
});

add('AU-2', 'The meaning check fails when a true, high finding is lost, lists a medium one, and refuses invented ids', async () => {
  const a = await auditable();
  const old = a.audit('old', '--parts', a.plan.parts[0].id);
  const rows = readJson(path.join(a.out, 'old-findings.json'));
  // Rows 0: high. 1 to 5: medium. The rest: low. The second agent waves everything away, which must change nothing.
  const judge = (n, waved) => writeJson(path.join(a.out, `old-judged-${n}.json`), rows.map((r, i) => ({ id: r.id, true: !waved, importance: waved ? 'low' : i === 0 ? 'high' : i < 6 ? 'medium' : 'low', meaning: 'It breaks.', reason: `agent ${n}` })));
  judge(1, true);
  judge(2, true);
  const empty = a.audit('kept');
  judge(1, false);
  const kept = a.audit('kept');
  const id = a.area.effects[0].id;
  const ok = { verdict: 'kept', new_ids: [id] };
  const say = (first, ...mediums) => { writeJson(path.join(a.out, 'meaning-judged.json'), rows.slice(0, 6).map((r, i) => ({ id: r.id, ...(i === 0 ? first : mediums[i - 1] ?? ok) }))); return a.audit('meaning'); };
  const lost = { verdict: 'lost', new_ids: [], missing: 'the consequence' };
  const part = { verdict: 'partly', new_ids: [id], missing: 'the consequence' };
  const two = say(ok, part, part);
  const unseen = say(ok, lost, lost, lost);
  const [high, medium, invented] = [say(lost, ok), say(ok, lost), say({ verdict: 'kept', new_ids: ['EFF-none-1'] }, ok)];
  return { ok: old.code === 0 && empty.code === 2 && two.code === 1 && unseen.code === 0 && unseen.out.includes('coverage 2/5') && kept.out.startsWith('6 old') && high.code === 1 && medium.code === 0 && medium.out.includes('LOST') && invented.code === 2, detail: [old, kept, high, medium, invented].map((x) => `${x.code} ${x.out.trim().slice(0, 120)}`).join(' | ') };
});

add('AU-3', 'Missed problems: a high one that two judges confirm fails; a covered one passes; a split needs a third judge', async () => {
  const a = await auditable();
  const item = { title: 'T', what: 'W', file: 'src/db/index.js', line: 1, quote: 'better-sqlite3' };
  const put = (f, v) => writeJson(path.join(a.out, f), v);
  put('miss-1.json', [item]);
  put('miss-2.json', []);
  const early = a.audit('misses-list');
  put('known-missed.json', [item]);
  const listed = a.audit('misses-list');
  const id = a.area.effects[0].id;
  const judge = (n, covered) => put(`miss-judged-${n}.json`, ['M1-1', 'M3-1'].map((m) => ({ id: m, true: true, importance: 'high', covered_by: covered ? [id] : [], reason: 'r' })));
  judge(1, false); judge(2, false);
  const missed = a.audit('misses');
  judge(1, true); judge(2, true);
  const covered = a.audit('misses');
  judge(2, false);
  const split = a.audit('misses');
  judge(3, true);
  const settled = a.audit('misses');
  return { ok: early.code === 2 && listed.code === 0 && missed.code === 1 && covered.code === 0 && split.code === 2 && settled.code === 0, detail: [early, listed, missed, covered, split, settled].map((x) => `${x.code} ${x.out.trim().slice(0, 90)}`).join(' | ') };
});

add('AU-4', 'Connections, data, hosting and parts are claims before the merge, and are sampled in turns', async () => {
  const a = await auditable();
  const kinds = new Set((await load('verify_claims.js')).collectClaims(a.project).map((c) => c.kind));
  await a.closeAll();
  a.checkPlants();
  const few = (a.audit('sample', '--kind', 'behaviour', '--n', '30', '--all-effects', '--others', '30', '--planted', path.join(a.out, 'planted.json')));
  const area = JSON.parse(JSON.stringify(a.area));
  area.hosting = Array.from({ length: 25 }, (_, i) => ({ what: `Process ${i} listens on PORT`, evidence: [EV.listen] }));
  writeJson(a.areaFile, area);
  await a.closeAll();
  a.checkPlants();
  const full = a.audit('sample', '--kind', 'behaviour', '--n', '30', '--all-effects', '--others', '21', '--planted', path.join(a.out, 'planted.json'));
  return { ok: ['part', 'connection', 'hosting'].every((k) => kinds.has(k)) && expectFail(few, 'at least 20') && full.code === 0 && /part 2/.test(full.out) && /connection 1/.test(full.out) && /hosting 18/.test(full.out), detail: `${[...kinds]} | ${few.out} | ${full.out}` };
});

add('AU-5', 'A saved run is refused when an id, a part or a cited file is missing; the interview copy drops the old judgments', async () => {
  const { project, plan } = await mergedShop();
  const data = baseData();
  data.owner_answers = [{ ...answer('ANS-001', 1, 'Like?', 'checkout is one page'), clarity: 'clear' }];
  data.facts = Array.from({ length: 20 }, (_, i) => ({ id: `FACT-${100 + i}`, statement: `Fact ${i}.`, evidence: [EV.sqlite] }));
  data.reference_platforms = [{ name: 'Shopify', link: 'https://shopify.com', likes: 'x' }];
  writeJson(path.join(project, 'architecture', 'data', 'phase-1.json'), data);
  writeJson(path.join(project, 'architecture', 'data', 'verification.json'), { verdicts: {} });
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-doc-'));
  const tool = (...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'audit.js'), ...args, '--project', project], { encoding: 'utf8' }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const ids = (await load('verify_claims.js')).collectClaims(project).map((c) => c.id).slice(0, 30);
  const doctor = (list, parts) => { writeJson(path.join(out, 'ids.json'), list); return tool('doctor', '--out', out, '--ids', path.join(out, 'ids.json'), '--parts', parts); };
  const good = doctor(ids, plan.parts[0].id);
  const id = doctor([...ids.slice(1), 'BEH-nope-1'], plan.parts[0].id);
  const part = doctor(ids, 'AREA-nope');
  const inter = tool('interview', '--out', out, '--product', 'shopify');
  const copy = readJson(path.join(out, 'architecture', 'data', 'phase-1.json'));
  fs.rmSync(path.join(project, 'src', 'services', 'payments.js'));
  const file = doctor(ids, plan.parts[0].id);
  return { ok: ids.length === 30 && good.code === 0 && good.out.includes('USABLE') && expectFail(id, 'BEH-nope-1') && expectFail(part, 'AREA-nope') && expectFail(file, 'not here') && inter.code === 0 && !('clarity' in copy.owner_answers[0]), detail: [ids.length, good, id, part, file, inter].map((x) => (x.out ? `${x.code} ${x.out.trim().slice(0, 120)}` : x)).join(' | ') };
});

add('RS-4', 'A web or gap claim may say "every" only when its quote does', async () => {
  const runner = await R();
  const r = goodResearch();
  r.seen[0].statement = 'Every checkout is one page';
  const bad = await runner.CHECKS.research_done({ p: runner.paths(researchedShop(r)) });
  const { quotedWordProblems } = await load('scope.js');
  const quoted = quotedWordProblems('x', 'Every plan has it', [{ quote: 'Every plan includes checkout' }]);
  const gaps = await load('gaps.js');
  const project = huntedShop({ 'round-1-A.json': [{ ...finding('GAP-1A-1', 'medium'), what: 'Every order is lost.' }], 'round-1-B.json': [] });
  const gap = await gaps.gapProblems(project, noVerify);
  return { ok: bad.some((x) => x.includes('"every"')) && !quoted.length && gap.some((x) => x.includes('"every"')), detail: [...bad, ...gap].join(' | ') };
});

add('AU-6', 'Every voided auditor is named at once; a trap shown to be unfair is left out; two models may audit', async () => {
  const a = await auditable();
  await a.closeAll();
  a.checkPlants();
  a.sample();
  const key = readJson(path.join(a.out, 'KEY.json')).rows;
  const traps = key.filter((r) => r.type === 'false').map((r) => r.id);
  const answers = (tag, missed) => { const f = path.join(a.out, `${tag}.json`); writeJson(f, key.map((r) => ({ id: r.id, verdict: r.type === 'false' && !missed.includes(r.id) ? 'wrong' : 'correct', failing_words: 'PART', reason: tag, decided_by: 'src/db/index.js:1', quote: 'better-sqlite3' }))); return f; };
  const score = (x, y, models = 'claude, codex') => a.audit('score', '--writer-model', 'claude', '--auditor-model', models, answers('a', x), answers('b', y));
  const both = score(traps.slice(0, 2), traps.slice(0, 1));
  const same = score([], [], 'claude, Claude');
  writeJson(path.join(a.out, 'void-plants.json'), [{ id: traps[0], reason: 'true as written', by: 'owner' }]);
  const fair = score(traps.slice(0, 2), traps.slice(0, 1));
  const good = score(traps.slice(0, 1), traps.slice(0, 1));
  writeJson(path.join(a.out, 'void-plants.json'), traps.slice(0, 3).map((id) => ({ id, reason: 'x', by: 'owner' })));
  const many = score([], []);
  writeJson(path.join(a.out, 'void-plants.json'), [{ id: key.find((r) => r.type === 'real').id, reason: 'x', by: 'owner' }]);
  const real = score([], []);
  return { ok: both.out.includes('auditor 1') && both.out.includes('auditor 2') && expectFail(same, 'same model') && fair.out.includes('auditor 1') && !fair.out.includes('auditor 2') && good.code === 0 && many.code === 2 && real.code === 2, detail: [both, same, fair, good, many, real].map((x) => `${x.code} ${x.out.trim().slice(0, 130)}`).join(' | ') };
});

add('AU-8', 'A pilot judges all findings when there are 15 to 30, and wants planted claims with a consequence', async () => {
  const a = await auditable();
  a.area.behaviour = a.area.behaviour.slice(0, 20);
  a.area.behaviour[0].consequence = 'A declined customer has no order and sees an error page.';
  delete a.area.effects;
  a.area.hosting = Array.from({ length: 12 }, (_, i) => ({ what: `Process ${i} listens on PORT`, evidence: [EV.listen] }));
  writeJson(a.areaFile, a.area);
  await a.closeAll();
  const planted = (many) => writeJson(path.join(a.out, 'planted.json'), Object.fromEntries(['false', 'true'].map((k) => [k, a.plant(k[0], 0).map((x, i) => (i < many ? { ...x, consequence: 'Something breaks for the customer.' } : x))])));
  const run = (...more) => a.audit('sample', '--kind', 'behaviour', '--n', '30', '--others', '30', ...more, '--planted', path.join(a.out, 'planted.json'));
  planted(0); a.checkPlants();
  const mute = run('--pilot');
  planted(5); a.checkPlants();
  const full = run();
  const pilot = run('--pilot');
  return { ok: expectFail(mute, 'need a "consequence"') && expectFail(full, '30 are needed') && pilot.code === 0 && pilot.out.includes('20 claims of 20'), detail: [mute, full, pilot].map((x) => `${x.code} ${x.out.trim().slice(0, 160)}`).join(' | ') };
});

add('AU-7', 'The recheck counts what the Verifier caught, missed and rejected too much, and leaks no audit result', async () => {
  const a = await auditable();
  await a.closeAll();
  a.checkPlants();
  a.sample();
  const real = readJson(path.join(a.out, 'KEY.json')).rows.filter((r) => r.type === 'real').map((r) => r.real);
  // A real score file, from the real scorer. A made-up one hid a mismatch of ids.
  const rows = readJson(path.join(a.out, 'KEY.json')).rows;
  const auditor = (tag) => { const f = path.join(a.out, `${tag}.json`); writeJson(f, rows.map((r) => ({ id: r.id, verdict: r.type === 'false' || real.slice(0, 2).includes(r.real) ? 'wrong' : 'correct', failing_words: 'PART', reason: tag, decided_by: 'src/db/index.js:1', quote: 'better-sqlite3' }))); return f; };
  a.audit('score', '--writer-model', 'one', '--auditor-model', 'two', auditor('a'), auditor('b'));
  const scoreFile = path.join(a.out, 'score.json');
  const named = readJson(scoreFile).wrong.map((w) => w.id).sort().join() === real.slice(0, 2).sort().join();
  const tool = (cmd) => { const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'recheck.js'), cmd, '--project', a.project, '--out', a.out], { encoding: 'utf8' }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const made = tool('batches');
  const dir = path.join(a.out, 'recheck');
  const files = fs.readdirSync(dir);
  const leak = files.some((f) => /wrong|audit|planted/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  const early = tool('compare');
  const say = { [real[0]]: { verdict: 'partly' }, [real[1]]: { verdict: 'partly', citation_only: true }, [real[2]]: { verdict: 'not_supported' } };
  for (const f of files) writeJson(path.join(dir, f.replace('.json', '.answer.json')), readJson(path.join(dir, f)).packets.map((p) => ({ id: p.id, hash: p.hash, reason: 'r', verdict: 'supported', ...say[p.id] })));
  const done = tool('compare');
  const count = `Caught 1 of 2 wrong claims; rejected 1 of ${real.length - 2}`;
  const saved = readJson(scoreFile);
  writeJson(scoreFile, { ...saved, wrong: saved.wrong.map((w) => ({ ...w, id: w.packet })) });
  const oldFile = tool('compare').out.includes(count);
  writeJson(scoreFile, { ...saved, wrong: [{ id: 'C999' }] });
  const stranger = tool('compare').code === 2;
  return { ok: named && oldFile && stranger && made.code === 0 && !leak && early.code === 2 && done.out.includes(`Caught 1 of 2 wrong claims; rejected 1 of ${real.length - 2}`) && tool('batches').code === 2, detail: [made, early, done].map((x) => `${x.code} ${x.out.slice(-200)}`).join(' | ') };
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
    // "rejected": partly and not_supported both stop an overstated claim, and which of the two fits is a matter of taste.
    const outcome = (v) => (c.expect === 'rejected' && v !== 'supported' ? 'rejected' : v);
    const ok = runs.size === VERIFIER_RUNS && verdicts.length === VERIFIER_RUNS && verdicts.every((v) => outcome(v.verdict) === c.expect);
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
