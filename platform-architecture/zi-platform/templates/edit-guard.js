#!/usr/bin/env node
// edit-guard.js: a Claude Code PreToolUse hook. It blocks what only the owner may do, and edits a phase does not allow.
//
// Blocks (exit 2, with the reason on stderr, which Claude Code shows to Claude):
//   always: runner.js approve or resume, run by Claude (rule R24: only the owner approves)
//   always: writing to architecture/.state/, where progress and approvals are kept
//   always: editing a rendered .md file in architecture/ (decision D4, rule R9: change the data, then render)
//   in Phase 1: editing any project file outside architecture/ (Phase 1 is read only)
//
// SKILL.md declares this hook, so it runs while the skill is in use. Step 4.1 installs it in the project for good.
// Limits: it reads the tool call, so it stops ordinary mistakes and direct attempts, not a determined workaround
// through an unusual shell command. The approval also needs the owner's own terminal, and runner.js verify shows
// any approved file that changed.

import fs from 'node:fs';
import path from 'node:path';

const APPROVE = /runner\.js\b[^\n;&|]*\b(approve|resume)\b/;
const STATE_WRITE = /(>|\btee\b|\bsed\s+-i|\bcp\b|\bmv\b|\brm\b|\btruncate\b|\bnode\s+-e|\bpython3?\b|writeFile)/;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function block(reason) {
  process.stderr.write(`zi-platform guard: ${reason}\n`);
  process.exit(2);
}

function readInput() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

// The project is the nearest folder, from the session folder upwards, that has an architecture/.state folder.
function findProject(start) {
  let dir = path.resolve(start || '.');
  for (;;) {
    if (fs.existsSync(path.join(dir, 'architecture', '.state'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function currentStep(project) {
  try {
    return JSON.parse(fs.readFileSync(path.join(project, 'architecture', '.state', 'progress.json'), 'utf8')).step ?? null;
  } catch {
    return null;
  }
}

const raw = readInput();
let input;
try {
  input = JSON.parse(raw);
} catch {
  // Input that cannot be read is let through, unless it holds an approval command, so a broken input cannot hide one.
  if (APPROVE.test(raw)) block('only the owner may approve or resume, in their own terminal. Ask the owner to run it (rule R24).');
  process.exit(0);
}
const tool = input.tool_name ?? '';
const args = input.tool_input ?? {};
const project = findProject(input.cwd);

if (tool === 'Bash') {
  const command = String(args.command ?? '');
  if (APPROVE.test(command)) block('only the owner may approve or resume, in their own terminal (rule R24).');
  if (/architecture\/\.state\b|approvals\.json|progress\.json/.test(command) && STATE_WRITE.test(command) && !/runner\.js/.test(command)) {
    block('architecture/.state/ is written only by runner.js. Use its commands instead.');
  }
  process.exit(0);
}

if (EDIT_TOOLS.has(tool)) {
  const target = String(args.file_path ?? args.notebook_path ?? '');
  if (!target || !project) process.exit(0);
  const relative = path.relative(project, path.resolve(input.cwd || '.', target)).split(path.sep).join('/');
  if (relative.startsWith('..')) process.exit(0);
  if (relative.startsWith('architecture/.state/')) block('architecture/.state/ is written only by runner.js.');
  if (/^architecture\/[^/]+\.md$/.test(relative)) block(`${relative} is made by render.js. Change the data in architecture/, then run render.js.`);
  const step = currentStep(project);
  if (step && /^1\.\d+$/.test(step) && !relative.startsWith('architecture/')) {
    block(`Phase 1 is read only: ${relative} is a project file. Record what you found in architecture/ instead.`);
  }
}
process.exit(0);
