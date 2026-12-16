#!/usr/bin/env node
// PreToolUse on Bash: block destructive and policy-violating commands. Exit 2 blocks.
//
// Blocked everywhere:
//   git push --force / -f, git push to main/master, git reset --hard, git clean -f, git checkout -- . ,
//   rm -rf on anything outside /tmp or the worktree, sudo, curl|sh / wget|sh, --no-verify,
//   writes into .claude/ or .github/workflows via redirection, sed -i, tee, cp, mv,
//   chmod/chown on .claude/hooks, printing secrets (cat .env), git commit when staged files match secret patterns,
//   merging a PR directly (gh pr merge, gh api PUT …/merge, GraphQL mergePullRequest): lane.js merge waits for CI,
//   an approving review (gh pr review --approve / -a) and the API forms of reviews, branch merges, branch protection and
//   rulesets (the floor's deny rules name the same, hardening plan Step 2),
//   writing the approved platform rules or their locks through the shell (platform.js PROTECTED), and git commit while
//   the code breaks an approved platform rule,
//   and the owner's decisions through `kit` (merge, resume-all, bootstrap, platform approve) in any form the permission ask rule misses.
// From a lane agent (a subagent, or a lane started by `kit lane launch`): the kit commands a lane never runs (advance,
//   gate, start, merge, ...; kit/hooks/settings.lane.json deny), which the orchestrator in the main session keeps.
// In a lane additionally: git worktree remove/prune, git branch -D, checkout/switch to another branch.
// In a lane, a call that is let through has the worktree's state recorded first, so post-edit-check can tell what the
// call itself changed (shell_changes.js).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as K from './kitlib.js';
import * as P from './platform.js';
import { recordBefore } from './shell_changes.js';

// The patterns were written for Python's re, where \s and \b are Unicode-aware; JS's are not, so they are spelled out.
const WS = '\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const S = `[${WS}]`; // \s
const B = '(?<![\\p{L}\\p{N}_])'; // \b before a word character
const E = '(?![\\p{L}\\p{N}_])'; // \b after a word character

const rule = (pattern, why) => [new RegExp(pattern, 'u'), why];

export const RULES = [
  rule(`${B}git${S}+push${E}[^|;&]*${S}(--force|-f|--force-with-lease)${E}`, 'force push'),
  rule(`${B}git${S}+push${E}[^|;&]*${S}(origin${S}+)?(main|master)${E}`, 'direct push to main; open a PR'),
  rule(`${B}git${S}+reset${S}+--hard${E}`, 'git reset --hard discards work'),
  rule(`${B}git${S}+clean${S}+-[a-zA-Z]*f`, 'git clean -f deletes untracked files'),
  rule(`${B}git${S}+checkout${S}+--${S}+\\.`, 'git checkout -- . discards all changes'),
  rule(`${B}git${S}+(commit|push|merge|rebase)${E}[^|;&]*--no-verify`, '--no-verify skips hooks'),
  // Merging goes through `lane.js merge`, which waits for every required check (#68). Anchored at the start of a
  // command (line start, after ; & | ( or $( ), so the words inside a quoted PR or issue body do not match.
  rule(`(?:^|[\n;&|(]|\\$\\()${S}*gh${S}+pr${S}+merge${E}`, 'merging a PR directly; run kit lane merge <slug> --by <name>, which waits for CI to pass'),
  rule(`(?:^|[\n;&|(]|\\$\\()${S}*gh${S}+api${E}(?=[^|;&\n]*(?:-X${S}*|--method[=${WS}]${S}*)PUT${E})(?=[^|;&\n]*pulls/[^/${WS}]+/merge${E})`, 'merging a PR through the API; run kit lane merge <slug> --by <name>, which waits for CI to pass'),
  rule(`(?:^|[\n;&|(]|\\$\\()${S}*gh${S}+api${S}+graphql${E}[^|;&]*mergePullRequest`, 'merging a PR through GraphQL; run kit lane merge <slug> --by <name>, which waits for CI to pass'),
  // No agent approves a PR or changes what protects main: the owner's yes is the ask prompt on kit lane merge (0016 E.10)
  rule(`(?:^|[\n;&|(]|\\$\\()${S}*gh${S}+pr${S}+review${E}[^|;&\n]*${S}(--approve|-a)${E}`, 'approving a pull request; no agent approves: the owner says yes to the merge itself (kit lane merge asks them)'),
  rule(`(?:^|[\n;&|(]|\\$\\()${S}*gh${S}+api${E}(?=[^|;&\n]*(?:pulls/[^/${WS}]+/reviews|repos/[^${WS}]*/merges${E}|branches/[^${WS}]*/protection|rulesets))`, 'a review, a branch merge, or branch protection or rulesets through the API; these are the owner\'s, and merging is kit lane merge'),
  rule(`(?:^|[\n;&|(]|\\$\\()${S}*gh${S}+api${S}+graphql${E}[^|;&]*(?:PullRequestReview|enablePullRequestAutoMerge|mergeBranch|BranchProtectionRule|RepositoryRuleset)`, 'a review, a merge, or branch protection or rulesets through GraphQL; these are the owner\'s, and merging is kit lane merge'),
  rule(`${B}sudo${E}`, 'sudo'),
  rule(`${B}(curl|wget)${E}[^|;&]*\\|${S}*(ba|z|da)?sh${E}`, 'piping a download into a shell'),
  rule(`(>|>>|${B}tee${E}|${B}sed${S}+-i|${B}cp${E}|${B}mv${E})[^|;&]*\\.claude/`, 'writing into .claude/ (kit configuration)'),
  rule(`(>|>>|${B}tee${E}|${B}sed${S}+-i|${B}cp${E}|${B}mv${E})[^|;&]*\\.github/workflows`, 'writing into CI configuration'),
  rule(`${B}ch(mod|own)${E}[^|;&]*\\.claude/`, 'changing permissions on kit hooks'),
  rule(`${B}(cat|less|more|head|tail|bat|grep|rg)${E}[^|;&]*(\\.env${E}|\\.env\\.|\\.pem${E}|id_rsa|\\.aws/credentials|\\.netrc)`, 'printing a secrets file'),
  rule(`${B}(printenv|env)${S}*$`, 'dumping the environment (may contain secrets)'),
  rule(`${B}echo${S}+\\$\\{?[A-Z_]*(KEY|TOKEN|SECRET|PASSWORD)`, 'echoing a secret variable'),
];
// A test file named as a shell write's target: `x.test.ts`, `x.spec.js`, `x_test.go`, `test_x.py`, or a path under
// tests/, test/ or __tests__/ (#146 O1).
const PATH_CH = `[^${WS}|;&'"]`;
const TEST_PATH = `(?:${PATH_CH}*(?:\\.(?:test|spec)\\.[a-z]+|_test\\.(?:go|py|rb|rs))|(?:${PATH_CH}*/)?(?:test_${PATH_CH}+\\.py|(?:tests?|__tests__)/${PATH_CH}+))`;
const SHELL_TEST_WRITE = 'writing a test file through the shell; use the Edit or Write tool, where the read, scope and test-weakening checks run';
export const LANE_RULES = [
  // in a lane a test file changes only through Edit/Write (#146 O1): the kit-test reviewer appended its test with
  // `cat >> app.test.mjs`, so guard-edit's read-before-edit and scope checks never saw it
  rule(`(?<![0-9&])>>?${S}*['"]?${TEST_PATH}`, SHELL_TEST_WRITE),
  rule(`${B}tee${E}(?:${S}+-[a-z]+)*${S}+['"]?${TEST_PATH}`, SHELL_TEST_WRITE),
  rule(`${B}sed${S}+-i[^|;&\n]*${S}['"]?${TEST_PATH}`, SHELL_TEST_WRITE),
  rule(`${B}git${S}+worktree${S}+(remove|prune)${E}`, 'removing worktrees from inside a lane'),
  rule(`${B}git${S}+(checkout|switch)${S}+(?!-b${E})(?!--${S})[A-Za-z0-9._/-]+${S}*$`, 'switching branches inside a lane; each lane stays on its branch'),
];
export const RM_RF = new RegExp(`${B}rm${S}+(-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*)${S}+([^\\n]+)`, 'gu');
export const SECRET_CONTENT = /(AKIA[0-9A-Z]{16}|sk_live_[0-9a-zA-Z]{10,}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|ghp_[0-9A-Za-z]{20,}|xox[baprs]-[0-9A-Za-z-]{10,}|AIza[0-9A-Za-z_-]{30,})/;
export const GIT_COMMIT = new RegExp(`${B}git${S}+commit${E}`, 'u');
/**
 * Fetching by hand. KIT-SPEC 10.1 denies curl and wget "unless the spec declares network access", and that
 * condition is why the rule lives here and not in permissions.deny: a deny rule is unconditional, and it beats an
 * allow rule, a hook's "allow" and every permission mode, so a project-level entry would also refuse the lane whose
 * spec does declare a domain. Claude Code's own docs point at a PreToolUse hook for exactly this, and note that a
 * text rule is not a boundary around a program anyway: `/usr/bin/curl` and `sh -c 'curl …'` do not match it
 * [docs: https://code.claude.com/docs/en/permissions.md @ 2026-11-13]. The boundary is the sandbox's network
 * allowlist, which is built from the same declaration (sandbox.js sandboxConfig); this rule makes the lane's intent
 * reviewable and keeps the two from disagreeing.
 */
export const FETCH = new RegExp(`${B}(curl|wget)${E}`, 'u');
export const URL_IN = /(?:https?:\/\/|\/\/)([A-Za-z0-9._-]+\.[A-Za-z]{2,})/gu;

/** The reason a fetch must not run in this lane, or null when every host it names is declared. */
/**
 * The simple commands of a shell line, each a list of words `{ value, raw, start, end }` (offsets into `line`), split
 * on `; & | ( )`, and newlines outside quotes (a backtick stays in its word, so it is never plain). Quotes and backslashes are removed from `value` and kept in
 * `raw`. Redirections (`>f`, `2>&1`, `<f`) are dropped with their target. `cont` marks a command continued over a
 * backslash-newline. Command substitutions inside double quotes are not split here; `substitutionBodies` finds them.
 */
export function shellCommands(line) {
  const cmds = [];
  let words = [];
  let cont = false;
  let cur = null;
  let q = null;
  let redirect = false;
  const word = (i) => (cur = cur ?? { value: '', raw: '', start: i, end: i });
  const endWord = () => {
    if (cur !== null && !redirect) words.push(cur);
    else if (cur !== null) redirect = false;
    cur = null;
  };
  const endCmd = () => {
    endWord();
    redirect = false;
    if (words.length) cmds.push(Object.assign(words, { cont }));
    words = [];
    cont = false;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      cur.raw += c;
      cur.end = i + 1;
      if (c === q) q = null;
      else if (c === '\\' && q === '"' && i + 1 < line.length) (cur.value += line[++i]), (cur.raw += line[i]), (cur.end = i + 1);
      else cur.value += c;
      continue;
    }
    if (c === '\\' && line[i + 1] === '\n') {
      endWord();
      cont = true;
      i++;
      continue;
    }
    if (c === "'" || c === '"') {
      word(i);
      cur.raw += c;
      cur.end = i + 1;
      q = c;
      continue;
    }
    if (c === '\\' && i + 1 < line.length) {
      word(i);
      cur.raw += c + line[i + 1];
      cur.value += line[++i];
      cur.end = i + 1;
      continue;
    }
    if (c === '>' || c === '<') {
      if (cur !== null && /^\d+$/.test(cur.raw)) cur = null; // the fd of `2>`
      endWord();
      while ('<>&|'.includes(line[i + 1] ?? 'x') && line[i + 1] !== undefined) i++;
      redirect = true;
      continue;
    }
    if (';&|\n()'.includes(c)) {
      endCmd();
      continue;
    }
    if (/\s/.test(c)) {
      endWord();
      continue;
    }
    word(i);
    cur.raw += c;
    cur.value += c;
    cur.end = i + 1;
  }
  endCmd();
  return cmds;
}

/** The bodies of every `$(…)` and `` `…` `` in a line, outside single quotes (inside double quotes too). */
export function substitutionBodies(line) {
  const out = [];
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && q !== "'") { i++; continue; }
    if (q === "'") { if (c === "'") q = null; continue; }
    if (c === "'" && !q) { q = "'"; continue; }
    if (c === '"') { q = q ? null : '"'; continue; }
    if (c === '`') {
      let j = i + 1;
      while (j < line.length && line[j] !== '`') j += line[j] === '\\' ? 2 : 1;
      out.push(line.slice(i + 1, j));
      i = j;
      continue;
    }
    if (c === '$' && line[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      let sq = false;
      for (; j < line.length && depth; j++) {
        if (line[j] === "'") sq = !sq;
        else if (!sq && line[j] === '\\') j++;
        else if (!sq && line[j] === '(') depth++;
        else if (!sq && line[j] === ')') depth--;
      }
      out.push(line.slice(i + 2, depth ? j : j - 1));
      i = (depth ? j : j - 1);
    }
  }
  return out;
}

/** The here-doc delimiters a line opens: `<<` outside quotes, comments and `((…))`, and not part of `<<<`. */
function heredocDelims(text) {
  const out = [];
  let q = null;
  let arith = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '\\' && q === '"') i++;
      else if (c === q) q = null;
      continue;
    }
    if (c === '\\') { i++; continue; }
    if (c === "'" || c === '"') { q = c; continue; }
    if (c === '#' && (i === 0 || /\s/.test(text[i - 1]))) break;
    if (c === '(' && text[i + 1] === '(') { arith++; i++; continue; }
    if (c === ')' && text[i + 1] === ')' && arith) { arith--; i++; continue; }
    if (c === '<' && text[i + 1] === '<' && text[i + 2] !== '<' && text[i - 1] !== '<' && !arith) {
      const m = /^<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(text.slice(i));
      if (m) { out.push(m[2]); i += m[0].length - 1; }
    }
  }
  return out;
}

/**
 * The line with each here-doc's body removed (text such as a commit message, not commands; a known miss when one is
 * fed to a shell). A body is removed only when its closing delimiter is found; otherwise every line is kept.
 */
export function withoutHeredocBodies(line) {
  const lines = line.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    for (const d of heredocDelims(lines[i])) {
      let j = i + 1;
      while (j < lines.length && lines[j].replace(/^\t+/, '') !== d) j++;
      if (j >= lines.length) continue; // no closing line: keep the rest as commands
      out.push(lines[j]);
      i = j;
    }
  }
  return out.join('\n');
}

// what may stand before the program in a simple command: assignments, the wrappers Claude Code strips (and env/exec),
// their options and the plain values those options take
const BEFORE_PROGRAM = /^(!|\{|if|then|else|elif|do|while|until|[A-Za-z_][A-Za-z0-9_]*=.*|timeout|time|nice|nohup|stdbuf|command|builtin|noglob|xargs|env|exec|-.*|[0-9.]+[smhd]?|[A-Z]+)$/;
const DECISIONS = [['bootstrap'], ['lane', 'merge'], ['lane', 'resume-all'], ['lane', 'signoff'], ['lane', 'resolve'], ['platform', 'approve']];

/**
 * Why a line runs a kit command in a form Claude Code's ask rules (`Bash(kit lane merge *)`, …) might not match, or
 * null. `kit` counts only where it is the program of a simple command (after assignments and wrappers), in the line
 * or in any command substitution. Such a command must name its script, and for `lane` its subcommand, as plain
 * lowercase words; an owner's decision must be written exactly `kit lane merge` (single spaces, nothing between; what follows is the
 * ask rule's `*`); it
 * must not run through xargs or continue over a backslash-newline. A guardrail for common forms: the shell is parsed only
 * approximately (comments, here-docs, `$'…'`, `&>` and `xargs -I` are known misses); the ask rule and your prompt are the
 * control, and the container (Step 8) is the wall.
 */
export function kitDecisionDisguised(line, depth = 0) {
  line = withoutHeredocBodies(line);
  for (const words of shellCommands(line)) {
    const v = words.map((w) => w.value);
    if (v.some((w, i) => path.basename(w) === 'platform.js' && v[i + 1] === 'approve')) return "the owner's decision (kit platform approve) run through its script; write it plainly as `kit platform approve …`";
    const sh = v.findIndex((w) => /^(?:.*\/)?(?:ba|z|da)?sh$/.test(w));
    const c = sh >= 0 && v.slice(0, sh).every((w) => BEFORE_PROGRAM.test(w)) ? v.findIndex((w, i) => i > sh && /^-[a-z]*c$/.test(w)) : -1;
    if (c >= 0 && laneDeniedKit(v[c + 1] ?? '', [['platform', 'approve']])) return "the owner's decision (kit platform approve) run inside another shell; write it plainly as `kit platform approve …`";
    const k = words.findIndex((w, i) => (w.value === 'kit' || w.raw === 'kit') && words.slice(0, i).every((x) => BEFORE_PROGRAM.test(x.value)));
    if (k < 0) continue;
    const plainWord = (w, re) => w !== undefined && w.raw === w.value && re.test(w.value);
    if (words.slice(0, k).some((w) => w.value === 'xargs')) return 'running kit through xargs (its arguments are not visible to the permission prompt); run the kit command directly';
    const [kitWord, script, sub] = [words[k], words[k + 1], words[k + 2]];
    if (kitWord.raw !== 'kit') return `the kit command written in a quoted or escaped form (${kitWord.raw}); write it plainly as \`kit <script> …\``;
    if (words.cont) return 'a kit command continued over a backslash-newline; write it on one line';
    if (script === undefined || (script.raw === script.value && /^(-h|--help)$/.test(script.value))) continue;
    if (script.raw === script.value && /^[a-z0-9_-]+$/.test(script.value) && script.value.includes('-')) return `kit script names use _ not - (${script.value}); run \`kit ${script.value.replace(/-/g, '_')} …\``;
    if (!plainWord(script, /^[a-z0-9_]+$/)) return `a kit script name written in a computed or quoted form (${script.raw}); write it plainly as \`kit <script> …\``;
    // `kit lane --help` / `-h` asks for the usage, not a subcommand (#144: the tester was refused it and read kit
    // internals instead); `kit lane check --help` already passes, since the subcommand word is plain
    if (script.value === 'lane' && sub !== undefined && plainWord(sub, /^(-h|--help)$/)) continue;
    if (script.value === 'lane' && sub !== undefined && !plainWord(sub, /^[a-z][a-z0-9-]*$/)) return `a kit lane subcommand written in a computed or quoted form (${sub.raw}); write it plainly as \`kit lane <subcommand> …\``;
    if (script.value === 'platform' && sub !== undefined && !plainWord(sub, /^(-h|--help|[a-z][a-z0-9-]*)$/)) return `a kit platform subcommand written in a computed or quoted form (${sub.raw}); write it plainly as \`kit platform <subcommand> …\``;
    const decision = DECISIONS.find((d) => d.every((x, i) => words[k + 1 + i]?.value === x));
    if (decision) {
      const want = ['kit', ...decision].join(' ');
      if (line.slice(kitWord.start, words[k + decision.length].end) !== want) return `the owner's decision (${want}) written with extra spacing or text between its words; write it plainly as \`${want} …\``;
    }
  }
  if (depth < 4) for (const body of substitutionBodies(line)) {
    const why = kitDecisionDisguised(body, depth + 1);
    if (why) return why;
  }
  return null;
}

/**
 * The kit commands a lane never runs, as word lists (`['lane', 'advance']`, `['bootstrap']`), read from the deny list
 * of the per-run grants (kit/hooks/settings.lane.json), so the guard and the permission rules name the same commands.
 */
export function laneDeniedCommands() {
  const g = JSON.parse(fs.readFileSync(path.join(K.KIT_DIR, 'hooks', 'settings.lane.json'), 'utf8'));
  return g.deny.map((r) => /^Bash\(kit ([a-z0-9_ -]+?) \*\)$/.exec(r)?.[1]).filter(Boolean).map((s) => s.split(' '));
}

/**
 * The kit command a lane agent may not run that this line runs (`kit lane advance`), or null: the stage moves, the
 * gate, starting, scoping, finishing or merging a lane and the owner's other decisions belong to the orchestrator
 * (hardening plan Step 2, 0016 E.4). Words are read as the shell reads them (quotes removed, `--` skipped), in every
 * command of the line and in `$(…)`, so `kit lane 'advance'` counts; `kit` counts only as a command's program. A
 * guardrail: the shell is parsed only approximately (kitDecisionDisguised lists the known misses).
 */
export function laneDeniedKit(line, denied = laneDeniedCommands(), depth = 0) {
  line = withoutHeredocBodies(line);
  for (const words of shellCommands(line)) {
    const k = words.findIndex((w, i) => (w.value === 'kit' || w.raw === 'kit') && words.slice(0, i).every((x) => BEFORE_PROGRAM.test(x.value)));
    if (k < 0) continue;
    const rest = words.slice(k + 1).map((w) => w.value).filter((v) => v !== '--');
    const hit = denied.find((d) => d.every((x, i) => rest[i] === x));
    if (hit) return ['kit', ...hit].join(' ');
  }
  if (depth < 4) for (const body of substitutionBodies(line)) {
    const hit = laneDeniedKit(body, denied, depth + 1);
    if (hit) return hit;
  }
  return null;
}

/** Whether a Bash call comes from a lane agent: a subagent (its calls carry agent_id) or a launched lane (KIT_LANE). */
export function fromLaneAgent(d, env = process.env) {
  return (typeof d.agent_id === 'string' && d.agent_id !== '') || (typeof env.KIT_LANE === 'string' && env.KIT_LANE !== '');
}

export function fetchOk(cmd, specPath) {
  if (!FETCH.test(cmd)) return null;
  const declared = K.specNetwork(specPath);
  if (declared.includes('*')) return null;
  const hosts = [...new Set([...cmd.matchAll(URL_IN)].map((m) => m[1].toLowerCase()))];
  if (!hosts.length) return 'fetching with curl/wget; the spec must declare the host under `## Network`';
  const undeclared = hosts.filter((h) => !declared.includes(h));
  if (!undeclared.length) return null;
  return `fetching ${undeclared.join(', ')}; the lane's spec declares ${declared.length ? declared.join(', ') : 'no network access'}`;
}
const WHITESPACE = new RegExp(`${S}+`, 'u');

const inside = (p, root) => p === root || p.startsWith(root.endsWith('/') ? root : root + '/');

/** The reason when an `rm -rf` in `cmd` targets something that must not be deleted, else null. */
/**
 * Why a branch deletion must not run, or null (#145). Refused: any `git branch -d/-D/--delete` run inside a lane's
 * worktree; deleting an open lane's `wt/<slug>`; and a forced delete (`-D`) of a branch whose changes are not all on
 * the base (kit.branchOnBase; a squash-merged branch is not an ancestor, so git's own -d check cannot say). In the
 * main checkout a merged branch may be deleted while a lane is open elsewhere, and the words `git branch -D` inside
 * another command's quoted argument (an issue body, a commit message) are not a command.
 */
export function branchDeleteProblem(cmd, root, cwd, lane) {
  for (const words of shellCommands(withoutHeredocBodies(cmd))) {
    const v = words.map((w) => w.value);
    const g = v.findIndex((w, i) => w === 'git' && v.slice(0, i).every((x) => BEFORE_PROGRAM.test(x)));
    if (g < 0 || v[g + 1] !== 'branch') continue;
    const args = v.slice(g + 2);
    const del = args.find((a) => /^(-d|-D|--delete)$/.test(a) || /^-[a-zA-Z]*[dD][a-zA-Z]*$/.test(a));
    if (!del) continue;
    const force = args.some((a) => a === '-D' || a === '--force' || /^-[a-zA-Z]*D[a-zA-Z]*$/.test(a) || (/^-[a-zA-Z]*f[a-zA-Z]*$/.test(a)));
    const rel = lane ? path.relative(K.realResolve(lane.root), K.realResolve(cwd)) : '..';
    if (lane && !(rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel))) return 'deleting branches from inside a lane';
    const targets = args.filter((a) => !a.startsWith('-'));
    const open = new Set(K.activeLanes(root).map((l) => `wt/${l.slug}`));
    const base = K.resolvableBase(root, K.loadKitJson(root)?.default_branch || 'main');
    for (const t of targets) {
      if (open.has(t)) return `deleting ${t}, the branch of an open lane; kit lane finish removes it when the lane is done`;
      if (force && !(base && K.branchOnBase(root, t, base))) return `force-deleting ${t}, whose changes are not all on ${base ?? 'the base'}; merge it first, or delete it by hand if it is really unwanted`;
    }
  }
  return null;
}

/** The simple commands of a line with the folder each runs in, following plain `cd` words; `$(…)` bodies included. */
function placedCommands(line, cwd, depth = 0) {
  const out = [];
  const text = withoutHeredocBodies(line);
  let dir = cwd;
  for (const words of shellCommands(text)) {
    const v = words.map((w) => w.value);
    const at = v.findIndex((w) => !BEFORE_PROGRAM.test(w));
    if (at < 0) continue;
    if (v[at] === 'cd') { if (v[at + 1]) dir = path.resolve(dir, v[at + 1]); continue; }
    out.push({ dir, program: path.basename(v[at]), args: v.slice(at + 1) });
  }
  if (depth < 4) for (const body of substitutionBodies(text)) out.push(...placedCommands(body, cwd, depth + 1));
  return out;
}

const REDIRECT_TARGET = new RegExp(`>>?\\|?${S}*(?:"([^"]+)"|'([^']+)'|([^${WS}|;&<>()'"]+))`, 'gu');

/**
 * Why a line writes one of the files only `kit platform` writes (platform.js PROTECTED), or null: a redirection onto
 * it, or tee, sed -i, perl -i, cp, mv, rm, ln, install, truncate, dd, git rm or git mv that names it, its folder or
 * the folder it would land in. Reading one, or copying it elsewhere (the draft starts as a copy), stays allowed. A
 * guardrail for the plain forms: a script that writes the file is not seen; CI compares the rules with their lock.
 */
export function platformWrite(cmd, cwd, depth = 0) {
  const top = (dir) => K.realResolve(K.projectRoot(dir));
  const hit = (dir, arg, { folder = false } = {}) => {
    const target = K.realResolve(path.resolve(dir, arg)).toLowerCase();
    return P.PROTECTED.find((f) => {
      const file = path.join(top(dir), f).toLowerCase();
      return target === file || (folder && inside(file, target));
    });
  };
  const said = (f) => `writing ${f}, which only kit platform writes; change a rule through /zi-platform`;
  const text = withoutHeredocBodies(cmd);
  const placed = placedCommands(cmd, cwd);
  const dirs = [...new Set([cwd, ...placed.map((c) => c.dir)])];
  // a `>` inside quotes (a commit message, a pull request body) is text, not a redirection
  const bareText = text.replace(/\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'[^']*'/g, (s) => ' '.repeat(s.length));
  for (const m of text.matchAll(REDIRECT_TARGET)) {
    if (bareText[m.index] !== '>') continue;
    for (const dir of dirs) {
      const f = hit(dir, m[1] ?? m[2] ?? m[3]);
      if (f) return said(f);
    }
  }
  for (let { dir, program, args } of placed) {
    if (/^(?:ba|z|da)?sh$/.test(program) && depth < 4) {
      const c = args.findIndex((a) => /^-[a-z]*c$/.test(a));
      const why = c >= 0 && args[c + 1] ? platformWrite(args[c + 1], dir, depth + 1) : null;
      if (why) return why;
    }
    if (program === 'git') {
      while (args[0] === '-C') { dir = path.resolve(dir, args[1] ?? '.'); args = args.slice(2); }
      if (args[0] !== 'rm' && args[0] !== 'mv') continue;
      [program, ...args] = args;
    }
    if (args[0] === '-t' || /^--target-directory=/.test(args[0] ?? '')) { // cp -t DIR FILE…
      args = args[0] === '-t' ? [...args.slice(2), args[1] ?? '.'] : [...args.slice(1), args[0].split('=')[1]];
    }
    if (['rm', 'mv'].includes(program)) args = args.flatMap((a) => (/[*?[]/.test(a) ? P.PROTECTED.filter((f) => K.fnmatch(path.join(top(dir), f), K.realResolve(path.resolve(dir, path.dirname(a))) + '/' + path.basename(a))).map((f) => path.join(top(dir), f)).concat(a) : [a]));
    const plain = args.filter((a) => !a.startsWith('-'));
    let targets = [];
    if (program === 'tee' || program === 'truncate') targets = plain;
    else if ((program === 'sed' || program === 'perl') && args.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) targets = plain;
    else if (program === 'dd') targets = args.filter((a) => a.startsWith('of=')).map((a) => a.slice(3));
    else if (program === 'rm' || program === 'mv') {
      for (const a of plain) { const f = hit(dir, a, { folder: true }); if (f && (program === 'rm' || a !== plain.at(-1))) return said(f); }
    }
    if (['cp', 'mv', 'ln', 'install'].includes(program) && plain.length > 1) {
      const to = plain.at(-1);
      targets = [to, ...plain.slice(0, -1).map((a) => path.join(to, path.basename(a)))];
    }
    for (const t of targets) { const f = hit(dir, t); if (f) return said(f); }
  }
  if (depth < 4) for (const body of substitutionBodies(text)) {
    const why = platformWrite(body, cwd, depth + 1);
    if (why) return why;
  }
  return null;
}

/** In a commit's files: every changed file git already tracks (`commit -a`, `add -u`). */
const TRACKED = Symbol('tracked');

/** The folders `git commit` runs in, in this line (`git -C <dir> commit`, `cd <dir> && git commit`), and its flags. */
export function gitCommits(cmd, cwd) {
  const out = [];
  // what `git add` earlier in the line stages: paths, TRACKED for every changed file git already knows, or null for
  // everything (also when the names are computed, so they cannot be read here)
  let added = [];
  const pathsIn = (words, at) => words.filter((a) => a !== '--' && !a.startsWith('-')).map((a) => path.resolve(at, a));
  const computed = (words) => words.some((a) => /[${}`]|^:/.test(a));
  for (const { dir, program, args } of placedCommands(cmd, cwd)) {
    if (program !== 'git') continue;
    let at = dir;
    let i = 0;
    for (; i < args.length && args[i].startsWith('-'); i++) {
      if (args[i] === '-C') at = path.resolve(at, args[++i] ?? '.');
      else if (args[i] === '-c' || args[i] === '--git-dir' || args[i] === '--work-tree') i++;
    }
    if (args[i] === 'add' || args[i] === 'stage') {
      const words = args.slice(i + 1);
      const paths = pathsIn(words, at);
      const known = words.some((a) => a === '--update' || /^-[a-zA-Z]*u/.test(a));
      if (computed(words) || (!paths.length && !known)) added = null; // `add -A docs` stages docs only
      else if (added) added = [...added, ...paths, ...(known && !paths.length ? [TRACKED] : [])];
    }
    if (args[i] !== 'commit') continue;
    let skips = false;
    let files = added;
    const named = []; // paths on the commit itself
    const rest = args.slice(i + 1);
    for (let j = 0; j < rest.length && rest[j] !== '--'; j++) {
      if (rest[j] === '--no-verify') skips = true;
      if (rest[j] === '--all') files &&= [...files, TRACKED];
      if (!rest[j].startsWith('-')) named.push(rest[j]);
      const short = /^-([a-zA-Z]+)/.exec(rest[j]);
      if (!short) { if (/^--(message|file|author|date|template|fixup|squash|reuse-message|reedit-message|trailer|cleanup)$/.test(rest[j])) j++; continue; }
      if (/^[^mFCctSu]*[ap]/.test(short[1])) files &&= [...files, TRACKED];
      const value = short[1].search(/[mFCctSu]/); // from here on the cluster is an option's value
      if ((value < 0 ? short[1] : short[1].slice(0, value)).includes('n')) skips = true;
      if (value >= 0 && value === short[1].length - 1 && /[mFCct]/.test(short[1][value])) j++;
    }
    if (rest.includes('--')) named.push(...rest.slice(rest.indexOf('--') + 1));
    if (computed(named)) files = null;
    else files &&= [...files, ...pathsIn(named, at)];
    out.push({ dir: at, moved: at !== cwd, skips, files });
  }
  return out;
}

/** Why a commit in `root` must wait: the approved platform rules were changed by hand, or the code breaks one. */
export function platformCommitProblem(root, files = null) {
  const broken = P.integrityProblems(root);
  if (broken.length) return `the approved platform rules do not match their lock: ${broken.join('; ')}`;
  let { violations } = P.checkCode(root);
  if (!violations.length) return null;
  if (files) {
    // only what this commit takes: the index, and the paths `git add` names in the same line
    const list = files.includes(TRACKED) ? ['ls-files', '-z'] : ['diff', '--cached', '--name-only', '-z'];
    const staged = new Set(gitText(list, root).split('\0'));
    const paths = files.filter((f) => f !== TRACKED);
    violations = violations.filter((v) => {
      const file = path.join(root, v.file);
      return staged.has(v.file) || !fs.existsSync(file) || paths.some((f) => inside(file, K.realResolve(f)) || (/[*?[]/.test(f) && K.fnmatch(file, f)));
    });
    if (!violations.length) return null;
  }
  const shown = violations.slice(0, 10).map(P.showHit);
  return `the code breaks an approved platform rule: ${shown.join('; ')}${violations.length > 10 ? `; and ${violations.length - 10} more` : ''}. Fix the code first, in a command of its own, then commit; a rule changes only through /zi-platform`;
}

export function rmTargetsOk(cmd, root, cwd) {
  for (const m of cmd.matchAll(RM_RF)) {
    for (let tok of m[2].split(WHITESPACE)) {
      if (tok === '' || tok.startsWith('-')) continue;
      tok = K.stripChars(tok, '\'"');
      if (['/', '~', '$HOME', '*', '.', '..'].includes(tok) || (tok.startsWith('/') && !tok.startsWith('/tmp'))) return `rm -rf ${tok}`;
      const target = path.isAbsolute(tok) ? tok : path.join(cwd, tok);
      // Only an explicit absolute /tmp path may be removed outside the project.
      if (!inside(K.realResolve(target), K.realResolve(root)) && !tok.startsWith('/tmp/')) return `rm -rf outside the project: ${tok}`;
      if (tok.startsWith('.git') || tok.startsWith('.claude') || tok.startsWith('docs')) return `rm -rf ${tok}`;
    }
  }
  return null;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
/** stdout of a git command as text; throws when git is missing or the output is not UTF-8 (such files are not scanned). */
function gitText(args, cwd) {
  const r = spawnSync('git', args, { cwd, timeout: 20000, maxBuffer: 1 << 28 });
  if (r.error) throw r.error;
  return utf8.decode(r.stdout);
}

export function stagedSecrets(cwd) {
  let names;
  try {
    names = gitText(['diff', '--cached', '--name-only'], cwd).split(/\s+/).filter(Boolean);
  } catch {
    return [];
  }
  // Path and content patterns: the kit's built-ins plus the floor's (KIT-SPEC 10.9); the project may add in kit.json, never remove.
  const pathPats = K.effectiveSecretPatterns(K.projectRoot(cwd));
  const nameOnly = pathPats.filter((p) => !p.includes('/'));
  const content = new RegExp(`${SECRET_CONTENT.source}|${K.credentialRegex().source}`);
  const hits = [];
  for (const n of names) {
    if (K.globMatch(n, pathPats) || K.globMatch(path.basename(n), nameOnly)) {
      hits.push(`${n} (secret-looking filename)`);
      continue;
    }
    try {
      if (content.test(gitText(['show', `:${n}`], cwd))) hits.push(`${n} (secret-looking content)`);
    } catch {
      // unreadable or binary: skipped
    }
  }
  return hits;
}

export function main() {
  const d = K.readHookInput();
  if (!d || Object.keys(d).length === 0) return 0;
  const cmd = d.tool_input?.command;
  if (typeof cmd !== 'string' || !cmd) return 0;
  const cwd = (typeof d.cwd === 'string' && d.cwd) || '.';
  const root = K.projectRoot(cwd);
  // kill switch (KIT-SPEC 10.13): a STOP flag in the lane's session or the project refuses every mutation
  if (K.isFile(path.join(cwd, '.claude', 'session', 'STOP')) || K.isFile(path.join(root, '.claude', 'STOP'))) {
    process.stderr.write(`guard-bash: the kill switch is set; no mutations until kit lane resume-all --by <name>\n`);
    return 2;
  }
  // A Bash call carries no file path, so a subagent -- which reports the main repo as cwd -- resolves only by
  // tier 3. Until it did, every lane rule below (the branch rules and the spec's network declaration) was off for
  // the tester, implementer and reviewer.
  //
  // Ambiguity is the one place here that does NOT fail closed, and the reason is in the rules themselves: they
  // only ADD restrictions, so with two open lanes and no worktree there is no lane whose rules apply, and blocking
  // every Bash call in a repository that is allowed two concurrent lanes by default would stop all work. The
  // residue is real and is recorded as an event: with 2+ open lanes a subagent's Bash runs under the project rules
  // alone. Closing it needs a session-to-lane record, which the kit does not keep.
  const r = K.laneForHook(d);
  const lane = r.lane;
  const events = lane ? lane.eventLogPath : path.join(root, '.claude', 'session', 'events.jsonl');
  if (r.via === 'ambiguous') {
    K.appendEvent(events, { event: 'lane_unresolved', tool: 'Bash', result: 'ok', summary: `${r.slugs.length} lanes open (${r.slugs.join(', ')}); lane rules not applied` });
  }

  const deny = (reason) => {
    K.appendEvent(events, { event: 'blocked', tool: 'Bash', command: [...cmd].slice(0, 200).join(''), result: 'blocked', summary: reason });
    return K.block(`guard-bash: blocked (${reason}).\nCommand: ${cmd}`);
  };

  for (const [re, why] of RULES) if (re.test(cmd)) return deny(why);
  const disguised = kitDecisionDisguised(cmd);
  if (disguised) return deny(disguised);
  // a lane agent never moves the stage, gates, starts or merges (hardening plan Step 2): the orchestrator does
  if (fromLaneAgent(d)) {
    const own = laneDeniedKit(cmd);
    if (own) return deny(`${own} from a lane agent; only the orchestrator (the main session, outside the lane) moves, gates, starts or merges a lane`);
  }
  if (lane) for (const [re, why] of LANE_RULES) if (re.test(cmd)) return deny(why);
  const platform = platformWrite(cmd, cwd);
  if (platform) return deny(platform);
  const branchDel = branchDeleteProblem(cmd, root, cwd, lane);
  if (branchDel) return deny(branchDel);
  const bad = rmTargetsOk(cmd, root, cwd);
  if (bad) return deny(bad);
  // A lane fetches only what its own spec declares. Outside a lane this rule has nothing to evaluate against -- the
  // condition KIT-SPEC 10.1 states is the lane's spec -- and a human's session in a bootstrapped repo is not a lane,
  // so their own curl is left alone. The other rules above are unconditional and apply to every session.
  if (lane) {
    const fetch = fetchOk(cmd, lane.specPath);
    if (fetch) return deny(fetch);
  }
  if (GIT_COMMIT.test(cmd)) {
    const hits = stagedSecrets(cwd);
    if (hits.length) return deny('staged files look like secrets: ' + hits.join('; '));
  }
  const commits = gitCommits(cmd, cwd);
  if (commits.some((c) => c.skips)) return deny('git commit -n / --no-verify skips hooks');
  // a subagent reports the main checkout as its folder, so in a lane the lane's own worktree is checked
  for (const c of commits) {
    const why = platformCommitProblem(K.realResolve(!c.moved && lane ? lane.root : K.projectRoot(c.dir)), c.files);
    if (why) return deny(why);
  }
  // The call goes ahead: record the lane's state for post-edit-check, which reports only what changed during the call
  // (shell_changes.js). Taken here because every session that runs Bash in a lane, from the project's settings or an
  // agent's frontmatter, registers this hook. A failure only costs post-edit-check its best baseline, so it never
  // blocks the command.
  try {
    recordBefore(d);
  } catch {
    // post-edit-check falls back to the lane's last known state
  }
  return 0;
}

if (K.isMain(import.meta.url)) K.runGuard('guard-bash', main);
