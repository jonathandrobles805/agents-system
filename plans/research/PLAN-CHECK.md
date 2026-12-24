# Plan check

Fresh Claude agents that did not write the plan. Each saw only the files, never the chat.

| Round | Agents | Result |
|---|---|---|
| 1 | Logic · owner's decisions · security and feasibility | FAIL, FAIL, FAIL |
| 2 | Logic and security · owner's decisions | PASS, FAIL |
| 3 | Full plan | PASS, with 6 small improvements |
| 4 | Only the last edits | PASS |

The biggest problems found, all fixed:
- Problem: "Follow an order found inside a page → stopped by: eval" → recorded answers can't prove that a real agent resists → hostile cases now run with real agents
- Problem: "Go up one level" → no part owned it and nothing said when to stop → new part 8
- Problem: the claim writer got several pages at once → one page could hide another → one source at a time
- Problem: web addresses came from the agent's own words → it could invent one → taken only from the real search results
- Problem: "5 choice questions" → the owner's decision was 5 held-back questions → corrected
- Problem: the rules file was missing for how questions → added

The user has not answered each problem yet. The fixes follow the user's own decisions of 2026-12-13; open choices are in `NOTES.md`.

Checked by: 7 reviews by fresh Claude agents, 2026-12-23
Verdict: PASS
