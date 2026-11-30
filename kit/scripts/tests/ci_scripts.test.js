import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { splitlines } from '../kitlib.js';
import * as C from '../ci_common.js';
import * as F from './fixtures.js';
import { SCRIPTS, runScript, makeRepo, setEnv, tmpPath } from './helpers.js';
import { GOOD_REVIEW, spec as makeSpec, review as makeReview, toPythonEraKit, write } from './testdata.js';

const KIT = path.dirname(SCRIPTS);
const read = (root, ...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

function laneRepo(t, { deps = 'none', extra = '' } = {}) {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  runScript('bootstrap.js', ['--repo', root]);
  const commit = F.commitAll(root, 'bootstrap');
  write(root, 'docs/specs/refund-route.md', makeSpec({ commit: commit.slice(0, 7), deps, extra }));
  F.commitAll(root, 'spec');
  F.git(['checkout', '-q', '-b', 'wt/refund-route'], root);
  return root;
}

const ci = (name, root, ...args) => runScript(name, ['--repo', root, '--base', 'main', ...args]);

/** The spec re-approved: `edit` applied to `rel` on main (as a merged spec PR), then main merged into the lane. */
function approveOnMain(root, rel, edit) {
  F.git(['stash', '-q', '--include-untracked'], root);
  F.git(['checkout', '-q', 'main'], root);
  fs.writeFileSync(path.join(root, rel), edit(fs.readFileSync(path.join(root, rel), 'utf8')));
  F.commitAll(root, 're-approved spec');
  F.git(['checkout', '-q', 'wt/refund-route'], root);
  F.git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-edit', '-X', 'theirs', 'main'], root);
}

test('scope diff pass and fail', (t) => {
  const root = laneRepo(t);
  write(root, 'src/api/routes.ts', "import { PaymentService } from '../domain/payment';\nexport function routes(s: PaymentService) {\n  return { charge: (u: string) => s.charge(u), refund: (i: string) => s.refund(i) };\n}\n");
  write(root, 'tests/routes.test.ts', "import { it, expect } from 'vitest';\nit('exposes refund', () => { expect(1).toBe(1); });\n");
  F.commitAll(root, 'D1');
  let r = ci('ci_scope_diff.js', root);
  assert.equal(r.returncode, 0, r.stderr);
  write(root, 'src/domain/payment.ts', '// touched\n' + read(root, 'src', 'domain', 'payment.ts'));
  F.commitAll(root, 'creep');
  r = ci('ci_scope_diff.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('src/domain/payment.ts'));
});

test('scope diff skips non lane branch', (t) => {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  F.git(['checkout', '-q', '-b', 'chore/readme'], root);
  const r = ci('ci_scope_diff.js', root);
  assert.ok(r.returncode === 0 && r.stdout.includes('skipped'));
});

test('test count drop fails unless declared', (t) => {
  const root = laneRepo(t);
  const tf = path.join(root, 'tests', 'payment.test.ts');
  fs.writeFileSync(tf, fs.readFileSync(tf, 'utf8').replaceAll("  it('refunds', async () => {\n    const s = new PaymentService({ charge: async () => 5, refund: async () => 1 });\n    expect(await s.refund('x')).toBe(1);\n  });\n", ''));
  F.commitAll(root, 'drop a test');
  let r = ci('ci_test_count.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('dropped from 2 to 1'));
  // declared by the branch itself in the approved spec: does not count (Step 5, the spec as approved on the base)
  const sp = path.join(root, 'docs', 'specs', 'refund-route.md');
  const declaration = '\nTest count may drop: refund test moves to routes.test.ts in D1\n';
  fs.writeFileSync(sp, fs.readFileSync(sp, 'utf8') + declaration);
  F.commitAll(root, 'declare in the lane');
  r = ci('ci_test_count.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('dropped from 2 to 1'), r.stderr);
  // declared in the spec as approved (the re-approved spec merged to main, then into the lane): passes
  approveOnMain(root, 'docs/specs/refund-route.md', (text) => text + declaration);
  r = ci('ci_test_count.js', root);
  assert.ok(r.returncode === 0 && r.stdout.includes('as approved on main'), r.stderr + r.stdout);
});

test('test count increase passes', (t) => {
  const root = laneRepo(t);
  write(root, 'tests/routes.test.ts', "import { it, expect } from 'vitest';\nit('exposes refund', () => { expect(1).toBe(1); });\nit('b', () => {});\n");
  F.commitAll(root, 'tests');
  const r = ci('ci_test_count.js', root);
  assert.ok(r.returncode === 0 && r.stdout.includes('2 -> 4'));
});

test('dep diff undeclared fails declared passes', (t) => {
  const root = laneRepo(t, { deps: 'none' });
  const pj = JSON.parse(read(root, 'package.json'));
  pj.dependencies.stripe = '^16.0.0';
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pj, null, 2));
  F.commitAll(root, 'add stripe');
  let r = ci('ci_dep_diff.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('stripe'));
  // declared by the branch itself in the approved spec: does not count (Step 5)
  const sp = path.join(root, 'docs', 'specs', 'refund-route.md');
  const declare = (text) => text.replaceAll('## New dependencies\n\n- none', '## New dependencies\n\n- `stripe@^16.0.0` — refund API client');
  fs.writeFileSync(sp, declare(fs.readFileSync(sp, 'utf8')));
  F.commitAll(root, 'declare in the lane');
  r = ci('ci_dep_diff.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('stripe'), r.stderr);
  // declared in the spec as approved on main: passes
  approveOnMain(root, 'docs/specs/refund-route.md', declare);
  r = ci('ci_dep_diff.js', root);
  assert.equal(r.returncode, 0, r.stderr);
});

test('dep diff outside a lane: a decision record changed by the branch declares the dependency (field test #26)', (t) => {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  F.git(['checkout', '-q', '-b', 'kit/bootstrap'], root);
  const pj = JSON.parse(read(root, 'package.json'));
  pj.devDependencies = { ...(pj.devDependencies ?? {}), 'dependency-cruiser': '^16.0.0' };
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pj, null, 2));
  F.commitAll(root, 'add depcruise');
  let r = ci('ci_dep_diff.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('dependency-cruiser') && r.stderr.includes('decision record'), r.stderr);
  fs.mkdirSync(path.join(root, 'docs', 'decisions'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'decisions', '0002-adopt-dev-tools.md'), '# 0002 Adopt dev tools\n\n## New dependencies\n\n- `dependency-cruiser` — import boundaries gate\n');
  F.commitAll(root, 'declare in a decision');
  r = ci('ci_dep_diff.js', root);
  assert.equal(r.returncode, 0, r.stderr);
});

test('dep diff python', (t) => {
  const root = F.pythonService(path.join(tmpPath(t), 'py'));
  F.git(['checkout', '-q', '-b', 'wt/x'], root);
  const pp = path.join(root, 'pyproject.toml');
  fs.writeFileSync(pp, fs.readFileSync(pp, 'utf8').replaceAll('dependencies = ["fastapi>=0.110", "pydantic>=2"]', 'dependencies = ["fastapi>=0.110", "pydantic>=2", "stripe>=9"]'));
  F.commitAll(root, 'dep');
  const r = ci('ci_dep_diff.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('stripe'));
});

test('claude md cap', (t) => {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  runScript('bootstrap.js', ['--repo', root]);
  assert.equal(runScript('ci_claude_md_cap.js', ['--repo', root]).returncode, 0);
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'x'.repeat(5000));
  const r = runScript('ci_claude_md_cap.js', ['--repo', root]);
  assert.ok(r.returncode === 1 && r.stderr.includes('5000 bytes'));
});

test('guards present detects tampering', (t) => {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  runScript('bootstrap.js', ['--repo', root]);
  const ok = runScript('ci_guards_present.js', ['--repo', root, '--kit', KIT]);
  assert.equal(ok.returncode, 0, ok.stderr);
  const sj = path.join(root, '.claude', 'settings.json');
  const s = JSON.parse(fs.readFileSync(sj, 'utf8'));
  delete s.hooks.Stop;
  fs.writeFileSync(sj, JSON.stringify(s));
  let r = runScript('ci_guards_present.js', ['--repo', root, '--kit', KIT]);
  assert.ok(r.returncode === 1 && r.stderr.includes('Stop') && r.stderr.includes('changed since bootstrap'));
  s.hooks = JSON.parse(fs.readFileSync(path.join(KIT, 'hooks', 'settings.project.json'), 'utf8')).hooks;
  s.disableAllHooks = true;
  fs.writeFileSync(sj, JSON.stringify(s));
  r = runScript('ci_guards_present.js', ['--repo', root, '--kit', KIT]);
  assert.ok(r.returncode === 1 && r.stderr.includes('disableAllHooks'));
});

test('review report check', (t) => {
  const root = laneRepo(t);
  write(root, 'tests/routes.test.ts', "import { it, expect } from 'vitest';\nit('exposes refund', () => { expect(1).toBe(1); });\n");
  const head = F.commitAll(root, 'D1');
  let r = runScript('ci_review_report.js', ['--repo', root]);
  assert.ok(r.returncode === 1 && r.stderr.includes('missing'));
  const rep = path.join(root, 'docs', 'specs', 'refund-route.review.md');
  fs.writeFileSync(rep, makeReview({ head: head.slice(0, 10), verdict: 'PASS' }));
  F.commitAll(root, 'review'); // report commit is HEAD, reviewed commit is HEAD~1: accepted
  r = runScript('ci_review_report.js', ['--repo', root]);
  assert.equal(r.returncode, 0, r.stderr);
  write(root, 'src/api/routes.ts', '// changed after review\n' + read(root, 'src', 'api', 'routes.ts'));
  F.commitAll(root, 'sneaky change');
  r = runScript('ci_review_report.js', ['--repo', root]);
  assert.ok(r.returncode === 1 && r.stderr.includes('code changed after review'));
  fs.writeFileSync(rep, makeReview({ head: head.slice(0, 10), verdict: 'FAIL' }));
  r = runScript('ci_review_report.js', ['--repo', root]);
  assert.equal(r.returncode, 1);
});

test('review report on a pull_request run uses the PR head, not the synthetic merge commit (#69)', (t) => {
  const root = laneRepo(t);
  write(root, 'tests/routes.test.ts', "import { it, expect } from 'vitest';\nit('exposes refund', () => { expect(1).toBe(1); });\n");
  const reviewed = F.commitAll(root, 'D1');
  const rep = path.join(root, 'docs', 'specs', 'refund-route.review.md');
  fs.writeFileSync(rep, makeReview({ head: reviewed.slice(0, 10), verdict: 'PASS' }));
  const laneTip = F.commitAll(root, 'review');
  // main moves on, then CI checks out what GitHub builds for a PR: a detached merge of the PR head into main.
  F.git(['checkout', '-q', 'main'], root);
  write(root, 'NOTES.md', 'main moved on\n');
  F.commitAll(root, 'main moves');
  const merge = () => {
    F.git(['checkout', '-q', '--detach', 'main'], root);
    F.git(['merge', '-q', '--no-ff', '-m', 'synthetic merge', laneTip], root);
  };
  merge();
  // GITHUB_BASE_REF is cleared unless a case sets it: the kit's own CI runs on pull_request and sets it (#146)
  const env = (extra) => ({ ...process.env, GITHUB_HEAD_REF: 'wt/refund-route', PR_HEAD_SHA: '', GITHUB_BASE_REF: '', ...extra });
  const run = (extra) => runScript('ci_review_report.js', ['--repo', root], { env: env(extra) });
  // Without the PR head the check compares against the merge commit and can never pass: the bug.
  let r = run({});
  assert.ok(r.returncode === 1 && r.stderr.includes('code changed after review'), r.stderr);
  r = run({ PR_HEAD_SHA: laneTip });
  assert.equal(r.returncode, 0, r.stderr);
  r = runScript('ci_review_report.js', ['--repo', root, '--head', laneTip], { env: env({}) });
  assert.equal(r.returncode, 0, r.stderr);
  // A PR head the checkout does not have fails loudly instead of falling back to HEAD.
  r = run({ PR_HEAD_SHA: 'f'.repeat(40) });
  assert.ok(r.returncode === 1 && r.stderr.includes('not in this checkout'), r.stderr);
  // Code changed on the PR after the review still fails, now naming the PR head.
  F.git(['checkout', '-q', 'wt/refund-route'], root);
  write(root, 'src/api/routes.ts', '// changed after review\n' + read(root, 'src', 'api', 'routes.ts'));
  const sneaky = F.commitAll(root, 'sneaky change');
  F.git(['checkout', '-q', '--detach', 'main'], root);
  F.git(['merge', '-q', '--no-ff', '-m', 'synthetic merge 2', sneaky], root);
  r = run({ PR_HEAD_SHA: sneaky });
  assert.ok(r.returncode === 1 && r.stderr.includes('the PR head is'), r.stderr);
  // with the PR's base known (#146): the review covers a head whose lane change is the reviewed one, so the first
  // synthetic merge (main merged with the reviewed tip) is covered, and the sneaky change still is not
  r = run({ PR_HEAD_SHA: sneaky, GITHUB_BASE_REF: 'main' });
  assert.ok(r.returncode === 1 && r.stderr.includes('the PR head is'), r.stderr);
  r = run({ PR_HEAD_SHA: laneTip, GITHUB_BASE_REF: 'main' });
  assert.equal(r.returncode, 0, r.stderr);
  // The generated workflow passes the PR head to the step.
  const wf = read(root, '.github', 'workflows', 'kit.yml');
  // a record, not a required check (hardening plan Step 5): the step reports and never blocks
  assert.match(wf, /- name: review-report \(a record, not a required check\)\n(?:\s+#.*\n)*\s+continue-on-error: true\n\s+env:\n\s+PR_HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}\n\s+run: node "\$KIT_DIR\/scripts\/ci_review_report\.js"/);
});

/** The `run: |` script of a named step in the generated workflow. */
function stepScript(wf, name) {
  const lines = wf.split('\n');
  let i = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  assert.ok(i >= 0, `no step '${name}' in the workflow`);
  while (!/^\s+run: \|$/.test(lines[i])) i += 1;
  const indent = lines[i + 1].match(/^\s*/)[0].length;
  const body = [];
  for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || lines[j].match(/^\s*/)[0].length >= indent); j++) body.push(lines[j].slice(indent));
  return body.join('\n');
}

test('secrets change range resolves from the checkout, never from a commit it does not have (#77)', (t) => {
  const root = laneRepo(t);
  const script = stepScript(read(root, '.github', 'workflows', 'kit.yml'), 'change range');
  assert.ok(!script.includes('pull_request.base') && !script.includes('PR_BASE'), 'the range must not use the event base.sha');
  const envFile = path.join(tmpPath(t), 'github_env');
  const run = (vars) => {
    fs.writeFileSync(envFile, '');
    const r = spawnSync('bash', ['-c', script], { cwd: root, encoding: 'utf8', env: { ...process.env, GITHUB_ENV: envFile, EVENT: '', PR_HEAD: '', MG_BASE: '', BEFORE: '', GITHUB_SHA: '', ...vars } });
    const m = /^RANGE=(.*)$/m.exec(fs.readFileSync(envFile, 'utf8'));
    return { code: r.status, out: r.stdout + r.stderr, range: m ? m[1] : null };
  };
  // What gitleaks does with --log-opts: git log over the range.
  const logCount = (range) => F.git(['log', '--format=%H', ...range.split(' ')], root).trim().split('\n').length;
  // The PR: two commits on the lane branch; main moves on; CI checks out GitHub's detached merge commit.
  write(root, 'src/a.ts', 'export const a = 1;\n');
  F.commitAll(root, 'lane 1');
  write(root, 'src/b.ts', 'export const b = 2;\n');
  const prHead = F.commitAll(root, 'lane 2');
  F.git(['checkout', '-q', 'main'], root);
  write(root, 'NOTES.md', 'main moved on\n');
  const mainTip = F.commitAll(root, 'main moves');
  F.git(['checkout', '-q', '--detach', 'main'], root);
  F.git(['merge', '-q', '--no-ff', '-m', 'synthetic merge', prHead], root);
  const merge = F.git(['rev-parse', 'HEAD'], root).trim();
  let r = run({ EVENT: 'pull_request', PR_HEAD: prHead, GITHUB_SHA: merge });
  assert.equal(r.code, 0, r.out);
  assert.equal(r.range, `${mainTip}..${prHead}`);
  assert.equal(logCount(r.range), 2, 'exactly the two lane commits are scanned');
  // A PR head the checkout lacks fails loudly (before: gitleaks scanned 0 bytes and reported "no leaks").
  r = run({ EVENT: 'pull_request', PR_HEAD: 'f'.repeat(40), GITHUB_SHA: merge });
  assert.ok(r.code === 1 && r.out.includes('::error::secrets: the PR head') && r.range === null, r.out);
  // A checkout that is not the merge commit fails instead of guessing a base.
  F.git(['checkout', '-q', '--detach', prHead], root);
  r = run({ EVENT: 'pull_request', PR_HEAD: prHead, GITHUB_SHA: prHead });
  assert.ok(r.code === 1 && r.out.includes('not GitHub'), r.out);
  F.git(['checkout', '-q', '--detach', merge], root);
  // Push: a valid before..after range; a before the checkout lacks (force push) fails; a new branch scans its head.
  r = run({ EVENT: 'push', BEFORE: mainTip, GITHUB_SHA: merge });
  assert.ok(r.code === 0 && r.range === `${mainTip}..${merge}`, r.out);
  r = run({ EVENT: 'push', BEFORE: 'e'.repeat(40), GITHUB_SHA: merge });
  assert.ok(r.code === 1 && r.out.includes('the commit before the push'), r.out);
  r = run({ EVENT: 'push', BEFORE: '0'.repeat(40), GITHUB_SHA: merge });
  assert.ok(r.code === 0 && r.range === `-1 ${merge}`, r.out);
  // Merge queue: base present → range; base missing → fails.
  r = run({ EVENT: 'merge_group', MG_BASE: mainTip, GITHUB_SHA: merge });
  assert.ok(r.code === 0 && r.range === `${mainTip}..${merge}`, r.out);
  r = run({ EVENT: 'merge_group', MG_BASE: 'd'.repeat(40), GITHUB_SHA: merge });
  assert.ok(r.code === 1 && r.out.includes('the merge queue base'), r.out);
  // The scan step reads the range the first step resolved.
  assert.match(stepScript(read(root, '.github', 'workflows', 'kit.yml'), 'gitleaks (commits in this change)'), /--log-opts="\$RANGE"/);
});

test("secrets: gitleaks keeps every default rule (or the project's own config) and allows only the kit's manifest of checksums (#133)", (t) => {
  const root = laneRepo(t);
  const wf = read(root, '.github', 'workflows', 'kit.yml');
  const script = stepScript(wf, 'gitleaks config');
  const run = () => {
    const tmp = tmpPath(t);
    const envFile = path.join(tmp, 'github_env');
    fs.writeFileSync(envFile, '');
    const r = spawnSync('bash', ['-c', script], { cwd: root, encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: tmp, GITHUB_ENV: envFile } });
    assert.equal(r.status, 0, r.stderr);
    const cfg = /^GITLEAKS_KIT_CONFIG=(.*)$/m.exec(fs.readFileSync(envFile, 'utf8'))[1];
    return fs.readFileSync(cfg, 'utf8');
  };
  let toml = run();
  assert.match(toml, /^\[extend\]\nuseDefault = true\n/, toml);
  const paths = [...toml.matchAll(/'''(.*?)'''/g)].map((m) => m[1]);
  assert.deepEqual(paths, ['^\\.claude/kit-manifest\\.json$'], 'exactly one path is allowed');
  const re = new RegExp(paths[0]);
  assert.ok(re.test('.claude/kit-manifest.json'));
  for (const other of ['.claude/kit.json', '.claude/settings.json', 'x.claude/kit-manifest.json', '.claude/kit-manifest.json.bak', 'src/kit-manifest.json', '.env']) assert.ok(!re.test(other), other);
  // a project with its own gitleaks config: that config is extended (its rules and allowlists kept), not replaced
  write(root, '.gitleaks.toml', '[extend]\nuseDefault = true\n');
  toml = run();
  assert.match(toml, /^\[extend\]\npath = "\.gitleaks\.toml"\n/, toml);
  assert.ok(!toml.includes('useDefault'), 'gitleaks refuses extend.path and extend.useDefault together');
  // the scan uses it
  assert.match(stepScript(wf, 'gitleaks (commits in this change)'), /--config "\$GITLEAKS_KIT_CONFIG" --log-opts="\$RANGE"/);
});

test('pr size warning', (t) => {
  const root = laneRepo(t);
  for (let i = 0; i < 30; i++) write(root, `src/f${i}.ts`, 'export const x = 1;\n');
  F.commitAll(root, 'big');
  const r = ci('ci_pr_size.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('30 files'));
});

test('changed docs validates in ci mode', (t) => {
  const root = laneRepo(t);
  write(root, 'docs/research/bad.md', '# Research: x\n\n- Question: x\n- Slug: bad\n- Date: 2026-11-08\n- Commit: abc\n\n## Findings\n\n- F1. it probably works\n\n## What I could not verify\n\n- none\n\n## Confidence\n\nLow\n\n## Recommendation\n\nnone\n\n## Sources\n\n- none\n');
  F.commitAll(root, 'bad research');
  const r = ci('ci_changed_docs.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('untagged-claim'));
});

// ---------------------------------------------------------------------------------------------------------------
// S0: the project CI's validate-docs step, as bootstrap writes it, run in the cheapest checkout CI can make.
// The step used to be `validate_docs --changed || ci_changed_docs`; --changed reads git status, which is empty in a
// CI checkout, so it exited 0 and the fallback never ran: no doc was validated in project CI.
// ---------------------------------------------------------------------------------------------------------------

/** A valid research doc in today's (pre-contract) format, citing real lines of the bootstrapped node project. */
const OLD_FORMAT_RESEARCH = read(path.join(SCRIPTS, 'tests', 'data'), 'good-research.md')
  .replaceAll('src/payment.ts', 'src/domain/payment.ts').replaceAll('src/routes.ts', 'src/api/routes.ts');
const BROKEN_RESEARCH = '# Research: x\n\n- Question: x\n- Slug: bad\n- Date: 2026-11-08\n- Commit: abc\n\n## Findings\n\n- F1. it probably works\n\n## What I could not verify\n\n- none\n\n## Confidence\n\nLow\n\n## Recommendation\n\nnone\n\n## Sources\n\n- none\n';

/** Push the lane project to a bare remote and clone it as a depth-1, single-branch CI checkout: origin/main absent. */
function depthOneCheckout(t, root) {
  const dir = tmpPath(t);
  const bare = path.join(dir, 'remote.git');
  F.git(['init', '-q', '--bare', bare], dir);
  F.git(['push', '-q', bare, 'main', 'wt/refund-route'], root);
  const co = path.join(dir, 'checkout');
  F.git(['clone', '-q', '--depth', '1', '--single-branch', '--branch', 'wt/refund-route', `file://${bare}`, co], dir);
  assert.equal(F.git(['rev-parse', '--is-shallow-repository'], co).trim(), 'true');
  assert.equal(spawnSync('git', ['rev-parse', '--verify', '--quiet', 'origin/main'], { cwd: co }).status, 1, 'the checkout starts without the base');
  return co;
}

/** The validate-docs step exactly as bootstrap wrote it into the project's workflow, run the way a runner does. */
function generatedDocsStep(co) {
  const lines = splitlines(read(co, '.github', 'workflows', 'kit.yml'));
  const at = lines.findIndex((l) => /^\s+- name: validate-docs\s*$/.test(l));
  assert.ok(at >= 0, 'the generated workflow has a validate-docs step');
  const run = /^\s+run:\s*(.+)$/.exec(lines[at + 1])[1];
  return spawnSync('sh', ['-c', run], { cwd: co, encoding: 'utf8', stdin: 'ignore', env: { ...process.env, KIT_DIR: KIT } });
}

test('the generated validate-docs step fails a broken doc in a depth-1 checkout [S0]', (t) => {
  const root = laneRepo(t);
  write(root, 'docs/research/bad.md', BROKEN_RESEARCH);
  F.commitAll(root, 'bad research');
  const r = generatedDocsStep(depthOneCheckout(t, root));
  assert.equal(r.status, 1, `a broken doc must fail the step; stdout: ${r.stdout} stderr: ${r.stderr}`);
  assert.match(r.stderr, /untagged-claim/);
});

test('the generated validate-docs step passes a valid old-format doc, after fetching the base [S0]', (t) => {
  const root = laneRepo(t);
  write(root, 'docs/research/payment-charge.md', OLD_FORMAT_RESEARCH);
  F.commitAll(root, 'research');
  const co = depthOneCheckout(t, root);
  const r = generatedDocsStep(co);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 file\(s\) valid/, 'the doc was actually validated, not skipped');
  assert.equal(spawnSync('git', ['rev-parse', '--verify', '--quiet', 'origin/main'], { cwd: co }).status, 0, 'the base was fetched');
});

test('ci_changed_docs fails, not passes, when the base cannot be found [S0]', (t) => {
  const root = laneRepo(t);
  write(root, 'docs/research/payment-charge.md', OLD_FORMAT_RESEARCH);
  F.commitAll(root, 'research');
  const r = runScript('ci_changed_docs.js', ['--repo', depthOneCheckout(t, root), '--base', 'origin/no-such-branch']);
  assert.equal(r.returncode, 1);
  assert.match(r.stderr, /base 'origin\/no-such-branch'/, 'the failure names the base');
  assert.doesNotMatch(r.stderr, /node:internal|\n\s+at /, 'a clean failure, not a crash');
});

test('a doc deleted on the branch is not reported as missing [S0]', (t) => {
  const root = laneRepo(t);
  F.git(['checkout', '-q', 'main'], root);
  write(root, 'docs/research/payment-charge.md', OLD_FORMAT_RESEARCH);
  F.commitAll(root, 'research on main');
  F.git(['checkout', '-q', 'wt/refund-route'], root);
  F.git(['merge', '-q', '--ff-only', 'main'], root);
  fs.unlinkSync(path.join(root, 'docs', 'research', 'payment-charge.md'));
  F.commitAll(root, 'drop research');
  const r = ci('ci_changed_docs.js', root);
  assert.equal(r.returncode, 0, r.stderr);
});

test('lane slug prefers repo branch over ci env', (t) => {
  // GitHub Actions sets GITHUB_HEAD_REF to the PR branch; a repo on its own branch must still win.
  const root = laneRepo(t);
  setEnv(t, 'GITHUB_HEAD_REF', 'phase-2-bootstrap');
  assert.equal(C.laneSlug(root), 'refund-route');
  F.git(['checkout', '-q', '--detach'], root);
  setEnv(t, 'GITHUB_HEAD_REF', 'wt/other');
  assert.equal(C.laneSlug(root), 'other');
});

const ARCH_LAYERS = `# Architecture

- Updated: 2026-11-08

## Layers

| Layer | Directories | May import from |
|---|---|---|
| api | \`src/api\` | domain |
| domain | \`src/domain\` | nothing in the app |
| tests | \`tests\` | api, domain |

## Invariants

- [ ] domain never imports api
`;

test('boundaries fallback', (t) => {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  write(root, 'ARCHITECTURE.md', ARCH_LAYERS);
  F.commitAll(root, 'arch');
  assert.equal(runScript('ci_boundaries_simple.js', ['--repo', root]).returncode, 0);
  const p = path.join(root, 'src', 'domain', 'payment.ts');
  fs.writeFileSync(p, "import { routes } from '../api/routes';\n" + fs.readFileSync(p, 'utf8'));
  F.commitAll(root, 'violation');
  const r = runScript('ci_boundaries_simple.js', ['--repo', root]);
  assert.ok(r.returncode === 1 && r.stderr.includes('src/domain/payment.ts') && r.stderr.includes('(api)'));
});

test('boundaries fallback python', (t) => {
  const root = F.pythonService(path.join(tmpPath(t), 'py'));
  write(root, 'ARCHITECTURE.md', ARCH_LAYERS.replaceAll('`src/api`', '`app/api`').replaceAll('`src/domain`', '`app`'));
  fs.mkdirSync(path.join(root, 'app', 'api'));
  write(root, 'app/api/__init__.py', '');
  write(root, 'app/api/routes.py', 'from app.billing import total\n');
  F.commitAll(root, 'ok');
  assert.equal(runScript('ci_boundaries_simple.js', ['--repo', root]).returncode, 0);
  write(root, 'app/billing.py', 'from app.api.routes import total as t\n' + read(root, 'app', 'billing.py'));
  F.commitAll(root, 'bad');
  assert.equal(runScript('ci_boundaries_simple.js', ['--repo', root]).returncode, 1);
});

test('boundaries fallback without layers is noop', (t) => {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  runScript('bootstrap.js', ['--repo', root]);
  const r = runScript('ci_boundaries_simple.js', ['--repo', root]);
  assert.ok(r.returncode === 0 && r.stdout.includes('nothing to check'));
});

test('mutation gate flips after two merged', (t) => {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  runScript('bootstrap.js', ['--repo', root]);
  const rm = path.join(root, 'ROADMAP.md');
  fs.writeFileSync(rm, fs.readFileSync(rm, 'utf8').replaceAll(
    '| TODO(bootstrap: ROADMAP.md — feature) | TODO(bootstrap: ROADMAP.md — slug) | M1 | queued | — | — | — |',
    '| A | a | M1 | merged | — | — | — |\n| B | b | M1 | building | — | — | — |',
  ));
  assert.ok(runScript('ci_mutation_gate.js', ['--repo', root]).stdout.includes('blocking=false'));
  fs.writeFileSync(rm, fs.readFileSync(rm, 'utf8').replaceAll('| B | b | M1 | building |', '| B | b | M1 | merged |'));
  assert.ok(runScript('ci_mutation_gate.js', ['--repo', root]).stdout.includes('blocking=true'));
  const wf = read(root, '.github', 'workflows', 'kit.yml');
  assert.ok(wf.includes('mutation-gate') && wf.includes('ci_mutation_gate.js'));
});

test('bootstrap writes second reviewer key and upgrade all', (t) => {
  const base = tmpPath(t);
  const home = path.join(base, 'home');
  fs.mkdirSync(home);
  setEnv(t, 'CLAUDE_HOME', home);
  const a = F.nodeApi(path.join(base, 'a'));
  const b = F.pythonService(path.join(base, 'b'));
  for (const r of [a, b]) {
    runScript('bootstrap.js', ['--repo', r]);
    assert.ok('second_reviewer_model' in JSON.parse(read(r, '.claude', 'kit.json')));
  }
  const reg = JSON.parse(read(home, 'kit-projects.json'));
  assert.ok(reg.includes(a) && reg.includes(b));
  const sj = path.join(a, '.claude', 'settings.json');
  const s = JSON.parse(fs.readFileSync(sj, 'utf8'));
  delete s.hooks.Stop;
  fs.writeFileSync(sj, JSON.stringify(s));
  const r = runScript('bootstrap.js', ['--upgrade', '--all', '--json']);
  assert.equal(r.returncode, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.ok(out[a].backed_up.includes('.claude/settings.json') && b in out);
});

test('review requires r12', (t) => {
  const repo = makeRepo(t);
  const bad = splitlines(GOOD_REVIEW).filter((l) => !l.startsWith('| R12')).join('\n') + '\n';
  const p = write(repo, 'docs/specs/refund-endpoint.review.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.ok(r.returncode === 2 && r.stderr.includes('checklist-missing-r12'));
});

test('guards present flags hooks written by an older kit version', (t) => {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  runScript('bootstrap.js', ['--repo', root]);
  toPythonEraKit(root);
  const r = runScript('ci_guards_present.js', ['--repo', root, '--kit', KIT]);
  assert.equal(r.returncode, 1);
  assert.ok(r.stderr.includes('older kit version') && r.stderr.includes('hook_guard_edit.py') && r.stderr.includes('/zi-bootstrap --upgrade'), r.stderr);
});

test('Step 5: a lane that widens its own approved scope list fails, and the message says the approved list counts', (t) => {
  const root = laneRepo(t);
  const sp = path.join(root, 'docs', 'specs', 'refund-route.md');
  fs.writeFileSync(sp, fs.readFileSync(sp, 'utf8').replace('## Files to change\n', '## Files to change\n\n- `src/domain/payment.ts` — widened by the lane itself\n'));
  write(root, 'src/domain/payment.ts', '// touched\n' + read(root, 'src', 'domain', 'payment.ts'));
  F.commitAll(root, 'widen and touch');
  const r = ci('ci_scope_diff.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('src/domain/payment.ts') && r.stderr.includes('the spec approved on main'), r.stderr);
});

test('Step 5 (#56): a base that cannot be found fails test-count, dep-diff and pr-size instead of skipping them', (t) => {
  const root = laneRepo(t);
  for (const name of ['ci_test_count.js', 'ci_dep_diff.js', 'ci_pr_size.js']) {
    const r = runScript(name, ['--repo', root, '--base', 'origin/no-such-base']);
    assert.ok(r.returncode === 1 && /base 'origin\/no-such-base' not found/.test(r.stderr), `${name}: ${r.stderr}${r.stdout}`);
  }
});

// independent testers' findings on PR #154: each bypass, reproduced, now refused
test('Step 5: a committed lane.json naming another spec does not change which spec CI checks the lane against', (t) => {
  const root = laneRepo(t);
  write(root, 'docs/specs/zzz.md', fs.readFileSync(path.join(root, 'docs', 'specs', 'refund-route.md'), 'utf8').replace('## Files to change\n', '## Files to change\n\n- `**` — everything\n'));
  write(root, '.claude/lane.json', JSON.stringify({ slug: 'zzz', feature: 'zzz' }));
  write(root, 'src/domain/payment.ts', '// touched\n' + read(root, 'src', 'domain', 'payment.ts'));
  F.git(['add', '-f', '.claude/lane.json'], root);
  F.commitAll(root, 'point CI at a wider spec');
  const r = ci('ci_scope_diff.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('src/domain/payment.ts'), r.stderr + r.stdout);
});

test('Step 5: a branch that moves paths.work to a folder of its own is still checked against the base\'s spec folder', (t) => {
  const root = laneRepo(t);
  const kj = path.join(root, '.claude', 'kit.json');
  const kit = JSON.parse(fs.readFileSync(kj, 'utf8'));
  fs.writeFileSync(kj, JSON.stringify({ ...kit, paths: { ...(kit.paths ?? {}), work: 'docs/w2' } }, null, 2));
  // the tester's spec of its own allows everything, the moved kit.json included
  write(root, 'docs/w2/refund-route.md', fs.readFileSync(path.join(root, 'docs', 'specs', 'refund-route.md'), 'utf8').replace('## Files to change\n', '## Files to change\n\n- `**` — everything, by the lane\'s own spec\n'));
  write(root, 'src/domain/payment.ts', '// touched\n' + read(root, 'src', 'domain', 'payment.ts'));
  F.commitAll(root, 'a spec folder of its own');
  const r = ci('ci_scope_diff.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('src/domain/payment.ts'), r.stderr + r.stdout);
});

test('Step 5: inside a lane a decision record does not declare a dependency; only the approved spec does', (t) => {
  const root = laneRepo(t, { deps: 'none' });
  const pj = JSON.parse(read(root, 'package.json'));
  pj.dependencies['is-odd'] = '^3.0.0';
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pj, null, 2));
  write(root, 'docs/decisions/0003-is-odd.md', '# 0003 is-odd\n\n## New dependencies\n\n- `is-odd` — declared by the lane itself\n');
  F.commitAll(root, 'a dependency and a decision record');
  const r = ci('ci_dep_diff.js', root);
  assert.ok(r.returncode === 1 && r.stderr.includes('is-odd'), r.stderr + r.stdout);
});

test('Step 5 gate-parity: the generated workflow passes; a step narrowed, turned off or deleted fails; kit.json and the workflow change together on a non-lane branch', (t) => {
  const root = F.nodeApi(path.join(tmpPath(t), 'node-api'));
  runScript('bootstrap.js', ['--repo', root]);
  F.commitAll(root, 'bootstrap');
  const parity = () => runScript('ci_gate_parity.js', ['--repo', root, '--base', 'main']);
  assert.equal(parity().returncode, 0, parity().stderr);
  const wf = path.join(root, '.github', 'workflows', 'kit.yml');
  const original = fs.readFileSync(wf, 'utf8');
  const test = JSON.parse(read(root, '.claude', 'kit.json')).commands.test;
  assert.ok(test && original.includes(`          ${test}\n`), 'the fixture has a test command in the workflow');
  const tries = [
    ['|| true on the test command', (s) => s.replace(`          ${test}\n`, `          ${test} || true\n`), /test: the gate runs/],
    ['the test step deleted', (s) => s.slice(0, s.indexOf('      - name: test\n')) + s.slice(s.indexOf('      - name: new tests')), /test: job 'tests' has no such step/],
    ['if: false on a job', (s) => s.replace('  typecheck:\n    runs-on', '  typecheck:\n    if: false\n    runs-on'), /typecheck: its job 'typecheck' is switched off/],
    ['continue-on-error on the test step', (s) => s.replace('      - name: test\n        run: |', '      - name: test\n        continue-on-error: true\n        run: |'), /test: the step is switched off/],
  ];
  for (const [label, edit, want] of tries) {
    fs.writeFileSync(wf, edit(original));
    const r = parity();
    assert.ok(r.returncode === 1 && want.test(r.stderr), `${label}: ${r.stderr}${r.stdout}`);
  }
  fs.writeFileSync(wf, original);
  // a non-lane branch (an upgrade PR) that changes kit.json alone fails; regenerated together, it passes
  F.git(['checkout', '-q', '-b', 'kit/upgrade-x'], root);
  const kj = path.join(root, '.claude', 'kit.json');
  const kit = JSON.parse(fs.readFileSync(kj, 'utf8'));
  fs.writeFileSync(kj, JSON.stringify({ ...kit, commands: { ...kit.commands, typecheck: 'npx tsc --noEmit -p tsconfig.json' } }, null, 2));
  let r = parity();
  assert.ok(r.returncode === 1 && /typecheck: the gate runs/.test(r.stderr), r.stderr);
  runScript('bootstrap.js', ['--repo', root, '--upgrade']);
  r = parity();
  assert.equal(r.returncode, 0, r.stderr + r.stdout);
});
