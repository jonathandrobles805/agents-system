# How others do this, and what we must change

Researched 2026-12-22, after two failed pilots. It should have come before the first one. Sources are at the end. Paraphrased; read them before relying on a detail.

## What others do, and what we did

| Practice | Who | What we did | Gap |
|---|---|---|---|
| Run the old and the new version on the same cases at the same time | Anthropic, skill-creator | Compared a new part with old scores from other parts and projects | **Large.** We cannot say that either pilot beat the old skill |
| A good task is one where two experts would give the same verdict | Anthropic, evals | Two auditors split on 21 of 60 claims, then 5 of 51 | **Large.** "Correct" was not defined well enough |
| Let a judge answer "unknown" | Anthropic, evals | Judges had to pick a side | **Large** |
| Calibrate AI judges against a person | Anthropic, evals and harness design | No person has judged one claim | **Large** |
| One judge for each quality | Anthropic, evals | Correctness and meaning are apart; the Verifier judges all at once | Small |
| Start with 20 to 50 cases from real failures | Anthropic, evals | 45 cases, nearly all on two toy projects | **Large.** 45 of 45 passed while the pilot failed |
| Run each case several times | Anthropic, evals and skill-creator | Verifier cases 3 times; each pilot once | **Large.** One pilot is one roll of the dice |
| One verifier for each finding, reporting a confidence, and drop the weak ones | Anthropic, security review | Ten claims for each Verifier, no confidence | Medium |
| Report just findings that matter, each with how it goes wrong | Anthropic, security review | 17 of 21 findings in pilot 2 were rated low, with no consequence | **Large** |
| A fact cut too small can pass while its context is lost | "Molecular facts", 2024 | Pilot 1: 61 of 61 correct, 2 of 45 kept their meaning | **The exact mistake of pilot 1** |
| Remove one part of a harness at a time, to see which ones matter | Anthropic, harness design | Several rules changed at once | Medium |
| Explain why, and use few hard rules | Anthropic, skill-creator | More rules after each failure | Medium |
| A separate, sceptical evaluator, tuned by reading its logs | Anthropic, harness design | Yes, but tuned on toy cases | Small |

**What we already do as they do:** separate writers and judges, evidence by file and line, checks by script before checks by AI, hidden traps, limits set in advance.

**What nobody claims:** we found no published system that shows 95% correct claims **and** full coverage for a whole codebase. CodeWiki, a research system that documents whole projects, reports a quality score of 68.79% on its own rubric, against 64.06% for DeepWiki. That measures something else, so the numbers cannot be compared with ours. It does show that the task is hard.

## Gates a script can enforce

No version is called better, and no larger test is started, unless every gate passes. The operator cannot waive one.

| # | Gate | The script refuses when |
|---|---|---|
| 1 | **Side by side** | There is no score for the old version on the same part, judged by the same auditors in one shuffled set |
| 2 | **Unknown is allowed** | A judge's file has no way to say `unknown`; or over 10% are unknown, which means the task is unclear |
| 3 | **Judges agree** | Two judges agree on under 90% of the claims. Then the definition is fixed first, and no score is printed |
| 4 | **Calibrated** | The judges have not first matched a person on at least 9 of 10 sample claims |
| 5 | **Real mistakes** | The Verifier has not been run on the set of real mistakes; or it scores below the last version |
| 6 | **Three runs** | There are fewer than three runs. All three are shown; none is dropped |
| 7 | **Both at once** | Correctness and meaning do not both pass in the same run |
| 8 | **One change** | More than one thing differs from the last version |

Gates 1, 2, 3, 4, 6 and 8 are not built. Parts of 5 and 7 are.

## The proposed design

Not a new set of writing rules. It takes apart two jobs that we had mixed:

1. **The map**: what exists and what connects to what. Taken from the code by script where possible. It needs no meaning, just facts.
2. **The findings**: what can go wrong and why it matters, high and medium only. Few, whole, each with its own Verifier. Low facts are not findings and are not verified one by one.

This is close to how Anthropic's security review works, and it moves the cost from trivia to what matters. It is a proposal: the first side-by-side run decides whether it beats the old skill.

## Sources

- Anthropic, Demystifying evals for AI agents: https://www.anthropic.com/research/demystifying-evals-for-ai-agents
- Anthropic, Harness design for long-running application development: https://www.anthropic.com/engineering/harness-design-long-running-apps
- Anthropic, Code Review: https://code.claude.com/docs/en/code-review.md
- Anthropic, security review command: https://github.com/anthropics/claude-code-security-review (`.claude/commands/security-review.md`)
- Anthropic, skill-creator: https://github.com/anthropics/skills (`skills/skill-creator`)
- Gunjal and Durrett, Molecular Facts, 2024: https://arxiv.org/abs/2406.20079
- CodeWiki, 2025: https://arxiv.org/abs/2510.24428
