#!/usr/bin/env node
// CI (hardening plan Step 5, #56 S1.5): the project CI runs the same gate as `kit lane gate`. The gate runs the base's
// committed .claude/kit.json checks (bootstrap.gateChecks); the CI jobs run the commands written into
// .github/workflows/kit.yml when it was generated. This check fails when the two differ: a workflow edited by hand, or
// a kit.json changed without regenerating it (/zi-bootstrap --upgrade), so a check can no longer pass in one place and
// be skipped in the other.
//
// Why a comparison and not a second run: re-running every check here would double the project's CI minutes (decision
// 0018: CI cost), for the same commands the jobs already run. Matching the commands proves the same gate runs.
//
// Reads no agent or skill file: only kit.json and the workflow. Steps 5 and 6 run alongside
// Step 4b (agents and skills) for that reason; see the hardening plan.
import * as K from './kitlib.js';
import * as C from './ci_common.js';
import { isMain } from './kitlib.js';
import { ciRunBody } from './bootstrap.js';
import { gateChecks } from './lane.js';

const WORKFLOW = '.github/workflows/kit.yml';

/** The raw command the workflow was generated from, as bootstrap's ciWorkflow resolves it. */
function raw(cmds, name) {
  if (name === 'lint') {
    if (cmds.lint_all !== undefined && cmds.lint_all !== null) return cmds.lint_all;
    return cmds.lint === undefined || cmds.lint === null ? null : String(cmds.lint).replaceAll('{file}', '.');
  }
  return cmds[name] ?? null;
}

export function main(argv) {
  const ap = C.makeParser('ci_gate_parity.js', [{ flag: '--repo', default: '.' }, { flag: '--base', default: 'origin/main' }]);
  const a = C.parseArgs(ap, argv);
  const root = K.realResolve(a.repo);
  const why = C.ensureBase(root, a.base);
  if (why) return C.fail(`gate-parity: ${why}`);
  const kitLines = C.fileLinesAt(root, '.claude/kit.json', a.base);
  if (!kitLines) return C.fail(`gate-parity: ${a.base} has no committed .claude/kit.json, so there is no gate to compare with`);
  let kit;
  try {
    kit = JSON.parse(kitLines.join('\n'));
  } catch (e) {
    return C.fail(`gate-parity: ${a.base}'s .claude/kit.json is not JSON (${e.message})`);
  }
  const wf = C.fileLinesAt(root, WORKFLOW, null);
  if (!wf) return C.fail(`gate-parity: ${WORKFLOW} does not exist; regenerate it with /zi-bootstrap --upgrade`);
  const text = wf.join('\n');
  const cmds = kit.commands ?? {};
  const differ = [];
  for (const c of gateChecks(kit)) {
    const want = c.status === 'run' ? ciRunBody(c.name, raw(cmds, c.name))
      : c.status === 'off' ? `${c.name} is off on purpose` : `${c.name} is not configured`;
    if (!text.includes(want)) {
      differ.push(c.status === 'run'
        ? `${c.name}: the gate runs \`${c.command}\`, which the workflow does not run as generated`
        : `${c.name}: the gate has it ${c.status === 'off' ? 'off on purpose' : 'not configured'}, and the workflow does not say so`);
    }
  }
  if (differ.length) {
    return C.fail(`gate-parity: CI does not run the gate's checks (the base's .claude/kit.json):\n  ${differ.join('\n  ')}\nRegenerate ${WORKFLOW} with /zi-bootstrap --upgrade in a PR of its own.`);
  }
  return C.ok(`gate-parity: CI runs the gate's ${gateChecks(kit).length} checks from ${a.base}'s .claude/kit.json`);
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
