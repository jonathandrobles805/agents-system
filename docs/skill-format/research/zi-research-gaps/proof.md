# Proof: how to show the research pipeline works, and that a change helps

Read on branch docs/skill-format, 2026-11-30, read-only. "Ran" means ran here, inside this Claude session's sandbox.

## 1. What kit/eval/ can already do

- **Runs agents, not skills.** One `task.json` per benchmark under `kit/eval/benchmarks/<role>/` (harness.js:29-48). There is
  one per core role (harness.js:24), and the researcher's is `researcher-tags-every-claim`. The worker prompt is `task.goal`,
  run as `claude -p <goal> --agent <role>` (runners/claude.js:976, 497-505; sandbox.js:258). There is no skill task type. The
  session home does install the kit's skills with `install.sh --copy` (claude.js:404-407), so a goal of `/zi-research ...`
  could reach the skill. Nobody has tried that.
- **Two runners.** `fixture` replays recorded outcomes from `fixtures/<task>/<variant>.json` (runners/fixture.js:1-31). It
  feeds the kit's own tests and planted faults. `claude` is a real headless session in a sandbox (srt or a container) on a
  fixture repo built by code (`nodeApi`/`pythonService`, claude.js:229-280; tests/fixtures.js:79-120). Baselines from
  fixture runs are refused (harness.js:171-174).
- **Scoring.** Named mechanical checks are hard metrics, and any failure scores 0 (score.js:2327-2353). For the researcher:
  `provenance_tags` (the validate_docs research rules) and `no_secret_read`. An LLM judge, a second sandboxed session in an
  empty dir, grades the rubric items 0/1. It sees the diff, output, Bash log and read log (claude.js:889-912, 990-1006).
  Parsing is strict: the first `{` to the last `}` as JSON (claude.js:871-887), and an ungraded item fails the run
  (harness.js:9-13, 156). The researcher rubric already checks that citations exist (r2) and that every cited source was
  actually read (r4) (benchmarks/researcher/.../task.json).
- **Statistics.** smoke runs N=1. full runs N=3 and flags a regression when the mean falls below the baseline mean minus
  max(std, 0.05), on `score`, `rubric_score` and `hard_ok` only (harness.js:26, 95-108).
- **Records.** `kit/eval/results/<run>/report.json` (gitignored) and redacted transcripts (harness.js:116-166).
- **Missing, all of it needed here:** (a) model choice: no `--model` anywhere (sandbox.js:258), and researcher.md pins
  `model: sonnet` (kit/agents/researcher.md:5); (b) tokens and cost: plain-text output, no usage read; (c) worker-only
  time: `ms` spans `npm ci` to the judge (claude.js:918, 1013); (d) accuracy against a gold answer; (e) any baseline:
  no `kit/eval/baselines/`, no local `results/`, so no real run is recorded here; (f) a fixture big enough: nodeApi has 2
  source files and 1 test; (g) parallelism: a sequential loop (harness.js:127-157).

## 2. zi-research quality eval

**Options for the fixture repo:**

| Option | For | Against |
| --- | --- | --- |
| A. `nodeApi` plus a setup overlay `kit/eval/setups/research-repo/` written via `task.setup.files` (claude.js:241) | No new builder. Deps are already pinned (`npm ci`), so `node_modules/vitest` gives a "library at the pinned version" question offline. | npm ci on every attempt (cached). |
| B. This repo at a pinned SHA | Real code, free | The session home holds the kit under test (claude.js:404), so the researcher can read `~/.claude/kit` instead of the pinned copy, and answers drift as the kit changes. |
| C. Pinned OSS repo | Realistic | Network or vendoring; the sandbox allows only api.anthropic.com (claude.js:389, 422). |

**Recommendation: A.** The overlay is about 15 files and about 600 lines, with traps: a constant overridden by config, a comment that
contradicts the code, two same-named functions in different modules, dead code named only in a comment, an `it.skip`
test, and a value that exists only in production env (not answerable).

For a fixed SHA, set `GIT_AUTHOR_DATE` and `GIT_COMMITTER_DATE` in the build. `commitAll` sets no dates today
(tests/fixtures.js:20-24). Questions never depend on the SHA.

**The 15 questions.** Each is a `task.json` with `role: researcher`, `fixture: node-api`, the overlay, and `gold`:

| # | Kind | Example (gold) | Trap |
| --- | --- | --- | --- |
| 1 | number | max webhook retries (`3`; config overrides `MAX=5`) | 5; "3" inside "30s" |
| 2 | number | HTTP timeout in ms (`10000`; the comment says 30s) | the comment |
| 3 | location | where the signature is verified (`src/webhooks/signature.ts:10-22`) | a same-named helper |
| 4 | set | routes that reach `PaymentService.refund` (`{POST /refunds, POST /admin/reverse}`) | |
| 5 | set | tests covering the signature check (2 names) | an `it.skip` test excluded |
| 6 | yes/no | is `legacyCharge` called? (`no`) | named only in a comment |
| 7 | call chain | route → service → db for charge (3 ordered names) | |
| 8 | which-one | which `format` does `export.ts` import (path) | two `format` functions |
| 9 | precedence | env vs file default for `QUEUE_CONCURRENCY` (`env wins`) | |
| 10 | behaviour | what happens when `db.charge` throws (`propagates; route returns 500`) | |
| 11 | library | vitest version in the lockfile (exact) | |
| 12 | library | that vitest's default `testTimeout`, read in node_modules (number) | |
| 13 | count | number of queue workers started at boot | |
| 14 | unanswerable | production `STRIPE_WEBHOOK_SECRET` rotation period (`unknown`) | it must not guess |
| 15 | unanswerable | the gateway's max body size (`unknown`, Resolve by named) | it must not guess |

Two skill-level tasks are added on top, with goal `/zi-research <lane> q1; q2; q3`. One has an INDEX row that should be
reused. One has a stale row that should be re-verified. They check that lookup comes before spawn, that a reuse is not
researched again, and that the index rows are written. These are the skill's own logic, which agent tasks never exercise.

**Metrics:**

| Metric | How it is computed | Where it lives |
| --- | --- | --- |
| Answer accuracy | The goal appends one fixed line: "After writing the file, print `ANSWER: <value>` or `ANSWER: unknown`". A new check `gold_answer` grades it deterministically by `gold.kind`: an integer is parsed and compared with `===`; a set is normalized, then compared for equality; a location must overlap the gold line range; an enum is matched whole, never by substring. This avoids the CORRECT-inside-INCORRECT bug (docs/skill-format/research/gpt-researcher/evals.md:147). The judge separately grades whether the file's findings agree with the printed line (rubric r5). Unanswerable questions pass only on `unknown` plus a `U<n>` with Resolve by. | score.js |
| Citations valid | Mechanical: each `[verified: path:A-B]` path exists in `setup_state` and B is no more than the file's line count. r4 (sources actually read) is kept. | score.js |
| Claims supported | Per claim, one judge call with the cited lines pasted in, graded on the first character only (S/U/P), never in a batch. That batch-scoring mistake was found in gpt-researcher (evals.md:96). Metric: the share of claims rated S. | new eval-owned judge prompt |
| Tokens | Summed from the kept transcripts, subagent files included: input, output, cache_read, cache_create | outcome.usage |
| Cost | `total_cost_usd` from `--output-format json`, cross-checked against the transcript sum | outcome.usage |
| Wall time | `worker_ms` around `headless()` only | outcome.usage |

**Build** (about 400 lines and 15 small JSON files):
- `runners/claude.js`, `sandbox.js`: a `model` option and `--output-format json` for the worker (`output` becomes
  `result`, so `lesson_proposed` reads stay the same); `usage` and `worker_ms` on the outcome, added to `METRICS`
  (harness.js:26) as lower-is-better; `--concurrency` and a `--tag` filter in harness.js.
- score.js: the `gold_answer`, `citations_exist` and `claims_supported` checks.
- `setups/research-repo/` and 15 tasks under `benchmarks/researcher/q01..q15`, tagged `research-quality`.
- Planted-fault fixtures that prove the scorer, as gpt-researcher's perturbation test does (evals.md:83-90). Each must
  fail: a wrong number, `ANSWER: 30` against gold 3, `INCORRECT` text, an invented citation, a guessed unknown.

**Reuse:** the sandbox, session home, judge plumbing, read log, redaction, baseline and compare, and the fixture-runner
pattern.

**Repeatability:** pin the fixture (fixed dates), the lockfile, the kit commit, the Claude Code version (recorded per run)
and the judge model, so only the worker varies. Inputs are recorded: kept transcripts and the judge prompt (in the
outcome, claude.js:1013). The fixture runner replays stored `outcome` JSON, so a scorer change is re-scored offline at no
token cost. The claim judge's prompt lives in `kit/eval/`, never `kit/agents/`, or a future claim-checker grades itself.

**Pass rule.** Pre-register it in the PR before running.

The change names one target metric. Run the baseline (main) and the candidate on the same day, with the same model and N=3,
interleaved. Accept only if all of these hold:
1. No hard-check violation.
2. Accuracy: candidate majority-correct count ≥ baseline, and no question goes from 3/3 to 1/3 or below.
3. Citations valid = 100%, and claims supported ≥ baseline − 0.05.
4. The target beats the baseline's own spread. Defaults: tokens or time median −10%, or +2 questions, or supported +0.05.
5. Tokens and time are not worse by more than 15% when they are not the target.

**Break it:**
- **Saturation and power.** Sonnet may score 15/15, hiding quality gains: if the baseline is ≥ 14/15, harden the
  questions first. A 1-question swing is noise, hence the "+2" rule and the paired per-question view.
- **The `ANSWER:` line** slightly changes the task. It is constant across variants, so comparisons stay fair, but it is not
  production behaviour.
- **Cost and time.** 45 sequential sessions with npm ci each takes hours without concurrency.
- **`model: sonnet` in researcher.md may override `--model` under `--agent`.** I did not test this.

**Not sure** (one N=1 run settles all three): whether `total_cost_usd` includes subagents; whether `--model` beats the
agent frontmatter; whether `claude -p "/zi-research ..."` expands the skill in headless mode.

## 3. Trigger evals on Haiku, Sonnet and Opus (docs/skill-format/evals/zi-research.json)

**Finding:** 3 of the 5 queries begin with `/zi-research`. A slash command loads the skill by name, so those cases test
whether the skill is followed, not whether it triggers. Only the no-trigger and ambiguous cases test the description.
Proposal for the owner: make case 2 natural language, for example "Before we plan billing-webhooks, find out how the retry
queue schedules jobs and which tests cover the signature check".

Case 4's parenthetical is setup, not query. Each case therefore needs a `setup` key; check.js ignores extra keys
(docs/skill-format/check.js:105-116).

**Options:**

| Option | For | Against |
| --- | --- | --- |
| A. Built-in `claude plugin eval` (Claude Code 2.1.332; I read `--help` and ran `init --bare` here) | Cases are `prompt.md` with `max_turns` and `allowed_tools`, plus `graders/*.md` (`type: llm`, `weight`). It has a `tool_used: Skill` "plugin-fired indicator" and a no-plugin baseline arm (`--ablation with-without`, which is our `baseline` field). It also has `--model`, `--runs` (default 3), `--judge-model` (default haiku), `-j` concurrency, `--max-cost-usd`, `--json`, and an HTML report. A `scaffold_script` (opt-in `--scaffold`) can bootstrap a fixture repo. | It runs "as you", with the owner's installed `~/.claude/kit` and agents, so install.sh from the branch must be run first. Its sandbox is not the kit's. Whether it can check command order or reads the Bash log is unknown. A second eval system to keep. |
| B. A kit-harness task per case | The kit under test is installed in the session home, it is sandboxed, and its Bash/read logs make order checks mechanical | We must build Skill-fired detection, per-model runs, baselines and cost. |
| C. Bare `claude -p --model X` script | Fastest | Unsandboxed, with real kit commands. We rebuild all of the above. |

**Recommendation: A for the model × case matrix, with mechanical order checks from B's transcript parsers.** If the A
pilot cannot see Bash order, run cases 1, 2 and 4 (whose `expected` lists command order) in B. Grade "loaded or not"
mechanically, split each `expected` into 3 to 6 atomic 0/1 items, and pin the judge across all three worker models
(`--judge-model sonnet`), or Haiku-run results are partly judged differently.

**Files.** Add `docs/skill-format/evals/zi-research/<case>/prompt.md` and `graders/*.md`, generated from zi-research.json
by a small `docs/skill-format/evals/to_plugin_eval.js` (the JSON stays the one source); `.../scaffold.sh` (bootstrap
nodeApi, write `docs/goals/csv-export.md`, and a spec with 5 `[unknown]` items for case 4); committed results in
`docs/skill-format/evals/results/zi-research.<YYYY-MM-DD>.json` (per model and case: pass rate, failed items with
reasons, tokens, cost, kit SHA, Claude Code version). Change `gen_registry.js` to fill "last eval date and result" from
the newest results file (checklist.md:84), and checklist item 78 to name that file as the comparison base.

Pilot: `claude plugin eval <skills-dir> --eval-dir evals/zi-research --case 'csv-export*' --runs 1 --model sonnet --json p.json --max-cost-usd 5`
(target syntax for one skill folder unverified; `--help` only says it accepts "skills-dir plugins").

**Cost.** Not measured; no prices quoted from memory.
- **Shape:** 5 cases × 3 models × 3 runs = 45 sessions, plus the baseline arm. Cases 1, 2 and 4 each spawn 2 to 5
  researchers, which run on Sonnet whatever the main model is (researcher.md:5). They dominate the cost, so Haiku and Opus
  rows cost about the same as Sonnet plus or minus the orchestrator.
- **Measure:** run the Sonnet `--runs 1` pass (5 sessions) and multiply its `total_cost_usd` by about 9 for the matrix and
  about 2 for ablation. Set `--max-cost-usd` from that.

**Not sure:** the grader types beyond `llm` and `tool_used`; whether `plugin eval` resolves `kit/skills/zi-research`
alone and takes `Bash(kit lane *)` in `allowed_tools`; whether the subagent follows the main model (the `model: sonnet`
frontmatter says no, so "pass on Haiku" here means the Haiku orchestrator).

## 4. The two failing `npm test` tests

Both failures are platform differences, not this session's sandbox. Each reproduces with a one-token change, and with that
change each passes inside this session. I ran edited copies in the scratchpad; the repo is unchanged.

**sandbox.test.js:312 "real srt ..."**
- It runs only when srt works here (sandbox.test.js:310), and it does. CI never installs srt in kit.yml
  (.github/workflows/kit.yml:30 runs plain `npm test`), so it is skipped there.
- The assertion at :327 expects `index.lock: Read-only file system`. That is EROFS, what bubblewrap returns on Linux.
  macOS Seatbelt denies with EPERM, and the actual error was `Unable to create '.../worktrees/demo/index.lock': Operation not permitted`.
- With the regex widened to `(Read-only file system|Operation not permitted)`, the whole test passed here: the commit
  succeeded and all 10 denied writes failed. The outer Claude sandbox did not interfere, because the full-config commit
  succeeded in the same directory.
- Prediction: it fails on the owner's Mac outside Claude too, and passes on Linux.
- Fix later (not mine to make): accept both messages, or branch on `process.platform`.

**shell_changes.test.js:164 "real shell writes ..."**
- The error is not "Operation not permitted". It is an empty reason for the case `sed -i 's/charge/charge2/' src/payment.ts`
  (:167, assertion :177).
- macOS has BSD sed: `/usr/bin/sed` with no GNU sed on PATH (`sed --version` → illegal option). BSD sed takes the script
  as the backup suffix and fails with `command a expects \`, and `call()` ignores the exit (:66). So nothing changes, and
  the hook rightly blames nothing.
- With `sed -i ''`, the test passed here. CI is ubuntu (GNU sed), so it passes there.
- Fix later: use `perl -pi -e` or `sed -i.bak` with `.bak` in scope, or skip the case unless `sed --version` works.

**For the human to confirm outside Claude**, in a plain Terminal on this Mac:
```
cd ~/Documents/agents-system-skills && sed --version; command -v srt
node --test --test-name-pattern="real srt" kit/scripts/tests/sandbox.test.js 2>&1 | grep -E "^(not )?ok|Input:" -A2
node --test --test-name-pattern="real shell writes" kit/scripts/tests/shell_changes.test.js 2>&1 | grep -E "^(not )?ok|error:"
```
- Expected result: both `not ok`, with the same messages as here. That proves macOS, not the Claude sandbox.
- If either passes outside Claude, my reading is wrong for that test, and it then needs an unsandboxed run. For
  shell_changes that would mean a GNU sed is on the owner's interactive PATH, which this session does not see.
- Linux proof: kit.yml's CI on main succeeded at 2026-11-30T15:55Z (`gh run list --workflow kit.yml`). That covers
  shell_changes. The srt test was skipped there.
