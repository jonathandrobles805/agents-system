# zi-research gap: evidence verification

Scope: three holes in how research evidence is checked: code citations, external sources, claim support.
Code citations are to the working tree of branch docs/skill-format. Experiments ran in a throwaway repo under the
session scratchpad (`gapA/repo`: one 6-line `src/auth.js`, one research file per case).

## Hole 1. Code citations: what passes today that should not

How the check works now:
- A snippet is optional. It is the first backticked span of 4+ characters *after* the tag, and it is checked only if
  one exists (`kit/scripts/validate_docs.js:293`, `:431-437`: `if (snippet) { ... }`).
- The path is joined to the root with no containment check (`kit/scripts/kitlib.js:346`: `path.join(root, rel)`).
- Without `--commit` the working tree is read (`kitlib.js:337-351`). The SubagentStop hook never passes one: it runs
  `--changed` with `cwd` as the repo (`validate_docs.js:855-866`). zi-research step 4.2 doesn't pass one either
  (`kit/skills/zi-research/SKILL.md:76`), though step 3.2 already knows `<commit>` (`SKILL.md:63`).
- A `[verified: cmd]` finding needs only a fenced block to be present (`validate_docs.js:450-466`).

Results (`node kit/scripts/validate_docs.js docs/research/<case>.md --repo .`):

| case | bullet (abridged) | result | should be |
|---|---|---|---|
| nosnip | `[verified: src/auth.js:2-2]` with no snippet | **valid** | reject |
| short3 | ``[...:3-3] `ok` `` (2 chars: the regex skips it, so it counts as no snippet) | **valid** | reject |
| short4 | ``[...:1-5] `user` `` (common word, claim "hashes with bcrypt") | **valid** | reject |
| snipbefore | `` uses `bcrypt.compare(pass)` [verified: src/auth.js:2-2] `` (fake code placed before the tag) | **valid** | reject |
| twosnips | `` [...:2-2] `if (!user)` and `bcrypt` used `` (second span never checked) | **valid** | flag |
| wholefile | `` "timeout is 30 seconds" [...:1-6] `TIMEOUT_MS` `` | **valid** | hole 3 |
| notsupport | `` "timeout is 30 seconds" [...:6-6] `export const TIMEOUT_MS = 3000;` `` | **valid** | hole 3 |
| outside | `` [verified: ../outside.txt:1-1] `secret outside repo` `` | **valid** (wt) / missing-file at `--commit HEAD` | reject |
| symlink | `src/link.txt -> ../../outside.txt`, cited | **valid** (wt) / missing at HEAD | reject |
| gitdir | `` [verified: .git/HEAD:1-1] `ref: refs/heads` `` | **valid** | reject |
| untracked | cites `src/new.js`, created after the commit | **valid** (wt) / missing at HEAD | reject |
| cmdfake | `[verified: cmd]` + a fenced block of made-up output | **valid** | see 2c |
| abs | `[verified: /etc/hosts:1-1]` | rejected (joined under root) | ok |
| wrongsnip | the snippet is not in the cited lines | rejected | ok |

Hook mode (`{"hook_event_name":"SubagentStop","cwd":...}` on stdin) flagged only twosnips (multiple tags, in a
variant), wrongsnip and abs. So in the real hook path, the outside, symlink, untracked and .git cases all pass.

Existing corpus (`docs/research/**/*.md`, bullet lines): 17 `[verified: path:N]` citations, 8 with no snippet,
2 with a snippet under 12 characters, 13 `[docs:]` tags. A stricter rule breaks re-verification of those 8, not CI,
because only changed docs are validated (`validate_docs.js:869`).

Options:
- A. Require a snippet and a minimum length only. Cost: zero tokens and zero time. `user` still passes at 4 chars,
  and any length rule can be gamed with a long common line like `return ok;`.
- B. **Require a snippet that is specific (recommended):** at least 8 non-space characters, and either it occurs
  exactly once in the whole file or it is at least 24 characters long. The snippet must also sit inside the cited
  range (already checked). This is the same thing Anthropic's citations do: they point at a span in the source, and
  the smallest unit is a sentence, not a word (see hole 2). `TIMEOUT_MS` passes (one occurrence); `user`, `ok` and
  `return ok;` fail.
- C. Require every backticked span in the bullet to be in the range. Rejected: claims name identifiers from other
  files, so this gives false positives. A claim that quotes code the source doesn't have is hole 3's job.

Also, as zero-cost script rules:
- Containment: reject absolute paths, `..` segments and `.git/`; then `realpath(root/rel)` must lie under
  `realpath(root)`. That closes the symlink escape. Breaking case: research about an external repo
  (`docs/skill-format/research/gpt-researcher/review.md:3` cites `path @ 38bfe68` of another checkout). Those citations use bare
  `@ commit` form, not the tag, so they are unaffected. If tagged external citations are ever wanted, they need an
  explicit `[verified: ext/<name>:path:N]` with a declared checkout. Out of scope.
- Resolve at the research file's own `Commit:` header by default, for type research (an explicit `--commit` still
  wins). The hook needs no flag, and untracked or planted files fail. Risk: a researcher who reads a dirty working
  tree gets a mismatch. That is a real inconsistency, so the failure is correct. Not sure: whether short hashes are
  ever ambiguous. `git show` fails closed in that case, so it is safe.
- A snippet placed before the tag (snipbefore): require the snippet to *follow* the tag on the same bullet. That is
  already the case. Then add the rule "no snippet after the tag means `citation-no-snippet`", which catches it.

Files: `kit/scripts/validate_docs.js` (resolveCitations, research), `kit/scripts/kitlib.js` (new `insideRoot`),
`kit/scripts/tests/validate_docs.test.js`, `kit/templates/research.md:12` (state the snippet rule),
`kit/agents/researcher.md:30`.
Test first: add the 10 failing cases above to `validate_docs.test.js` as rules `citation-no-snippet`,
`citation-weak-snippet`, `citation-outside-repo` and `citation-missing-file` (untracked, via the Commit header). Each
should fail today with "1 file(s) valid", which is what I observed.

## Hole 2. External sources ([docs: URL @ version])

Today: no quote is required. `[docs: https://... @ 2026-11-30]` with no quote passes (case docsnoquote), and
`http://x @ 2026-11-30` passes too (docsfake). Only `startsWith("http")` and a version that is not "latest", "current"
or "?" are checked (`validate_docs.js:440-446`).

What Anthropic's Citations feature does (platform docs, Citations):
- `cited_text` is *extracted by the API*, not written by the model, "so citations are guaranteed to contain valid
  pointers to the provided documents" (https://platform.claude.com/docs/en/build-with-claude/citations).
- Plain text and PDF sources are "chunked into sentences", so the smallest thing Claude can cite is one sentence
  (same page).
- Web search citations carry `url`, `title` and "`cited_text`: Up to 150 characters of the cited content"; those
  fields do not count toward tokens (https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool).
- The lesson: what is guaranteed is that the pointer is real, not that the text supports the claim. Support stays a
  separate problem, which is hole 3.

Challenge to the owner's proposal:
1. "URL + version/date + exact quote" by default: **agree**, and make it enforceable. Rule `docs-no-quote`: a
   backticked quote after the tag, at least one sentence (20 chars or more), at most about 300 chars, so it is a
   passage and not a page. This adds no friction for small searches, because the agent already has the text.
2. "Save the quoted paragraph (not the page) for high-risk claims": **partly disagree with the mechanism.** A
   separate saved-paragraph file adds nothing a longer inline quote does not already give. A script can't prove the
   saved file came from the page either, because the agent writes both. What it does add is surrounding context
   (for example "deprecated, except when..."). So: for high-risk, allow a fenced `> quote` block under the bullet of
   up to about 1,200 chars (like cmd output), plus `fetched: <date>`, in the research file itself. No new artifact
   type.
   Trigger problem: the risk of a spec (`kit/templates/spec.md:7`) is not known at research time. Specs cite research
   by slug, not by finding (`spec.md:6`), so "claims a spec relies on" can't be found mechanically. The options:
   (a) use the goal's or lane's risk, or high-risk keywords in the question (`kitlib.js:27-31`); or (b) when zi-plan
   marks a spec high-risk, it re-runs zi-research `reverify` on the cited slugs with the "full paragraph" rule. I
   recommend (b). It costs time only where risk is real.
3. A trap the proposal misses: **WebFetch returns a small model's answer about the page, not the page.** This run
   showed it: asked to quote verbatim from a truncated page, WebFetch's model said it "can't quote those sections
   verbatim". In other runs it can paraphrase and present it as a quote. So the researcher must ask WebFetch for
   verbatim quotes, or `curl` the raw or markdown page (`.md` variants exist for code.claude.com and platform docs).
   Edit `kit/agents/researcher.md:32`.

What a script can verify (zero tokens, offline):
- URL shape, a pinned version or date, quote present, quote length bounds.
- **Provenance from the transcript.** SubagentStop input includes `agent_transcript_path`
  (`docs/research/claude-code-hook-attribution-probe.payloads.jsonl:1`, top_level_keys). The subagent transcript
  holds every tool_result with its content (I inspected this session's `subagents/agent-*.jsonl`). The hook can
  therefore require that each `[docs]` quote, each code snippet, and each `[verified: cmd]` output block appears in
  some tool_result of that researcher's own WebFetch, WebSearch, Read or Bash calls. That closes cmdfake and made-up
  quotes, and enforces the template's "lines you read in this session" (`research.md:12`), which nothing checks
  today.

What a script cannot verify: that the live page said it (WebFetch is mediated); that it still says it; that the
quote supports the claim. A network re-fetch inside the hook is rejected: it adds latency, pages rendered by JS,
rate limits and flaky failures, which is friction on every search. Offer it on demand instead
(`kit research recheck-docs <slug>`, a later item).

Not sure about these:
- The transcript is an internal format. The hooks docs steer toward `last_assistant_message` "instead of reading the
  transcript" (https://code.claude.com/docs/en/hooks). Large results are saved to a side file and only a preview stays
  inline, so the checker must follow `tool-results/*.txt`.
- When the transcript is missing or unparsable, the check should be skipped with a warning (fail open), not
  blocking.

Files: `validate_docs.js` (docs-no-quote; `--hook` reads `agent_transcript_path` for rule `evidence-not-in-session`),
`kitlib.js` (transcript reader), tests with a fixture `.jsonl`, `research.md` (docs bullet format), `researcher.md`.
Test first: docsnoquote and docsfake fail as `docs-no-quote`. A fixture transcript without the cmdfake output fails
as `evidence-not-in-session`, and one with it passes.

## Hole 3. Claim support: a real snippet that does not support the claim

Case notsupport is the target. The claim says "30 seconds" and the source says `3000` (ms). It passes every rule
above. Only a reader can catch it.

| option | tokens | time | friction | quality | risk |
|---|---|---|---|---|---|
| S. script heuristic: numbers or identifiers in the claim missing from the cited lines | 0 | ms | none | catches 30 vs 3000, blind to meaning | false positives on units and derived numbers |
| P. `type: "prompt"` SubagentStop hook | small | 30 s timeout | none | its input is the hook JSON, not the file | can't see the evidence |
| H. `type: "agent"` hook | medium | 60 s timeout | none | sees files | "experimental and may change" (hooks docs) |
| R. researcher re-checks itself | medium | +1 turn | none | confirmation bias | lazy |
| **D. claim-checker subagent spawned by zi-research step 4** | about 0.5-1k in per claim | about 10-30 s per file in parallel | none for the human | fresh context, sees only the packet | needs anti-laziness devices |

Recommendation: D, with S as a hint inside the packet and not as a blocker.
- What it sees: a script-built packet (`kit validate_docs <file> --claims-packet --json`). Each `[verified: path]`
  finding gives `{id, claim text with the tag stripped, the exact cited lines read at the Commit}`. Each `[docs]`
  finding gives `{id, claim, quote}`. Each `[inferred: from F1,F3]` gives `{id, claim, the text of F1 and F3}`.
  The checker never sees the research file, the question, or the researcher's reasoning.
- Agent: new `kit/agents/claim-checker.md`, `model: haiku` (the cheapest tier is enough for entailment over 40
  lines). Tools: `Read` at most. Not sure whether a subagent with no tools is allowed; if it is, use none.
  Second opinion on `sonnet` for any `unsupported` verdict (to cut false failures) and for every claim in high-risk
  lanes.
- Sample or all: **all.** About 5-15 findings per file, each packet a few hundred tokens. Sampling saves very little
  and misses exactly the one claim the spec rests on.
- When: zi-research step 4, after `kit validate_docs` passes and before step 5 Register. Unsupported claims go back
  through the existing "fix only these violations" loop, limited to 2 returns (`SKILL.md:77-80`).
- Output: one JSON line per id: `{id, verdict: supported|partial|unsupported, support_quote, reason}`.
  `support_quote` must be a verbatim substring of that packet's lines. `kit validate_docs --check-verdicts` verifies
  this mechanically, so "supported" with no real anchor is rejected.
- Avoiding laziness: (1) the support_quote rule above. (2) **Canary decoys**: the packet script adds 1-2 mutated
  copies of real findings (a number changed, a negation flipped, the identifier swapped for one from another file),
  with ids the checker can't tell apart from real ones. If any decoy comes back `supported`, the batch is void and
  is re-run on sonnet. (3) Shuffled order, and every claim judged on its own.
- Reports nothing to the research file, so the skill still writes only research files. Verdicts appear in the step 7
  Output as `Claims: <slug> 9/9 supported | F3 unsupported: <reason>`.

Breaking it:
- Haiku may call "partial" for claims that combine two findings. Treat partial as pass with a note, and only
  `unsupported` blocks.
- Decoys built by mutation can be accidentally true ("3000" changed to "3,000"). The mutator must change the value.
- A claim that is unsupported but trivial costs a fix loop. Acceptable.
- Cost on a 4-question run: 4 parallel haiku calls. Not measured. Measure on the zi-research evals
  (`docs/skill-format/evals/zi-research.json`) before committing to defaults.
- Not sure: the Agent tool's per-spawn model override versus the agent frontmatter `model` field, and whether
  zi-research's `allowed-tools` (`SKILL.md:5`) needs `Bash(kit validate_docs *)` widened. It already matches.

Files: `kit/agents/claim-checker.md` (new); `validate_docs.js` (`--claims-packet`, `--check-verdicts`, decoys);
`kit/skills/zi-research/SKILL.md` (step 4: pass `--commit <commit>`, add step 4b claim check, add the Output line);
`kit/architecture.json` (register the agent, if agents are listed there); an eval case in
`docs/skill-format/evals/zi-research.json`.
Test first: a packet test where notsupport plus one decoy are given and the stub verdicts mark everything supported.
`--check-verdicts` must reject it (the decoy is supported, and the support_quote "30 seconds" is not in the lines).
Then an eval where a planted unsupported finding has to come back `unsupported`.

## Order
1. Hole 1 script rules and the Commit header. Zero cost, and they close 8 of the 12 passes in the table.
2. `docs-no-quote` and the WebFetch verbatim instruction.
3. Transcript provenance (fail-open).
4. Claim-checker. It costs the most and needs evals first.
