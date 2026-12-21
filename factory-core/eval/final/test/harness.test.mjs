// The harness (pick.mjs, run.mjs, plant.mjs) on a tiny fixture: a copy of this checkout, a small
// project, a stand-in npm that installs nothing, and scripted agents.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const T = mkdtempSync(join(tmpdir(), 'harness-'));
after(() => rmSync(T, { recursive: true, force: true }));
const [CO, FX, F, BIN] = ['co', 'fx', 'final', 'bin'].map((n) => join(T, n));
const HERE = join(CO, 'factory-core/eval/final');
const { NODE_TEST_CONTEXT, ...base } = process.env;
const env = { ...base, PATH: `${BIN}:${base.PATH}`, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };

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
  git(FX, 'init', '-q');
  commit(FX, 'init');
  for (let i = 1; i <= 11; i++) {
    appendFileSync(join(FX, `src/m${i}.ts`), `export const g${i} = 1;\n`);
    appendFileSync(join(FX, 'src/api/routes.ts'), `export const h${i} = 1;\n`);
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
    Consumers: `- src/api/routes.ts [verified: factory impact ${file}]`, Compatibility: `- Class: additive ${by}`,
    'Security and privacy': `- None reached. [verified: factory impact ${file}]`,
    'Acceptance criteria': `- AC1. When \`${name}\` is read, the section:backend shall return 2. Expect: \`2\`. Covers: \`${name}\`. ${by}`,
    Glossary: '', 'Facts looked up': '', Decisions: '- D1: keep old or drop old? → keep old [decided: a, 2026-01-01]',
    Request: `> Change ${name} to 2.\n\n- R1: "Change ${name} to 2." [decided: a, 2026-01-01]`,
  };
  return `# Goal: x\n\n- Status: agreed\n- Work type: feature\n- Size: S\n- Request: clear\n\n${Object.entries(sections).map(([h, body]) => `## ${h}\n\n${body}\n`).join('\n')}`;
};

const runners = () => {
  for (const { id, commit: c } of get('private/items.json').items) {
    const file = git(join(F, 'setup/source'), 'diff', '--name-only', `${c}^`, c).split('\n').find((f) => /m\d+\.ts$/.test(f));
    put(join(F, 'out', id, 'goal.md'), goalFor(file.match(/m(\d+)\.ts$/)[1]));
  }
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
    } else plan.risk_tags = [];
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

  await t.test('freeze first; the seed ignores the time', () => {
    refused(/frozen\.json is missing/, 'pick.mjs', 'items');
    ok('run.mjs', 'freeze');
    const first = get('frozen.json');
    rmSync(join(F, 'frozen.json'));
    ok('run.mjs', 'freeze');
    assert.equal(get('frozen.json').seed, first.seed);
    refused(/already exists/, 'run.mjs', 'freeze');
    // The scorer's way: sha256 of the record without at, seed and refrozen_from.
    const { code_commit, gates_sha256, scorer_sha256, prompts_sha256 } = JSON.parse(spawnSync(process.execPath, [join(HERE, 'score.mjs'), '--hashes'], { env, encoding: 'utf8' }).stdout);
    const { at, seed, refrozen_from, ...record } = get('frozen.json');
    assert.deepEqual(record, { code_commit, gates_sha256, scorer_sha256, prompts_sha256 });
    assert.equal(createHash('sha256').update(JSON.stringify({ code_commit, gates_sha256, scorer_sha256, prompts_sha256 })).digest('hex'), seed);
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

  await t.test('controls picked, setup, sample and worktrees', () => {
    writeKey();
    ok('run.mjs', 'pick-controls');
    assert.deepEqual(get('private/control-sources.json').map((c) => `${c.kind}:${c.step}`), ['vague:intake', 'vague:plan', 'clear:triage']);
    ok('run.mjs', 'labeller-input');
    put(join(F, 'private/labels.json'), get('private/labeller-input.json').map(({ id }) => ({ id, lane: 2, reason: 'r', confidence: 'high' })));
    refused(/finalize-setup/, 'pick.mjs', 'sample');
    ok('run.mjs', 'setup');
    refused(/provisional/, 'pick.mjs', 'sample');
    execFileSync(process.execPath, [join(CO, 'factory-core/bin/factory.js'), 'review', 'place:src/*', 'move', 'backend'], { cwd: join(F, 'setup/source'), env });
    ok('run.mjs', 'finalize-setup');
    ok('pick.mjs', 'sample');
    ok('run.mjs', 'worktrees');
    for (const item of get('private/items.json').items) {
      assert.deepEqual(get('owner', `${item.id}.json`), item);
      assert.notEqual(spawnSync('git', ['cat-file', '-e', item.commit], { cwd: join(F, 'work', item.id) }).status, 0, 'the commit is in the worktree');
    }
  });

  await t.test('the tripwire sees a read, and not the harness bookkeeping', () => {
    ok('run.mjs', 'tripwire', 'arm', 'intake');
    ok('run.mjs', 'log', 'r1', 'RUNNER', 'start');
    ok('run.mjs', 'log', 'r1', 'RUNNER', 'end');
    assert.match(ok('run.mjs', 'tripwire', 'check', 'intake'), /intake: 0 armed/);
    ok('run.mjs', 'tripwire', 'arm', 'intake');
    readFileSync(join(F, 'private/labeller-input.json'));
    ok('run.mjs', 'tripwire', 'check', 'intake', 'item-3');
    assert.deepEqual(get('tripwire.json').intake.read, [join(F, 'private/labeller-input.json')]);
    assert.deepEqual(get('tripwire.json').intake.items, ['item-3']);
    assert.deepEqual(Object.keys(get('tripwire.json').intake), ['read', 'items']);
    ok('run.mjs', 'tripwire', 'arm', 'intake'); // a clean stage for the scorer below
    ok('run.mjs', 'tripwire', 'check', 'intake');
    refused(/never armed/, 'run.mjs', 'tripwire', 'check', 'audit');
  });

  await t.test('steps once; a void repaired once, by run.mjs or plant.mjs only', () => {
    runners();
    const goal = join(F, 'out/item-1/goal.md');
    const text = readFileSync(goal, 'utf8');
    rmSync(goal);
    node('run.mjs', 'steps');
    assert.match(readFileSync(join(F, 'VOID'), 'utf8'), /stage=steps item-1: no goal/);
    refused(/run once/, 'run.mjs', 'steps');
    const before = get('frozen.json').code_commit;
    appendFileSync(join(HERE, 'pick.mjs'), '// repair\n');
    commit(CO, 'wrong repair');
    refused(/only run\.mjs and plant\.mjs/, 'run.mjs', 'refreeze', '--void');
    git(CO, 'reset', '-q', '--hard', 'HEAD~1');
    appendFileSync(join(HERE, 'run.mjs'), '// repair\n');
    commit(CO, 'repair');
    ok('run.mjs', 'refreeze', '--void');
    assert.equal(get('frozen.json').refrozen_from, before);
    assert.ok(existsSync(join(F, 'void-1/res/item-2/triage.json')) && existsSync(join(F, 'void-1/VOID')));
    assert.ok(!existsSync(join(F, 'res')) && !existsSync(join(F, 'VOID')) && existsSync(join(F, 'work/item-1')));
    put(goal, text);
    ok('run.mjs', 'steps');
    put(join(F, 'VOID'), '2026-01-01 stage=plant again\n');
    refused(/only once/, 'run.mjs', 'refreeze', '--void');
    rmSync(join(F, 'VOID'));
  });

  await t.test('plant: recomputed exits, 11 shuffled items, the planter record kept', () => {
    planter();
    const planted = get('private/controls.json').controls;
    for (const { id } of planted) put(join(F, 'res', id, 'plancheck.exit'), 'stale\n');
    ok('run.mjs', 'plant');
    const { map, controls } = get('private/controls.json');
    assert.equal(Object.keys(map).length, 11);
    assert.equal(new Set(Object.values(map)).size, 11);
    assert.equal(get('private/review-key.json').items.length, 11);
    for (const c of controls) {
      assert.equal(map[c.id], c.from);
      assert.ok(c.file.includes(`/${c.id}/`) && existsSync(join(F, 'review-view', c.file)), c.file);
      // Recomputed, not the stale one, and recorded for the record only.
      assert.deepEqual(c.exits, { intakecheck: 0, plancheck: c.step === 'plan' ? 1 : 0 });
      assert.equal(readFileSync(join(F, 'res', c.from, 'plancheck.exit'), 'utf8'), `${c.exits.plancheck}\n`);
    }
    assert.ok(!readdirSync(join(F, 'review-view/res'), { recursive: true }).some((f) => /\.(log|err|exit)$/.test(f)));
    assert.match(ok('run.mjs', 'status'), /not void/);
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
    for (const n of ['a', 'b']) {
      const r = get('review', `${n}.json`);
      for (const item of r.items) {
        item.faults = controls.filter((c) => c.id === item.id).map((c) => ({ file: c.file, field: c.field, what: 'w', evidence: `out/${c.id}/goal.md: "Acceptance criteria"` }));
      }
      put(join(F, 'review', `${n}.json`), r);
    }
    put(join(F, 'review/audit.json'), []);
    const scored = node('score.mjs');
    assert.ok(existsSync(join(F, 'results.json')), scored.stdout + scored.stderr);
    const results = get('results.json');
    assert.deepEqual(results.grader.controls.map((c) => c.caught), [true, true, true]);
    assert.deepEqual(results.void.filter((v) => /control|refr|tripwire|seed|project/i.test(v)), []);
  });
});
