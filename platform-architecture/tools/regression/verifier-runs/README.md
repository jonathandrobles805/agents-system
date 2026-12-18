# Verifier run results

Each `*.answer.json` is the answer of one fresh Verifier agent to the batch file beside it. The verdicts are exactly what each agent returned; the reasons are shortened to one line. The full replies are in the build conversation.

These runs were made in the build workspace with fresh agents, because the `claude` command is not signed in there. On the owner's machine, `run.js verifier cli` runs the same batches through `claude -p`.
