#!/usr/bin/env node
// Checks the zi-platform skill against Anthropic's skill authoring rules (PLAN.md section 11).
// Whether the skill works is decided by tools/regression/run.js and a fresh audit, not by this file.
//
//   node tools/check_skill.js              check the skill
//   node tools/check_skill.js --self-test  prove that it catches a bad skill
//
// Exit code: 0 = pass, 1 = problems found.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Limits from Anthropic's skill authoring best practices (PLAN.md section 11).
const MAX_SKILL_LINES = 500;
const MAX_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;
const CONTENTS_NEEDED_ABOVE_LINES = 100;

const read = (file) => fs.readFileSync(file, 'utf8');

function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full, base);
    return [path.relative(base, full).split(path.sep).join('/')];
  });
}

function checkContent(skillDir, file, problems) {
  const full = path.join(skillDir, file);
  const text = read(full);
  if (!text.trim()) problems.push(`${file}: the file is empty.`);
  if (file.endsWith('.json')) {
    try {
      JSON.parse(text);
    } catch (error) {
      problems.push(`${file}: not valid JSON. ${error.message}`);
    }
  }
  if (file.endsWith('.js')) {
    const result = spawnSync(process.execPath, ['--check', full], { encoding: 'utf8' });
    if (result.status !== 0) problems.push(`${file}: does not parse. ${result.stderr.trim().split('\n').at(0)}`);
  }
  if (/\b(scripts|references|schemas|agents|templates|evals)\\\w/.test(text)) {
    problems.push(`${file}: uses a backslash in a path. Use forward slashes.`);
  }
  if (file.startsWith('references/')) {
    const lines = text.split('\n').length;
    if (lines > CONTENTS_NEEDED_ABOVE_LINES && !/^## Contents$/m.test(text)) {
      problems.push(`${file}: ${lines} lines and no "## Contents" section.`);
    }
  }
}

function checkSkillMd(skillDir, files, problems) {
  if (!files.includes('SKILL.md')) return;
  const text = read(path.join(skillDir, 'SKILL.md'));
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    problems.push('SKILL.md: must start with a --- block that holds the name and description.');
    return;
  }
  const [, header, body] = match;
  const name = header.match(/^name:\s*(.+)$/m)?.[1].trim() ?? '';
  const description = header.match(/^description:\s*(.+)$/m)?.[1].trim().replace(/^"(.*)"$/, '$1') ?? '';
  if (!/^[a-z0-9-]+$/.test(name) || name.length > MAX_NAME_LENGTH || /claude|anthropic/.test(name)) {
    problems.push(`SKILL.md: the name "${name}" breaks the naming rules in PLAN.md section 11.`);
  }
  if (!description || /^[>|]/.test(description)) {
    problems.push('SKILL.md: the description is missing. Write it on one line.');
  } else if (description.length > MAX_DESCRIPTION_LENGTH) {
    problems.push(`SKILL.md: the description has ${description.length} characters. The limit is ${MAX_DESCRIPTION_LENGTH}.`);
  }
  const lines = body.split('\n').length;
  if (lines >= MAX_SKILL_LINES) problems.push(`SKILL.md: the body has ${lines} lines. It must be under ${MAX_SKILL_LINES}.`);
  for (const file of files.filter((f) => /^(references|agents)\//.test(f))) {
    if (!body.includes(`(${file})`)) problems.push(`SKILL.md: does not link directly to ${file}.`);
  }
}

export function check(skillDir) {
  const problems = [];
  const files = listFiles(skillDir).sort();
  if (!files.includes('SKILL.md')) problems.push('SKILL.md: not found.');
  for (const file of files) checkContent(skillDir, file, problems);
  checkSkillMd(skillDir, files, problems);
  // Every file SKILL.md links to must exist.
  if (files.includes('SKILL.md')) {
    for (const m of read(path.join(skillDir, 'SKILL.md')).matchAll(/\]\(((?:references|agents|scripts|schemas|templates)\/[^)#\s]+)\)/g)) {
      if (!files.includes(m[1])) problems.push(`SKILL.md: links to ${m[1]}, which does not exist.`);
    }
  }
  return { problems, files };
}

function selfTest(root) {
  const good = path.join(root, 'zi-platform');
  const cases = [
    ['the real skill passes', () => {}, null],
    ['a long SKILL.md', (d) => fs.appendFileSync(path.join(d, 'SKILL.md'), '\nline'.repeat(520)), 'must be under'],
    ['an unlinked agent file', (d) => fs.writeFileSync(path.join(d, 'agents', 'orphan.md'), '# Orphan\n'), 'does not link directly'],
    ['a broken link', (d) => fs.appendFileSync(path.join(d, 'SKILL.md'), '\nSee [x](references/missing.md).\n'), 'does not exist'],
    ['a script that does not parse', (d) => fs.writeFileSync(path.join(d, 'scripts', 'bad.js'), 'function ('), 'does not parse'],
    ['a bad name', (d) => { const f = path.join(d, 'SKILL.md'); fs.writeFileSync(f, read(f).replace(/^name: .*$/m, 'name: Claude-Helper')); }, 'breaks the naming rules'],
  ];
  let failed = 0;
  for (const [label, breakIt, expected] of cases) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-check-'));
    try {
      fs.cpSync(good, dir, { recursive: true });
      breakIt(dir);
      const { problems } = check(dir);
      const ok = expected === null ? problems.length === 0 : problems.some((p) => p.includes(expected));
      if (!ok) failed += 1;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${expected === null ? '' : 'catches '}${label}`);
      if (!ok) console.log(`      expected ${expected ?? 'no problems'}, got: ${problems.join(' | ') || 'no problems'}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(`\n${cases.length - failed} of ${cases.length} self-tests passed.`);
  return failed === 0;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.some((a) => a !== '--self-test')) {
  console.error('Unknown option. Use --self-test or nothing.');
  process.exit(1);
} else if (args.includes('--self-test')) {
  process.exit(selfTest(root) ? 0 : 1);
} else {
  const { problems, files } = check(path.join(root, 'zi-platform'));
  for (const problem of problems) console.log(`FAIL  ${problem}`);
  console.log(`${problems.length ? 'FAILED' : 'PASSED'}: ${files.length} files checked, ${problems.length} problems.`);
  process.exit(problems.length ? 1 : 0);
}
