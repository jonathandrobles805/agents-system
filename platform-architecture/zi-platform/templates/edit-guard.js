#!/usr/bin/env node
// edit-guard.js: a Claude Code PreToolUse hook. It blocks what only the owner may do, and edits a phase does not allow.
//
// Blocks (exit 2, with the reason on stderr, which Claude Code shows to Claude):
//   always: writing to architecture/.state/, where progress and approvals are kept
//   always: editing a rendered .md file in architecture/ (decision D4, rule R9: change the data, then render)
//   in Phase 1: editing any project file outside architecture/ (Phase 1 is read only)
//   the same for zi-architecture/, until its last entry in approval.json is a yes
//
// SKILL.md declares this hook, so it runs while the skill is in use. Step 4.1 installs it in the project for good.
// Limits: it reads the tool call, so it stops ordinary mistakes, not a determined workaround through an unusual shell
// command. Approval is the owner's typed yes in the chat (plan 1.4), recorded by runner.js with the owner's words.

import fs from 'node:fs';
import path from 'node:path';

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
    if (fs.existsSync(path.join(dir, 'architecture', '.state')) || fs.existsSync(path.join(dir, 'zi-architecture', 'discover.json'))) return dir;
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
  process.exit(0);
}
const tool = input.tool_name ?? '';
const args = input.tool_input ?? {};
const project = findProject(input.cwd);

if (tool === 'Bash') {
  const command = String(args.command ?? '');
  if (/architecture\/\.state\b|approvals\.json|progress\.json/.test(command) && STATE_WRITE.test(command) && !/runner\.js/.test(command)) {
    block('architecture/.state/ is written only by runner.js. Use its commands instead.');
  }
  if (/zi-architecture\/(approval|discover)\.json/.test(command) && STATE_WRITE.test(command) && !/(summary|interview|discover)\.js/.test(command)) {
    block('approval.json and discover.json are written only by summary.js and interview.js. Use their commands instead.');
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
  if (/^zi-architecture\/(approval|discover)\.json$/.test(relative)) block(`${relative} is written only by summary.js and interview.js. Use their commands instead.`);
  if (/^zi-architecture\/[^/]+\.md$/.test(relative)) block(`${relative} is made by summary.js. Change the data with interview.js add, then run discover.js.`);
  if (fs.existsSync(path.join(project, 'zi-architecture', 'discover.json')) && !/^(zi-)?architecture\//.test(relative)) {
    let yes = false;
    try { yes = JSON.parse(fs.readFileSync(path.join(project, 'zi-architecture', 'approval.json'), 'utf8')).at(-1)?.yes === true; } catch { /* no approval yet */ }
    if (!yes) block(`Phase 1 is read only: ${relative} is a project file. Write in zi-architecture/ instead.`);
  }
  const step = currentStep(project);
  if (step && /^1\.\d+$/.test(step) && !relative.startsWith('architecture/')) {
    block(`Phase 1 is read only: ${relative} is a project file. Record what you found in architecture/ instead.`);
  }
}
process.exit(0);
