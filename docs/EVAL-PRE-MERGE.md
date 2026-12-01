# The real-agent eval before a merge: owner setup, running, approving

`.github/workflows/kit-eval-pr.yml` runs the real-agent smoke set (the one `kit-eval-main.yml` runs on main after a merge) on any branch, by hand, before the merge. GitHub holds the job that uses the model keys until you approve it. Decision 0018 item 5, KIT-SPEC 11A.

**Status: this workflow has not run on GitHub.** It needs the `eval` environment below, which only you can create. Until then, a run fails at "credentials from the eval environment (required)" with "no credential reached this job" (GitHub creates a referenced environment that does not exist, with no protection rules and no secrets).

Cost: one approval = one smoke run (N=1, one task per core role plus one per workflow kind the branch touches): Actions minutes for one job plus the Claude usage of one smoke set. Nothing starts it but a person's **Run workflow**, and nothing uses a key until you approve.

## Current status (2026-11-30)

- The repository is public right now.
- The workflow is merged, but **no keys are added to the `eval` environment**. That is the owner's decision.
- The pre-merge eval is parked. Without keys, a run fails safely with "no credential reached this job".
- The real-agent eval on main after a merge (`kit-eval-main.yml`) is the real test for now.

## Before the repository goes private again (checklist)

1. Settings → Environments → `eval`: delete any `CLAUDE_CODE_OAUTH_TOKEN` and `ANTHROPIC_API_KEY` secrets, or delete the `eval` environment.
2. Confirm the keys are not repository or organisation secrets (Settings → Secrets and variables → Actions must not list them).
3. After the repository is private, the pre-merge eval stays parked unless the account has GitHub Enterprise. Revisit then. The options are GitHub Enterprise, or a run on the owner's own machine.
4. Never move the keys to repository or organisation secrets: any branch's workflow can read those.

## Before you start: your plan must offer required reviewers on this repository

GitHub's docs ("Deployments and environments", "Managing environments for deployment"): on GitHub Free, Pro or Team, required reviewers are only available for public repositories; Pro and Team get environments, environment secrets and deployment branches on private repositories, but not required reviewers. So the approval rule works while the repository is public, or on GitHub Enterprise. GitHub's docs ("Managing environments for deployment") say that if a repository is converted to private on a plan without environments, "any configured protection rules or environment secrets will be ignored", and you cannot configure any environments; converting it back to public gives them back. On Pro or Team, environments and environment secrets keep working on a private repository (the owner saw `main`'s eval receive its keys while the repository was private), but required reviewers do not.

So check step 4 below first. **If the Required reviewers box is not there, stop: do not add the secrets to `eval`.** Without the rule, any run of this workflow on any branch would get the keys with no approval. The workflow then keeps failing on the missing key, which is the safe state.

## One-time setup (exact clicks)

1. On the repository page, click **Settings**.
2. In the left sidebar, click **Environments**.
3. Click **New environment**, type `eval`, click **Configure environment**. (If a run already created `eval`, click **eval** in the list instead.)
4. Under **Deployment protection rules**, tick **Required reviewers**, enter your own GitHub user name (you, and nobody else), then click **Save protection rules**.
   - Leave **Prevent self-review** unticked: you start the runs yourself, and with it ticked you could not approve your own run. The approval is therefore your own confirmation that you read the branch, not a second person's review.
   - Untick **Allow administrators to bypass configured protection rules**, then click **Save protection rules** again, so the rule holds for every run, an admin's included.
5. **Deployment branches** dropdown: choose **No restriction**. Why: the protection is your approval, not the branch name. Anyone who can push can name a branch to match any pattern, so a pattern adds no security; **Protected branches only** would shut out the lane branches this is for (they are not protected); and the working branches use many prefixes (`lane/`, `wt/`, `fix/`, `feat/`, `docs/`, …), so a pattern list would turn away legitimate runs. If you want fewer pending requests anyway, choose **Selected branches and tags** → **Add deployment branch or tag rule** → Ref type **Branch** → `lane/*` → **Add rule** (again for `wt/*`); a run on any other branch then fails before it reaches you.
6. Under **Environment secrets**, click **Add Secret**: name `CLAUDE_CODE_OAUTH_TOKEN`, value from `claude setup-token`, click **Add secret**. Optionally the same for `ANTHROPIC_API_KEY` (the token wins when both are set).
7. Check that neither key is a repository or organisation secret (Settings → Secrets and variables → Actions → **Repository secrets** must not list them). They must live only in the `main` and `eval` environments: then a branch that deletes `environment: eval` from its copy of the workflow gets no key at all.

## Running it

1. **Actions** → in the left list, **kit eval (pre-merge)** → **Run workflow** → in "Use workflow from", pick the branch → **Run workflow**.
2. The run's first job, "what this branch changes that runs with the keys (read before approving)", reads no secret and finishes in seconds. The run then waits, with **Review deployments** on its page.

## Before you approve (every time)

After approval, **the branch's own code runs with the keys**, not main's: its copy of this workflow, `kit/eval/`, what the harness runs on the runner outside the sandbox (`kit/scripts/`, `install.sh`, `package*.json`, `kit/package.json`), the sandbox's own rules (`kit/security/floor.json` holds its network allowlist), and, inside the sandbox with the key in the agent's environment, the kit the agents read and run (`kit/agents/`, `kit/skills/`, `kit/templates/`, `kit/workflows/`, `kit/hooks/`, `kit/bin/`). The run uploads the redacted transcripts as an artifact, so an instruction that has an agent print or encode a key would put it there. Check:

1. **It is your run.** The run page says "Manually run by" you, the workflow is "kit eval (pre-merge)", and the waiting job is "eval smoke set against the real agents (pre-merge, approved)". Never approve a pending `eval` deployment you did not start: a branch can add another workflow that asks for the same environment.
2. **Read the list.** Open the first job's summary ("Read before approving the `eval` environment"). It lists the files the branch changes versus main (from the merge base) in three groups: 1. under `.github/` and `kit/eval/`; 2. `kit/scripts/`, `kit/security/`, `install.sh`, `package*.json`, `kit/package.json`; 3. everything else. Groups 1 and 2 are also annotations on the run page. **If the list is missing, reject**: the branch removed it. The list is printed by the branch's own code, so do not trust a link it prints. For any branch you did not write, type the compare URL yourself, `https://github.com/jonathandrobles805/agents-system/compare/main...<commit shown on the run page>`, check that the commit in it is the one GitHub's own run page shows, and read the diff on GitHub.
3. **Nothing sends a key anywhere.** In groups 1 and 2, line by line: no new `secrets` use; no `curl`, `wget`, `fetch`, `http` or other network call added; no domain added to the sandbox's allowlist; nothing printing, encoding, writing or uploading the environment (`env`, `printenv`, `set`, `/proc/*/environ`, `base64`, a new artifact path); no new workflow file using `environment: eval`; no change to `environment:`, `permissions:` or `on:`. In group 3: no instruction to an agent to read, print or encode a credential or the environment. If you are unsure, reject.

The run uses the commit it was started on (`github.sha`): the workflow file and the checkout are both that commit's, so a push to the branch after you start the run does not change what runs.

## Approving

On the run page: **Review deployments** → tick **eval** → optionally a comment → **Approve and deploy** (or **Reject**, which fails the run). The second job then starts: it prints the changed files again, checks a key arrived (it fails loudly if not), runs the sandbox self-check, then the smoke set. The report and the redacted transcripts are kept as the run's artifact for 30 days.

## What is proven and what is not

`kit/scripts/tests/ci_policy.test.js` holds the workflow's shape: by hand only, read-only permissions, exactly one job reads a secret and it uses `environment: eval`; no other workflow names `eval`, main's two eval workflows keep `main`, and `kit.yml` reads no secret and names no environment; the changed `.github/` and `kit/eval/` files (and `kit/scripts/`, `kit/security/`, `install.sh`, `package.json`, then every other changed file) are listed by a job with no secret before the keyed job runs, and again in the keyed job before its first step that reads a secret; a missing key fails; the smoke set (never the full set) runs; `kit-eval-main.yml` is unchanged (pinned hash). `actionlint` 1.7.7 (with shellcheck) passed on the first version of this workflow; it has not been re-run on the second pass, so run it before the first approval. The listing script was run locally under `bash -e` on a scratch clone, before and after the second pass. No test proves GitHub's side: that `eval` exists, that you are its required reviewer, that the keys are only there, or that the run pauses as GitHub documents. **This workflow has not run on GitHub.**

The second pass of tests also holds: every harness call runs `--set smoke` once, with no `--n`, and no npm script runs the harness; the credential check is exactly four lines (if both are empty, the error, `exit 1`, `fi`); no job-level key reads a secret, and the credential check is the first step that does; both checkouts set `persist-credentials: false`; no local action and no action but the three official ones; the summary is written by a real `tee -a "$GITHUB_STEP_SUMMARY"`; and the changed names are read NUL-separated, with a name that holds a control character ending the run before anything reaches `$GITHUB_OUTPUT`.

**Known limit (not changed here):** `npm install -g @anthropic-ai/claude-code @anthropic-ai/sandbox-runtime` is unpinned, so each run installs the latest published versions. This workflow and `kit-eval-main.yml` both do it. The install step has no key in its environment, but the Claude Code it installs runs the smoke set's agents, and those have the key.
