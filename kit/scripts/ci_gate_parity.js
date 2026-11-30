#!/usr/bin/env node
// CI (hardening plan Step 5, #56 S1.5): the project CI runs the same gate as `kit lane gate`. The gate runs the
// kit.json checks (lane.gateChecks); the CI jobs run what .github/workflows/kit.yml says. This check fails unless the
// WHOLE workflow is the one bootstrap generates from that kit.json (bootstrap.ciWorkflowText), line for line, with
// line endings normalized (CRLF on a checkout with eol=crlf, a missing final newline), except:
//   - nothing about the kit: its repo, ref and version are kit.json's kit_repo, kit_ref and kit_version, recorded by
//     bootstrap with the workflow it pins. A kit.json from before they were recorded fails until /zi-bootstrap
//     --upgrade records them, rather than accept whichever kit the workflow names;
//   - the setup block's runtime pins (.nvmrc / .node-version, Python, Go): bootstrap reads them from the project's
//     tree, so every block ciSetupText can generate for this kit.json's install command is accepted (the same block
//     in every job, as generated).
// A step-by-step comparison read line by line was not enough: an added `shell:`, `working-directory:`, `env:`,
// `defaults:`, `needs:`, a quoted `'if':`, an earlier step that replaces the test runner or writes $GITHUB_ENV, or a
// kit-checks step deleted or switched off all passed it (independent testers on #154). Comparing the whole file
// refuses every edit; the step-by-step check is kept first only to name the check a common edit breaks.
// Which kit.json: on a lane branch the base's committed one, which is what `kit lane gate` runs and which a lane
// cannot change (.claude/ is protected); a lane's workflow must also be the base's, line for line. On any other branch
// the branch's own, so a PR that changes kit.json and regenerates the workflow together passes, and one that changes
// either alone fails before it reaches main.
//
// What this proves, and no more: the workflow file is the one generated from the gate's kit.json. A PR's CI runs the
// PR's own workflow and the kit it names, so this check cannot stop a non-lane PR that changes kit.json's kit_repo /
// kit_ref (or the kit source) and the workflow together: such a PR passes here, and the owner's review is what stops
// it. A lane cannot: the gate refuses its changes to .claude/ and .github/ (protected files) before CI. It also does
// not prove what the project's own scripts do, and says nothing of other workflow files (branch protection, CODEOWNERS).
//
// Why a comparison and not a second run: re-running every check here would double the project's CI minutes (decision
// 0018: CI cost), for the same commands the jobs already run.
//
// Reads no agent or skill file: only kit.json and the workflow. Steps 5 and 6 run alongside Step 4b (agents and
// skills) for that reason; see the hardening plan.
import * as K from './kitlib.js';
import * as C from './ci_common.js';
import { isMain } from './kitlib.js';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ciRunBody, ciSetupText, ciWorkflowText } from './bootstrap.js';
import { gateChecks } from './lane.js';

const WORKFLOW = '.github/workflows/kit.yml';
const STEP_INDENT = '          ';
// the job and the step that run each check in the generated workflow (kit/ci/github.yml)
const WHERE = {
  test: ['tests', /^test$/], coverage: ['tests', /^coverage\b/], format: ['format', /^format$/], integration: ['integration', /^integration$/],
  typecheck: ['typecheck', /^typecheck$/], lint: ['lint', /^lint$/], boundaries: ['boundaries', /^boundaries$/], audit: ['audit', /^audit$/],
  mutation: ['mutation', /^mutation$/],
};

/** The raw command the workflow was generated from, as bootstrap's ciWorkflow resolves it. */
function raw(cmds, name) {
  if (name === 'lint') {
    if (cmds.lint_all !== undefined && cmds.lint_all !== null) return cmds.lint_all;
    return cmds.lint === undefined || cmds.lint === null ? null : String(cmds.lint).replaceAll('{file}', '.');
  }
  return cmds[name] ?? null;
}

/** The body bootstrap writes for a check's step (bootstrap's ciWorkflow, the same calls). */
function expected(kit, name) {
  const cmds = kit.commands ?? {};
  const lane = kit.db?.lane_adapter ?? 'none';
  const cmd = raw(cmds, name);
  let body = ciRunBody(name, cmd, name === 'integration' ? ` (kit.json db.lane_adapter: ${lane})` : '');
  const configured = typeof cmd === 'string' && cmd.trim() !== '' && !/^none\b/i.test(cmd.trim());
  if (name === 'coverage' && configured) body += `\n${STEP_INDENT}node "$KIT_DIR/scripts/ci_coverage_floor.js" --repo . --base origin/${kit.default_branch}`;
  return body.replace(/\s+$/, '');
}

/**
 * The workflow's job `jobId` and its step named by `stepRe`: { problem } or { body }. A job or step switched off
 * (`if:`, `continue-on-error:`) is a problem; so is a step that is missing or runs no `run: |` block.
 */
/** An `if:` / `continue-on-error:` line that can switch a job or step off: any but the literal "always on" values. */
function switchesOff(line) {
  const m = /^\s*(if|continue-on-error):\s*(.*?)\s*$/.exec(line);
  if (!m) return false;
  const v = m[2].replace(/^\$\{\{\s*(.*?)\s*\}\}$/, '$1');
  return m[1] === 'if' ? v !== 'true' : v !== 'false';
}

export function stepBody(lines, jobId, stepRe, generated = []) {
  const start = lines.findIndex((l) => l.replace(/\s+$/, '') === `  ${jobId}:`);
  if (start < 0) return { problem: `the workflow has no job '${jobId}'` };
  let end = lines.findIndex((l, i) => i > start && /^ {0,2}\S/.test(l));
  if (end < 0) end = lines.length;
  const job = lines.slice(start + 1, end);
  // a job-level line the generated workflow has (mutation's `if:` and warning-only `continue-on-error:`) is the gate's own
  const off = job.find((l) => /^ {4}(if|continue-on-error):/.test(l) && !generated.includes(l) && switchesOff(l));
  if (off) return { problem: `its job '${jobId}' is switched off (${off.trim()})` };
  const at = job.findIndex((l) => {
    const m = /^ {6}- name:\s*(.+?)\s*$/.exec(l);
    return m && stepRe.test(m[1]);
  });
  if (at < 0) return { problem: `job '${jobId}' has no such step` };
  let stop = job.findIndex((l, i) => i > at && /^ {6}- /.test(l));
  if (stop < 0) stop = job.length;
  const step = job.slice(at + 1, stop);
  const stepOff = step.find((l) => /^ {8}(if|continue-on-error):/.test(l) && switchesOff(l));
  if (stepOff) return { problem: `the step is switched off (${stepOff.trim()})` };
  const run = step.findIndex((l) => /^ {8}run:\s*\|\s*$/.test(l));
  if (run < 0) return { problem: 'the step has no `run: |` block' };
  const body = [];
  for (const l of step.slice(run + 1)) {
    if (l.trim() !== '' && !l.startsWith(STEP_INDENT)) break;
    body.push(l);
  }
  return { body: body.join('\n').replace(/\s+$/, '') };
}

/** Every setup block ciSetupText can generate for these commands: each runtime pin it reads from the project's tree. */
function setupVariants(cmds) {
  const out = new Set();
  for (const node of [null, '.nvmrc', '.node-version']) {
    for (const py of [null, 'pin', 'default']) {
      for (const go of [false, true]) {
        const files = new Set([node, py === 'pin' ? '.python-version' : null].filter(Boolean));
        const stacks = [py ? 'python' : null, go ? 'go' : null].filter(Boolean);
        out.add(ciSetupText(cmds, { stacks, has: (f) => files.has(f) }));
      }
    }
  }
  return [...out];
}

/** Text with its line endings normalized: CRLF or CR as LF (a checkout with eol=crlf), no trailing newlines. */
export const normalized = (text) => text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');

/** The first line where `got` differs from `want` (line endings normalized): { at, want, got }, or null. */
function firstDifference(got, want) {
  const g = normalized(got).split('\n');
  const w = normalized(want).split('\n');
  for (let i = 0; i < Math.max(g.length, w.length); i++) if (g[i] !== w[i]) return { at: i, want: w[i], got: g[i] };
  return null;
}

const REF = /^(?:[0-9a-f]{40}|v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;

/** The problem with the whole workflow text against what bootstrap generates from `kit`, or null when it is that file. */
export function wholeFileProblem(text, kit) {
  const { kit_repo: repo, kit_ref: ref, kit_version: version } = kit;
  // the kit the workflow pins comes from kit.json too: one that records none (from before 0.3.0) cannot say which kit
  // CI should run, so it fails until the upgrade records it, instead of accepting whatever kit the workflow names
  if (typeof repo !== 'string' || !REPO.test(repo) || typeof ref !== 'string' || !REF.test(ref) || typeof version !== 'string') {
    return 'kit.json records no kit_repo / kit_ref (owner/repo and a commit id or version tag), so it does not say which kit CI runs; run /zi-bootstrap --upgrade, which records them';
  }
  const cmds = kit.commands ?? {};
  let best = null;
  for (const setup of setupVariants(cmds)) {
    const d = firstDifference(text, ciWorkflowText(kit, cmds, { setup, repo, ref, version }));
    if (!d) return null;
    if (!best || d.at > best.at) best = d;
  }
  const show = (x) => (x === undefined ? '(end of file)' : `\`${x.trim() === '' ? x : x.trim()}\``);
  return `line ${best.at + 1} differs from what bootstrap generates: expected ${show(best.want)}, found ${show(best.got)}`;
}

/** The file's raw text at `ref` (bytes as committed, no line-ending changes), or null when it has none. */
function rawAt(root, rel, ref) {
  try {
    return execFileSync('git', ['show', `${ref}:${rel}`], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  } catch {
    return null;
  }
}

export function main(argv) {
  const ap = C.makeParser('ci_gate_parity.js', [{ flag: '--repo', default: '.' }, { flag: '--base', default: 'origin/main' }]);
  const a = C.parseArgs(ap, argv);
  const root = K.realResolve(a.repo);
  const lane = C.laneSlug(root);
  let kitLines;
  let source;
  if (lane) {
    const why = C.ensureBase(root, a.base);
    if (why) return C.fail(`gate-parity: ${why}`);
    kitLines = C.fileLinesAt(root, '.claude/kit.json', a.base);
    source = `${a.base}'s .claude/kit.json (a lane runs the base's gate)`;
  } else {
    kitLines = C.fileLinesAt(root, '.claude/kit.json', null);
    source = "this branch's .claude/kit.json";
  }
  if (!kitLines) return C.fail(`gate-parity: no ${source}, so there is no gate to compare with`);
  let kit;
  try {
    kit = JSON.parse(kitLines.join('\n'));
  } catch (e) {
    return C.fail(`gate-parity: ${source} is not JSON (${e.message})`);
  }
  const wf = C.fileLinesAt(root, WORKFLOW, null);
  if (!wf) return C.fail(`gate-parity: ${WORKFLOW} does not exist; regenerate it with /zi-bootstrap --upgrade`);
  const checks = gateChecks(kit);
  const differ = [];
  // the job-level lines bootstrap itself writes (mutation's `if:` and `continue-on-error:`) are not "switched off"
  const generated = K.splitlines(ciWorkflowText(kit, kit.commands ?? {}, { setup: '', repo: 'r/r', ref: 'v0.0.0' })).filter((l) => /^ {4}(if|continue-on-error):/.test(l));
  for (const c of checks) {
    const [job, re] = WHERE[c.name] ?? [c.name, new RegExp(`^${c.name}$`)];
    const got = stepBody(wf, job, re, generated);
    if (got.problem) {
      differ.push(`${c.name}: ${got.problem}`);
      continue;
    }
    if (got.body !== expected(kit, c.name)) {
      differ.push(c.status === 'run'
        ? `${c.name}: the gate runs \`${c.command}\`; the workflow's step runs something else`
        : `${c.name}: the gate has it ${c.status === 'off' ? 'off on purpose' : 'not configured'}; the workflow's step says otherwise`);
    }
  }
  // the whole file, not only the checks' steps (see the header)
  const text = fs.readFileSync(path.join(root, WORKFLOW), 'utf8');
  const whole = wholeFileProblem(text, kit);
  if (whole) differ.push(`${WORKFLOW}: ${whole}`);
  if (lane) {
    const onBase = rawAt(root, WORKFLOW, a.base);
    if (onBase !== null && normalized(onBase) !== normalized(text)) differ.push(`${WORKFLOW}: a lane does not change the workflow; it differs from ${a.base}'s`);
  }
  if (differ.length) {
    return C.fail(`gate-parity: the workflow is not the one bootstrap generates from ${source}:\n  ${differ.join('\n  ')}\nRegenerate ${WORKFLOW} with /zi-bootstrap --upgrade, in the same PR as any kit.json change.`);
  }
  return C.ok(`gate-parity: ${WORKFLOW} is the workflow bootstrap generates from ${source} (the kit repo@ref it records included), so CI runs the gate's ${checks.length} checks as generated`);
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
