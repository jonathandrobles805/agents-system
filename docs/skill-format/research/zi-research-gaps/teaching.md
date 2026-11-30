# Gap: teaching the researcher to research well, and two agent defects

Read 2026-11-30 on `docs/skill-format`. Code cited as path:lines. Only this file edited.

## 0. What the code does today (evidence)

- The researcher's whole teaching is 2,647 characters (~660 tokens) of rules, with no example:
  `kit/agents/researcher.md:28-43`. The template adds ~300 tokens of comments, fetched on every
  spawn via `kit lane template research` (`kit/templates/research.md:11-16,22`).
- Agents cannot read `~/.claude/kit/` in an unattended session; that is why templates come from a
  command: "that folder is outside the project, so an unattended session (claude -p, nobody to
  approve) cannot read it" (`kit/scripts/lane.js:2235-2239`). So a bundled agent reference file
  cannot just be a path in the prompt.
- A lazy file passes the validator today. I wrote one (scratchpad, not committed) with
  `[verified: src/x.ts:1-3]` and no snippet, `[inferred: from F9]` with no F9,
  `[docs: https://example.com/api @ 2024-06-20]`, and a Recommendation citing no finding:
  `validate-docs: 1 file(s) valid`, exit 0. Why: the snippet check runs only `if (snippet)`
  (`kit/scripts/validate_docs.js:431-437`); inferred ids, Recommendation and Confidence are never
  checked against Findings (`validate_docs.js:470-493`). The test fixture itself breaks rule 5:
  its Recommendation cites no F-id and F4 infers "refunds" from an F1 about charges
  (`kit/scripts/tests/data/good-research.md`).
- The SubagentStop hook validates *every changed doc in the repo*, not the agent's own file:
  with no `tool_input.file_path` it sets `a.changed = true` (`validate_docs.js:853-869`), and
  `changedDocs` takes every modified or untracked `docs/**.md` (`kit/scripts/kitlib.js:1033-1047`).
  Run on this worktree right now, a researcher's stop gets **90 violations, exit 2**, all in
  `docs/skill-format/research/gpt-researcher/*.md`, files rule 4 forbids it to edit. Parallel researchers
  (`zi-research` step 3.3 spawns "all in one turn") block on each other's drafts the same way.
- `stop_hook_active` is never read (`validate_docs.js:838-896`); the done-check hook does
  (`kit/scripts/hook_done_check.js:14`).

## 1. Anthropic's guidance that applies

- "Level 3+: Resources | As needed | None until accessed"; "There's no context penalty for
  bundled content that isn't used" (platform.claude.com/docs/en/agents-and-tools/agent-skills/overview).
  Content needed on every run gains nothing from being deferred.
- Examples: "Examples convey the desired style and level of detail to Claude more clearly than
  descriptions alone" (…/agent-skills/best-practices, "Examples pattern").
- Feedback loop: "Run validator → fix errors → repeat. This pattern greatly improves output
  quality"; "Make validation scripts verbose with specific error messages … to help Claude fix
  issues" (best-practices, "Implement feedback loops", "Create verifiable intermediate outputs").
- Prefer scripts: "Prefer scripts for deterministic operations" (best-practices, "Runtime environment").
- Subagents: "The body becomes the system prompt"; "Subagents receive this system prompt plus
  basic environment details … not the Claude Code system prompt"; `skills:` preloads "The full
  skill content is injected, not only the description" (code.claude.com/docs/en/sub-agents).
  The page says nothing of supporting files for an agent: agents have no folder.
- SubagentStop input has `stop_hook_active`, `agent_id`, `agent_transcript_path` ("the
  subagent's own transcript"). The 8-continuation cap is stated under Stop, and "The count of
  consecutive continuations resets each time Claude calls a tool" (code.claude.com/docs/en/hooks).
  So a researcher that edits, stops, is blocked, edits again… never reaches the cap.

## 2. Teaching: where good/bad examples should live

| Option | Tokens per spawn | Friction | Verdict |
|---|---|---|---|
| A. 6-line example block inline in researcher.md | +~250 (system prompt, always) | none | **yes** |
| B. Separate reference via new `kit lane template research-examples` | +~400 when read, +1 tool call | the agent must decide to read it; every run needs it, so it always reads | no: deferral buys nothing |
| C. `skills:` preload of a research-evidence skill | same as A + a 10th skill in every session's listing | breaks "only the 9 skills" (checklist.md:89-90) | no |
| D. Examples in template comments | same as A | comments are copied into output files, then every planner read pays for them | no |
| E. Fix pattern in each validator message | 0 unless violated | none | **yes, with A** |

Recommendation: **A + E, no reference file.** A: needed every spawn, and "Claude copies examples
over rules" (checklist.md:65). E: teaches at the mistake, zero standing cost. Revisit B only for
conditional content (e.g. a library-version guide for library questions only).

Exact block for `researcher.md` (after "What counts as evidence"), ~1,000 characters:
```
## Examples
Good:
- F1. `charge` writes through the db layer [verified: src/payment.ts:3-5] `return this.db.charge(userId)`
- F2. express 4.18.2 `res.json` sets Content-Type [docs: https://expressjs.com/en/4x/api.html#res.json @ 4.18.2]
- F3. the hooks page has no SubagentStop cap [docs: https://code.claude.com/docs/en/hooks @ 2026-11-30]
- U1. Whether `Db.charge` is transactional [unknown] Resolve by: read src/db.ts and the charges migration
Bad (rejected):
- `[verified: src/payment.ts:1-200]` with no quote: from memory, or too wide to check.
- "Retries are safe [inferred: from F1]" when F1 says nothing about retries.
```
F3: unversioned docs pin the date read, as the kit already does (`hook_guard_read.js:5`);
researcher.md:32 says lockfile version only. Add: "no version: the date you read it".

E: rewrite messages as fix patterns, e.g. `citation-no-snippet: quote 4+ characters from those
lines after the tag: [verified: a.ts:3-5] \`return db.charge(id)\``.

## 3. Laziness: making it check twice

Prose ("double-check") is the weakest lever: paid every spawn, ignored silently. By enforceability:

**Validator rules, research only (deterministic, 0 tokens unless violated):**
1. `citation-no-snippet`: every `[verified: path:N-M]` in Findings carries a backtick snippet
   found in those lines. Makes the snippet check (`validate_docs.js:431-437`) mandatory. A model
   citing from memory now has to produce text the file contains.
2. `citation-too-wide`: a range over 60 lines (a snippet is found in almost any 400 lines, so the
   check is void). 60: one function or one config block; a claim spanning more is two findings.
   Not sure about the number; measure on existing research files first.
3. `inferred-unknown-id`: each id in `[inferred: from …]` is an earlier F-id in Findings.
4. `rests-on-nothing`: Confidence and Recommendation each name at least one existing F-id
   (researcher.md:41 rule 5, unenforced today).
5. `cmd-no-output`: the fenced block after `[verified: cmd]` has a `$ ` line and one more line
   (`checkCmdBlocks` only checks a fence exists, `validate_docs.js:450-468`).

**Transcript rule, hook mode only (`agent_transcript_path`):**
6. `not-read-this-session`: each cited path appears in a Read/Grep/Glob input or a Bash command
   in this agent's transcript; each `[docs: URL]` in a WebFetch `url` (fragment and trailing
   slash stripped); each `[verified: cmd]` command in a Bash `command`. This is the only check
   that actually forbids citing from memory. Exempt: finding lines identical to HEAD's copy, so
   a `reverify` spawn (zi-research step 3.3, "keep every other finding") need not re-read them.

Structural, no code: remove researcher.md:26 ("Read INDEX.md first … say so and stop"). The
skill already decides reuse with `kit lane index lookup` (zi-research step 2); the agent re-doing
it costs an INDEX read per spawn and offers it a fast exit.

Breaking it: (1)-(5) can be gamed by quoting a trivial snippet (`return`) or citing one line;
(6) closes that because the line had to be read. (6) depends on an undocumented JSONL shape
(`{"type":"assistant","message":{"content":[{"type":"tool_use","name","input"}]}}`); if the file
is missing or unparsable it must fail open with a stderr note, or a format change blocks every
agent. A WebFetch that redirects records the first URL; accept a match on host + path prefix.
Rules (1)-(2) also hit specs and reviews if added to shared `checkTaggedBullets`
(`validate_docs.js:373-395`, used at 592, 597): add them in `research()` only.

Recommendation: ship (1), (3), (4), (5) test-first; (2) after measuring; (6) second, as a warning
(`additionalContext`) for one eval round, then blocking. Each: a failing fixture in
`validate_docs.test.js`, e.g. the lazy file of section 0 must exit 2.

## 4. Defect (a): INDEX row contradiction

Evidence: rule 4 "Do not edit any file except your output file" (researcher.md:40) vs "append one
row to `docs/research/INDEX.md`" (researcher.md:46-47). zi-research overrides it per spawn
(SKILL.md:21, 70-71) and registers with `kit lane index add` after validation (SKILL.md:82-90).
zi-plan's resolve path spawns a researcher with only the Resolve-by method
(`kit/skills/zi-plan/SKILL.md:27`), so the agent follows line 46: it writes a raw row, before
validation, bypassing the supersede logic of `index add`; zi-plan's precondition reads INDEX
(zi-plan:17). Removing line 46 alone would leave zi-plan's resolved research unregistered.

Options: (i) keep the agent writing rows, drop zi-research's override (two writers, unvalidated
rows: no). (ii) zi-plan copies zi-research steps 4-5 (duplicated logic). (iii) **zi-plan exit 3
runs `/zi-research <slug>`**: zi-research step 1.2 already exists for exactly this ("a re-run
for zi-plan", `kit lane unknowns`), validates, retries twice, registers. Recommend (iii).

Changes: researcher.md Output: "Write `docs/research/<slug>.md`. Never write INDEX.md." Drop the per-spawn override line in
zi-research (SKILL.md:70-71) once the agent says it itself (keep SKILL.md:21). zi-plan:27 →
"exit 3: run `/zi-research <slug>`, then re-run the planner with the new research slugs." Test:
`kit/scripts/tests/agents.test.js` (already parses agent frontmatter, line 124): assert
researcher.md does not contain `INDEX.md` outside a "never write" sentence; red today.
Not sure: whether zi-plan may invoke a skill from inside a skill on every surface; zi-run already
does it (`kit/skills/zi-run/SKILL.md:67`), so the pattern is in use.

## 5. Defect (b): the stop loop

Two causes, two fixes; the scope fix matters more, it is what makes violations unfixable.

Fix 1, scope: in `--hook` with `hook_event_name: "SubagentStop"`, validate only docs this agent
wrote: `file_path` of each Write/Edit/MultiEdit tool_use in `agent_transcript_path`. Transcript
missing or unreadable: fall back to today's `changedDocs`. Wrote nothing: exit 0.
Fix 2, one block per stop: `stop_hook_active` true → exit 0, as `hook_done_check.js:14` does.
The bound is then the skill's loop, which already re-validates and re-spawns at most twice
(zi-research step 4.3-4.4; zi-plan step 4; zi-review runs `kit validate_docs` at SKILL.md:24).
First-block message adds: "One fix round. A violation you cannot fix: name it in your reply."

Rejected: a per-`agent_id` counter file, unless a probe shows `stop_hook_active` resets.

Failing tests first, in `kit/scripts/tests/validate_docs.test.js` (next to line 158):
```js
const stop = (repo, x) => JSON.stringify({ hook_event_name: 'SubagentStop', cwd: repo, agent_type: 'researcher', ...x });
test('subagentstop does not block a second time', (t) => { // BAD: the 99-100 citation of line 159
  const repo = makeRepo(t); write(repo, 'docs/research/payment-charge.md', BAD);
  const r = runScript('validate_docs.js', ['--hook'], { stdin: stop(repo, { stop_hook_active: true }) });
  assert.equal(r.returncode, 0); // 2 today
});
test('subagentstop validates only the files this agent wrote', (t) => {
  const repo = makeRepo(t); const mine = write(repo, 'docs/research/mine.md', BAD);
  write(repo, 'docs/research/theirs.md', BAD);
  const tp = path.join(repo, '..', 'agent.jsonl');
  fs.writeFileSync(tp, JSON.stringify({ type: 'assistant', message: { content: [
    { type: 'tool_use', name: 'Write', input: { file_path: mine } }] } }) + '\n');
  const r = runScript('validate_docs.js', ['--hook'], { stdin: stop(repo, { agent_transcript_path: tp }) });
  assert.ok(r.returncode === 2 && r.stderr.includes('mine.md') && !r.stderr.includes('theirs.md'));
});
```
Plus: wrote nothing → exit 0; no transcript → today's behaviour (line 158 test stays green). Files: `kit/scripts/validate_docs.js` (main, 853-895), a
`writtenPaths(transcriptPath)` helper in `kit/scripts/kitlib.js` next to `readHookInput`,
the two tests. planner and reviewer share this hook (`kit/agents/planner.md:7-10`,
`reviewer.md:7-10`) and get both fixes.

Breaking it: a file written via Bash (`cat > f`) escapes the hook, not the skill's own
`kit validate_docs` (zi-research step 4.2). Accept.

## 6. What I am not sure about

- Whether `stop_hook_active` stays true after the agent makes tool calls and stops again; the
  docs define it only as "already continuing as a result of a stop hook". Probe with a real run.
- The transcript JSONL shape and whether it is flushed at SubagentStop; the docs warn the final
  message may be missing at Stop time ("the transcript file isn't guaranteed to include the
  final message"), tool calls earlier in the run should be there. Fail open covers both.
- Token figures are characters / 4, not measured. (This file, under `docs/research/`, adds to
  the cross-blocking of section 0.)
- Whether rule (1) fails existing research files in user projects; run `kit validate_docs` over
  `docs/research/` in the field projects before shipping.
- Whether Sonnet (researcher.md:5) still takes the fast path with these rules; the one researcher
  benchmark (`kit/eval/benchmarks/researcher/researcher-tags-every-claim/task.json`) has no
  lazy-bait case. Add one: a question whose memorised answer is wrong at the pinned version.
