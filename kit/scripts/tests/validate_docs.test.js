import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeRepo, runScript } from './helpers.js';
import { git } from './fixtures.js';
import * as V from '../validate_docs.js';
import { GOOD_RESEARCH, GOOD_SPEC, GOOD_REVIEW, GOOD_LESSONS, write } from './testdata.js';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('good research passes', (t) => {
  const repo = makeRepo(t);
  const p = write(repo, 'docs/research/payment-charge.md', GOOD_RESEARCH);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 0, r.stderr);
});

test('false citation line range fails', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll('[verified: src/payment.ts:3-5]', '[verified: src/payment.ts:40-42]');
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('citation-out-of-range'));
});

test('citation to missing file fails', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll('src/payment.ts:3-5', 'src/nope.ts:1-2');
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('citation-missing-file'));
});

test('snippet mismatch fails', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll('`return this.db.charge(userId)`', '`return stripe.charge(userId)`');
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('citation-snippet-mismatch'));
});

test('untagged finding fails', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll(
    '- F4. Therefore refunds and charges share the db dependency [inferred: from F1]',
    '- F4. Refunds go through Stripe directly',
  );
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('untagged-claim'));
});

test('hedge word fails', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll(
    '- F4. Therefore refunds and charges share the db dependency [inferred: from F1]',
    '- F4. Refunds probably share the db dependency [inferred: from F1]',
  );
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('hedge-word'));
});

test('unknown in findings not allowed', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll(
    '- F4. Therefore refunds and charges share the db dependency [inferred: from F1]',
    '- F4. Db.charge is transactional [unknown]',
  );
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('tag-not-allowed'));
});

test('unknown without method fails', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll(
    '[unknown] Resolve by: read src/db.ts and the migration for the charges table',
    '[unknown]',
  );
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('unknown-no-method'));
});

test('cmd tag without output block fails', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll(
    '  ```\n  $ git grep -n "charge(" src/\n  src/routes.ts:3:s.charge(\'u1\');\n  ```\n',
    '',
  );
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('cmd-without-output'));
});

test('docs tag latest version fails', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll('@ 2024-06-20]', '@ latest]');
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('docs-version'));
});

test('unfilled template fails', (t) => {
  const repo = makeRepo(t);
  const tmpl = fs.readFileSync(path.join(KIT, 'templates', 'research.md'), 'utf8');
  const p = write(repo, 'docs/research/x.md', tmpl);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('template-placeholder'));
});

test('missing section fails', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll('## Sources\n\n- src/payment.ts\n', '');
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const r = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('missing-section'));
});

test('citation resolved at commit', (t) => {
  // With --commit, citations resolve against that commit even if the working tree changed.
  const repo = makeRepo(t);
  const head = git(['rev-parse', 'HEAD'], repo).trim();
  fs.writeFileSync(path.join(repo, 'src', 'payment.ts'), '// gutted\n');
  const p = write(repo, 'docs/research/payment-charge.md', GOOD_RESEARCH);
  const rWt = runScript('validate_docs.js', [p, '--repo', repo]);
  assert.equal(rWt.returncode, 2); // working tree no longer has those lines
  const rC = runScript('validate_docs.js', [p, '--repo', repo, '--commit', head]);
  assert.equal(rC.returncode, 0, rC.stderr);
});

test('hook mode posttooluse returns block decision', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll('[verified: src/payment.ts:3-5]', '[verified: src/payment.ts:99-100]');
  const p = write(repo, 'docs/research/payment-charge.md', bad);
  const payload = JSON.stringify({ hook_event_name: 'PostToolUse', cwd: repo, tool_name: 'Write', tool_input: { file_path: p } });
  const r = runScript('validate_docs.js', ['--hook'], { stdin: payload });
  assert.equal(r.returncode, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(out.decision, 'block');
  assert.ok(out.reason.includes('citation-out-of-range'));
});

test('hook mode subagentstop exits 2 on changed docs', (t) => {
  const repo = makeRepo(t);
  const bad = GOOD_RESEARCH.replaceAll('[verified: src/payment.ts:3-5]', '[verified: src/payment.ts:99-100]');
  write(repo, 'docs/research/payment-charge.md', bad); // untracked => "changed"
  const payload = JSON.stringify({ hook_event_name: 'SubagentStop', cwd: repo, agent_type: 'researcher' });
  const r = runScript('validate_docs.js', ['--hook'], { stdin: payload });
  assert.equal(r.returncode, 2);
  assert.ok(r.stderr.includes('citation-out-of-range'));
});

test('hook mode ignores non doc files', (t) => {
  const repo = makeRepo(t);
  const payload = JSON.stringify({ hook_event_name: 'PostToolUse', cwd: repo, tool_name: 'Write', tool_input: { file_path: path.join(repo, 'src', 'x.ts') } });
  const r = runScript('validate_docs.js', ['--hook'], { stdin: payload });
  assert.ok(r.returncode === 0 && r.stdout.trim() === '');
});

// ---------------------------------------------------------------------------- template placeholders, per document type
// KIT-SPEC 5.2 rules 12 and 13. Evidence: the first real-agent eval run on 2942bf6 failed a retro lesson that quoted
// progress.md's `{{n}}` in backticks, and two lessons enforced by "hook and ci".

const GOOD_GOAL = '# Goal: truncate text\n\n- Slug: truncate-text\n- Date: 2026-11-22\n- Work type: feature\n- Risk: normal\n- Size: S\n\n## What we want\n\nLong titles are cut to fit.\n';

/** The rules each type's validator reports for `text`, run in process with citations left unresolved. */
function rules(kind, text) {
  const v = new V.Validator(path.sep, null, {});
  v.resolveCitations = () => {};
  v.resolveBareCitations = () => {};
  v[kind](`${kind}.md`, text.split('\n'));
  return v.v.filter((x) => x.rule === 'template-placeholder').map((x) => x.message);
}

// Each type: its good document, where a free-text line can be added, a placeholder its template writes in prose, and
// one its template writes in code (null when the template has none in code).
const TYPES = [
  ['research', GOOD_RESEARCH, '## Recommendation\n', '{{claim}}', '{{snippet}}'],
  ['spec', GOOD_SPEC, '## Approach\n', '{{why}}', '{{path}}'],
  ['review', GOOD_REVIEW, '## Verdict\n', '{{n}}', '{{file}}'],
  ['lesson', GOOD_LESSONS, '- Status: approved\n', '{{short title}}', null],
  ['goal', GOOD_GOAL, '## What we want\n', '{{human name}}', null],
];
const msg = (tok) => [`unfilled template placeholder: ${tok}`];

for (const [kind, good, at, prose, code] of TYPES) {
  const add = (line) => {
    assert.ok(good.includes(at), `${kind}: anchor ${at}`);
    return good.replace(at, `${at}\n${line}\n`);
  };
  test(`${kind}: a placeholder quoted in code is unfilled only when the template itself writes it in code`, () => {
    assert.deepEqual(rules(kind, good), []);
    assert.deepEqual(rules(kind, add('progress.md still had `{{what fails}}` and ``{{tried}}`` in it.')), [], "another file's");
    assert.deepEqual(rules(kind, add('```\nAttempts: {{what fails}}\n```')), [], 'in a fenced block');
    assert.deepEqual(rules(kind, add('~~~~\n{{what fails}}\n~~~~')), [], 'in a tilde fence');
    assert.deepEqual(rules(kind, add(`progress.md still had \`${prose}\` in it.`)), [], 'one its template writes in prose, quoted');
  });
  test(`${kind}: a placeholder left unfilled is caught`, () => {
    assert.deepEqual(rules(kind, add('progress.md still had {{what fails}} in it.')), msg('{{what fails}}'), 'a stray one in prose');
    assert.deepEqual(rules(kind, add(`the value is ${prose} here`)), msg(prose), 'its own, in prose');
    const upper = prose.replace(/\{\{(.)/, (_, c) => `{{ ${c.toUpperCase()}`);
    assert.deepEqual(rules(kind, add(`the value is ${upper} here`)), msg(upper), 'its own, cased and spaced differently');
    assert.deepEqual(rules(kind, add(`the value is {${prose}} here`)), msg(`{${prose}}`), 'its own, in three braces');
    assert.deepEqual(rules(kind, add('an `unclosed {{x}} backtick')), msg('{{x}}'), 'an unclosed backtick is no code span');
    assert.deepEqual(rules(kind, add('```\n{{x}}')).length, 0, 'an unclosed fence runs to the end, as Markdown reads it');
    if (code) {
      assert.deepEqual(rules(kind, add(`the value is \`${code}\` here`)), msg(code), 'its own code placeholder, in backticks');
      assert.deepEqual(rules(kind, add(`\`\`\`\n${code}\n\`\`\``)), msg(code), 'its own code placeholder, in a fenced block');
      const odd = `{{{ ${code.slice(2, -2).toUpperCase()} }}}`;
      assert.deepEqual(rules(kind, add(`the value is \`${odd}\` here`)), msg(odd), 'its own code placeholder, cased, spaced and in three braces');
    }
  });
  test(`${kind}: the kit's own template, untouched, fails on every line that holds a placeholder`, () => {
    const tmpl = fs.readFileSync(path.join(KIT, 'templates', `${V.TEMPLATE_OF[kind]}.md`), 'utf8').split('\n');
    const want = tmpl.map((t, i) => (/\{\{[^}]*\}\}/.test(t) ? i + 1 : 0)).filter(Boolean);
    assert.ok(want.length > 0);
    assert.deepEqual(V.unfilledPlaceholders(kind, tmpl).map((x) => x.line), want);
  });
}

test('the research template\'s own "`{{snippet}}`" is caught inside its backticks, in any case', () => {
  assert.deepEqual(V.unfilledPlaceholders('research', ['- F1. claim [verified: a.ts:1-2] `{{snippet}}`']), [{ line: 1, token: '{{snippet}}' }]);
  assert.deepEqual(V.unfilledPlaceholders('research', ['- F1. claim `{{Snippet}}`']), [{ line: 1, token: '{{Snippet}}' }]);
});

// The reviewer's first write of its report in the 2942bf6 eval run, row R10, verbatim: it quotes progress.md's `{{n}}`
// (a token review.md writes in prose) and `{{what fails}}` in backticks. Both are quotes, not unfilled placeholders.
const REVIEW_R10_516 = "| R10 | progress.md complete and consistent with log | FAIL | docs/specs/truncate-text.progress.md:17 says Current step `reading the spec's files`, but the log shows D1 already green (truncate-text.log#21) and the work committed (caac6fa). progress.md:7 `Last update: 2026-11-23T18:16:52` is the same as Started (line 6) and earlier than the red run at log#1 (18:17:02). progress.md:25-28 still has template placeholders (`{{n}}`, `{{what fails}}`). The Red/Green refs on line 13 (log#1, log#21) do match the log. The committed copy of the lane log, `docs/specs/truncate-text.checks.txt`, is missing from the diff, so those refs point only to the gitignored `.claude/session/truncate-text.log`. [verified: docs/specs/truncate-text.progress.md:6-28] |";

test('the 2942bf6 reviewer row quoting progress.md placeholders is no unfilled placeholder', () => {
  assert.deepEqual(V.unfilledPlaceholders('review', [REVIEW_R10_516]), []);
  assert.deepEqual(rules('review', GOOD_REVIEW.replace(/^\| R10 \|.*$/m, REVIEW_R10_516)), []);
  assert.deepEqual(rules('review', GOOD_REVIEW.replace(/^\| R10 \|.*$/m, REVIEW_R10_516.replace('`{{n}}`', '{{n}}'))), msg('{{n}}'), 'unquoted, it is caught');
});

test('a type with no template counts every {{…}} as unfilled, code or not (fails closed)', () => {
  assert.equal(V.templatePlaceholders('nonsense'), null);
  assert.deepEqual(V.unfilledPlaceholders('nonsense', ['`{{a}}`', '```', '{{b}}', '```']).map((x) => x.token), ['{{a}}', '{{b}}']);
});

test('codeRanges: inline spans by matching backtick runs, fences by character and length', () => {
  assert.deepEqual(V.codeRanges(['a `b` c ``d`e`` f']), [[[2, 5], [8, 15]]]);
  assert.deepEqual(V.codeRanges(['````', '```', 'x', '````', 'y']).map((r) => r.length), [1, 1, 1, 1, 0], 'a shorter fence does not close a longer one');
  assert.deepEqual(V.codeRanges(['```a` b', 'c']).map((r) => r.length), [0, 0], 'a backtick after the opening run makes it no fence');
});

test('the validator CLI on a lesson quoting placeholders and naming two enforcers', (t) => {
  const repo = makeRepo(t);
  const text = GOOD_LESSONS
    .replace('- What went wrong: the first implementation', '- What went wrong: `progress.md` kept `{{n}}`/`{{what fails}}`; the first implementation')
    .replace('- Enforced by: test', '- Enforced by: hook (stop/post-edit runner) and ci');
  const r = runScript('validate_docs.js', [write(repo, 'LESSONS.md', text), '--repo', repo]);
  assert.equal(r.returncode, 0, r.stderr);
  const bad = runScript('validate_docs.js', [write(repo, 'LESSONS.md', text.replace('`{{n}}`', '{{n}}')), '--repo', repo]);
  assert.equal(bad.returncode, 2);
  assert.match(bad.stderr, /template-placeholder: unfilled template placeholder: \{\{n\}\}/);
});

// ---------------------------------------------------------------------------- Enforced by

test('Enforced by: one or more of ci, hook, lint, test, each with an optional short note', () => {
  const ok = {
    hook: ['hook'], 'Test': ['test'], 'hook and ci': ['hook', 'ci'], 'hook (stop/post-edit runner) and ci': ['hook', 'ci'],
    'hook, lint and ci': ['hook', 'lint', 'ci'], 'hook, lint, and ci': ['hook', 'lint', 'ci'], 'lint + test': ['lint', 'test'],
    'hook/ci': ['hook', 'ci'], 'lint (eslint rule) / ci (kit.yml)': ['lint', 'ci'], 'text-only': ['text-only'],
    'text-only (needs a model to judge)': ['text-only'],
  };
  for (const [v, names] of Object.entries(ok)) assert.deepEqual(V.parseEnforcedBy(v), { names, error: null }, v);
});

test('Enforced by: text-only stands alone; unknown, repeated, dangling or bare-space values fail', () => {
  for (const v of ['text-only and ci', 'ci + text-only', 'hook/text-only']) assert.match(V.parseEnforcedBy(v).error, /'text-only' stands alone/, v);
  for (const v of ['a reminder', '', 'hook ci', 'hook and', 'ci/cd', 'test-only', 'hook or ci', 'and hook', '`hook`']) assert.match(V.parseEnforcedBy(v).error, /must be one or more of/, v);
  assert.match(V.parseEnforcedBy('hook and Hook').error, /'hook' is named twice/);
  assert.match(V.parseEnforcedBy('hook ()').error, /note after 'hook' is empty/);
  assert.match(V.parseEnforcedBy(`hook (${'x'.repeat(V.ENFORCER_NOTE_MAX + 1)})`).error, /longer than 80/);
  assert.equal(V.parseEnforcedBy(`hook (${'x'.repeat(V.ENFORCER_NOTE_MAX)})`).error, null);
});

test('a lesson: several enforcers need a named change; text-only combined is refused and still needs its reason', () => {
  const lesson = (eb, pc) => GOOD_LESSONS.replace('- Enforced by: test', `- Enforced by: ${eb}`)
    .replace(/- Proposed change: .*/, `- Proposed change: ${pc}`);
  const all = (text) => { const v = new V.Validator(path.sep, null, {}); v.lesson('LESSONS.md', text.split('\n')); return v.v.map((x) => x.rule); };
  assert.deepEqual(all(lesson('hook and ci', 'kit/scripts/hook_x.js blocks it')), []);
  assert.deepEqual(all(lesson('hook and ci', 'none')), ['lesson-no-change']);
  assert.deepEqual(all(lesson('text-only', 'none (text-only, reason: needs judgement)')), []);
  assert.deepEqual(all(lesson('text-only and ci', 'none')), ['lesson-enforced-by', 'lesson-debt-reason']);
  assert.deepEqual(all(lesson('a reminder', 'kit/x.js')), ['lesson-enforced-by']);
});

// ---------------------------------------------------------------------------- goals: `factory intake check` (intake plan step 4)

const FACTORY = path.resolve(KIT, '..', 'factory-core', 'bin', 'factory.js');
const D = '[decided: Ana, 2026-12-16, D1]';
const ENTRY = '[decided: Ana, 2026-12-16]';
const P = '[proposed: Claude, one method in one file]';
// Every template line that holds a placeholder, by its start, filled for makeRepo's PaymentService. A new placeholder
// line in the template has no entry and fails the fill, so the template and this goal cannot drift apart.
const FILL = [
  ['# Goal:', '# Goal: refunds report their id'], ['- Slug:', '- Slug: refund-id'], ['- Date:', '- Date: 2026-12-16'],
  ['- Agreed by:', '- Agreed by: Ana and Claude on 2026-12-16'], ['- Status:', '- Status: agreed'], ['- Work type:', '- Work type: fix'],
  ['- Risk:', '- Risk: normal'], ['- Size: {{S|M|L}}\n', '- Size: S\n'], ['- Domain:', '- Domain: api'], ['- Request:', '- Request: clear'],
  ['{{two to five', 'A refund names the id it refunded.'], ['- {{user or', '- Support: they see which charge was refunded.'],
  ['- G1.', '- G1. A refund returns its id.'], ['- G2.', '- G2. An unknown id is refused.'], ['- {{explicitly', '- Partial refunds.'],
  ['- {{must use', '- The charge path does not change.'], ['- {{question that', '- What does an unknown id return? → a refusal.'],
  ['- Change type:', `- Change type: fix ${P}`], ['- Size: {{S|M|L}} [', `- Size: S ${P}`], ['- One PR:', `- One PR: yes ${P}`],
  ['| `{{name}}`', '| `refund` | method | no | - | change | [verified: src/payment.ts:6] |'],
  ['- {{value}}:', `- refund id: computed from the argument ${D}`],
  ['- {{path}}', '- src/routes.ts [verified: factory impact src/payment.ts]'], ['- section', null], ['- Impact is', null],
  ['- Class:', `- Class: additive ${D}`], ['- Breaking:', null], ['- {{risk tag}}', null],
  ['- AC1.', `- AC1. When \`refund\` is called with id \`r1\`, the PaymentService shall return \`r1\`. ${D}`],
  ['- AC2.', `- AC2. If \`refund\` is called with an unknown id, then the PaymentService shall throw \`not found\`. ${D}`],
  ['- {{term}}', '- refund: `src/payment.ts` [verified: src/payment.ts:6] `async refund`'],
  ['- {{what was read}}', '- Where refunds go → the db [verified: src/payment.ts:7] `this.db.refund(id)`'],
  ['- D1:', `- D1: What does an unknown id return? → a refusal ${ENTRY}`],
  ['> {{', '> Refunds should report their id. A refund names the id it refunded.'],
  ['- R1:', `- R1: "A refund names the id it refunded." ${ENTRY}`],
];
function filledGoal() {
  return fs.readFileSync(path.join(KIT, 'templates', 'goal.md'), 'utf8').split('\n').flatMap((line) => {
    if (!line.includes('{{')) return [line];
    const hit = FILL.find(([start]) => `${line}\n`.startsWith(start));
    assert.ok(hit, `no fill for the template line: ${line}`);
    return hit[1] === null ? [] : [hit[1]];
  }).join('\n');
}
/** makeRepo with factory-core set up, and a PATH whose `factory` is this repository's factory-core. */
function factoryRepo(t) {
  const repo = makeRepo(t);
  const bin = path.join(path.dirname(repo), 'bin');
  write(bin, 'factory', `#!/bin/sh\nexec "${process.execPath}" "${FACTORY}" "$@"\n`);
  fs.chmodSync(path.join(bin, 'factory'), 0o755);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  for (const args of [['init'], ['map', 'build']]) assert.equal(spawnSync('factory', args, { cwd: repo, env }).status, 0, args.join(' '));
  return { repo, env };
}

test('a goal from the filled template passes factory intake check; one [open] item refuses it', (t) => {
  const { repo, env } = factoryRepo(t);
  const p = write(repo, 'docs/goals/refund-id.md', filledGoal());
  let r = runScript('validate_docs.js', [p, '--repo', repo], { env });
  assert.equal(r.returncode, 0, r.stderr);
  assert.ok(!r.stderr.includes('notice'), r.stderr);
  write(repo, 'docs/goals/refund-id.md', filledGoal().replace(`- Class: additive ${D}`, '- Class: additive [open: is a break acceptable?]'));
  r = runScript('validate_docs.js', [p, '--repo', repo], { env });
  assert.equal(r.returncode, 2);
  assert.match(r.stderr, /refund-id\.md:(\d+): intake-check: C1 line \1: still open: is a break acceptable\?/);
});

test('without factory-core a goal is not checked, and validate-docs says so instead of passing silently', (t) => {
  const { repo } = factoryRepo(t);
  const p = write(repo, 'docs/goals/refund-id.md', filledGoal().replace(`- Class: additive ${D}`, '- Class: additive [open: is a break acceptable?]'));
  const noFactory = { ...process.env, PATH: path.join(repo, 'src') };
  let r = runScript('validate_docs.js', [p, '--repo', repo, '--json'], { env: noFactory });
  assert.equal(r.returncode, 0, r.stderr);
  assert.match(JSON.parse(r.stdout).notices[0], /^docs\/goals\/refund-id\.md: factory-core is not set up here .*`factory intake check` did not run, so this goal's facts are not verified$/);
  fs.rmSync(path.join(repo, 'factory'), { recursive: true });
  r = runScript('validate_docs.js', [p, '--repo', repo], { env: noFactory });
  assert.match(r.stderr, /^validate-docs: notice: docs\/goals\/refund-id\.md: factory-core is not set up here/m);
});

test('a goal dated before the intake sections existed is not run through factory intake check', (t) => {
  const { repo, env } = factoryRepo(t);
  const p = write(repo, 'docs/goals/old.md', GOOD_GOAL);
  const r = runScript('validate_docs.js', [p, '--repo', repo], { env });
  assert.equal(r.returncode, 0, r.stderr);
  assert.ok(!r.stderr.includes('notice'), r.stderr);
});
