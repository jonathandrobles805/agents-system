// Checks the skill rewrite. Usage: node docs/skill-format/check.js [--staged] [base]
// Default range: base (upstream tip, else HEAD~1) .. HEAD. --staged: HEAD .. index (pre-commit).
// Checks: 1 registry, 2 impact, 3 format, 4 commands, 5 future, 6 architecture.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const repo = git('rev-parse', '--show-toplevel');
process.chdir(repo);
const D = 'docs/skill-format';
const SKILLS = ['zi-start', 'zi-run', 'zi-research', 'zi-plan', 'zi-review', 'zi-retro',
  'zi-status', 'zi-bootstrap', 'zi-quick',
  // S10: the work-type skills the agents need, kept as skills of their own
  'zi-fix', 'zi-migrate', 'zi-security', 'zi-ui', 'zi-architecture'];
const AGENTS = ['claim-checker', 'debugger', 'implementer', 'planner', 'researcher', 'retro', 'reviewer',
  'spec-critic', 'tester'];
// Old skill -> the piece that absorbs it. Its commands are checked once that piece is closed.
const ABSORBED = { 'zi-implement': 'zi-run', 'zi-sync': 'zi-run', 'zi-dashboard': 'zi-status' };
const fileOf = (p) => (SKILLS.includes(p) ? `kit/skills/${p}/SKILL.md` : `kit/agents/${p}.md`);
const pieceOf = (f) => {
  let m = f.match(/^kit\/skills\/([^/]+)\//);
  if (m) return SKILLS.includes(m[1]) ? m[1] : null;
  m = f.match(/^kit\/agents\/([^/]+)\.md$/);
  return m && AGENTS.includes(m[1]) ? m[1] : null;
};
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const OLD = fs.readdirSync('kit/skills').filter((d) => d.startsWith('zi-') && !SKILLS.includes(d));
for (const o of OLD) ABSORBED[o] ??= 'zi-start'; // zi-work and the work-type skills

// ---- range
const args = process.argv.slice(2);
const staged = args.includes('--staged');
const tryGit = (...a) => { try { return git(...a); } catch { return ''; } };
const base = args.find((a) => !a.startsWith('--'))
  || tryGit('rev-parse', '--verify', '-q', '@{upstream}') || tryGit('rev-parse', 'HEAD~1');
const diffArgs = staged ? ['--cached'] : [base, 'HEAD'];
const changed = git('diff', '--name-only', ...diffArgs).split('\n').filter(Boolean);
const added = git('diff', ...diffArgs, '--', `${D}/context.md`).split('\n')
  .filter((l) => l.startsWith('+- ')).map((l) => l.slice(1));

const fails = [];
const fail = (n, msg) => fails.push(`FAIL ${n} ${msg}`);

// ---- close lines (all of context.md, and those added in this range)
const parse = (l) => {
  const p = l.split(' · ');
  if (p.length < 3 || !p[2].startsWith('Done:')) return null;
  const f = {};
  for (const x of p.slice(3)) { const m = x.match(/^(affected|fixed|future):\s*(.*)$/); if (m) f[m[1]] = m[2]; }
  return { piece: p[1].trim(), line: l, ...f };
};
const allClose = read(`${D}/context.md`).split('\n').map(parse).filter(Boolean);
const newClose = added.map(parse).filter(Boolean);
const closed = new Set(allClose.map((c) => c.piece));

// ---- registry entries: name -> Mentioned in files
const reg = {};
let cur = null;
for (const l of read(`${D}/registry.md`).split('\n')) {
  const h = l.match(/^### (\S+)/);
  if (h) { cur = h[1]; reg[cur] = []; continue; }
  const m = l.match(/^- Mentioned in: (.*)$/);
  if (cur && m && m[1] !== '—') reg[cur] = m[1].split('; ');
}

// ---- 1 registry
const g = spawnSync('node', [`${D}/gen_registry.js`, '--check'], { encoding: 'utf8' });
if (g.status !== 0) fail(1, 'registry: registry.md is out of date; run node docs/skill-format/gen_registry.js');

// ---- 2 impact
const names = (s = '') => s.toLowerCase();
const named = (f, text) => names(text).includes(f.toLowerCase())
  || names(text).includes(path.basename(f).toLowerCase());
const changedPieces = [...new Set(changed.map(pieceOf).filter(Boolean))];
const EXEMPT = (f) => f.startsWith(`${D}/`) || f === 'kit/architecture.json' || pieceOf(f);
for (const f of changed) {
  const m = f.match(/^kit\/skills\/([^/]+)\//);
  if (m && OLD.includes(m[1])) fail(2, `impact: ${f} is one of the old skills; never edit them`);
}
for (const p of changedPieces) {
  const c = newClose.filter((x) => x.piece === p).pop();
  if (!c) { fail(2, `impact: ${p} changed, but context.md has no new '· ${p} · Done:' close line`); continue; }
  for (const k of ['affected', 'fixed', 'future']) if (c[k] === undefined) fail(2, `impact: ${p} close line has no '${k}:'`);
  if (c.future && !/^none/.test(c.future) && !changed.includes(`${D}/future.md`))
    fail(2, `impact: ${p} close line names future items, but future.md did not change`);
  for (const f of changed.filter((x) => (reg[p] || []).includes(x)))
    if (!named(f, c.affected)) fail(2, `impact: ${f} is in ${p}'s registry entry but not in its affected:`);
}
for (const f of changed.filter((x) => !EXEMPT(x)))
  if (!newClose.some((c) => named(f, c.line))) fail(2, `impact: ${f} changed but no close line names it`);

// ---- 3 format
const split = (t) => {
  const m = t.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) return { fm: {}, body: t, ok: false };
  const fm = {};
  for (const l of m[1].split('\n')) { const k = l.match(/^([a-z-]+):\s*(.*)$/); if (k) fm[k[1]] = k[2].replace(/^"|"$/g, ''); }
  return { fm, body: m[2], ok: true };
};
// A piece changed in this range fails; one closed earlier lists the rule as a to-do.
const todos = [];
const f3 = (p, msg) => (changedPieces.includes(p) ? fail(3, msg) : todos.push(`TODO ${msg}`));
const decisions = read(`${D}/decisions.md`);
const HOSTS = ['github.com', 'platform.claude.com', 'code.claude.com'];
const SECRET = /sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY/;
const evals = (p) => {
  const f = `${D}/evals/${p}.json`;
  if (!fs.existsSync(f)) return [`format: ${p} has no ${f}`];
  let cases;
  try { cases = JSON.parse(read(f)).cases; } catch { return [`format: ${f} is not valid JSON`]; }
  if (!Array.isArray(cases) || cases.length < 3 || cases.length > 5) return [`format: ${f} needs 3-5 cases`];
  const out = [];
  for (const k of ['trigger', 'no-trigger', 'ambiguous'])
    if (!cases.some((c) => c.type === k)) out.push(`format: ${f} has no '${k}' case`);
  cases.forEach((c, i) => { for (const k of ['query', 'expected', 'baseline'])
    if (!c[k]) out.push(`format: ${f} case ${i + 1} has no '${k}'`); });
  return out;
};
const inScope = [...SKILLS, ...AGENTS].filter((p) => changedPieces.includes(p) || closed.has(p));
const notYet = [...SKILLS, ...AGENTS].filter((p) => !inScope.includes(p));
const zis = (t) => [...new Set(t.match(/\bzi-[a-z][a-z-]*[a-z]\b/g) || [])];
const common = (p, body) => {
  body.split('\n').forEach((l, i) => { if (l.length > 100) f3(p, `format: ${p} body line ${i + 1} is ${l.length} chars (max 100)`); });
  for (const z of zis(body)) if (!SKILLS.includes(z)) f3(p, `format: ${p} names ${z}, not one of the 9 skills`);
};
for (const p of inScope) {
  const f = fileOf(p), t = read(f);
  if (!t) { if (p !== 'zi-quick' || closed.has(p)) f3(p, `format: ${f} is missing`); continue; }
  const { fm, body, ok } = split(t);
  if (!ok) { f3(p, `format: ${p} has no frontmatter`); continue; }
  if (SKILLS.includes(p)) {
    if (fm.name !== p) f3(p, `format: ${p} name is '${fm.name}', must match the folder`);
    if (!/^zi-[a-z0-9-]{1,61}$/.test(fm.name || '') || /claude|anthropic/.test(fm.name))
      f3(p, `format: ${p} name must be zi-, lowercase, digits, hyphens, <= 64, no claude/anthropic`);
    const d = fm.description || '';
    if (!d) f3(p, `format: ${p} has no description`);
    else {
      if (!/Use (when|after|before|to|for)\b/.test(d)) f3(p, `format: ${p} description has no 'Use when…'`);
      if (/^(I|You|We)\b/.test(d)) f3(p, `format: ${p} description is not third person`);
      if (d.length > 1024) f3(p, `format: ${p} description is ${d.length} chars (max 1,024)`);
      if (/<[A-Za-z/][^>]*>/.test(d)) f3(p, `format: ${p} description has an XML tag`);
      if (!/Not for\b/.test(d)) f3(p, `format: ${p} description has no 'Not for …'`);
    }
    for (const k of ['argument-hint', 'allowed-tools']) if (!fm[k]) f3(p, `format: ${p} has no ${k}`);
    const tools = (fm['allowed-tools'] || '').split(/,\s*/);
    if (tools.includes('Bash') || tools.includes('Bash(kit *)'))
      f3(p, `format: ${p} allowed-tools has bare Bash; name subcommands, e.g. Bash(kit lane next-step *)`);
    // ask rules are the human's decisions; a skill grant would skip the prompt
    const ask = (JSON.parse(read('kit/hooks/settings.project.json')).permissions?.ask || []);
    for (const t of tools) if (ask.includes(t.trim()))
      f3(p, `format: ${p} allowed-tools grants ${t.trim()}, which the settings hold in ask`);
    for (const e of evals(p)) f3(p, e);
    // every command the body runs must be granted (ask and deny commands prompt or are refused)
    const perm = JSON.parse(read('kit/hooks/settings.project.json')).permissions || {};
    const rules = [...(perm.ask || []), ...(perm.deny || [])].map((r) => r.slice(5, -1));
    // the documented script form Bash("${CLAUDE_SKILL_DIR}/x" *) is matched as ${CLAUDE_SKILL_DIR}/x *: quotes dropped on both sides
    const unquote = (s) => s.replace(/^"(\$\{CLAUDE_(?:SKILL|PROJECT)_DIR\}\/[^"]*)"/, "$1");
    const grants = tools.filter((t) => /^Bash\(.*\)$/.test(t.trim())).map((t) => unquote(t.trim().slice(5, -1)));
    const hit = (pat, c) => (pat.endsWith(' *') ? c === pat.slice(0, -2) || c.startsWith(pat.slice(0, -1))
      : pat.endsWith('*') ? c.startsWith(pat.slice(0, -1)) : c === pat);
    // a backticked command is one to run; 'never `x`' forbids it, and plain text only names it
    for (const m of body.matchAll(/`((?:kit|git|gh|cd|bash) [^`]*|"\$\{CLAUDE_SKILL_DIR\}\/[^`]*)`/g))
      if (!/never[;,]? (`[^`]*`[;,]? )*$/i.test(body.slice(Math.max(0, m.index - 40), m.index))) for (const c of m[1].split(/\s*&&\s*/).map((x) => unquote(x.trim())))
        if (!rules.some((r) => hit(r, c)) && !grants.some((g) => hit(g, c)))
          f3(p, `format: ${p} runs '${c}', which allowed-tools does not cover`);
    if (!/^# \S/m.test(body)) f3(p, `format: ${p} has no # Title`);
    if (!body.includes('Run: $ARGUMENTS')) f3(p, `format: ${p} has no 'Run: $ARGUMENTS'`);
    const hs = [...body.matchAll(/^## (\S+)/gm)].map((m) => m[1]);
    const idx = ['Rules', 'Steps', 'Output', 'Example'].map((h) => [h, hs.indexOf(h)]);
    for (const [h, i] of idx) if (i < 0) f3(p, `format: ${p} has no ## ${h}`);
    const pos = idx.map(([, i]) => i).filter((i) => i >= 0);
    if (pos.some((v, i) => i && v < pos[i - 1])) f3(p, `format: ${p} sections must be Rules, Steps, Output, Example in order`);
    const wf = body.match(/^## Workflow\n([\s\S]*?)(?=^## )/m);
    if (wf && !/^- \[ \] /m.test(wf[1])) f3(p, `format: ${p} ## Workflow has no '- [ ]' checklist`);
    const n = body.split('\n').length;
    if (n >= 500) f3(p, `format: ${p} body is ${n} lines (max 499)`);
    const tok = Math.round(body.length / 4);
    if (tok > 5500) f3(p, `format: ${p} body is about ${tok} tokens (max about 5k)`);
    // 'feature' as the work type, written (feature, or `feature`, is allowed.
    if (/\bfeatures?\b/i.test(body.replace(/\(feature\b|`feature`/g, ''))) f3(p, `format: ${p} says 'feature'; the word is 'lane'`);
  } else {
    for (const k of ['name', 'description', 'tools']) if (!fm[k]) f3(p, `format: agent ${p} has no ${k}`);
    if (fm.name && fm.name !== p) f3(p, `format: agent ${p} name is '${fm.name}', must match the file`);
  }
  if (/\bTODO\b/.test(t)) f3(p, `format: ${p} has a TODO`);
  if (/\bD\d+\b/.test(body)) f3(p, `format: ${p} has a D-label`);
  common(p, body);
  if (/not built yet|#\d+\b|\b20\d\d-\d\d-\d\d\b/i.test(body))
    f3(p, `format: ${p} has time-sensitive text (a date, an issue number or 'not built yet')`);
  for (const m of body.matchAll(/\bS(\d+)\b/g))
    if (!decisions.includes(`## S${m[1]}`)) f3(p, `format: ${p} names S${m[1]}, not in decisions.md`);
  if (/[A-Za-z0-9_]\\[A-Za-z0-9_]/.test(body)) f3(p, `format: ${p} has a backslash path`);
  if (SECRET.test(t)) f3(p, `format: ${p} looks like it holds a secret`);
  for (const m of t.matchAll(/https?:\/\/([^/\s)`>"']+)/g))
    if (!HOSTS.includes(m[1])) f3(p, `format: ${p} has a URL outside the allowlist: ${m[1]}`);
  for (const z of zis(fm.description || '')) if (!SKILLS.includes(z)) f3(p, `format: ${p} description names ${z}`);
}

// ---- 4 commands
const lane = read('kit/scripts/lane.js');
// lane.js registers commands as addParser('<cmd>') and as a.cmd === '<cmd>' (loop-built parsers).
const known = new Set([...lane.matchAll(/addParser\('([a-z-]+)'|a\.cmd === '([a-z-]+)'/g)]
  .map((m) => m[1] || m[2]));
const cmds = (t) => {
  const out = new Set();
  for (const m of t.matchAll(/kit lane ([a-z][a-z-]*)([^`\n]*)/g)) {
    out.add(m[1]);
    // --repo is optional: lane.js resolves any path, a lane worktree included, to the main
    // checkout before every command (mainCheckout, lane.js).
    for (const fl of m[2].matchAll(/(?:^|\s)(--[a-z][a-z-]*)/g))
      if (fl[1] !== '--repo') out.add(`${m[1]} ${fl[1]}`);
  }
  return out;
};
const nowText = [...SKILLS, ...AGENTS].map((p) => read(fileOf(p))).join('\n');
const have = cmds(nowText);
const fut = read(`${D}/future.md`);
const futHas = (c) => fut.includes(`kit lane ${c}`);
const mb = tryGit('merge-base', 'HEAD', 'origin/main') || tryGit('merge-base', 'HEAD', 'main');
const oldPieces = [...SKILLS.map((p) => [p, p]), ...AGENTS.map((p) => [p, p]),
  ...Object.entries(ABSORBED)];
for (const [src, owner] of oldPieces) {
  if (!closed.has(owner)) continue;
  const f = SKILLS.includes(src) || ABSORBED[src] ? `kit/skills/${src}/SKILL.md` : `kit/agents/${src}.md`;
  const old = mb ? tryGit('show', `${mb}:${f}`) : '';
  for (const c of cmds(old)) if (!have.has(c) && !futHas(c))
    fail(4, `commands: 'kit lane ${c}' from ${src} is in no piece and not in future.md`);
}
for (const c of have) { const cmd = c.split(' ')[0]; if (!known.has(cmd)) fail(4, `commands: 'kit lane ${cmd}' is not registered in lane.js`); }

// ---- 5 future
const STOP = new Set(['the', 'an', 'a', 'each', 'any', 'every', 'that', 'this', 'one', 'same',
  'fresh', 'new', 'second', 'first', 'other', 'its', 'no', 'which', 'stage', 'next', 'right',
  'own', 'lane', 'its', 'that']);
for (const p of inScope) {
  const t = read(fileOf(p));
  for (const z of zis(t)) if (!fs.existsSync(`kit/skills/${z}/SKILL.md`) && !fut.includes(z))
    fail(5, `future: ${p} names ${z}, which does not exist and is not in future.md`);
  for (const m of t.matchAll(/\bkit\/[A-Za-z0-9_./-]*[A-Za-z0-9_]/g)) {
    const k = m[0];
    if (/[*<]/.test(t.slice(m.index, m.index + k.length + 1))) continue;
    if (!fs.existsSync(k) && !fut.includes(k)) fail(5, `future: ${p} names ${k}, which does not exist and is not in future.md`);
  }
  for (const m of t.matchAll(/\b([a-z][a-z-]*) agent\b/g)) {
    const n = m[1];
    if (STOP.has(n) || n.endsWith('s')) continue;
    if (!fs.existsSync(`kit/agents/${n}.md`) && !fut.includes(n))
      fail(5, `future: ${p} names the ${n} agent, which does not exist and is not in future.md`);
  }
}

// ---- 6 architecture (the kit's code tests run once, at the end, not here)
const a = spawnSync('npm', ['run', '-s', 'architecture:check'], { encoding: 'utf8' });
if (a.status !== 0) fail(6, `architecture: npm run architecture:check failed:\n${(a.stdout + a.stderr).trim()}`);

// ---- report
if (notYet.length) console.log(`not yet rewritten: ${notYet.join(', ')}`);
if (todos.length) console.log([...new Set(todos)].join('\n'));
if (fails.length) { console.error([...new Set(fails)].join('\n')); process.exit(1); }
console.log(`check: OK (${staged ? 'staged' : `${base.slice(0, 7)}..HEAD`}; in scope: ${inScope.join(', ') || 'none'})`);
