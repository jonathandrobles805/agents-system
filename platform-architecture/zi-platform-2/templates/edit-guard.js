#!/usr/bin/env node
// edit-guard.js: a Claude Code PreToolUse hook. It blocks what only the owner may do, and edits a phase does not allow.
//
// Blocks (exit 2, with the reason on stderr, which Claude Code shows to Claude):
//   always: writing to architecture/.state/, where progress and approvals are kept
//   always: editing a rendered .md file in architecture/ (decision D4, rule R9: change the data, then render)
//   in Phase 1: editing any project file outside architecture/ (Phase 1 is read only)
//   the short run: every edit in the project, until the last entry in approval.json is a yes. Its results are outside
//   the project (scripts/store.js), and nobody writes approval.json or discover.json by hand
//
// SKILL.md declares this hook, so it runs while the skill is in use. Step 4.1 installs it in the project for good.
// Limits: it reads the tool call, so it stops ordinary mistakes, not a determined workaround through an unusual shell
// command. Approval is the owner's typed yes in the chat (plan 1.4), recorded by runner.js with the owner's words.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';

const STATE_WRITE = /(>|\btee\b|\bsed\s+-i|\bcp\b|\bmv\b|\brm\b|\btruncate\b|\bnode\s+-e|\bpython3?\b|writeFile)/;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function block(reason) {
  process.stderr.write(`zi-platform-2 guard: ${reason}\n`);
  process.exit(2);
}

function readInput() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

// The same place as folderOf in scripts/store.js. This file is copied alone, so it cannot import it.
const HOME = process.env.ZI_HOME || path.join(os.homedir(), '.claude', 'zi-platform-2');
function resultsOf(dir) {
  let real = dir;
  try { real = fs.realpathSync(dir); } catch { /* keep it */ }
  return path.join(HOME, `${path.basename(real).replace(/[^\w.-]+/g, '-')}-${crypto.createHash('sha256').update(real).digest('hex').slice(0, 8)}`);
}

// The project is the nearest folder, from the session folder upwards, that has an architecture/.state folder.
function findProject(start) {
  let dir = path.resolve(start || '.');
  for (;;) {
    if (fs.existsSync(path.join(dir, 'architecture', '.state')) || fs.existsSync(path.join(resultsOf(dir), 'discover.json'))) return dir;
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
  if (/zi-platform-2\/[\w.-]+\/(approval|discover)\.json/.test(command) && STATE_WRITE.test(command) && !/(summary|interview|discover)\.js/.test(command)) {
    block('approval.json and discover.json are written only by summary.js and interview.js. Use their commands instead.');
  }
  process.exit(0);
}

if (EDIT_TOOLS.has(tool)) {
  const target = String(args.file_path ?? args.notebook_path ?? '');
  if (/^(approval|discover)\.json$/.test(path.basename(target)) && path.dirname(path.dirname(path.resolve(target))) === path.resolve(HOME)) block('approval.json and discover.json are written only by summary.js and interview.js. Use their commands instead.');
  if (!target || !project) process.exit(0);
  const relative = path.relative(project, path.resolve(input.cwd || '.', target)).split(path.sep).join('/');
  if (relative.startsWith('..')) process.exit(0);
  if (relative.startsWith('architecture/.state/')) block('architecture/.state/ is written only by runner.js.');
  if (/^architecture\/[^/]+\.md$/.test(relative)) block(`${relative} is made by render.js. Change the data in architecture/, then run render.js.`);
  if (fs.existsSync(path.join(resultsOf(project), 'discover.json')) && !relative.startsWith('architecture/')) {
    let yes = false;
    try { yes = JSON.parse(fs.readFileSync(path.join(resultsOf(project), 'approval.json'), 'utf8')).at(-1)?.yes === true; } catch { /* no approval yet */ }
    if (!yes) block(`Phase 1 is read only: ${relative} is a project file. The results are kept in ${resultsOf(project)}.`);
  }
  const step = currentStep(project);
  if (step && /^1\.\d+$/.test(step) && !relative.startsWith('architecture/')) {
    block(`Phase 1 is read only: ${relative} is a project file. Record what you found in architecture/ instead.`);
  }
}
process.exit(0);
