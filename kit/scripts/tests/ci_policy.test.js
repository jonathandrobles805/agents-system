// Decision 0018: CI cost is cut only where no check is lost. These tests hold the kit's own workflows to it, so a later
// edit that brings back a paid trigger, starts the agent eval on merges that cannot change it, drops a supported Node version or cancels runs on main fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import * as G from '../pr_gate.js';

const REPO = process.cwd();
const read = (...p) => fs.readFileSync(path.join(REPO, ...p), 'utf8');
/** The `on:` block of a workflow, up to the next top-level key. */
const onBlock = (yml) => /^on:\n((?:[ \t#].*\n|\n)*)/m.exec(yml)?.[1] ?? '';
/** One job's block, from its key to the next job at the same indent. */
const job = (yml, id) => new RegExp(`^  ${id}:\\n((?:    .*\\n|\\n)*)`, 'm').exec(yml)?.[1] ?? '';
const minNode = () => Number(/>=\s*(\d+)/.exec(JSON.parse(read('package.json')).engines.node)[1]);

test('0018: the real-agent smoke set starts on main only when a push changes what it measures, or by hand', () => {
  const main = read('.github', 'workflows', 'kit-eval-main.yml');
  const on = onBlock(main).replace(/#.*$/gm, '');
  assert.match(on, /push:\n\s+branches: \[main\]\n\s+paths:/, 'push to main, path-filtered');
  for (const p of ['kit/agents/**', 'kit/skills/**', 'kit/templates/**', 'kit/workflows/**', 'kit/eval/**', '!kit/eval/results/**', '!kit/eval/fixtures/**']) assert.ok(on.includes(`'${p}'`), p);
  assert.match(on, /workflow_dispatch:/);
  assert.doesNotMatch(on, /\bschedule:|\bpull_request:/, 'no schedule; never on a pull request (its credentials are main-only)');
  const job = /^  eval-smoke-main:\n((?:    .*\n|\n)*)/m.exec(main)?.[1] ?? '';
  assert.match(job, /^    if: github\.ref == 'refs\/heads\/main'$/m);
  assert.match(job, /^    environment: main$/m);
  // the gated set is the same one kit.yml's PR notice names
  const kit = read('.github', 'workflows', 'kit.yml');
  assert.match(kit, /\^kit\/\(agents\|skills\|templates\|workflows\|eval\)\//);
  assert.doesNotMatch(kit, /^  eval-smoke-main:/m, 'one copy of the job');
  assert.doesNotMatch(onBlock(kit), /workflow_dispatch/, 'kit.yml runs on its own triggers only');
});

test('0018: the full set (n=3) starts only by hand', () => {
  const weekly = read('.github', 'workflows', 'kit-eval-weekly.yml');
  assert.doesNotMatch(onBlock(weekly).replace(/#.*$/gm, ''), /\bschedule:|\bpush:|\bpull_request:/);
  assert.match(onBlock(weekly), /workflow_dispatch:/);
});

test('0018: the unit tests run on every supported Node major, none below the minimum, and the minimum is stated alike', () => {
  const min = minNode();
  assert.ok(min >= 22, 'Node 20 is past its end of life');
  const kit = G.workflowChecks(read('.github', 'workflows', 'kit.yml'));
  const nodes = kit.required.map((n) => /^script unit tests \(node (\d+)\)$/.exec(n)?.[1]).filter(Boolean).map(Number);
  assert.ok(nodes.includes(min), `the matrix tests the minimum, Node ${min}`);
  assert.ok(nodes.every((v) => v >= min), `no value below the minimum: ${nodes}`);
  assert.match(read('README.md'), new RegExp(`Node ${min} or newer`));
  assert.match(read('install.sh'), new RegExp(`NODE_MAJOR < ${min}\\b`));
});

test('0018: a newer push cancels an older pull-request run; runs on main are never cancelled', () => {
  const kit = read('.github', 'workflows', 'kit.yml');
  const c = /^concurrency:\n((?:  .*\n)+)/m.exec(kit)?.[1] ?? '';
  assert.match(c, /group: .*github\.event\.pull_request\.number \|\| github\.ref/);
  assert.match(c, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
});

// ---- The pre-merge real-agent eval (kit-eval-pr.yml): by hand, on any branch, keys released only when the owner
// approves the `eval` environment. These hold the shape that makes that true; they cannot prove GitHub's side (the
// environment's required reviewer and its secrets are settings the owner makes; docs/EVAL-PRE-MERGE.md).
const WF = (f) => read('.github', 'workflows', f);
const PR = 'kit-eval-pr.yml';
const noComments = (s) => s.replace(/(^|\s)#.*$/gm, '$1');
/** Job ids under `jobs:`, in order. */
const jobIds = (yml) => {
  const body = /^jobs:\n((?:[ \t].*\n|\n)*)/m.exec(yml)?.[1] ?? '';
  return [...body.matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)].map((m) => m[1]);
};
/** Steps of one job block, each the text from its `      - ` to the next. */
const steps = (block) => block.split(/^(?=      - )/m).slice(1);
/** A secret other than the run's own GITHUB_TOKEN, or every secret handed on at once. Any `secrets` inside a `${{ }}`
 * expression counts (`toJSON(secrets)`, `secrets[...]`), as does a reusable-workflow job's `secrets:` key. */
const readsSecret = (text) => {
  const t = noComments(text);
  if (/\bsecrets\s*(\.\s*(?!GITHUB_TOKEN\b)\w|\[)|secrets:\s*inherit/.test(t)) return true;
  if (/^\s+secrets:/m.test(t)) return true;
  return [...t.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].some((m) => /\bsecrets\b(?!\s*\.\s*GITHUB_TOKEN\b)/.test(m[1]));
};
/** The environment a job block names, in either form (`environment: x` or `environment:` / `name: x`). */
const envOf = (block) => {
  const m = /^    environment:[ \t]*(\S[^\n]*)?\n((?:      .*\n)*)/m.exec(block);
  if (!m) return null;
  if (m[1]) return m[1].replace(/^\{\s*name:\s*/, '').replace(/[\s}'"]+$/g, '').replace(/^['"]/, '').trim();
  return /^      name:\s*['"]?([^'"\s]+)/m.exec(m[2])?.[1] ?? '?';
};
const pathsGroup = /\.github\/.*kit\/eval\/|kit\/eval\/.*\.github\//;

test('0018 pre-merge eval: kit-eval-pr.yml exists and starts only by hand, read-only', () => {
  assert.ok(fs.existsSync(path.join(REPO, '.github', 'workflows', PR)), `${PR} exists`);
  const yml = WF(PR);
  const on = noComments(onBlock(yml));
  assert.match(on, /^  workflow_dispatch:/m);
  assert.doesNotMatch(on, /\b(push|pull_request|pull_request_target|schedule|workflow_run|workflow_call|repository_dispatch|merge_group|release|deployment)\b/, 'workflow_dispatch is its only trigger');
  assert.match(yml, /^permissions:\n  contents: read\n(?!  )/m, 'top-level permissions: contents: read and nothing else');
  assert.doesNotMatch(yml, /^    permissions:/m, 'no job widens its permissions');
  assert.doesNotMatch(noComments(yml), /--set full|--n /, 'one approval runs the smoke set once, never the full set');
  assert.match(noComments(yml), /harness\.js run --set smoke --runner claude\b/, 'the same smoke set as main');
  // the header tells the approver what to check and what one approval costs
  const header = yml.slice(0, yml.indexOf('\nname:'));
  assert.match(header, /one approval = one smoke run/i);
  assert.match(header, /\.github\//);
  assert.match(header, /kit\/eval\//);
  assert.match(header, /approv/i);
});

test('0018 pre-merge eval: in every workflow, a job that reads a secret takes it from an environment the owner gates', () => {
  // main's two workflows use `main` (limited to the main branch); the pre-merge one uses `eval` (a required reviewer).
  const allowed = { 'kit-eval-main.yml': 'main', 'kit-eval-weekly.yml': 'main', [PR]: 'eval' };
  const files = fs.readdirSync(path.join(REPO, '.github', 'workflows')).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.includes(PR), `${PR} exists`);
  for (const f of files) {
    const yml = WF(f);
    // a trigger that runs a branch's code with the base's secrets, without anyone starting it
    assert.doesNotMatch(noComments(onBlock(yml)), /\b(pull_request_target|workflow_run)\b/, `${f}: no pull_request_target or workflow_run`);
    const ids = jobIds(yml);
    assert.ok(ids.length > 0, `${f}: jobs found`);
    // a secret outside every job (top-level env) would reach every job
    const outside = yml.replace(/^jobs:\n(?:[ \t].*\n|\n)*/m, '');
    assert.ok(!readsSecret(outside), `${f}: no secret outside a job`);
    for (const id of ids) {
      const block = job(yml, id);
      if (!readsSecret(block)) continue;
      assert.ok(allowed[f], `${f}/${id} reads a secret, but only the eval workflows may`);
      assert.match(block, new RegExp(`^    environment: ${allowed[f]}\\s*$`, 'm'), `${f}/${id} reads a secret, so it uses environment: ${allowed[f]}`);
    }
  }
  const pr = WF(PR);
  const secretJobs = jobIds(pr).filter((id) => readsSecret(job(pr, id)));
  assert.equal(secretJobs.length, 1, `exactly one job of ${PR} reads the keys: ${secretJobs}`);
  for (const id of jobIds(pr)) {
    if (secretJobs.includes(id)) continue;
    assert.doesNotMatch(job(pr, id), /^    environment:/m, `${id}: no environment, no keys, so it runs before the approval`);
  }
});

test('0018 pre-merge eval: only kit-eval-pr.yml names the `eval` environment, and main\'s workflows keep `main`', () => {
  // a second workflow asking for `eval` would put a pending approval for the same keys in front of the owner, started by
  // something other than his own Run workflow
  const files = fs.readdirSync(path.join(REPO, '.github', 'workflows')).filter((f) => /\.ya?ml$/.test(f));
  for (const f of files) {
    const yml = WF(f);
    for (const id of jobIds(yml)) {
      if (f === PR) continue;
      const e = envOf(job(yml, id));
      assert.ok(!/eval/.test(e ?? ''), `${f}/${id} must not use the eval environment (it names ${e})`);
    }
  }
  assert.equal(envOf(job(WF('kit-eval-main.yml'), 'eval-smoke-main')), 'main');
  assert.equal(envOf(job(WF('kit-eval-weekly.yml'), 'full')), 'main');
  // kit.yml, which runs on every pull request, reads no secret and names no environment
  const kit = WF('kit.yml');
  for (const id of jobIds(kit)) {
    assert.ok(!readsSecret(job(kit, id)), `kit.yml/${id} reads no secret`);
    assert.equal(envOf(job(kit, id)), null, `kit.yml/${id} names no environment`);
  }
  // the helpers see the forms a branch could use to hide a secret read or an environment
  assert.ok(readsSecret('        env:\n          A: ${{ toJSON(secrets) }}\n'));
  assert.ok(readsSecret('    secrets:\n      K: ${{ inputs.x }}\n'));
  assert.ok(!readsSecret('          T: ${{ secrets.GITHUB_TOKEN }}\n'));
  assert.equal(envOf('    environment:\n      name: eval\n      url: x\n'), 'eval');
  assert.equal(envOf("    environment: { name: eval }\n"), 'eval');
});

test('0018 pre-merge eval: the files the branch changes under .github/ and kit/eval/ are printed before any secret is read', () => {
  const pr = WF(PR);
  const ids = jobIds(pr);
  const keyed = ids.find((id) => readsSecret(job(pr, id)));
  const list = ids.find((id) => !readsSecret(job(pr, id)));
  assert.ok(keyed && list, 'a job that lists the changes and a job that reads the keys');
  // the listing job runs, and its output is on the run page, while the keyed job waits for the approval
  const lb = job(pr, list);
  assert.match(lb, /git diff --name-only/);
  assert.match(lb, /origin\/main/);
  assert.match(noComments(lb), pathsGroup, 'it names .github/ and kit/eval/');
  assert.match(lb, /GITHUB_STEP_SUMMARY/, 'the list is on the run summary the approver sees');
  // and everything else that runs with the keys: the runner-side code, the sandbox's rules (its network allowlist), and
  // every other changed file (the kit the agents read in the sandbox, with the key in their environment)
  // read from the git commands themselves (their pathspecs), never from the prose the job prints
  const diffs = [...noComments(lb).matchAll(/git diff --name-only "\$BASE" HEAD -- ([^)\n]*)/g)].map((m) => m[1].split(/\s+/).filter((a) => a && !a.startsWith("':!")));
  assert.ok(diffs.some((a) => a.includes('.github/') && a.includes('kit/eval/')), 'a git diff of .github/ and kit/eval/');
  for (const p of ['kit/scripts/', 'kit/security/', 'install.sh', 'package.json']) assert.ok(diffs.some((a) => a.includes(p)), `a git diff of ${p}`);
  assert.match(noComments(lb), /git diff --name-only "\$BASE" HEAD -- \. ':!\.github\/' ':!kit\/eval\/'/, 'the list ends with every other changed file');
  assert.match(lb, /compare\/main\.\.\.\$\{\{ github\.sha \}\}/, 'a compare link the approver can read on GitHub itself');
  const kb = job(pr, keyed);
  assert.match(kb, new RegExp(`^    needs: \\[?${list}\\]?\\s*$`, 'm'), 'the keyed job waits for the listing job');
  // the keyed job prints it again, as its first step after checkout, before the first step that names a secret
  const st = steps(kb);
  const firstSecret = st.findIndex(readsSecret);
  const listed = st.findIndex((s) => /git diff --name-only "\$BASE" HEAD -- \.github\/ kit\/eval\/(\s|$)/m.test(noComments(s)));
  assert.ok(listed >= 0 && firstSecret > listed, `listed at step ${listed}, first secret at step ${firstSecret}`);
  // both jobs check out the commit the run was started on, so a push after the approval changes nothing
  for (const id of [list, keyed]) assert.match(job(pr, id), /ref: \$\{\{ github\.sha \}\}/, `${id} checks out github.sha`);
});

test('0018 pre-merge eval: missing keys fail the job loudly; nothing in it is skipped or allowed to fail', () => {
  const pr = WF(PR);
  const keyed = jobIds(pr).find((id) => readsSecret(job(pr, id)));
  const kb = job(pr, keyed);
  assert.doesNotMatch(kb, /continue-on-error/);
  assert.doesNotMatch(kb, /^    if:/m, 'the job itself is never skipped');
  const check = steps(kb).find((s) => readsSecret(s) && /-z "\$CLAUDE_CODE_OAUTH_TOKEN" \] && \[ -z "\$ANTHROPIC_API_KEY"/.test(s));
  assert.ok(check, 'a step checks that a credential arrived');
  assert.match(check, /::error::.*'eval' environment/);
  assert.match(check, /exit 1/);
  assert.doesNotMatch(check, /^        if:/m, 'the credential check always runs');
  for (const s of steps(kb)) {
    const cond = /^        if: (.*)$/m.exec(s)?.[1];
    if (cond) assert.match(cond, /^always\(\)$/, `only the report upload has a condition: ${cond}`);
  }
});

test('0018 pre-merge eval: main\'s workflow is unchanged by it (byte for byte, line endings aside)', () => {
  // Pinned when the pre-merge eval was added: it adds a workflow and changes main's in nothing. A later change to
  // kit-eval-main.yml updates this hash in the same pull request that says why.
  const h = crypto.createHash('sha256').update(WF('kit-eval-main.yml').replace(/\r\n/g, '\n')).digest('hex');
  assert.equal(h, '2b1f8608074e4281ac8d1153617c92c69fe01a89637471ff661d6180d854d719');
});

test('0018 pre-merge eval: the spec, the decision, the changelog and the owner how-to say the same', () => {
  const spec = read('docs', 'KIT-SPEC.md');
  const s11a = spec.slice(spec.indexOf('## 11A.'), spec.indexOf('## 12.'));
  assert.match(s11a, /kit-eval-pr\.yml/);
  assert.match(s11a, /`eval` environment/);
  assert.match(s11a, /required reviewer/i);
  assert.match(read('docs', 'decisions', '0018-ci-cost-without-losing-quality.md'), /kit-eval-pr\.yml/);
  const cl = read('CHANGELOG.md');
  assert.match(cl.slice(cl.indexOf('## [0.3.0]'), cl.indexOf('\n## [', cl.indexOf('## [0.3.0]') + 1)), /kit-eval-pr\.yml/);
  const how = read('docs', 'EVAL-PRE-MERGE.md');
  for (const s of ['Settings', 'Environments', 'New environment', 'Required reviewers', 'Deployment branches', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'Run workflow', 'Review deployments', 'Approve', 'has not run on GitHub']) assert.ok(how.includes(s), `the how-to says ${s}`);
});

// ---- The pre-merge eval's checks, second pass: each closes one gap an independent tester found. Each is a test of its
// own, so a mutation of exactly that gap fails exactly that test (the mutations are listed in the pull request).
/** A step's run script: the lines under `run: |`, comment-only lines dropped, each trimmed. */
const runLines = (step) => {
  const lines = step.split('\n');
  const i = lines.findIndex((l) => /^        run: \|\s*$/.test(l));
  if (i < 0) return [];
  const out = [];
  for (const l of lines.slice(i + 1)) {
    if (l.trim() !== '' && !/^          /.test(l)) break;
    if (l.trim() !== '' && !l.trim().startsWith('#')) out.push(l.trim());
  }
  return out;
};
const CREDENTIAL_STEP = 'credentials from the eval environment \\(required\\)';
const stepNamed = (block, name) => steps(block).find((s) => new RegExp(`^      - name: ${name}$`, 'm').test(s));

test('0018 pre-merge eval: every harness call in kit-eval-pr.yml is `run --set smoke`, with exactly one --set and no --n, in either form and any spacing', () => {
  // kit/scripts/args.js matches each flag exactly (no abbreviation), reads the value from `--set x` or `--set=x`, and
  // keeps the last value when a flag repeats; so two --set arguments, or any --n, would run more than the smoke set
  const yml = noComments(WF(PR));
  assert.doesNotMatch(yml, /\\[ \t]*$/m, 'no line continuation: each call is read one line at a time');
  assert.doesNotMatch(yml, /\bnpm\s+(run|exec|test)\b|\bnpx\b/, 'no npm script or npx: a script such as eval:full would run the full set');
  const calls = yml.split('\n').filter((l) => /harness\.js/.test(l));
  assert.ok(calls.length >= 1, 'the workflow runs the harness');
  for (const line of calls) {
    const tokens = line.trim().split(/\s+/).map((t) => t.replace(/["']/g, ''));
    const args = tokens.slice(tokens.findIndex((t) => /harness\.js$/.test(t)) + 1);
    assert.equal(args[0], 'run', line);
    const sets = args.flatMap((t, i) => (t === '--set' ? [args[i + 1]] : t.startsWith('--set=') ? [t.slice('--set='.length)] : []));
    assert.deepEqual(sets, ['smoke'], `exactly one --set, and its value is smoke: ${line.trim()}`);
    assert.ok(!args.some((t) => t === '--n' || t.startsWith('--n=')), `no --n: ${line.trim()}`);
  }
});

test('0018 pre-merge eval: the credential check is exactly: both empty, then the error and exit 1; no exit 0, no short-circuit', () => {
  const pr = WF(PR);
  const keyed = jobIds(pr).find((id) => readsSecret(job(pr, id)));
  const st = stepNamed(job(pr, keyed), CREDENTIAL_STEP);
  assert.ok(st, 'the credential step exists in the keyed job');
  const body = runLines(st);
  assert.equal(body.length, 4, `the if, the error, exit 1 and fi, and nothing else: ${JSON.stringify(body)}`);
  assert.equal(body[0], 'if [ -z "$CLAUDE_CODE_OAUTH_TOKEN" ] && [ -z "$ANTHROPIC_API_KEY" ]; then');
  assert.match(body[1], /^echo "::error::no credential reached this job\. .*'eval' environment/);
  assert.equal(body[2], 'exit 1');
  assert.equal(body[3], 'fi');
});

test('0018 pre-merge eval: no job-level key reads a secret, and the credential check is the first step that does', () => {
  const pr = WF(PR);
  for (const id of jobIds(pr)) {
    const b = job(pr, id);
    const at = b.search(/^    steps:\s*$/m);
    assert.ok(!readsSecret(at < 0 ? b : b.slice(0, at)), `${id}: its job-level keys (env, environment, needs, outputs) read no secret`);
  }
  const keyed = jobIds(pr).find((id) => readsSecret(job(pr, id)));
  const st = steps(job(pr, keyed));
  const cred = st.findIndex((s) => new RegExp(`^      - name: ${CREDENTIAL_STEP}$`, 'm').test(s));
  assert.ok(cred > 0, 'the credential step is in the keyed job, after its checkout');
  assert.equal(st.findIndex(readsSecret), cred, 'no step before the credential step has a secret in scope');
});

test('0018 pre-merge eval: both checkouts set persist-credentials: false, so no token stays in the clone', () => {
  const pr = WF(PR);
  let checkouts = 0;
  for (const id of jobIds(pr)) {
    for (const s of steps(job(pr, id))) {
      if (!/uses:\s*actions\/checkout@/.test(noComments(s))) continue;
      checkouts++;
      assert.match(noComments(s), /^          persist-credentials: false\s*$/m, `${id}: its checkout sets persist-credentials: false`);
    }
  }
  assert.ok(checkouts >= 2, `both checkouts are checked (${checkouts} found)`);
});

test('0018 pre-merge eval: no job uses a local action (uses: ./) or any action but the three official ones, pinned to a major', () => {
  const pr = noComments(WF(PR));
  assert.doesNotMatch(pr, /uses:\s*['"]?\.{1,2}\//, 'no local action: a ./ path runs code the branch wrote, with the job\'s access');
  const uses = [...pr.matchAll(/uses:\s*['"]?([^\s'"]+)/g)].map((m) => m[1]);
  assert.ok(uses.length >= 3, `the checkout, setup-node and upload-artifact steps are found (${uses.length})`);
  for (const u of uses) assert.match(u, /^actions\/(checkout|setup-node|upload-artifact)@v\d+$/, `${u}: an official action, pinned to a major`);
});

test('0018 pre-merge eval: the listing job writes its summary through a real `tee -a "$GITHUB_STEP_SUMMARY"`, not a comment that names it', () => {
  const pr = WF(PR);
  const list = jobIds(pr).find((id) => !readsSecret(job(pr, id)));
  assert.match(noComments(job(pr, list)), /^\s*\} \| tee -a "\$GITHUB_STEP_SUMMARY"\s*$/m, 'the group that prints the list pipes into tee -a "$GITHUB_STEP_SUMMARY"');
});

test('0018 pre-merge eval: TOUCHED reads the names NUL-separated and unquoted (-z), and a control character in a name ends the run before $GITHUB_OUTPUT is written', () => {
  const pr = WF(PR);
  const list = jobIds(pr).find((id) => !readsSecret(job(pr, id)));
  const run = noComments(job(pr, list));
  assert.match(run, /^\s*TOUCHED=\$\(git -c core\.quotePath=false diff --name-only -z "\$BASE" HEAD \|/m, 'the touched names come NUL-separated and unquoted');
  assert.match(run, /^\s*if git diff --name-only -z "\$BASE" HEAD \| LC_ALL=C grep -z '\[\[:cntrl:\]\]' >\/dev\/null; then\n\s*echo "::error::[^\n]*\n\s*exit 1\n\s*fi$/m, 'a name with a control character (a newline) ends the run');
  assert.ok(run.indexOf("grep -z '[[:cntrl:]]'") < run.indexOf('>> "$GITHUB_OUTPUT"'), 'the check comes before anything is written to $GITHUB_OUTPUT');
});
