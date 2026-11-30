// gate-parity compares the WHOLE workflow with what bootstrap generates (independent testers' findings on PR #154 at
// 64bb204): every way past the step-by-step comparison they found is reproduced here and must fail; the ways a project
// legitimately changes its workflow (a fresh bootstrap, an upgrade PR that regenerates it, mutation_in_ci "pr",
// lint/lint_all, commands off on purpose, a fix lane, other branches) must pass. Also: a lane.json committed by the
// branch never names the lane (merge queue), and a bare "none" fails in CI as it does in the gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as C from '../ci_common.js';
import * as F from './fixtures.js';
import { ciRunBody } from '../bootstrap.js';
import { gateChecks } from '../lane.js';
import { runScript, setEnv, tmpPath } from './helpers.js';
import { write } from './testdata.js';

// Hermetic: on the kit's own CI these are set to the PR's branch (lane/steps-5-6), and a detached checkout takes its
// branch from them (ci_common.currentBranch). Neither this process nor the scripts it runs inherit them; a test that
// needs one sets it.
for (const v of ['GITHUB_HEAD_REF', 'GITHUB_BASE_REF', 'CI_COMMIT_REF_NAME']) delete process.env[v];

const WF = path.join('.github', 'workflows', 'kit.yml');
const read = (root, ...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

/** A node project bootstrapped and committed on main. */
function project(t, edit = null) {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  runScript('bootstrap.js', ['--repo', root]);
  if (edit) {
    const kj = path.join(root, '.claude', 'kit.json');
    fs.writeFileSync(kj, JSON.stringify(edit(JSON.parse(fs.readFileSync(kj, 'utf8'))), null, 2));
    const up = runScript('bootstrap.js', ['--repo', root, '--upgrade']);
    assert.equal(up.returncode, 0, up.stderr);
  }
  F.commitAll(root, 'bootstrap');
  return root;
}
const parity = (root) => runScript('ci_gate_parity.js', ['--repo', root, '--base', 'main']);
const passes = (root, label) => {
  const r = parity(root);
  assert.equal(r.returncode, 0, `${label}: ${r.stderr}${r.stdout}`);
};
/** Each edit of the committed workflow, applied alone, fails gate-parity. */
function eachFails(root, edits) {
  const wf = path.join(root, WF);
  const original = fs.readFileSync(wf, 'utf8');
  const missed = [];
  for (const [label, edit] of edits) {
    const changed = edit(original);
    assert.notEqual(changed, original, `${label}: the edit applies to the generated workflow`);
    fs.writeFileSync(wf, changed);
    const r = parity(root);
    if (r.returncode !== 1) missed.push(`${label} -> exit ${r.returncode}: ${(r.stdout + r.stderr).trim().split('\n')[0]}`);
  }
  fs.writeFileSync(wf, original);
  assert.deepEqual(missed, [], 'each edit fails gate-parity');
}
const onStep = (name, line) => (s) => s.replace(`      - name: ${name}\n`, `      - name: ${name}\n        ${line}\n`);
const onJob = (job, line) => (s) => s.replace(`  ${job}:\n    runs-on`, `  ${job}:\n    ${line}\n    runs-on`);
const before = (name, step) => (s) => s.replace(`      - name: ${name}\n`, `${step}      - name: ${name}\n`);

// defect 1 (tester B) and the second reviewer's findings: the check's step still runs its command, but does nothing
const STEP_EDITS = [
  ['shell: "true {0}" on the test step', onStep('test', 'shell: "true {0}"')],
  ["a quoted 'if': false on a job", onJob('typecheck', "'if': false")],
  ['needs: dashboard on a job (dashboard is skipped on PRs)', onJob('lint', 'needs: dashboard')],
  ['an earlier step replacing vitest with exit 0', before('test', "      - name: prepare\n        run: printf '#!/bin/sh\\nexit 0\\n' > node_modules/.bin/vitest\n")],
  ['working-directory: docs on the test step', onStep('test', 'working-directory: docs')],
  ['env NODE_OPTIONS that exits 0', onStep('test', 'env: { NODE_OPTIONS: "--import data:text/javascript,process.exit(0)" }')],
  ['shell: true {0} (unquoted) on the typecheck step', onStep('typecheck', 'shell: true {0}')],
  ['defaults: run: shell on the typecheck job', onJob('typecheck', 'defaults: { run: { shell: "true {0}" } }')],
  ['working-directory: /tmp on a step', onStep('lint', 'working-directory: /tmp')],
  ['an earlier step putting a fake PATH into $GITHUB_ENV', before('typecheck', '      - name: path\n        run: echo "PATH=/tmp/fake:$PATH" >> "$GITHUB_ENV"\n')],
];

test('gate-parity defect 1: a check switched off by shell, quoted if, needs, an earlier step, working-directory, env, defaults or PATH fails', (t) => {
  const root = project(t);
  passes(root, 'as generated');
  eachFails(root, STEP_EDITS);
});

test('gate-parity defect 1 on a lane branch: the same edits fail against the base\'s kit.json', (t) => {
  const root = project(t);
  F.git(['checkout', '-q', '-b', 'wt/refund-route'], root);
  passes(root, 'lane, workflow as on the base');
  eachFails(root, STEP_EDITS);
});

// defect 2: the kit-checks job's own steps
const KIT_CHECKS_EDITS = [
  ['the gate-parity step deleted', (s) => s.replace(/      - name: gate-parity\n(?:        .*\n)+/, '')],
  ['continue-on-error on scope-diff', onStep('scope-diff', 'continue-on-error: true')],
  ['|| true on test-count', (s) => s.replace('ci_test_count.js" --repo . --base origin/main\n', 'ci_test_count.js" --repo . --base origin/main || true\n')],
  ['the guards-present step renamed away', (s) => s.replace('      - name: guards-present\n        run: node', '      - name: guards-present\n        if: false\n        run: node')],
  ['the secrets job switched off', (s) => s.replace('  secrets:\n', '  secrets:\n    if: false\n')],
  ['the pull_request trigger removed', (s) => s.replace('on:\n  pull_request:\n', 'on:\n')],
];

test('gate-parity defect 2: a lane or a branch cannot switch off the kit-checks steps (or the other kit jobs)', (t) => {
  const root = project(t);
  eachFails(root, KIT_CHECKS_EDITS);
  F.git(['checkout', '-q', '-b', 'wt/refund-route'], root);
  eachFails(root, KIT_CHECKS_EDITS);
});

test('gate-parity defect 3: mutation_in_ci "pr" regenerated passes (if: true is the generated value, not switched off)', (t) => {
  const root = project(t, (k) => ({ ...k, mutation_in_ci: 'pr', commands: { ...k.commands, mutation: 'npx stryker run' } }));
  assert.match(read(root, WF), /^ {4}if: true$/m);
  passes(root, 'mutation_in_ci pr');
  F.git(['checkout', '-q', '-b', 'wt/refund-route'], root);
  passes(root, 'mutation_in_ci pr, lane');
  // the generated job-level lines are still the only accepted ones
  F.git(['checkout', '-q', 'main'], root);
  eachFails(root, [
    ['mutation if: false', (s) => s.replace(/^ {4}if: true$/m, '    if: false')],
    ['mutation continue-on-error: true', (s) => s.replace("    continue-on-error: ${{ needs.mutation-gate.outputs.blocking != 'true' }}\n", '    continue-on-error: true\n')],
  ]);
});

test('gate-parity: an edit that does not switch anything off still fails, and is not called "switched off"', (t) => {
  const root = project(t);
  const wf = path.join(root, WF);
  fs.writeFileSync(wf, onStep('test', 'continue-on-error: ${{ false }}')(read(root, WF)));
  const r = parity(root);
  assert.equal(r.returncode, 1, 'any hand edit of the generated workflow fails: regenerate it');
  assert.ok(!/switched off/.test(r.stderr) && /differs from what bootstrap generates/.test(r.stderr), r.stderr);
});

test('gate-parity: the kit repo, ref and version are the ones kit.json records; another kit passes only with kit.json saying so', (t) => {
  const root = project(t);
  const kit = JSON.parse(read(root, '.claude', 'kit.json'));
  const wf = path.join(root, WF);
  const original = read(root, WF);
  const [, repo, at] = /uses: ([^@\s]+)@(\S+)/.exec(original.split('\n').find((l) => l.includes('agents-system@')));
  assert.deepEqual([kit.kit_repo, kit.kit_ref], [repo, at], 'bootstrap records the kit it pins in kit.json');
  const other = (s) => s.replace(/agent-kit \d+\.\d+\.\d+\./, 'agent-kit 0.2.9.').replaceAll(`${repo}@${at}`, `${repo}@v0.2.9`);
  fs.writeFileSync(wf, other(original));
  assert.equal(parity(root).returncode, 1, 'another kit version and ref in the workflow alone');
  const kj = path.join(root, '.claude', 'kit.json');
  fs.writeFileSync(kj, JSON.stringify({ ...kit, kit_version: '0.2.9', kit_ref: 'v0.2.9' }, null, 2));
  passes(root, 'another kit version and ref, in kit.json and the workflow together');
  fs.writeFileSync(kj, JSON.stringify(kit, null, 2));
  fs.writeFileSync(wf, original);
  eachFails(root, [
    ['every job pinned to a kit repo other than kit.json kit_repo', (s) => s.replaceAll(`${repo}@${at}`, `someone-else/kit@${at}`)],
    ['one job pinned to another kit repo', (s) => s.replace(`${repo}@${at}`, `evil/kit@${at}`)],
    ['one job pinned to another ref', (s) => s.replace(`${repo}@${at}`, `${repo}@${'b'.repeat(40)}`)],
    ['a ref that is a branch name', (s) => s.replaceAll(`${repo}@${at}`, `${repo}@main`)],
  ]);
});

test('gate-parity: swapping every kit repo occurrence (uses: lines and header) for another kit fails', (t) => {
  const root = project(t);
  const original = read(root, WF);
  const [, repo, at] = /uses: ([^@\s]+)@(\S+)/.exec(original.split('\n').find((l) => l.includes('agents-system@')));
  const swap = (to) => (s) => s.replaceAll(`${repo}@${at}`, to).replaceAll(repo, to.split('@')[0]);
  eachFails(root, [
    ['x/y at a commit id', swap(`x/y@${'c'.repeat(40)}`)],
    ['x/y at a version tag', swap('x/y@v9.9.9')],
  ]);
  F.git(['checkout', '-q', '-b', 'wt/refund-route'], root);
  eachFails(root, [['x/y on a lane', swap('x/y@v9.9.9')]]);
});

test('gate-parity: an existing project whose kit.json records no kit_repo / kit_ref fails until it is upgraded', (t) => {
  const root = project(t);
  const kj = path.join(root, '.claude', 'kit.json');
  const kit = JSON.parse(fs.readFileSync(kj, 'utf8'));
  delete kit.kit_repo;
  delete kit.kit_ref;
  fs.writeFileSync(kj, JSON.stringify(kit, null, 2));
  F.commitAll(root, 'a kit.json from before kit_repo was recorded');
  const r = parity(root);
  assert.ok(r.returncode === 1 && /kit_repo/.test(r.stderr) && /zi-bootstrap --upgrade/.test(r.stderr), r.stderr + r.stdout);
  F.git(['checkout', '-q', '-b', 'kit/upgrade'], root);
  runScript('bootstrap.js', ['--repo', root, '--upgrade']);
  F.commitAll(root, 'upgrade');
  passes(root, 'after the upgrade');
});

test('gate-parity: a checkout with CRLF line endings (.gitattributes eol=crlf) passes, on main and on a lane', (t) => {
  const root = project(t);
  write(root, '.gitattributes', '* text=auto eol=crlf\n');
  F.commitAll(root, 'crlf checkouts');
  const clone = path.join(tmpPath(t), 'clone');
  F.git(['clone', '-q', root, clone], path.dirname(clone));
  assert.ok(read(clone, WF).includes('\r\n'), 'the fresh checkout\'s workflow is CRLF on disk');
  const r = runScript('ci_gate_parity.js', ['--repo', clone, '--base', 'origin/main']);
  assert.equal(r.returncode, 0, r.stderr + r.stdout);
  F.git(['checkout', '-q', '-b', 'wt/refund-route'], clone);
  const l = runScript('ci_gate_parity.js', ['--repo', clone, '--base', 'origin/main']);
  assert.equal(l.returncode, 0, l.stderr + l.stdout);
  // still the whole file: an added line fails in CRLF too
  fs.writeFileSync(path.join(clone, WF), read(clone, WF).replace('      - name: test\r\n', '      - name: test\r\n        shell: "true {0}"\r\n'));
  assert.equal(runScript('ci_gate_parity.js', ['--repo', clone, '--base', 'origin/main']).returncode, 1);
});

test('gate-parity: a workflow without its final newline passes', (t) => {
  const root = project(t);
  fs.writeFileSync(path.join(root, WF), read(root, WF).replace(/\n+$/, ''));
  passes(root, 'no final newline');
  F.git(['checkout', '-q', '-b', 'wt/refund-route'], root);
  passes(root, 'no final newline, lane (the base has it)');
});

test('gate-parity correct work: a fresh bootstrap, a non-lane branch, and an upgrade PR that changes kit.json and regenerates', (t) => {
  const root = project(t);
  passes(root, 'fresh bootstrap on main');
  F.git(['checkout', '-q', '-b', 'chore/readme'], root);
  write(root, 'README.md', '# readme\n');
  F.commitAll(root, 'readme');
  passes(root, 'a non-lane branch');
  F.git(['checkout', '-q', '-b', 'kit/upgrade-x'], root);
  const kj = path.join(root, '.claude', 'kit.json');
  const kit = JSON.parse(fs.readFileSync(kj, 'utf8'));
  fs.writeFileSync(kj, JSON.stringify({ ...kit, commands: { ...kit.commands, typecheck: 'npx tsc --noEmit -p tsconfig.json', install: 'npm ci --ignore-scripts' } }, null, 2));
  assert.equal(parity(root).returncode, 1, 'kit.json changed alone');
  runScript('bootstrap.js', ['--repo', root, '--upgrade']);
  F.commitAll(root, 'upgrade');
  passes(root, 'kit.json and the regenerated workflow together');
});

test('gate-parity correct work: lint / lint_all, and commands off on purpose ("none: reason"), regenerated', (t) => {
  const a = project(t, (k) => ({ ...k, commands: { ...k.commands, lint: 'npx eslint {file}', lint_all: undefined } }));
  assert.match(read(a, WF), /npx eslint \.\n/);
  passes(a, 'lint with {file}');
  const b = project(t, (k) => ({ ...k, commands: { ...k.commands, lint: 'npx eslint {file}', lint_all: 'npx eslint src' } }));
  assert.match(read(b, WF), /npx eslint src\n/);
  passes(b, 'lint_all');
  const c = project(t, (k) => ({ ...k, commands: { ...k.commands, format: 'none: formatting is done in the editor', integration: 'none: no database', audit: 'none: audited elsewhere' } }));
  passes(c, 'commands off on purpose');
});

test('gate-parity correct work: a fix lane (a lane branch with no spec on the base yet) passes; a lane that edits the workflow fails', (t) => {
  const root = project(t);
  F.git(['checkout', '-q', '-b', 'wt/fix-crash'], root);
  write(root, 'src/fix.ts', 'export const x = 1;\n');
  F.commitAll(root, 'the fix');
  passes(root, 'fix lane');
  // a node version file in the workflow is a valid generated variant, but a lane does not change the base's workflow
  const wf = path.join(root, WF);
  fs.writeFileSync(wf, read(root, WF).replaceAll('with: { node-version: "22" }', 'with: { node-version-file: ".nvmrc" }'));
  const r = parity(root);
  assert.ok(r.returncode === 1 && /lane/.test(r.stderr), r.stderr + r.stdout);
});

test('defect 4: in a merge queue branch a committed .claude/lane.json does not name the lane', (t) => {
  const root = project(t);
  F.git(['checkout', '-q', '-b', 'gh-readonly-queue/main/pr-7-0123456789abcdef'], root);
  write(root, '.claude/lane.json', JSON.stringify({ feature: 'zzz', spec: 'docs/specs/zzz.md', stage: 'build' }));
  F.git(['add', '-f', '.claude/lane.json'], root);
  F.commitAll(root, 'a lane.json committed by the branch');
  assert.equal(C.laneSlug(root), null, 'a committed lane.json is not trusted');
  // detached, as CI checks a merge group out
  F.git(['checkout', '-q', '--detach'], root);
  assert.equal(C.laneSlug(root), null, 'detached, a committed lane.json is not trusted');
  setEnv(t, 'GITHUB_HEAD_REF', 'gh-readonly-queue/main/pr-7-0123456789abcdef');
  assert.equal(C.laneSlug(root), null, 'detached with the queue branch in the CI variable');
  const r = runScript('ci_scope_diff.js', ['--repo', root, '--base', 'main']);
  assert.ok(!/zzz/.test(r.stdout + r.stderr), r.stdout + r.stderr);
});

test('defect 4, the local case kept: an untracked (gitignored) lane.json in a worktree still names its lane', (t) => {
  const root = project(t);
  F.git(['checkout', '-q', '--detach'], root);
  write(root, '.claude/lane.json', JSON.stringify({ feature: 'refund-route', spec: 'docs/specs/refund-route.md', stage: 'build' }));
  assert.equal(C.laneSlug(root), 'refund-route');
});

test('defect 5: a bare "none" (no reason) fails in the generated CI as it does in the gate', () => {
  for (const v of ['none', 'NONE', 'none:', '  none :  ', null, '']) {
    const body = ciRunBody('format', v);
    const gate = gateChecks({ commands: { format: v } }).find((c) => c.name === 'format');
    assert.equal(gate.status, 'missing', `the gate: ${JSON.stringify(v)}`);
    assert.ok(body.includes('::error::') && /\n\s*exit 1$/.test(body) && !body.includes('::warning::'), `CI fails for ${JSON.stringify(v)}: ${body}`);
  }
  for (const v of ['none: done in the editor', 'none - elsewhere', 'npm run format']) {
    const body = ciRunBody('format', v);
    const gate = gateChecks({ commands: { format: v } }).find((c) => c.name === 'format');
    assert.notEqual(gate.status, 'missing', `the gate: ${JSON.stringify(v)}`);
    assert.ok(!body.includes('exit 1') && !body.includes('::error::'), `CI passes for ${JSON.stringify(v)}: ${body}`);
  }
});

test('defect 5 end to end: a bare "none" regenerated gives a failing step, and gate-parity agrees with it', (t) => {
  const root = project(t, (k) => ({ ...k, commands: { ...k.commands, format: 'none' } }));
  const wf = read(root, WF);
  const step = wf.slice(wf.indexOf('      - name: format\n'), wf.indexOf('\n\n', wf.indexOf('      - name: format\n')));
  assert.ok(/::error::format/.test(step) && /exit 1/.test(step), step);
  passes(root, 'the generated (failing) step is what bootstrap generates');
});
