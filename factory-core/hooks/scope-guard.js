#!/usr/bin/env node
// Claude Code PreToolUse hook. Blocks a file write that breaks any rule in
// lib/scope.js: secrets, protected factory config, unmapped files, the
// section limit, or the job limit.
//
// Register it for Write|Edit|MultiEdit|NotebookEdit. Give each section agent
// its own section in its frontmatter hook:
//   node <path>/hooks/scope-guard.js --section ui
// The main session uses --allow-factory so it may edit factory config.
//
// Exit 0 = allowed. Exit 2 = blocked; stderr is shown to the agent.
// It FAILS SAFE: for a write tool, any input it cannot fully understand, and
// any error of its own, blocks the write. It never exits 1 (which Claude Code
// treats as "not blocked").

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

function block(message) {
  try {
    process.stderr.write(`Blocked by scope-guard: ${message}\n`);
  } catch {
    // nothing else we can do; the exit code still blocks
  }
  process.exit(2);
}

process.on('uncaughtException', (err) => block(`the guard failed (${err?.message || err}); blocking to be safe.`));
process.on('unhandledRejection', (err) => block(`the guard failed (${err?.message || err}); blocking to be safe.`));

// Arguments are read strictly. A typo such as --sectoin or -s must never
// quietly remove a limit, so anything unrecognized blocks every write until
// the hook command is fixed.
function parseArgs(argv) {
  const opts = { section: null, allowFactory: false, error: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--allow-factory') opts.allowFactory = true;
    else if (a === '--section') {
      const v = argv[i + 1];
      if (!v || v.startsWith('-')) opts.error = '--section was given without a section id';
      else if (opts.section !== null) opts.error = '--section was given more than once';
      else opts.section = v;
      i++;
    } else if (a.startsWith('--section=')) {
      const v = a.slice('--section='.length);
      if (!v) opts.error = '--section= was given without a section id';
      else if (opts.section !== null) opts.error = '--section was given more than once';
      else opts.section = v;
    } else opts.error = `unknown argument "${a}" (valid: --section <id>, --allow-factory)`;
    if (opts.error) break;
  }
  return opts;
}

async function main() {
  const { readFileSync } = await import('node:fs');
  let raw = '';
  try {
    raw = readFileSync(0, 'utf8');
  } catch {
    raw = '';
  }

  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    input = undefined;
  }
  const isObject = input !== null && typeof input === 'object' && !Array.isArray(input);
  if (!isObject) {
    // We can't tell which tool this is, so we can't tell it isn't a write.
    block('the hook input was missing or not a JSON object; blocking to be safe.');
  }

  const tool = typeof input.tool_name === 'string' ? input.tool_name : null;
  if (tool === null) block('the hook input has no tool_name; blocking to be safe.');
  if (!WRITE_TOOLS.has(tool)) process.exit(0);

  const ti = input.tool_input;
  if (ti === null || typeof ti !== 'object' || Array.isArray(ti)) block(`${tool} was called without tool_input; blocking to be safe.`);
  const target = ti.file_path ?? ti.notebook_path;
  if (typeof target !== 'string' || !target.trim()) block(`${tool} was called without a file path; blocking to be safe.`);

  const opts = parseArgs(process.argv.slice(2));
  if (opts.error) block(`${opts.error}; fix the hook command. Every write is blocked until then.`);
  const section = opts.section;

  const { checkWrite } = await import('../lib/scope.js');
  const { findRoot } = await import('../lib/repo.js');
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const root = findRoot(cwd);
  const verdict = checkWrite(root, target, {
    section,
    allowFactory: opts.allowFactory,
  });
  if (verdict.allowed) process.exit(0);
  block(verdict.reason);
}

main().catch((err) => block(`the guard failed (${err?.message || err}); blocking to be safe.`));
