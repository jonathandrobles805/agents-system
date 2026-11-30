# The real-agent eval before a merge: owner setup, running, approving

`.github/workflows/kit-eval-pr.yml` runs the real-agent smoke set (the one `kit-eval-main.yml` runs on main after a merge) on any branch, by hand, before the merge. GitHub holds the job that uses the model keys until you approve it. Decision 0018 item 5, KIT-SPEC 11A.

**Status: this workflow has not run on GitHub.** It needs the `eval` environment below, which only you can create. Until then, a run fails at "credentials from the eval environment (required)" with "no credential reached this job" (GitHub creates a referenced environment with no rules and no secrets).

Cost: one approval = one smoke run (N=1, one task per core role plus one per workflow kind the branch touches). Nothing starts it but you.

## Before you start: your plan must offer required reviewers on this repository

GitHub's docs say required reviewers and wait timers are offered for public repositories, and for private or internal repositories only on GitHub Enterprise; GitHub Pro and Team get environments, environment secrets and deployment branches on private repositories, but not required reviewers (docs.github.com, "Managing environments for deployment" and "Deployments and environments"). This repository is private.

So check step 4 below first. **If the Required reviewers box is not there, stop: do not add the secrets to `eval`.** Without the rule, any run of this workflow on any branch would get the keys with no approval. The workflow then keeps failing on the missing key, which is the safe state.

## One-time setup (exact clicks)

1. On the repository page, click **Settings**.
2. In the left sidebar, click **Environments**.
3. Click **New environment**, type `eval`, click **Configure environment**.
4. Under **Deployment protection rules**, tick **Required reviewers**, enter your own GitHub user name (you, and nobody else), then click **Save protection rules**.
   - Leave **Prevent self-review** unticked: you start the runs yourself, and with it ticked nobody could approve them.
   - Untick **Allow administrators to bypass configured protection rules**, then **Save protection rules** again, so the rule holds for every run, an admin's included.
5. **Deployment branches and tags:** choose **No restriction** (all branches). Why: the protection is your approval, not the branch name. Anyone who can push can name a branch to match any pattern, so a pattern adds no security, and this repository's working branches use many prefixes (`lane/`, `wt/`, `fix/`, `feat/`, `docs/`, `eval/`, …). If you prefer a narrower list anyway, choose **Selected branches and tags** → **Add deployment branch or tag rule** → Ref type **Branch** → `lane/*`, **Add rule**; again for `wt/*`. A run on any other branch then fails before it reaches you.
6. Under **Environment secrets**, click **Add Secret**: name `CLAUDE_CODE_OAUTH_TOKEN`, value from `claude setup-token`, click **Add secret**. Optionally the same for `ANTHROPIC_API_KEY` (the token wins when both are set).
7. Check that neither key is a repository or organisation secret (Settings → Secrets and variables → Actions → **Repository secrets** must not list them). They must live only in the `main` and `eval` environments: then a branch that deletes `environment: eval` from its copy of the workflow gets no key at all.

## Running it

1. **Actions** → in the left list, **kit eval (pre-merge)** → **Run workflow** → in "Use workflow from", pick the branch → **Run workflow**.
2. The run's first job, "what this branch changes that runs with the keys (read before approving)", finishes in seconds. The run page then shows "Waiting" with **Review deployments**.

## Before you approve (every time)

After approval, the branch's own code runs with the keys: its copy of this workflow, `kit/eval/`, and what the harness runs outside the sandbox (`kit/scripts/`, `install.sh`, `package.json`). Check:

1. **It is your run.** The run page says "Manually run by" you, the workflow is "kit eval (pre-merge)", and the waiting job is "eval smoke set against the real agents (pre-merge, approved)". Never approve a pending `eval` deployment you did not start: a branch can add another workflow that asks for the same environment.
2. **Read the list.** Open the first job's summary ("Read before approving the `eval` environment"): the files the branch changes under `.github/` and `kit/eval/`, and under `kit/scripts/`, `install.sh`, `package*.json`, versus main, each also an annotation. **If the list is missing, reject**: the branch removed it. The list is printed by the branch's own code, so for a branch you did not write, open the compare link it prints (`main...<the run's commit>`) and read the diff on GitHub itself.
3. **Nothing sends a key anywhere.** In those files: no new `secrets.` use; no `curl`, `wget`, `fetch`, `http` or other network call added; nothing printing, writing or uploading the environment (`env`, `printenv`, `set`, `/proc/*/environ`, a new artifact path); no new workflow file using `environment: eval`; no change to `environment:`, `permissions:` or `on:`. If you are unsure, reject.

The run uses the commit it was started on (`github.sha`), so a push to the branch after you approve does not change what runs.

## Approving

On the run page: **Review deployments** → tick **eval** → optionally a comment → **Approve and deploy** (or **Reject**). The second job then starts: it prints the list again, checks a key arrived (it fails loudly if not), runs the sandbox self-check, then the smoke set. The report and the redacted transcripts are kept as the run's artifact for 30 days.

## What is proven and what is not

`kit/scripts/tests/ci_policy.test.js` holds the workflow's shape: by hand only, read-only permissions, exactly one job reads a secret and it uses `environment: eval` (and in every other workflow, only `main`), the changed `.github/` and `kit/eval/` files are printed before any secret is read, a missing key fails, the smoke set (never the full set) runs, and `kit-eval-main.yml` is unchanged. `actionlint` 1.7.7 passes on it. No test proves GitHub's side: that `eval` exists, that you are its required reviewer, or that the keys are only there. This workflow has not run on GitHub.
