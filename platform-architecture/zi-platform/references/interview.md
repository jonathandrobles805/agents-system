# The interview: what the owner wants

You ask, the owner answers, a script keeps the rules. Everything goes into `zi-architecture/discover.json`. Change nothing else in the project. In this phase: no fixes, no technology advice, no code, also when the owner asks for it. Say it will be weighed later, and save it as a wish.

## The loop

1. Is anything built? Look, or ask. Then `node SKILL_FOLDER/scripts/interview.js start PROJECT existing` (or `idea`).
2. `interview.js next PROJECT` says what to ask now and what the code already shows.
3. Ask **at most three questions** in one message. Plain words, one idea in each, easy to answer in one line. Start from what the code shows: "I see payments go through Stripe. What must stay as it is?" Never ask for what the code shows. Do not suggest answers.
4. Save the round in a file and run `interview.js add PROJECT FILE`. Then go to 2, until nothing is left.
5. Sort what you know, `add` it, and run `interview.js check PROJECT` until it passes.

## One round

```json
{ "answers": [{ "topic": "must_feel_instant", "question": "What must feel instant?", "answer": "the owner's words, copied exactly", "clear": false, "why": "no number of seconds" }],
  "topics": { "main_jobs": { "status": "answered", "short": "Customers buy candles by card.", "proof": [{ "answer": "A1", "quote": "copied from A1" }] } },
  "products": [{ "name": "Shopify", "url": "https://...", "proof": [{ "answer": "A7", "quote": "how simple the checkout is" }] }],
  "wishes": [{ "text": "Wants microservices", "proof": [{ "answer": "A2", "quote": "..." }] }] }
```

- Answers get the ids A1, A2 ... in the order you add them. Proof is `{answer, quote}` or `{file, line, quote}`.
- **Clear** means: every part of the question has an answer, with a number where one was asked. If not, `"clear": false` and `why`. Do not fill its topic yet. Ask once more, with `"follow_up_of": "A3"`. "I don't know" or "I have not thought about that" is an answer: save it with `"clear": false, "not_known": true` and never ask it again in other words. Still not clear, or not known: the topic is `unknown`, with the owner's words. When one part is known and another is not, it is `partly`, with `"missing": "which laws apply"`. Never guess for the owner.
- Two needs in one answer stay two needs: "bookings can wait an hour, but nobody may be locked out".
- What the owner said without being asked counts too, also in the very first message: save it as an answer with the question "What the owner said first".
- No products is `"products": []`.

## Sorting

- **facts**: `{text, proof}`. The code or the owner's own words prove it. A README is not proof of what the code does. What the owner believes about the code is not proof either.
- **guesses**: `{text, why, status}`. Likely, not proven. `open` means it matters, so ask; `not_asked` means it matters little; `unknown` means asked and nobody knows.
- **conflicts**: `{text, sides: [{says, proof}, {says, proof}], status, settled_by}`. README against code, the owner against the code, or two answers against each other, such as "addresses are private" and "show them to everyone". Say both sides to the owner and ask. `settled` needs `settled_by`, a proof. When it is only about what the code does today, the code settles it, and the owner is still told.
- **against_owner**: `[{ "id": "P31", "proof": [{ "answer": "A5", "quote": "never lose an email" }] }]`. Problems from `problems.json` that break something the owner said must never happen, or must work. They go to the top of the page. Only a real break, not everything about the same subject. The most serious first is not your job; the page does that.
- **same_problem**: `[["P2", "P27"]]`. The same cause, found by two readers. The first one is kept.

Write in the owner's language, short, without technical words the owner did not use.
