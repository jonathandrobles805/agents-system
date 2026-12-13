// Structural checks on the agent definitions: frontmatter, line cap, and that every hook command points at a real kit script.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitlines, isFile } from '../kitlib.js';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const AGENTS_DIR = path.join(KIT, 'agents');
const AGENTS = fs
  .readdirSync(AGENTS_DIR)
  .filter((f) => f.endsWith('.md'))
  .map((f) => path.join(AGENTS_DIR, f))
  .sort();
const stem = (p) => path.basename(p, '.md');
const read = (p) => fs.readFileSync(p, 'utf8');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const EXPECTED = new Set(['researcher', 'claim-checker', 'planner', 'spec-critic', 'tester', 'implementer', 'reviewer', 'retro', 'debugger']);

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, 'missing frontmatter');
  return m[1];
}

test('all core agents exist', () => {
  assert.deepEqual(new Set(AGENTS.map(stem)), EXPECTED);
});

test('frontmatter fields and line cap', () => {
  for (const p of AGENTS) {
    const text = read(p);
    const fm = frontmatter(text);
    assert.match(fm, new RegExp(`^name:\\s*${escapeRe(stem(p))}\\s*$`, 'm'), p);
    assert.match(fm, /^description:\s*\S/m, p);
    assert.match(fm, /^tools:\s*\S/m, p);
    assert.match(fm, /^model:\s*\S/m, p);
    assert.ok(splitlines(text).length <= 120, `${p} ${splitlines(text).length}`);
  }
});

test('hook commands reference existing scripts', () => {
  for (const p of AGENTS) {
    const fm = frontmatter(read(p));
    for (const m of fm.matchAll(/command:\s*node\s+"\$HOME\/\.claude\/kit\/scripts\/([a-z_]+\.js)"/g)) {
      assert.ok(isFile(path.join(KIT, 'scripts', m[1])), `${path.basename(p)} ${m[1]}`);
    }
    // every 'command:' line must match the pattern above (no stray shell)
    for (const line of splitlines(fm)) {
      if (line.trim().startsWith('command:')) {
        assert.ok(line.includes('$HOME/.claude/kit/scripts/'), `${path.basename(p)} ${line}`);
        assert.match(line, /command:\s*node\s+"\$HOME\/\.claude\/kit\/scripts\/[a-z_]+\.js"/, `${path.basename(p)} ${line}`);
      }
    }
  }
});

// With --agent, an agent's frontmatter hooks and the project's settings hooks both apply. A hook whose command is the
// same string in both was observed to run once per event on Claude Code 2.1.330 (the eval's event counts rely on it);
// that is not a documented guarantee, and a command spelled differently in the two would run twice. Keep them identical.
test('an agent hook whose script the project settings also run uses, byte for byte, the settings\' command', () => {
  const settings = JSON.parse(read(path.join(KIT, 'hooks', 'settings.project.json')));
  const registered = new Set(Object.values(settings.hooks).flat().flatMap((m) => m.hooks.map((h) => h.command)));
  const script = (c) => /kit\/scripts\/([a-z_]+\.js)/.exec(c)?.[1];
  const shared = new Set([...registered].map(script));
  let checked = 0;
  for (const p of AGENTS) {
    for (const line of splitlines(frontmatter(read(p)))) {
      const m = /^\s*command:\s*(.+?)\s*$/.exec(line);
      if (!m || !shared.has(script(m[1]))) continue;
      checked += 1;
      assert.ok(registered.has(m[1]), `${path.basename(p)}: '${m[1]}' differs from the settings.project.json command for ${script(m[1])}`);
    }
  }
  assert.ok(checked > 0, 'some agent hook runs a script the settings also run');
});

test('read only agents cannot edit source', () => {
  for (const name of ['researcher', 'planner', 'reviewer', 'retro', 'spec-critic']) {
    const fm = frontmatter(read(path.join(KIT, 'agents', `${name}.md`)));
    const tools = /^tools:\s*(.+)$/m.exec(fm)[1];
    assert.ok(!tools.includes('MultiEdit'), name);
    if (['researcher', 'planner', 'reviewer', 'retro'].includes(name)) {
      assert.ok(!tools.replaceAll('MultiEdit', '').includes('Edit'), name);
    }
  }
});

// Claude Code's built-in tools, from the Tool column of https://code.claude.com/docs/en/tools-reference (read
// 2026-11-15), minus TaskOutput, which that table marks "Removed in v2.1.277". A tool on an agent's tools line that
// is not here is never granted, so the line would claim a capability the agent does not have. When Claude Code adds or
// removes a tool, update this list from that page, not from what the agents happen to list.
const CLAUDE_CODE_TOOLS = new Set([
  'Agent', 'Artifact', 'AskUserQuestion', 'Bash', 'CronCreate', 'CronDelete', 'CronList', 'Edit', 'EndConversation',
  'EnterPlanMode', 'EnterWorktree', 'ExitPlanMode', 'ExitWorktree', 'Glob', 'Grep', 'ListAgents', 'ListMcpResourcesTool',
  'LSP', 'Monitor', 'NotebookEdit', 'PowerShell', 'PushNotification', 'Read', 'ReadMcpResourceTool', 'RemoteTrigger',
  'ReportFindings', 'ScheduleWakeup', 'SendFeedback', 'SendMessage', 'SendUserFile', 'ShareOnboardingGuide', 'Skill',
  'SubagentHandback', 'TaskCreate', 'TaskGet', 'TaskList', 'TaskStop', 'TaskUpdate', 'TodoWrite', 'ToolSearch',
  'WaitForMcpServers', 'WebFetch', 'WebSearch', 'Workflow', 'Write',
]);

test('the researcher has no WebFetch, and the claim-checker can only read and starts without CLAUDE.md', () => {
  const tools = (name) => /^tools:\s*(.+)$/m.exec(frontmatter(read(path.join(AGENTS_DIR, `${name}.md`))))[1].split(',').map((x) => x.trim());
  assert.ok(!tools('researcher').includes('WebFetch'));
  assert.deepEqual(tools('claim-checker'), ['Read']);
  const fm = frontmatter(read(path.join(AGENTS_DIR, 'claim-checker.md')));
  assert.match(fm, /^omitClaudeMd: true$/m);
  assert.ok(/SubagentStop:[\s\S]*hook_claim_check\.js/.test(fm) && /PreToolUse:[\s\S]*hook_claim_check\.js/.test(fm));
});

test('every tool an agent lists is a Claude Code tool', () => {
  for (const p of AGENTS) {
    const tools = /^tools:\s*(.+)$/m.exec(frontmatter(read(p)))[1].split(',').map((t) => t.trim()).filter(Boolean);
    const unknown = tools.filter((t) => !CLAUDE_CODE_TOOLS.has(t));
    assert.deepEqual(unknown, [], `${path.basename(p)} lists tools Claude Code does not have`);
  }
});

test('implementer has all guard hooks', () => {
  const fm = frontmatter(read(path.join(KIT, 'agents', 'implementer.md')));
  for (const script of [
    'hook_guard_edit.js', 'hook_guard_read.js', 'hook_guard_bash.js', 'hook_read_log.js',
    'hook_post_edit_check.js', 'hook_event_log.js', 'hook_budget_check.js', 'hook_done_check.js',
  ]) {
    assert.ok(fm.includes(script), script);
  }
});

test('writing agents validate on stop', () => {
  for (const name of ['researcher', 'planner', 'reviewer']) {
    const fm = frontmatter(read(path.join(KIT, 'agents', `${name}.md`)));
    assert.ok(fm.includes('SubagentStop') && fm.includes('validate_docs.js'), name);
  }
});

test('tester cannot write app code', () => {
  const fm = frontmatter(read(path.join(KIT, 'agents', 'tester.md')));
  assert.ok(fm.includes('hook_guard_tests_only.js') && fm.includes('hook_guard_edit.js') && fm.includes('hook_post_edit_check.js'));
});
