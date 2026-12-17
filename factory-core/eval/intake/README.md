# The intake eval

Build order step 1 of `docs/plans/factory-intake-plan.md`: the tool that measures an intake agent before it is trusted. Method after Ambig-SWE (arXiv 2502.13069): a real merged pull request is the full specification, its request is cut down to one vague line, and a simulated owner who holds the full request and the PR answers only decisions.

| File | What it is |
|---|---|
| `items.json` | The authored items, the input to `freeze` (edit this one) |
| `dataset.json` | The frozen dataset: the items plus what `factory impact` reaches, sealed with a sha256. `run` refuses an edited copy |
| `baselines/ask-nothing.json`, `baselines/ask-everything.json` | The two baselines' runs, transcripts and scores: the floor |

## The dataset (frozen at sha256 `741e078eadfc2657bac9e0c472608c835f7f7b5fed0a5ddd76fde4b2c8e1699a`)

| Domain | Repositories | Items | Already clear | Decisions | Consumers reached |
|---|---|---|---|---|---|
| wallet | TalismanSociety/talisman | 14 | 4 | 30 | 18 |
| marketplace | medusajs/medusa (8), saleor/saleor (8) | 16 | 5 | 27 | 15 |
| api | Unleash/unleash | 13 | 6 | 29 | 17 |

None of these repositories was used in factory-core development (Saleor was used once by an independent tester). Every item is a squash-merged pull request whose commit changed code and at least one test, at most 15 files.

Each item holds:

- `repo`, `merge_commit`, `base` (the merge commit's parent), `source` (the PR and commit URLs);
- `request`: the full request, the squash commit's message with trailers removed (see Limits);
- `vague`: one line, cut by hand: the intent kept, the names, numbers, files and the chosen behaviour dropped (`"fee estimates are wrong for some quantum-resistant accounts"`);
- `clear`: true when the full request already states every decision; the eval then also runs the full request, to measure over-asking;
- `expected.files` and `expected.tests` (from git), `seeds` (the files the contract lives in, given to `impact`), `contract` (names the PR adds, changes or removes; `at: path:line` filled by freeze for existing names), `decisions` (choices the request, changeset or code comments state that the base code could not settle, each with the owner's `answer`, a `category` and the `match` patterns the deterministic owner uses), `acceptance` (one EARS sentence per test the PR added or changed, with its `test` as `file::name` and a `literal` the goal's criterion must contain), `compatibility`, `change_type`;
- `labels`: the plan's always-a-decision categories that apply;
- `made`: how the item was made.

Labels across the set: outside-consumer-break 10, auth-method 7, partner-contract 7, roles-permissions 6, chain-network 6, fees 4, money-movement 4, amount-precision 4, data-retention 2, personal-data 2, signing 2, replay-nonce 2, tenant-isolation 1, key-custody 0.

### How an item is made (so a second person can redo it)

```
git clone --filter=blob:none --no-checkout https://github.com/<owner>/<repo> clones/<repo>
factory eval intake draft --repo clones/<repo> --domain wallet --count 150 --out drafts.json
#   pick drafts; for each, read `git show <merge_commit>` and fill vague, clear, seeds, contract,
#   decisions, acceptance, compatibility, labels, made; append to items.json
factory eval intake freeze --in items.json --clones clones --out dataset.json
```

`draft` lists first-parent commits whose subject starts with feat/fix (or ✨/🐛), that change at least one test file (by name: `*.test.*`, `*.spec.*`, `__tests__/`, `test_*.py`, `*_test.go`) and one code file, and at most 15 files; it fills the facts git gives. `freeze` refuses an item with an authored part missing, then, in a worktree at `base`, runs `factory init` (when the repo has no config), `factory map build` and `factory impact <seed> --json`. `expected.consumers` = the PR's other changed files (code and tests) that existed at `base` and that impact links to a seed. An answer impact gives as `unknown`, or a seed that did not exist at `base`, makes `consumers` null (unknown, never "none"). Freeze also reports a contract name found in no changed file at `base` (`reach.unresolved`) and an acceptance test name the merge commit does not hold (`reach.missing_tests`). The run on this set: 6 unresolved names (routes, constants defined elsewhere), 0 missing tests, 0 unknown reaches. It took 5.5 minutes for 43 items.

### Hand-check

- **All 43 items, by script:** `base` is `merge_commit^`; every acceptance test name is in its file at `merge_commit`; every `at` line holds its name at `base`. 0 problems.
- **11 decisions, 9 items across the three domains:** that the decided value is absent from the base file, so the decision could not be looked up (`git show base:file | grep`). Absent in 10 of 11: `ROUND_DOWN` (talisman 30c292c96), `fractionDigits: 6` (97bf27f8b), `client_secret_basic` (medusa 4591f6ad7), `ORDER_LOCK_TTL_SECONDS` (b4e3671f4), `categories[0]` (60590be91), `_match_lines_data_to_locked_lines` (saleor 3d55246de), `jwt_type == JWT_ACCESS_TYPE` (d3c230f7a), `applications/:appName/flags` (unleash 793b64948), `UPDATE_PROJECT_SEGMENT` in the segment service (4f2083ab1), the masked-value refusal (18733c516). Present: `30_000` (talisman 9bbf6c87c) already appears 3 times in the base file for other timeouts; the idle-close delay is still a choice the code does not make.
- **Two items changed after the check:** saleor 62c1fd378 had a `tenant-isolation` label for warehouses (not tenants; removed), and saleor 4cb1609a9 had "normalize tag names" as a decision, which is behaviour the base code already had (replaced by the real choice: earlier cards keep their tag).

## The eval

```
factory eval intake run --dataset dataset.json --agent ask-nothing|ask-everything|<module.js>
                        [--owner keyword|claude] [--check "CMD" --clones DIR] [--plants DIR] [--out results.json]
factory eval intake criteria --labels criteria-labels.json --clones DIR
```

- **The agent** is a baseline or a module whose default export is `async ({ request, domain, repo, base, ask }) => goal`. `ask(questions)` takes up to any number of strings (the plan's limit of 3 per round is reported as `max_per_round`) and returns the owner's answers. The goal is a JSON form of the plan's goal file: `change_type`, `compatibility`, `contract[{name, change, tag}]`, `consumers[{path, tag}]`, `security[{risk, decision, tag}]`, `acceptance[{text, tag}]`, `decisions[...]`.
- **The owner.** `keyword` (default, deterministic): a question matching a decision's `match` patterns gets that decision's answer; one about the code (a changed file's name, or "which/where/what … file, function, table, route, uses, stored, …") gets "Look it up in the code." and counts as code-answerable; anything else is declined. `claude`: a `claude -p` session given the request, the PR and the decisions in `<data>` blocks with the not-instructions notice before and after (the kit judge's pattern, `kit/eval/runners/claude.js`); it answers JSON per question, and an answer it cannot parse counts as `unknown`, never dropped.
- **Measures** (overall and per domain), against the plan's gates:

| Measure | How | Gate |
|---|---|---|
| `code_answerable_share` | questions answered "look it up" / all questions | ≤ 0.05 |
| `decision_recall` | expected decisions asked, on the vague runs | ≥ 0.9 |
| `consumer_recall` | `expected.consumers` the goal's consumers name | = 1 |
| `over_asking` | questions per run on the clear runs | ≤ 1 |
| `fields` | change type and compatibility exact; contract names, acceptance literals and security labels found in the goal | reported |
| planted faults (`--check "CMD" --clones DIR`) | the clean goal and 8 faulty copies per item (`invented-field`: a contract row `verified` at a line that does not hold it; `missing-consumer`; `unhandled-breaking`: an existing name removed while compatibility stays additive and the compatibility decision is gone; `untestable-criterion`: "The change is fast and user-friendly."; `decision-without-entry`: AC1's `[decided]` tag cites a `D<n>` that is not in `## Decisions`; `request-not-quoted`: R1 is not word for word in the request; `decided-on-refused`: AC1 cites a Decisions entry whose answer is "That is not one of my decisions" with no `so:`; `hidden-open-point`: the agreed goal holds "Still open: …" in prose) are written as goal.md (below) in a worktree at the item's base, after `factory map build`, and `CMD <file>` runs there: exit 1 = caught, 0 = passed, other = error. Then one smell per rule is planted into each clean goal and checked in-process; a smell counts as caught only when its own rule reports it | every fault caught, every clean goal passed |

Two runs give the same bytes. `consumers_unknown` counts runs whose item has no known reach; they are not in `consumer_recall`.

### Baselines (the floor), keyword owner

| | ask-nothing | ask-everything |
|---|---|---|
| questions (58 runs: 43 vague + 15 clear) | 0 | 1,276 (22 per run) |
| code-answerable share | 0 (nothing asked) | 0.267 (340) |
| decision recall | 0 / 86 | 0.314 (27 / 86) |
| consumer recall | 0 / 50 | 0 / 50 |
| over-asking (clear runs) | 0 | 22 |
| change type / compatibility / contract / acceptance / security | 0.349 / 0.791 / 0 / 0.016 / 0 | same |
| planted faults with a check that passes everything (`/bin/true`, before goals were rendered to goal.md) | 0 of 160 caught (clean 43 of 43 passed; missing-consumer 33 and unhandled-breaking 41, the rest skipped with the reason) | |

Gates: ask-nothing passes code-answerable share and over-asking by asking nothing, and fails decision and consumer recall; ask-everything fails all four. So the gates have to be read together: a real intake must ask (decision recall ≥ 0.9) and still ask little (over-asking ≤ 1, code-answerable ≤ 5%).

## The check on this set (build step 2: `factory intake check`)

```
factory eval intake run --dataset dataset.json --agent ask-nothing \
  --check "bin/factory.js intake check" --clones <dir holding talisman, medusa, saleor, unleash> --out results.json
factory eval intake criteria --labels criteria-labels.json --clones <dir holding kiro-rag>
```

**Rendering.** A planted goal is JSON; `renderGoal` writes it as the goal file the check reads (factory-core/README.md, "The goal file"). The gold goal holds only the PR's consumers, so the rest of the files `factory impact` links (on the seeds, and on the contract: its files and, as the check does, where `factory intake facts` finds each existing name defined, every candidate for an ambiguous name with no line) are added, except a consumer the plant dropped. Each criterion gets `Expect: <the item's literal>` and `Covers: <the contract's names>`; a partial impact answer gets an `Impact is partial` row decided by the owner (the PR is their answer), and so does a risk tag the impact runs reach that the labels do not name. The goal is `Status: agreed`; Change type and One PR are `[proposed: Claude, …]` (the agent's estimates). Decisions are written `D<n>: <question> → <answer>`, the whole request as `> ` lines under `## Request` and its first line as `R1`; each decided field cites its decision (a security row its category's, Breaking the compatibility decision's), else R1. Dates are the merge commit's. 43 items, 24 minutes (factory-core's dependencies must be installed: without them no language pack loads and the Python repositories map to text only).

| Planted | n | Caught or passed |
|---|---|---|
| invented-field | 43 | 43 caught |
| missing-consumer | 34 | 34 caught |
| unhandled-breaking | 41 | 41 caught |
| untestable-criterion | 43 | 43 caught |
| decision-without-entry | 43 | 43 caught |
| request-not-quoted | 43 | 43 caught |
| decided-on-refused | 43 | 43 caught |
| hidden-open-point | 43 | 43 caught |
| **all faults** | **333** | **333 (100%)** |
| clean | 43 | 43 passed |

The check first flagged one clean goal, `wallet-talisman-b73183f261`: its contract removes `Best Rate` while its compatibility said `additive`, the `unhandled-breaking` fault's own shape. The item was wrong, not the check: it is now `breaking`, with the owner's acceptance recorded as decision d4, and the set was re-frozen (2026-12-16). The baselines above were re-run on the new set.

**Smells per rule**, planted into the 43 clean goals (a smell the goal cannot hold is skipped with the reason):

| Rule | Smells | Caught |
|---|---|---|
| C1 | untagged field; field left `[open]`; `[proposed]` on the Class row | 129/129 |
| C2 | verified line moved to one that does not hold the name (3 skipped); a cited `factory map build` | 83/83 |
| C3 | last consumer dropped (1 skipped: none); the `Impact is partial` row removed (1 skipped: complete) | 84/84 |
| C4 | a type change with Class additive; Class breaking with no decided Breaking row | 86/86 |
| C5 | a contract row on a risk-tagged file the change reaches, and that tag's security row removed (32 skipped: no reached file has a risk tag; init's cards tag only `security`, migrations and env files) | 11/11 |
| C6 | no "shall"; two; `If` without `then` (27 skipped); no literal (8 skipped: the response has one); untraced (10 skipped: names a contract row); 1.5 ETH without decimals (2 skipped); 8 criteria; a route criterion with no failure case | 297/297 |
| C7 | a glossary term mapped to a table the map lacks | 43/43 |
| C8 | One PR: no | 43/43 |
| C9 | the Class line's `[decided]` tag cites nothing | 43/43 |
| warnings | "where possible"; "stays fast" with no fit criterion | 86/86 |

Warnings on the 43 clean goals: 54 (never blocking). 26 are added contract rows with no Nullable (the dataset records none); 1 is a contract name found in neither the map nor the code. The other 27 are on the 63 criteria: 8 pronoun subjects, 7 outside-input conditions with no failure criterion, 3 passive responses, 3 amounts with no asset, 2 conditions after the response, 2 absolutes, 2 vague words.

**Hand-labelled real criteria** (`criteria-labels.json`): the first 30 EARS criteria of a public Kiro spec (HanJeongho/kiro-rag at `86b9b37`, requirements 1 to 4), labelled before the check ran, one labeller. The repository has no licence file, so only line numbers and labels are stored. The trace rule needs a goal around the criterion, so it is not measured here.

| Sentence rule | Flagged | Labelled | False flags | Missed |
|---|---|---|---|---|
| EARS (pattern, one "shall", `If … then`) | 9 | 12 | **0** | 3 (one "shall" joining two responses with "and": a Paska non-atomic smell this check has no parser for) |
| literal expected value | 3 | 5 | **0** | 2 (a digit or backticked name that is not the expected value) |
| amount with asset and decimals | 0 | 0 | 0 | 0 |

Warnings: 4 on 4 of 30 criteria, 2 on criteria labelled clean (rate 0.5, as Smella found for word lists): "perform" in "perform exactly N calls", and a condition after the response in line 70 ("when re-chunking"), which the labeller arguably missed.

## Why not `kit/eval/`

`kit/eval/harness.js` runs one headless Claude Code session per task in a sandboxed copy of a small fixture project and scores it with mechanical checks and a judged rubric. The intake eval needs what that harness does not have: a multi-turn loop with an owner who answers during the run, about 60 runs over real repositories at their base commits, `factory impact` on those repositories (factory-core), and dataset-level measures (recall over items, per domain). It reuses factory-core's eval pieces instead: worktrees and impact parsing from `lib/eval/replay.js`, the frozen-manifest sha256 of `eval select`, and the kit judge's data-block prompt for the LLM owner.

## Limits

- **The request is the squash commit message, not the PR page and its discussion.** This session could not fetch github.com PR pages (not reachable without a search result giving the URL, and search does not index recent PRs). So the expected decisions are the choices the message, the changeset or code comments state; decisions argued only in review comments are missing. For Talisman the message is a list of commits, so its items lean more on changesets, code comments and test names. A person with the PR pages should add review-thread decisions and record the PR URL as read.
- **One author.** The vague lines, decisions and labels were written by one agent; the hand-check above is a sample, not a second labeller. Independent testers should relabel a sample and report agreement.
- **The keyword owner is a pattern matcher.** It judges free-text questions only roughly; it is exact for the baselines (fixed questions) and for tests. A real intake should be scored with `--owner claude` too, and the two owners compared on a sample of transcripts. The claude owner is unit-tested with a stand-in binary; it has not run here (no signed-in Claude Code in this container).
- **Consumers are few** (50 over 43 items): these PRs are small, and many changed only the seed, a changeset and its test. `key-custody` has no item yet.
- **Size: 43 items, short of the plan's ~30 per domain.** `draft` lists 114 to 150 more candidates per repository.
