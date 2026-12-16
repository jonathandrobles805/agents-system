# The intake eval

Build order step 1 of `docs/plans/factory-intake-plan.md`: the tool that measures an intake agent before it is trusted. Method after Ambig-SWE (arXiv 2502.13069): a real merged pull request is the full specification, its request is cut down to one vague line, and a simulated owner who holds the full request and the PR answers only decisions.

| File | What it is |
|---|---|
| `items.json` | The authored items, the input to `freeze` (edit this one) |
| `dataset.json` | The frozen dataset: the items plus what `factory impact` reaches, sealed with a sha256. `run` refuses an edited copy |
| `baselines/ask-nothing.json`, `baselines/ask-everything.json` | The two baselines' runs, transcripts and scores: the floor |

## The dataset (frozen at sha256 `ddf18789a6f3f4f8c2f3cce2047c8503c4fa97408736147d7ff0560996cd820a`)

| Domain | Repositories | Items | Already clear | Decisions | Consumers reached |
|---|---|---|---|---|---|
| wallet | TalismanSociety/talisman | 14 | 4 | 29 | 18 |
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
                        [--owner keyword|claude] [--check CMD] [--plants DIR] [--out results.json]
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
| planted faults (`--check CMD`) | the clean goal and 4 faulty copies per item (`invented-field`: a contract row `verified` at a line that does not hold it; `missing-consumer`; `unhandled-breaking`: an existing name removed while compatibility stays additive and the compatibility decision is gone; `untestable-criterion`: "The change is fast and user-friendly.") are written to files and `CMD <file>` is run: exit 1 = caught, 0 = passed, other = error | every fault caught, every clean goal passed |

Two runs give the same bytes. `consumers_unknown` counts runs whose item has no known reach; they are not in `consumer_recall`.

### Baselines (the floor), keyword owner

| | ask-nothing | ask-everything |
|---|---|---|
| questions (58 runs: 43 vague + 15 clear) | 0 | 1,276 (22 per run) |
| code-answerable share | 0 (nothing asked) | 0.267 (340) |
| decision recall | 0 / 85 | 0.306 (26 / 85); wallet 0.276, marketplace 0.296, api 0.345 |
| consumer recall | 0 / 50 | 0 / 50 |
| over-asking (clear runs) | 0 | 22 |
| change type / compatibility / contract / acceptance / security | 0.349 / 0.791 / 0 / 0.016 / 0 | same |
| planted faults with a check that passes everything (`/bin/true`) | 0 of 160 caught (clean 43 of 43 passed; missing-consumer 33 and unhandled-breaking 41, the rest skipped with the reason) | |

Gates: ask-nothing passes code-answerable share and over-asking by asking nothing, and fails decision and consumer recall; ask-everything fails all four. So the gates have to be read together: a real intake must ask (decision recall ≥ 0.9) and still ask little (over-asking ≤ 1, code-answerable ≤ 5%).

## Why not `kit/eval/`

`kit/eval/harness.js` runs one headless Claude Code session per task in a sandboxed copy of a small fixture project and scores it with mechanical checks and a judged rubric. The intake eval needs what that harness does not have: a multi-turn loop with an owner who answers during the run, about 60 runs over real repositories at their base commits, `factory impact` on those repositories (factory-core), and dataset-level measures (recall over items, per domain). It reuses factory-core's eval pieces instead: worktrees and impact parsing from `lib/eval/replay.js`, the frozen-manifest sha256 of `eval select`, and the kit judge's data-block prompt for the LLM owner.

## Limits

- **The request is the squash commit message, not the PR page and its discussion.** This session could not fetch github.com PR pages (not reachable without a search result giving the URL, and search does not index recent PRs). So the expected decisions are the choices the message, the changeset or code comments state; decisions argued only in review comments are missing. For Talisman the message is a list of commits, so its items lean more on changesets, code comments and test names. A person with the PR pages should add review-thread decisions and record the PR URL as read.
- **One author.** The vague lines, decisions and labels were written by one agent; the hand-check above is a sample, not a second labeller. Independent testers should relabel a sample and report agreement.
- **The keyword owner is a pattern matcher.** It judges free-text questions only roughly; it is exact for the baselines (fixed questions) and for tests. A real intake should be scored with `--owner claude` too, and the two owners compared on a sample of transcripts. The claude owner is unit-tested with a stand-in binary; it has not run here (no signed-in Claude Code in this container).
- **Consumers are few** (50 over 43 items): these PRs are small, and many changed only the seed, a changeset and its test. `key-custody` has no item yet.
- **Size: 43 items, short of the plan's ~30 per domain.** `draft` lists 114 to 150 more candidates per repository.
