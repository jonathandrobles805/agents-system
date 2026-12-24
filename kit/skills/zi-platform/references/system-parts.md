# The whole system, part by part

A senior engineer does not ask "is the database right?" but "does every part serve what this product is for, and do the parts serve each other?" Go through all eighteen parts. For each, start from what the product needs, never from what is popular, newest or quickest to produce.

This page is a starting point in the kit's own words, **not evidence**. It names kinds of technology, not winners: products and prices change, so look up the current state of any product before you recommend it, and cite what you opened.

## First: what stage is it, and what stage must it reach?
| Stage | It is enough that | It is not enough that |
|---|---|---|
| prototype | it shows the idea; losing the data is annoying | — |
| live | real people rely on it: data is backed up, changes can be undone, failures are noticed | it works on the author's machine |
| business-critical | people lose money, health or trust when it fails: recovery has been rehearsed, access is recorded, one failure does not stop everything, changes are reviewed, load has been measured | it has not failed yet |

Judge every part against the stage it must reach. Software that other people install has many stages at once: judge it for the most demanding operator it promises to serve, and say what the smallest one gets. Most software written quickly with AI is a prototype in clothes of the next stage: it works when everything goes well. Look for what is missing when things go badly, because no screen shows that.

## The parts
| Part | The question that decides it | Forces that change the answer | Wrong reason to choose |
|---|---|---|---|
| What only this product has | Which part would not exist in an ordinary app, and is it treated as the heart? | connecting machines; signing with a key; matching orders; splitting a payment; moderating; routing | giving it one line among the ordinary parts |
| Screens and apps | Where are people when they use it: a desk, a phone, a factory floor, offline? | search engines must read it; works without network; device features; how often screens change | "it is what the template used" |
| Language and runtime | What is the hard part: many connections, heavy calculation, correctness, safety, machine learning, device control? | libraries in this field; speed that must be predictable; memory safety; who can be hired; what the team knows | benchmarks of work this product does not do |
| Structure of the code | What changes together, and who changes it? | number of teams; parts that fail or grow differently; how clear the borders are | services because large companies have them |
| API and contracts | Who calls it, and can you change them at the same time as you? | outside callers; phones on old versions; live updates; large downloads | one style for every case |
| Sign-in and permissions | Who may do what to whose data, and who checks? | several organisations; roles; staff acting for users; sign-in from a company | a library's default roles |
| Main database | What is the truth shaped like, and what may never be wrong? | relations; money; one record or whole sets; the rules the database itself must keep | "it scales" with no number |
| Specialised storage | Is there data whose reading or writing is unlike the rest? | readings over time; events by the billion; text search; links between people; similarity; balances | adding a store for a few thousand rows |
| Cache | What is slow, is read again and again, and may be a little old? | who sees old data; what clears it; what happens when it is empty | hiding a query that should be fixed |
| Background work and messages | What may finish later, and what if it happens twice or never? | order; bursts; a step that cannot be repeated; how it is noticed when work is stuck | a queue between two things that must agree now |
| Files and media | How large, how many, who may see them, how long? | resizing; streaming; private links; deletion | storing them wherever the first upload went |
| Outside services | What happens to the user when this one is down, slow, dearer or closed? | money; messages; identity; can it be replaced | trusting an answer that never arrived |
| Security and compliance | What would an attacker want, and what does the law ask? | secrets; personal, health or card data; audit; where data may live | a checklist without the product in mind |
| Hosting and releases | Who runs it at night, and how is a bad change taken back? | region; steady or bursty load; hardware on site; skills | what the tutorial deployed to |
| Monitoring and support | Who notices first, you or the customer? | which failure is silent; what must wake somebody; how staff look up one customer | charts nobody looks at |
| Testing | Which mistake would hurt most, and which test would catch it? | money; permissions; migrations; old versions | a coverage number |
| Backup and recovery | How much may be lost, how long may it be down, and who has tried it? | every store, files and keys included | a backup nobody has restored |
| Cost and team | What does it cost at today's size and at ten times, and who can keep it alive? | price per user; lock-in; one person who knows it all | cheapest this month |

## Fit the parts to each other
After the parts, read the whole drawing again and ask:
- Does one part promise something another cannot keep? Instant screens over data that arrives late; a retry on top of an action that cannot repeat.
- Is the same fact kept in two places, and which one wins?
- If this part stops, what else stops? Follow it to the user.
- How many different technologies must one person know to fix it at night? Remove one if the needs allow.
- What would have to be true for the opposite choice to be right? If it is nearly true, say so.

## Signs of an answer that came too easily
Stop and look again when you notice one of these in your own draft:
- the recommendation would be the same for any product;
- every verdict is "right", or the fix is always "add" something;
- the reason is "best practice", "modern", "scalable" or "simple" with no need behind it;
- there is no number where a number decides;
- the alternative was chosen to lose;
- nothing was said about money, people or the day it breaks.
