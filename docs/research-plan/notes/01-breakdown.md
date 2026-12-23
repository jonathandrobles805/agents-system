# Research, step 1: research broken into its functions

What this is: every job that "doing research" contains, how people who research for a living do it, and how software
engineers do it.

Human methods used as the yardstick:
- **PRISMA 2020** (systematic reviews): identify records → remove duplicates → screen → assess eligibility → include,
  with a count and an exclusion reason at every stage; an *updated* review carries the previous review's studies.
- **SIFT** (fact-checkers, Mike Caulfield): Stop · Investigate the source · Find better coverage · Trace the claim to
  its original context. Lateral reading: judge a source by what others say about it, not by the page itself.
- **ACH** (intelligence analysis, Richards Heuer): list every hypothesis → list evidence → matrix → judge
  *diagnosticity* (which evidence tells hypotheses apart) → try to disprove, not confirm → sensitivity check → report.
- **Software engineering**: the spike (a time-boxed question), reading code at a pinned commit, reproducing behaviour
  by running it, docs read for the exact installed version, ADRs and wikis as prior work, code review as second check.

## The 16 functions

| # | Function | Researcher (PRISMA / SIFT / ACH) | Software engineer |
|---|---|---|---|
| F1 | **Frame**: what decision the answer serves, what "answered" means | PRISMA fixes eligibility criteria *before* searching | A spike states its question and its time box |
| F2 | **Decompose**: split into sub-questions, cover angles | ACH: generate *all* hypotheses; STORM-style perspectives | "How does X work / what calls it / what tests exist" |
| F3 | **Prior work**: never redo what is known | Literature review; PRISMA updated reviews carry old studies | Search ADRs, docs, wiki, old PRs |
| F4 | **Budget**: effort scaled to difficulty | Protocol sets scope and stop rule | Time box |
| F5 | **Find sources** | Several databases + other methods (PRISMA); "find better coverage" (SIFT) | `git grep`, `git log`, lockfile, official docs, issue tracker |
| F6 | **Screen sources**: quality, primary over secondary, exclusion reasons | PRISMA screening with reasons; SIFT "investigate the source" | Official docs over blogs; source over docs |
| F7 | **Acquire and preserve**: chain of custody | Archive the page; cite the exact edition | Pin the commit; vendor the lockfile |
| F8 | **Extract evidence** | Data-extraction form per study | Read the exact lines; run the command |
| F9 | **Link claim to evidence** | Quote with page; trace to original (SIFT) | `path:line`, commit SHA, command + output |
| F10 | **Verify independently**: does the evidence support the claim, try to disprove | Peer review; fact-checker; ACH disconfirmation | Reproduce; second reviewer |
| F11 | **Handle gaps** | Confidence levels; "insufficient evidence" is a valid result | "Unknown, needs a test/owner" |
| F12 | **Synthesize**: confidence and recommendation | ACH tentative conclusion + sensitivity | Write-up with recommendation |
| F13 | **Record and register** | PRISMA flow diagram + report | ADR, wiki page |
| F14 | **Keep fresh** | Living reviews | Docs go stale with versions |
| F15 | **Hand off** | Report to the decision maker | Link the spike result in the ticket |
| F16 | **Measure quality** | Reproducibility, audit | Tests for the tool |
