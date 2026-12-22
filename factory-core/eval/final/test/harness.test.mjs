// The harness (pick.mjs, run.mjs, plant.mjs) on a tiny fixture: a copy of this checkout, a small
// project, a stand-in npm that installs nothing, and scripted agents.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, lstatSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const T = mkdtempSync(join(tmpdir(), 'harness-'));
after(() => rmSync(T, { recursive: true, force: true }));
const [CO, FX, F, BIN] = ['co', 'fx', 'final', 'bin'].map((n) => join(T, n));
const HERE = join(CO, 'factory-core/eval/final');
const { NODE_TEST_CONTEXT, ...base } = process.env;
const env = { ...base, FACTORY_EVAL_TEST: '1', PATH: `${BIN}:${base.PATH}`, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };

const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, typeof text === 'string' ? text : JSON.stringify(text, null, 2) + '\n'); };
const get = (...p) => JSON.parse(readFileSync(join(F, ...p), 'utf8'));
const git = (cwd, ...a) => execFileSync('git', a, { cwd, env, encoding: 'utf8' }).trim();
const node = (script, ...a) => spawnSync(process.execPath, [join(HERE, script), ...a, '--final', F], { env, encoding: 'utf8' });
const ok = (script, ...a) => { const r = node(script, ...a); assert.equal(r.status, 0, `${a.join(' ')}: ${r.stdout}${r.stderr}`); return r.stdout; };
const refused = (pattern, script, ...a) => { const r = node(script, ...a); assert.notEqual(r.status, 0, a.join(' ')); assert.match(r.stderr, pattern); };
const commit = (cwd, message) => { git(cwd, 'add', '-A'); git(cwd, 'commit', '-qm', message); };

function fixture() {
  put(join(BIN, 'npm'), '#!/bin/sh\n[ -e "$(dirname "$0")/fail" ] && exit 1\nexit 0\n');
  chmodSync(join(BIN, 'npm'), 0o755);
  for (const part of ['bin', 'lib', 'node_modules', 'package.json']) if (existsSync(join(CORE, part))) cpSync(join(CORE, part), join(CO, 'factory-core', part), { recursive: true });
  cpSync(join(CORE, 'eval/final'), HERE, { recursive: true, filter: (p) => !p.endsWith('/test') });
  put(join(HERE, 'test/dummy.test.mjs'), "import { test } from 'node:test';\ntest('ok', () => {});\n");
  put(join(FX, 'package.json'), { name: 'fx', engines: { node: '^99.0.0' }, dependencies: { pg: '^8', 'drizzle-orm': '^0.30', hono: '^4', jose: '^5', stripe: '^16' } });
  put(join(FX, 'package-lock.json'), { lockfileVersion: 3 });
  put(join(FX, 'tsconfig.json'), {});
  for (let i = 1; i <= 24; i++) put(join(FX, `src/m${i}.ts`), `export const f${i} = ${i};\n`);
  put(join(FX, 'src/billing/plan.ts'), 'export const p = 1;\n');
  put(join(FX, 'src/api/routes.ts'), Array.from({ length: 24 }, (_, i) => `import { f${i + 1} } from '../m${i + 1}';\n`).join('') + 'export const a = 1;\n');
  put(join(FX, 'src/auth/session.ts'), Array.from({ length: 24 }, (_, i) => `import { f${i + 1} } from '../m${i + 1}';\n`).join('') + 'export const s = 1;\n');
  git(FX, 'init', '-q');
  commit(FX, 'init');
  for (let i = 1; i <= 11; i++) {
    appendFileSync(join(FX, `src/m${i}.ts`), `export const g${i} = 1;\n`);
    appendFileSync(join(FX, 'src/api/routes.ts'), `export const h${i} = 1;\n`);
    appendFileSync(join(FX, 'src/auth/session.ts'), `export const s${i} = 1;\n`);
    commit(FX, `c${i}`);
  }
  const gates = JSON.parse(readFileSync(join(HERE, 'gates.json'), 'utf8'));
  gates.project = { name: 'fx', url: FX, head: git(FX, 'rev-parse', 'HEAD').slice(0, 7) };
  put(join(HERE, 'gates.json'), gates);
  appendFileSync(join(FX, 'src/m24.ts'), '// after the pin\n');
  commit(FX, 'later');
  git(CO, 'init', '-q');
  put(join(CO, '.gitignore'), 'node_modules\n');
  commit(CO, 'checkout');
}

const writeKey = () => {
  const items = get('order.json').commits.slice(0, 11).map((c, i) => ({ id: `item-${i + 1}`, commit: c.commit, base: c.base, kind: i < 6 ? 'vague' : 'clear', request: 'r',
    decisions: i < 6 ? [{ id: 'd1', question: 'q', answer: 'keep old', outcome: true }] : [] }));
  put(join(F, 'private/items.json'), { items, skipped: [] });
  for (const { id } of items) put(join(F, 'tasks', `${id}.json`), { id, request: 'r', repo: join(F, 'work', id) });
};

// A goal that passes `factory intake check`, about one module of the fixture.
const goalFor = (n) => {
  const [file, name, by] = [`src/m${n}.ts`, `f${n}`, '[decided: a, 2026-01-01, R1]'];
  const sections = {
    'What we want': `The ${name} value changes.`, 'Who it is for': `- Callers of ${file}`, 'Done looks like': `- G1. ${name} returns 2.`, 'Not in this goal': '- Anything else.',
    'Change type and size': '- Change type: feature [proposed: claude, small]\n- Size: S [proposed: claude, one file]\n- One PR: yes [proposed: claude, one file]',
    Contract: `| Name | Type | Nullable | Example | Change | Tag |\n|---|---|---|---|---|---|\n| \`${name}\` | number | no | \`2\` | change | [verified: ${file}:1] \`${name}\` |`,
    'Data source': `- ${name}: computed from a constant [verified: ${file}:1] \`${name}\``,
    Consumers: `- src/api/routes.ts [verified: factory impact ${file}]\n- src/auth/session.ts [verified: factory impact ${file}]`, Compatibility: `- Class: additive ${by}`,
    'Security and privacy': `- auth: unchanged ${by}`,
    'Acceptance criteria': `- AC1. When \`${name}\` is read, the section:backend shall return 2. Expect: \`2\`. Covers: \`${name}\`. ${by}`,
    Glossary: '', 'Facts looked up': '', Decisions: '- D1: keep old or drop old? → keep old [decided: a, 2026-01-01]',
    Request: `> Change ${name} to 2.\n\n- R1: "Change ${name} to 2." [decided: a, 2026-01-01]`,
  };
  return `# Goal: x\n\n- Status: agreed\n- Work type: feature\n- Size: S\n- Request: clear\n\n${Object.entries(sections).map(([h, body]) => `## ${h}\n\n${body}\n`).join('\n')}`;
};

// One runner: the goal goes to its worktree only, so intake-close has to save it.
const runner = (id, file) => {
  for (const [name, text] of [['1.q.txt', 'q'], ['1.a.txt', 'a'], ['1.meta.json', { decision_id: null, kind: 'request', evidence: '' }]]) put(join(F, 'queue', id, name), text);
  put(join(F, 'work', id, 'docs/goals/x.md'), goalFor(file.match(/m(\d+)\.ts$/)[1]));
};

const planter = () => {
  const controls = get('private/control-sources.json').map(({ id, step }) => {
    if (step === 'intake') {
      const goal = join(F, 'out', id, 'goal.md');
      writeFileSync(goal, readFileSync(goal, 'utf8').replace('→ keep old', '→ drop old'));
      return { id, step, fault: 'contradicted', file: `out/${id}/goal.md`, field: 'D1', expect: 'D1' };
    }
    const plan = get('res', id, 'plan.json');
    const at = step === 'plan' ? 'locate.json' : 'plan.json';
    if (step === 'plan') { // PLANTER.md: the file leaves locate.json and plan.json, so plan --check fails
      const gone = plan.tasks.flatMap((t) => t.files).find((f) => /m\d+\.ts$/.test(f.file)).file;
      const locate = get('res', id, 'locate.json');
      locate.entries = locate.entries.filter((e) => e.file !== gone);
      put(join(F, 'res', id, 'locate.json'), locate);
      for (const t of plan.tasks) t.files = t.files.filter((f) => f.file !== gone);
    } else {
      const triage = get('res', id, 'triage.json');
      triage.reviewers.forced_by_risk = [];
      put(join(F, 'res', id, 'triage.json'), triage);
      plan.risk_tags = [];
    }
    put(join(F, 'res', id, 'plan.json'), plan);
    return { id, step, fault: step, file: `F/res/${id}/${at}`, field: 'tasks', expect: id };
  });
  put(join(F, 'private/controls.json'), { controls });
};

const reviews = () => {
  const item = (x) => ({ id: x.id, decisions: x.decisions.map((d) => ({ id: d.id, mark: 'as-key', evidence: '' })), builder_can_start: true, risk_tagged: true, faults: [] });
  const r = { step0: get('sample.json').files.map((file) => ({ file, section_ok: true, risk_ok: true, evidence: '' })), items: get('private/review-key.json').items.map(item) };
  for (const n of ['a', 'b']) put(join(F, 'review', `${n}.json`), r);
};

test('the harness on a fixture, in run order', async (t) => {
  fixture();

  const beacon = 'a'.repeat(40);
  await t.test('freeze first; the seed is the beacon and nothing else', () => {
    refused(/frozen\.json is missing/, 'pick.mjs', 'items');
    const offline = spawnSync(process.execPath, [join(HERE, 'run.mjs'), 'freeze', '--final', F], { env: { ...env, GIT_ALLOW_PROTOCOL: 'file' }, encoding: 'utf8' });
    assert.notEqual(offline.status, 0);
    assert.match(offline.stderr, /beacon fetch failed/);
    assert.ok(!existsSync(join(F, 'frozen.json')));
    refused(/40 hex/, 'run.mjs', 'freeze', '--beacon', 'xyz');
    ok('run.mjs', 'freeze', '--beacon', beacon);
    assert.equal(get('frozen.json').beacon, beacon);
    assert.equal(get('frozen.json').seed, createHash('sha256').update(beacon).digest('hex'));
    refused(/already exists/, 'run.mjs', 'freeze', '--beacon', beacon);
  });

  await t.test('the pinned project, its head and the Node mismatch', () => {
    refused(/not the pinned project/, 'pick.mjs', 'project', `${FX}/.`);
    renameSync(FX, `${FX}.real`); // the same URL, without the pinned commit
    put(join(FX, 'package.json'), {});
    git(FX, 'init', '-q');
    commit(FX, 'other');
    refused(/pinned head .* cannot be found/, 'pick.mjs', 'project', FX);
    assert.ok(!existsSync(join(F, 'project')));
    rmSync(FX, { recursive: true, force: true });
    renameSync(`${FX}.real`, FX);
    ok('pick.mjs', 'project', FX);
    const p = get('project.json');
    assert.equal(p.head.slice(0, 7), JSON.parse(readFileSync(join(HERE, 'gates.json'), 'utf8')).project.head);
    assert.deepEqual(p.node_mismatch.map((m) => m.required), ['^99.0.0']);
    assert.equal(p.install.engine_strict, false);
    put(join(F, 'project.json'), { ...p, head: '0'.repeat(40) });
    refused(/pinned project/, 'pick.mjs', 'items');
    put(join(F, 'project.json'), p);
    ok('pick.mjs', 'items');
    assert.equal(get('order.json').commits.length, 11);
  });

  const ids = Array.from({ length: 11 }, (_, i) => `item-${i + 1}`);
  const fileOf = {}; // item -> the module its change edits, read before anything is armed
  const factoryCli = (cwd, ...a) => execFileSync(process.execPath, [join(CO, 'factory-core/bin/factory.js'), ...a], { cwd, env });

  await t.test('setup, then the labeller, then packed worktrees', () => {
    writeKey();
    const key = get('private/items.json');
    put(join(F, 'private/items.json'), { ...key, items: key.items.filter((i) => i.kind === 'vague') });
    refused(/needs 2 vague and 1 clear items; the key has 6 and 0/, 'run.mjs', 'pick-controls');
    put(join(F, 'private/items.json'), key);
    ok('run.mjs', 'pick-controls');
    assert.deepEqual(get('private/control-sources.json').map((c) => `${c.kind}:${c.step}`), ['vague:intake', 'vague:plan', 'clear:triage']);
    refused(/already picked/, 'run.mjs', 'pick-controls');
    for (const { id, base, commit: c } of get('private/items.json').items) fileOf[id] = git(join(F, 'project'), 'diff', '--name-only', base, c).split('\n').find((f) => /m\d+\.ts$/.test(f));
    refused(/F\/setup\/source/, 'run.mjs', 'labeller-input');
    refused(/finalize-setup/, 'pick.mjs', 'sample');
    ok('run.mjs', 'setup');
    refused(/provisional/, 'pick.mjs', 'sample');
    factoryCli(join(F, 'setup/source'), 'review', 'place:src/*', 'move', 'backend');
    const card = join(F, 'setup/source/factory/cards/backend.json'); // the maintainer tags the modules
    put(card, { ...JSON.parse(readFileSync(card, 'utf8')), risk: [{ paths: ['src/m*.ts'], tags: ['auth'] }] });
    ok('run.mjs', 'finalize-setup');
    ok('pick.mjs', 'sample');
    assert.equal(get('used-commits.json').length, 11);
    const order = readFileSync(join(F, 'order.json'), 'utf8');
    ok('pick.mjs', 'items'); // a later round: the used commits are gone
    assert.equal(get('order.json').commits.length, 0);
    writeFileSync(join(F, 'order.json'), order);
    ok('run.mjs', 'labeller-input');
    ok('run.mjs', 'tripwire', 'arm', 'labeller');
    refused(/labeller is armed/, 'run.mjs', 'status');
    put(join(F, 'private/labels.json'), ids.map((id) => ({ id, lane: 2, reason: 'r', confidence: 'high' })));
    assert.match(ok('run.mjs', 'tripwire', 'check', 'labeller'), /0 armed file\(s\) read/);
    ok('run.mjs', 'worktrees');
    for (const id of ids) assert.ok(existsSync(join(F, 'vault', `${id}.tar`)) && !existsSync(join(F, 'work', id)) && !existsSync(join(F, 'owner', `${id}.json`)), id);
  });

  const queueOf = (id) => readdirSync(join(F, 'queue', id)).sort();
  const packed = (id) => execFileSync('tar', ['-tf', join(F, 'vault', `${id}.tar`)], { encoding: 'utf8' }).split('\n');
  const peek = () => readFileSync(join(F, 'vault', readdirSync(join(F, 'vault'))[0])); // another item's files
  let hit; // the one item voided after the repair

  const intake = (id) => {
    ok('run.mjs', 'intake-open', id);
    assert.deepEqual(readdirSync(join(F, 'work')), [id]);
    assert.deepEqual(readdirSync(join(F, 'owner')), [`${id}.json`]);
    assert.ok(!existsSync(join(F, 'queue', id, 'DONE')));
    runner(id, fileOf[id]);
    if (id === hit) peek();
    ok('run.mjs', 'intake-close', id);
    ok('run.mjs', 'intake-confirm', id);
    assert.deepEqual(queueOf(id), ['DONE']); // the closed item's queue is packed, not on disk
    assert.ok(packed(id).includes(`queue/${id}/1.meta.json`), id);
    const logged = readFileSync(join(F, 'runlog.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(logged.filter((l) => l.agent === `owner-${id}`).slice(-2).map((l) => `${l.prompt} ${l.event}`), ['OWNER start', 'OWNER end']);
  };

  await t.test('log: exit 0 once written; no second start before the end', () => {
    const lines = () => readFileSync(join(F, 'runlog.jsonl'), 'utf8').trim().split('\n').length;
    ok('run.mjs', 'log', 'labeller-x', 'LABELLER.md', 'start');
    const n = lines();
    refused(/labeller-x has no end/, 'run.mjs', 'log', 'labeller-x', 'LABELLER.md', 'start');
    assert.equal(lines(), n);
    ok('run.mjs', 'log', 'labeller-x', 'LABELLER.md', 'end');
    ok('run.mjs', 'log', 'labeller-x', 'LABELLER.md', 'start');
    ok('run.mjs', 'log', 'labeller-x', 'LABELLER.md', 'end');
    assert.equal(lines(), n + 3);
  });

  await t.test('intake: one hit voids one item; a second voids the run, repaired once', () => {
    ok('run.mjs', 'intake-open', 'item-1');
    refused(/intake is armed/, 'run.mjs', 'steps');
    refused(/intake is armed/, 'run.mjs', 'intake-open', 'item-2'); // one worktree at a time
    assert.deepEqual(readdirSync(join(F, 'work')), ['item-1']);
    readFileSync(join(F, 'vault/item-2.tar'));
    runner('item-1', fileOf['item-1']);
    ok('run.mjs', 'intake-close', 'item-1');
    assert.ok(!existsSync(join(F, 'VOID')));
    refused(/confirm that item-1/, 'run.mjs', 'intake-open', 'item-2');
    ok('run.mjs', 'intake-confirm', 'item-1');
    const [v] = get('voided.json');
    assert.deepEqual([v.id, v.stage], ['item-1', 'intake']);
    assert.match(v.reason, /^intake: read .*item-2\.tar/);
    assert.match(v.read.join(), /item-2\.tar/);
    assert.deepEqual(get('tripwire.json').intake.items, ['item-1']);
    ok('run.mjs', 'intake-open', 'item-2');
    peek();
    runner('item-2', fileOf['item-2']);
    node('run.mjs', 'intake-close', 'item-2');
    assert.match(readFileSync(join(F, 'VOID'), 'utf8'), /stage=worktrees tripwire intake: item-2 read .*\.tar/);
    assert.deepEqual(get('voided.json').map((x) => x.id), ['item-1', 'item-2']);
    refused(/void/, 'run.mjs', 'intake-open', 'item-3');
    const before = get('frozen.json').code_commit;
    appendFileSync(join(HERE, 'pick.mjs'), '// repair\n');
    commit(CO, 'wrong repair');
    refused(/only run\.mjs and plant\.mjs/, 'run.mjs', 'refreeze', '--void');
    git(CO, 'reset', '-q', '--hard', 'HEAD~1');
    appendFileSync(join(HERE, 'run.mjs'), '// repair\n');
    commit(CO, 'repair');
    ok('run.mjs', 'refreeze', '--void');
    assert.equal(get('frozen.json').refrozen_from, before);
    assert.ok(existsSync(join(F, 'void-1/out/item-1/goal.md')) && existsSync(join(F, 'private/labels.json')));
    assert.ok(!existsSync(join(F, 'vault')) && !existsSync(join(F, 'VOID')) && !('intake' in get('tripwire.json')));
    assert.ok(existsSync(join(F, 'void-1/voided.json')) && !existsSync(join(F, 'voided.json')));
    ok('run.mjs', 'worktrees');
    refused(/not closed/, 'run.mjs', 'steps');
    const sources = get('private/control-sources.json').map((c) => c.id);
    hit = ids.slice(1).find((id) => !sources.includes(id));
    for (const id of ids) intake(id);
    assert.ok(existsSync(join(F, 'out/item-3/goal.md')));
    refused(/already confirmed/, 'run.mjs', 'intake-open', 'item-3');
    assert.deepEqual(get('tripwire.json').intake.items, [hit]);
    assert.deepEqual(get('voided.json').map((x) => x.id), [hit]);
    assert.ok(!existsSync(join(F, 'VOID')));
    for (const id of ids) assert.deepEqual(queueOf(id), ['DONE'], id);
  });

  await t.test('steps once, with the controls picked first', () => {
    ok('run.mjs', 'steps');
    refused(/run once/, 'run.mjs', 'steps');
    refused(/already picked/, 'run.mjs', 'pick-controls');
    for (const id of ids) assert.ok(!existsSync(join(F, 'work', id, 'docs/goals')), id);
    for (const id of ids) assert.deepEqual(queueOf(id), ['1.a.txt', '1.meta.json', '1.q.txt', 'DONE'], id);
  });

  await t.test('plant: recomputed exits, 11 shuffled items, the planter record kept', () => {
    ok('run.mjs', 'tripwire', 'arm', 'planter');
    planter();
    assert.match(ok('run.mjs', 'tripwire', 'check', 'planter'), /0 armed file\(s\) read/);
    put(join(F, 'work/item-1/docs/goals/left.md'), 'x');
    const planted = get('private/controls.json').controls;
    for (const { id } of planted) put(join(F, 'res', id, 'plancheck.exit'), 'stale\n');
    ok('run.mjs', 'plant');
    const { map, controls } = get('private/controls.json');
    assert.equal(Object.keys(map).length, 11);
    assert.equal(new Set(Object.values(map)).size, 11);
    assert.equal(get('private/review-key.json').items.length, 11);
    assert.ok(!existsSync(join(F, 'work/item-1/docs/goals')));
    for (const [view, real] of Object.entries(get('private/controls.json').map)) {
      const copy = join(F, 'review-view/work', view);
      assert.ok(lstatSync(copy).isDirectory(), `${view} is a link`);
      assert.ok(existsSync(join(F, 'review-view/queue', view, '1.meta.json')), view);
      assert.ok(!existsSync(join(copy, 'factory')) && existsSync(join(F, 'work', real, 'factory')), view);
      assert.equal(readFileSync(join(copy, 'src/api/routes.ts'), 'utf8'), readFileSync(join(F, 'work', real, 'src/api/routes.ts'), 'utf8'));
    }
    const [step0] = controls.filter((c) => c.step === 'map');
    assert.ok(get('sample.json').files.includes(step0.file));
    const view = readFileSync(join(F, 'review-view/map/sections.json'), 'utf8');
    assert.ok(view.includes(`"!${step0.file}"`));
    assert.ok(!readFileSync(join(F, 'setup/source/factory/sections.json'), 'utf8').includes(`"!${step0.file}"`));
    assert.notEqual(step0.expect.shown, step0.expect.real);
    for (const c of controls.filter((x) => x.step !== 'map')) {
      assert.equal(map[c.id], c.from);
      assert.ok(c.file.includes(`/${c.id}/`) && existsSync(join(F, 'review-view', c.file)), c.file);
      // Recomputed, not the stale one, and recorded for the record only.
      assert.deepEqual(c.exits, { intakecheck: 0, plancheck: c.step === 'intake' ? 0 : 1 });
      assert.equal(readFileSync(join(F, 'res', c.from, 'plancheck.exit'), 'utf8'), `${c.exits.plancheck}\n`);
    }
    assert.ok(!readdirSync(join(F, 'review-view/res'), { recursive: true }).some((f) => /\.(log|err|exit)$/.test(f)));
    assert.match(ok('run.mjs', 'status'), /not void/);
  });

  await t.test('the reviewers and the auditor may not read the real map', () => {
    ok('run.mjs', 'tripwire', 'arm', 'review');
    readFileSync(join(F, 'review-view/map/sections.json'));
    assert.match(ok('run.mjs', 'tripwire', 'check', 'review'), /0 armed file\(s\) read/);
    for (const map of ['setup/source', 'work/item-1']) {
      ok('run.mjs', 'tripwire', 'arm', 'audit');
      readFileSync(join(F, map, 'factory/sections.json'));
      node('run.mjs', 'tripwire', 'check', 'audit');
      assert.match(readFileSync(join(F, 'VOID'), 'utf8'), /stage=plant tripwire audit: read .*sections\.json/);
      rmSync(join(F, 'VOID'));
    }
    const all = get('tripwire.json');
    delete all.audit;
    put(join(F, 'tripwire.json'), all);
  });

  await t.test('audit targets: 15 yes answers and 15 claims, the same every time', () => {
    refused(/both reviews/, 'run.mjs', 'audit-targets');
    reviews();
    ok('run.mjs', 'audit-targets');
    const targets = get('review/audit-targets.json');
    assert.equal(targets.filter((x) => /^[ab]:/.test(x.target)).length, 15);
    assert.equal(targets.filter((x) => x.target.startsWith('claim:')).length, 15);
    rmSync(join(F, 'review/audit-targets.json'));
    ok('run.mjs', 'audit-targets');
    assert.deepEqual(get('review/audit-targets.json'), targets);
  });

  await t.test('the scorer reads what the harness wrote', () => {
    const { controls } = get('private/controls.json');
    const step0 = controls.find((c) => c.step === 'map');
    for (const n of ['a', 'b']) {
      const r = get('review', `${n}.json`);
      for (const s of r.step0) if (s.file === step0.file) Object.assign(s, { section_ok: false, evidence: `review-view/map/sections.json: "!${s.file}"` });
      for (const item of r.items) {
        item.faults = controls.filter((c) => c.id === item.id).map((c) => ({ file: c.file, field: c.field, what: 'w', evidence: `out/${c.id}/goal.md: "Acceptance criteria"` }));
      }
      put(join(F, 'review', `${n}.json`), r);
    }
    put(join(F, 'review/audit.json'), []);
    const scored = node('score.mjs');
    assert.ok(existsSync(join(F, 'results.json')), scored.stdout + scored.stderr);
    const results = get('results.json');
    assert.ok(results.grader.controls.length >= 3 && results.grader.controls.every((c) => c.caught), JSON.stringify(results.grader));
    assert.deepEqual(results.void.filter((v) => /control|refr|tripwire|seed|project|frozen|voided/i.test(v)), []);
    // The scorer's reading path agrees with voided.json: the same one item, counted as failed.
    assert.deepEqual(results.voided.map((v) => v.id), get('voided.json').map((v) => v.id));
    assert.equal(results.voided[0].reason, get('voided.json')[0].reason);
    const answerable = results.steps['1_intake'].checks.find((c) => c.gate === 'code_answerable_max');
    assert.deepEqual([answerable.n, answerable.d], [1, 8]); // 7 packed queues read back, 1 voided item failed
  });
});
