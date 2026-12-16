// The approved platform rules (decision 0020) at every place that enforces them: validate-docs, the edit and bash
// guards, the permission rules, kit lane template, the gate and the generated project. What a rule means is
// platform.js's own business (platform.test.js); here each wire is pulled once, and without rules nothing changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as K from '../kitlib.js';
import * as P from '../platform.js';
import * as V from '../validate_docs.js';
import * as L from '../lane.js';
import * as B from '../hook_guard_bash.js';
import { git, commitAll, reasoningFor } from './fixtures.js';
import { SCRIPTS, makeRepo, runScript, tmpPath } from './helpers.js';
import { GOOD_RESEARCH } from './testdata.js';

const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const write = (repo, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  fs.writeFileSync(path.join(repo, rel), text);
};
const pre = (repo, tool, ti, extra = {}) => ({ hook_event_name: 'PreToolUse', session_id: 's', cwd: repo, tool_name: tool, tool_input: ti, ...extra });
const bash = (repo, command, extra) => runScript('hook_guard_bash.js', [], { stdin: JSON.stringify(pre(repo, 'Bash', { command }, extra)) });
const edit = (repo, file_path, tool = 'Write') => runScript('hook_guard_edit.js', [], { stdin: JSON.stringify(pre(repo, tool, { file_path, content: 'x' })) });
const validate = (repo, ...args) => runScript('validate_docs.js', [...args, '--repo', repo]);

const DRAFT = `# Platform: proj

- Project: proj
- Date: 2026-12-15
- Commit: abc1234

## Purpose

Takes payments for a small shop. It must not become a general ledger.

## Inventory

| Area | Choice | Version | Evidence |
|---|---|---|---|
| Payments | PaymentService | 1 | [verified: src/payment.ts:1-3] |

## Needs

| Id | Need | Value | Priority | Source |
|---|---|---|---|---|
| N1 | A charge is never lost | 0 lost charges | 1 | [human: Jonathan Robles 2026-12-15] |

## Fit

| Need | Verdict | Why | Sources |
|---|---|---|---|
| N1 | unknown | not researched yet | [unknown] |

## Rules

| Id | Rule | Why | Serves | Enforced by |
|---|---|---|---|---|
| P1 | No direct mysql2 access | one way to the data | N1 | script |

## Checks

\`\`\`json
[{"rule": "P1", "kind": "forbid-import", "packages": ["mysql2"]}]
\`\`\`

## Open questions

- none
`;

/** A repository whose platform rules the owner approved (P1: no mysql2 import), committed. */
function ruled(t) {
  const repo = makeRepo(t);
  write(repo, 'docs/platform/PLATFORM.draft.md', DRAFT);
  write(repo, 'docs/platform/REASONING.md', reasoningFor(DRAFT, { evidence: '[verified: src/payment.ts:1]' }));
  const r = runScript('platform.js', ['approve', '--by', 'Jonathan Robles', '--repo', repo]);
  assert.equal(r.returncode, 0, r.stdout + r.stderr);
  commitAll(repo, 'platform rules');
  return repo;
}
const breakP1 = (repo) => write(repo, 'src/report.ts', "import mysql from 'mysql2';\nexport const db = mysql;\n");

test('validate-docs knows the three new documents by their path; detectType keeps its signature', () => {
  assert.equal(V.detectType('docs/research/briefs/queue.md'), 'brief');
  assert.equal(V.detectType('/r/docs/research/briefs/queue.md'), 'brief');
  assert.equal(V.detectType('docs/research/queue.md'), 'research');
  assert.equal(V.detectType('docs/platform/PLATFORM.md'), 'platform');
  assert.equal(V.detectType('/r/docs/platform/PLATFORM.draft.md'), 'platform');
  assert.equal(V.detectType('docs/platform/notes.md'), null);
});

test('without approved rules nothing changes: research, decisions, commits, templates and the gate', (t) => {
  const repo = makeRepo(t);
  write(repo, 'docs/research/payment-charge.md', GOOD_RESEARCH);
  write(repo, 'docs/decisions/0001-x.md', '# 0001 X\n\nWhatever an old decision says.\n');
  const v = validate(repo, 'docs/research/payment-charge.md', 'docs/decisions/0001-x.md');
  assert.equal(v.returncode, 0, v.stderr);
  breakP1(repo);
  assert.equal(bash(repo, 'git commit -m x').returncode, 0);
  assert.equal(L.platformProblems(repo), null, 'the gate adds no platform check');
  const tpl = runScript('lane.js', ['template', 'research', '--repo', repo]).stdout;
  assert.doesNotMatch(tpl, /Platform/);
});

test('validate-docs: a research file without its brief and platform fit fails once rules are approved', (t) => {
  const repo = ruled(t);
  write(repo, 'docs/research/payment-charge.md', GOOD_RESEARCH);
  const r = validate(repo, 'docs/research/payment-charge.md');
  assert.equal(r.returncode, 2);
  assert.match(r.stderr, /Platform/i);
});

test('validate-docs: a decision record that breaks a rule or names none fails, in the folder the project uses, by path, --changed and in CI', (t) => {
  const repo = ruled(t);
  write(repo, '.claude/kit.json', JSON.stringify({ paths: { decisions: 'adr' } }));
  commitAll(repo, 'adr folder');
  git(['checkout', '-q', '-b', 'docs/x'], repo);
  write(repo, 'adr/0002-use-mysql.md', '# 0002 Use mysql2\n\n## Decision\n\nUse it.\n\n## Platform rules\n\n- P1: breaks — faster\n');
  assert.match(validate(repo, 'adr/0002-use-mysql.md').stderr, /P1/);
  assert.equal(validate(repo, '--changed').returncode, 2, 'adr/ is outside docs/ and is still read');
  commitAll(repo, 'decide');
  const ci = runScript('ci_changed_docs.js', ['--repo', repo, '--base', 'main']);
  assert.equal(ci.returncode, 1, ci.stdout + ci.stderr);
  write(repo, 'adr/0002-use-mysql.md', '# 0002 Keep it\n\n## Decision\n\nStay.\n\n## Platform rules\n\n- P1: follows — nothing imports mysql2\n');
  const ok = validate(repo, 'adr/0002-use-mysql.md');
  assert.equal(ok.returncode, 0, ok.stderr);
});

test('validate-docs: a brief and a platform draft are checked by platform.js', (t) => {
  const repo = ruled(t);
  write(repo, 'docs/research/briefs/queue.md', '# Brief\n\nsearch for queues\n');
  assert.equal(validate(repo, 'docs/research/briefs/queue.md').returncode, 2);
  write(repo, 'docs/platform/PLATFORM.draft.md', DRAFT.replace('[verified: src/payment.ts:1-3]', 'I think so'));
  assert.equal(validate(repo, 'docs/platform/PLATFORM.draft.md').returncode, 2);
  write(repo, 'docs/platform/PLATFORM.draft.md', DRAFT);
  write(repo, 'docs/platform/REASONING.md', reasoningFor(DRAFT, { evidence: '[verified: src/payment.ts:1]' }));
  const ok = validate(repo, 'docs/platform/PLATFORM.draft.md');
  assert.equal(ok.returncode, 0, ok.stderr);
});

test('guard-edit: no session writes the approved rules, their lock or the briefs\' locks; the draft is free', (t) => {
  const repo = makeRepo(t);
  for (const f of [...P.PROTECTED, 'docs/platform/platform.md', './docs/../docs/platform/PLATFORM.md', path.join(repo, P.PROTECTED[0])]) {
    const r = edit(repo, f);
    assert.equal(r.returncode, 2, f);
    assert.match(r.stderr, /written only by kit platform/, f);
  }
  const ok = edit(repo, 'docs/platform/PLATFORM.draft.md');
  assert.equal(ok.returncode, 0, ok.stderr);
});

test('guard-bash: shell writes onto the protected files are refused, reads and the draft are not', (t) => {
  const repo = makeRepo(t);
  write(repo, 'docs/platform/PLATFORM.md', 'x\n');
  const F = 'docs/platform/PLATFORM.md';
  for (const c of [
    `echo x > ${F}`, `echo x >> "${F}"`, `echo x >| ${F}`, `echo x | tee -a ${F}`, `sed -i s/a/b/ ${F}`, `sed -i.bak s/a/b/ ${F}`, `perl -pi -e s/a/b/ ${F}`,
    `cp /tmp/a ${F}`, 'cp /tmp/PLATFORM.md docs/platform/', `mv docs/platform/PLATFORM.draft.md ${F}`, `mv ${F} /tmp/x`, `rm ${F}`, `rm -f ./${F}`, 'rm -r docs/platform',
    `git rm ${F}`, `truncate -s 0 ${F}`, 'cd docs/platform && rm PLATFORM.md', 'cd docs/platform && echo x > PLATFORM.md', `echo x > ${repo}/docs/platform/platform.lock.json`,
    'echo x >> docs/research/briefs/LOCKS.jsonl', `true && X=1 cp a ${F}`,
  ]) {
    const why = B.platformWrite(c, repo);
    assert.match(why ?? 'allowed', /only kit platform writes/, c);
  }
  for (const c of [`cat ${F}`, `cp ${F} docs/platform/PLATFORM.draft.md`, 'rm docs/platform/PLATFORM.draft.md', 'echo x > docs/platform/PLATFORM.draft.md', `grep P1 ${F} > /tmp/out`, `sed -n 1,5p ${F}`, `git add ${F}`, `diff ${F} a 2>&1`]) {
    assert.equal(B.platformWrite(c, repo), null, c);
  }
  const r = bash(repo, `echo x > ${F}`);
  assert.equal(r.returncode, 2);
  assert.match(r.stderr, /change a rule through \/zi-platform/);
});

test('guard-bash: kit platform approve is the owner\'s: plain it reaches the ask prompt, disguised or from a lane agent it is refused', (t) => {
  const repo = makeRepo(t);
  assert.equal(B.kitDecisionDisguised('kit platform approve --by "J"'), null);
  for (const c of ['kit  platform approve --by J', "kit platform 'approve' --by J", 'kit platform $X --by J', 'echo approve | xargs kit platform']) assert.ok(B.kitDecisionDisguised(c), c);
  for (const c of ['kit platform rules --repo .', 'kit platform --help', 'kit platform brief-check q --repo .']) assert.equal(B.kitDecisionDisguised(c), null, c);
  const r = bash(repo, 'kit platform approve --by J', { agent_id: 'a1' });
  assert.equal(r.returncode, 2);
  assert.match(r.stderr, /kit platform approve from a lane agent/);
});

test('guard-bash: a commit waits while the code breaks a rule or the rules were changed by hand, wherever git runs', (t) => {
  const repo = ruled(t);
  assert.equal(bash(repo, 'git commit -m ok').returncode, 0);
  breakP1(repo);
  for (const c of ['git commit -m x', 'git add README.md && git commit -m docs', 'git commit -am x', 'git add -u && git commit -m x', 'git commit README.md -m x', 'git add *.md && git commit -m x', 'git commit --fixup HEAD', 'git commit --amend --no-edit', 'git add -A docs && git commit -m x', 'git add "src/app/[id]/page.tsx" && git commit -m x']) assert.equal(bash(repo, c).returncode, 0, `${c}: an untracked scratch file is not part of this commit`);
  for (const c of ['git add -A; git commit -m x', 'git add src && git commit -m x', 'git add src/report.ts && git commit -m x', 'git add {README.md,src/report.ts} && git commit -m x', 'git add $(git ls-files -o) && git commit -m x', 'F=src/report.ts; git add $F && git commit -m x', 'git ls-files -o | xargs git add && git commit -m x', 'git add src/*.ts && git commit -m x', 'git add . && git commit -m x', 'git add -A src && git commit -m x', 'git add --all && git commit -m x']) assert.equal(bash(repo, c).returncode, 2, c);
  git(['add', 'src/report.ts'], repo);
  for (const c of ['git commit -m x', 'git add . && git commit -m x', `git -C ${repo} commit -m x`, 'git -c user.name=a commit -am x']) {
    const r = bash(repo, c);
    assert.equal(r.returncode, 2, c);
    assert.match(r.stderr, /breaks an approved platform rule: P1: src\/report\.ts/, c);
  }
  const elsewhere = bash(tmpPath(t), `cd ${repo} && git commit -m x`);
  assert.equal(elsewhere.returncode, 2, 'the folder the commit runs in is the one checked');
  assert.equal(bash(repo, 'git log --grep commit').returncode, 0);
  fs.rmSync(path.join(repo, 'src', 'report.ts'));
  assert.equal(bash(repo, 'git commit -m fixed').returncode, 0);
  fs.appendFileSync(path.join(repo, P.PROTECTED[0]), '\nP1 no longer applies.\n');
  const hand = bash(repo, 'git commit -m x');
  assert.equal(hand.returncode, 2);
  assert.match(hand.stderr, /do not match their lock/);
});

test('guard-bash: text in quotes is no write; globs, another shell, -C and -t are', (t) => {
  const repo = ruled(t);
  const fine = ['git commit -m "docs: draft -> docs/platform/PLATFORM.md on approval"', "gh pr create --body 'a > docs/platform/PLATFORM.md'", 'cp docs/platform/PLATFORM.md docs/platform/PLATFORM.draft.md', 'cat docs/platform/PLATFORM.md > /tmp/copy.md', 'rm docs/platform/PLATFORM.draft.md', 'kit platform check --repo .', `bash -c 'grep -n "kit platform approve" README.md'`];
  for (const c of fine) { const r = bash(repo, c); assert.equal(r.returncode, 0, `${c}: ${r.stderr}`); }
  const writes = ['rm docs/platform/*', 'git -C . rm docs/platform/PLATFORM.md', 'cp -t docs/platform /tmp/PLATFORM.md', 'bash -c "echo x > docs/platform/PLATFORM.md"', 'echo "$(echo x > docs/platform/PLATFORM.md)"', 'echo "a > b" > docs/platform/PLATFORM.md'];
  for (const c of writes) assert.equal(bash(repo, c).returncode, 2, c);
  for (const c of ['bash -c "kit platform approve --by Ada"', 'node ~/.claude/kit/scripts/platform.js approve --by Ada']) assert.match(bash(repo, c).stderr, /owner's decision/, c);
});

test('guard-bash: a commit may not skip the hooks in the short form either', (t) => {
  const repo = makeRepo(t);
  for (const c of ['git commit -n -m x', 'git commit -anm x', 'git -C . commit --no-verify -m x']) assert.equal(bash(repo, c).returncode, 2, c);
  for (const c of ['git commit -m "-n"', 'git commit -m -n', 'git commit -mnote', 'git commit -am note']) assert.equal(bash(repo, c).returncode, 0, c);
});

test('permissions: the owner approves; a session reads, drafts and locks briefs; a researcher reads the rules', () => {
  const p = JSON.parse(read(path.dirname(SCRIPTS), 'hooks', 'settings.project.json')).permissions;
  const g = JSON.parse(read(path.dirname(SCRIPTS), 'hooks', 'settings.lane.json'));
  assert.ok(p.ask.includes('Bash(kit platform approve *)'));
  assert.ok(!p.allow.some((r) => /kit platform( approve)? \*/.test(r)));
  for (const s of ['scan', 'profile', 'reasoning', 'validate', 'check', 'drift', 'rules', 'brief-new', 'brief-check', 'brief-lock']) assert.ok(p.allow.includes(`Bash(kit platform ${s} *)`), s);
  assert.ok(g.deny.includes('Bash(kit platform approve *)'));
  for (const s of ['rules', 'brief-check']) assert.ok(g.roles.researcher.includes(`Bash(kit platform ${s} *)`), s);
});

test('kit lane template: platform and brief are served, and research asks for its brief once rules are approved', (t) => {
  const repo = ruled(t);
  for (const n of ['platform', 'brief']) assert.equal(runScript('lane.js', ['template', n, '--slug', 'queue', '--repo', repo]).returncode, 0, n);
  const text = runScript('lane.js', ['template', 'research', '--slug', 'queue', '--repo', repo]).stdout;
  assert.match(text, /^- Platform: r1 [0-9a-f]{8}$/m);
  assert.match(text, /^- Brief: /m);
  assert.match(text, /^## Platform fit$/m);
});

test('the gate: the platform check fails on a break, and the rules are protected files a lane cannot change', (t) => {
  const repo = ruled(t);
  assert.deepEqual(L.platformProblems(repo), []);
  breakP1(repo);
  assert.match(L.platformProblems(repo).join('\n'), /^P1: src\/report\.ts/);
  const base = git(['rev-parse', 'HEAD'], repo).trim();
  fs.rmSync(path.join(repo, P.PROTECTED[0]));
  write(repo, P.PROTECTED[1], '{}');
  fs.rmSync(path.join(repo, 'src', 'report.ts'));
  const head = commitAll(repo, 'drop the rules') ?? git(['rev-parse', 'HEAD'], repo).trim();
  const out = L.protectedChanges(repo, repo, 'x', base, head);
  assert.equal(out.filter((x) => /the approved platform rules/.test(x)).length, 2, out.join('\n'));
});

test('the generated project: CI runs ci_platform in kit-checks, and CODEOWNERS names the rules', () => {
  const yml = read(path.dirname(SCRIPTS), 'ci', 'github.yml');
  const job = yml.slice(yml.indexOf('  kit-checks:'), yml.indexOf('\n  secrets:'));
  assert.match(job, /- name: platform\n(?: +#.*\n)* +run: node "\$KIT_DIR\/scripts\/ci_platform\.js" --repo \. --base origin\/\{\{default_branch\}\}/);
  assert.ok(K.isFile(path.join(SCRIPTS, 'ci_platform.js')));
  assert.match(read(SCRIPTS, 'bootstrap.js'), /\/docs\/platform\/ \$\{who\}/);
});
