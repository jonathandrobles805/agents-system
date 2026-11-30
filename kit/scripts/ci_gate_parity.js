#!/usr/bin/env node
// CI (hardening plan Step 5, #56 S1.5): the project CI runs the same gate as `kit lane gate`. The gate runs the
// kit.json checks (lane.gateChecks); the CI jobs run the commands written into .github/workflows/kit.yml when it was
// generated. This check fails when the two differ, step by step:
//   - each gate check's step runs exactly the command bootstrap generates for it (bootstrap.ciRunBody): not a
//     narrower one, not one with `|| true`, not a deleted step whose command still appears elsewhere;
//   - neither that step nor its job is switched off (`if:`, `continue-on-error:`).
// Which kit.json: on a lane branch the base's committed one, which is what `kit lane gate` runs and which a lane
// cannot change (.claude/ is protected); on any other branch the branch's own, so a PR that changes kit.json and
// regenerates the workflow together passes, and one that changes kit.json alone fails before it reaches main.
//
// Why a comparison and not a second run: re-running every check here would double the project's CI minutes (decision
// 0018: CI cost), for the same commands the jobs already run. Matching the commands proves the same gate runs.
//
// Reads no agent or skill file: only kit.json and the workflow. Steps 5 and 6 run alongside Step 4b (agents and
// skills) for that reason; see the hardening plan.
import * as K from './kitlib.js';
import * as C from './ci_common.js';
import { isMain } from './kitlib.js';
import { ciRunBody } from './bootstrap.js';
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
export function stepBody(lines, jobId, stepRe) {
  const start = lines.findIndex((l) => l.replace(/\s+$/, '') === `  ${jobId}:`);
  if (start < 0) return { problem: `the workflow has no job '${jobId}'` };
  let end = lines.findIndex((l, i) => i > start && /^ {0,2}\S/.test(l));
  if (end < 0) end = lines.length;
  const job = lines.slice(start + 1, end);
  const off = job.find((l) => /^ {4}(if|continue-on-error):/.test(l));
  if (off) return { problem: `its job '${jobId}' is switched off (${off.trim()})` };
  const at = job.findIndex((l) => {
    const m = /^ {6}- name:\s*(.+?)\s*$/.exec(l);
    return m && stepRe.test(m[1]);
  });
  if (at < 0) return { problem: `job '${jobId}' has no such step` };
  let stop = job.findIndex((l, i) => i > at && /^ {6}- /.test(l));
  if (stop < 0) stop = job.length;
  const step = job.slice(at + 1, stop);
  const stepOff = step.find((l) => /^ {8}(if|continue-on-error):/.test(l));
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
  for (const c of checks) {
    const [job, re] = WHERE[c.name] ?? [c.name, new RegExp(`^${c.name}$`)];
    const got = stepBody(wf, job, re);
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
  if (differ.length) {
    return C.fail(`gate-parity: CI does not run the gate's checks (${source}):\n  ${differ.join('\n  ')}\nRegenerate ${WORKFLOW} with /zi-bootstrap --upgrade, in the same PR as any kit.json change.`);
  }
  return C.ok(`gate-parity: CI runs the gate's ${checks.length} checks from ${source}, each step as generated`);
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
