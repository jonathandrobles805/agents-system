#!/usr/bin/env node
// Claude Code PreToolUse hook. Blocks a file write that breaks the section
// limit or the job limit (see lib/scope.js).
//
// Register it for Write|Edit|MultiEdit|NotebookEdit. Give each section agent
// its own section in its frontmatter hook:
//   node <path>/hooks/scope-guard.js --section ui
// Without --section only the job limit and the protected config apply.
//
// Exit 0 = allowed. Exit 2 = blocked; stderr is shown to the agent.

import { readFileSync } from 'node:fs';
import { checkWrite } from '../lib/scope.js';
import { findRoot } from '../lib/repo.js';

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1] ?? null;
}

let input;
try {
  input = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch {
  process.stderr.write('scope-guard: could not read the hook input; blocking to be safe.\n');
  process.exit(2);
}

if (!WRITE_TOOLS.has(input.tool_name)) process.exit(0);
const target = input.tool_input?.file_path || input.tool_input?.notebook_path;
if (!target) process.exit(0);

try {
  const root = findRoot(input.cwd || process.cwd());
  const verdict = checkWrite(root, target, {
    section: arg('--section'),
    allowFactory: process.argv.includes('--allow-factory'),
  });
  if (verdict.allowed) process.exit(0);
  process.stderr.write(`Blocked by scope-guard: ${verdict.reason}\n`);
  process.exit(2);
} catch (err) {
  process.stderr.write(`scope-guard failed (${err.message}); blocking to be safe.\n`);
  process.exit(2);
}
