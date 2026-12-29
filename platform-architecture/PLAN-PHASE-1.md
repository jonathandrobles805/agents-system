# zi-platform, Phase 1: the only plan

**Goal:** give Phase 2 true, approved files about any project, built or only an idea: what exists, what the owner wants, facts with proof, open questions, problems. No fixes yet. It follows the owner's Phase 1 diagram.
**For:** projects that keep growing, at a professional level. TypeScript first. Another language: an honest "could not read", until a project needs it.
**Now:** 29 Dec. The skill reads code, but it does not run it. The owner wants most problems found, not only those in the riskiest files, so step 8 is added: run the app, read every file, scan for security holes, one list. Next: 8.0, then 8.1 to 8.3, the cheap part, with the tests the project already has. No test tool of our own. Nothing of step 8 is built yet. Nothing private is written here

## The design
| Layer | Job | With |
|---|---|---|
| 1. Index | Which code uses which, exactly | SCIP, one reader for each language |
| 2. Inventory | Apps, packages, screens, APIs, tables, permissions, and what is not explained | What we built. Nothing is removed |
| 3. Catalog | One standard format for every project, with owners | Backstage's format, `catalog-info.yaml` |
| 4. The owner | What he wants. Facts apart from guesses | 3 questions at a time; scripts check the proof |
| 5. Checks | Proven problems, and what was not read or not run | Scripts, then AI on the files, then the running app (step 8) |
| 6. Approval | One page, yes or no, and the files for Phase 2 | The owner |

## The steps
In order. A step is done when its test passes and the result is written here.

| Step | What we do | It passes when | Done |
|---|---|---|---|
| **0.1** | Take the private project's names out of our tests | A search finds none. All tests still pass | Yes: 52 of 52 |
| **0.2** | Save the work outside this workspace | The owner has a copy, and with his yes it is on a GitHub branch | Done 23 Dec: branch wt/phase-1-parts |
| **1.1** | Install scip-typescript and Backstage's checker in the workspace, without running install scripts | Each does its job with the network off. With the network on, a recorder shows every address it tries to reach, and the list is written here | Done 23 Dec: both work with the network off. Recorder with the network on: 0 addresses |
| **1.2** | Index one public project (Outline) | Done in 10 minutes. A checker that did not run it opens 20 random links: all are real | Done 23 Dec: 2 min 16 s, 20 of 20 links real. Checked by a script, not yet by a separate checker |
| **1.3** | Compare with our own links | Each kind of difference is explained. The better one is kept for this job | Done 23 Dec: SCIP finds all our links but 2, and more uses. SCIP is kept for following, ours for the picture |
| **1.4** | Follow one action, from the button to the database | A checker opens every step: a real file and line. Gaps are shown, not hidden | Done 23 Dec, all 105 actions of Outline: 29 are called sure, and a separate checker found those 29 paths right. 38 looked complete at first, so guesses and menus are now marked. The main table is not claimed: nearest was right only 19 of 32 times, so all tables are listed. Open: addresses made in code (29 or more actions) are shown as gaps, not followed |
| **STOP** | **The owner looks at that one action** | He understands it | |
| **2.1** | Try the inventory on 6 projects never seen: 4 TypeScript, 2 in other languages, and again on the 5 of the first blind test | All 4 TypeScript projects reach 95% of the real tables and APIs; what is left is marked "could not read". The others say "could not read" wherever something exists. Login, roles, hosting and tests are right or "could not read". One silent "not found" fails the step | Mostly passed 23 Dec. The 4 TypeScript projects reach 93 to 100% of tables and APIs, but only after rules were added for them. Two more projects, first try with no change: APIs 97% and 68%, tables 80% and 100%. So rules alone do not hold on a new project. New: an AI check, `agents/inventory-checker.md`, that looks for ways of writing the rules do not know. On those two it found every gap, in under 2 minutes. The 2 in other languages say "could not read". A list that is not complete now says so |
| **2.2** | A project with its own `architecture/` folder or inventory: read it, compare, and write ours in another folder | The gaps are listed. Its files are unchanged. Needs the owner's yes for the new folder name | Done with 6.3: the project's own architecture files are named, read and compared; where they and the code disagree it is a conflict. They are never written to |
| **3.1** | Write `catalog-info.yaml` from the inventory: one entry for each app, package, API and database, never for each file | Backstage's own checker accepts every entry | Done 23 Dec: `scripts/catalog.js`. Backstage's checker accepts every entry on 17 public projects |
| **3.2** | Run it again after a change: a part added, changed, removed | New ones are added, owners are kept, missing ones are flagged and never deleted without a yes | Done 23 Dec: tests for added, changed, gone, removed with a yes, and entries written by hand. Running it twice changes nothing |
| **3.3** | Ask who owns each new part | No owner is made up. Without an answer it says "unknown" | Done 23 Dec: "unknown" until someone says. One answer covers the APIs and database of a part |
| **STOP** | **The owner looks at the catalog** | | |
| **4.1** | Find what the code cannot answer, and ask 3 at a time: the 7 topics of the diagram, and up to 3 products he likes, with links | On the shop project with written answers: every topic is answered or "unknown", in his own words. Nothing is asked that the code shows | Done 23 Dec: `scripts/interview.js`, `references/interview.md`, 10 tests. Live on the shop project with written answers: 5 rounds, never more than 3 questions, all 7 topics answered, partly or unknown in his own words. It also saw that the owner talks about discount codes the code does not have |
| **4.2** | The path for only an idea, with no code | A made-up idea with written answers gives the same files, with no invented code facts | Done 23 Dec: the kitchen idea with written answers. "Fast" was asked again and became one second; the address conflict was raised and settled; no code fact and no technology was made up |
| **4.3** | Sort everything: facts with proof; guesses and conflicts apart. Ask again once, then "unknown" | A script opens the proof of every fact. A planted conflict (README against code) lands in open questions | Done 23 Dec: `interview.js check` opens each proof, and refuses a README as proof and words the owner never said. The planted PostgreSQL conflict was found and settled by the code |
| **5.1** | A script ranks the files: money, keys, login and permissions first, then real actions, then odd findings | The list says why each file is on it | Done 23 Dec: `scripts/reading_list.js`. The signs are written below |
| **5.2** | AI reads that list only, within a limit set before it starts | Two projects with 5 planted problems each: the shop, and one never seen, where a separate agent plants them and keeps the answers apart. At least 4 of 5 found in each. After a failure, the next try uses a new project that nobody has seen | Passed once with the last version, 23 Dec: only big problems, a limit of 800,000 characters. 4 of 5 found while reading 12% of the risky code; the missed one was not on the list. Earlier versions, small bugs too: 4 of 5 and 3 of 5. The second project of this step is done with step 7.2 |
| **5.3** | A second AI checks each reported problem, and we look again once | A checker opens the proof of every problem. Each one says where it is, what it causes and how sure we are. Not proven: follow that action again once, then it goes to open questions | Done 23 Dec: `agents/problem-checker.md`. It refused 5 of 5 false reports that were mixed in. Looking again once is a rule in SKILL.md: an agent that fails is started once more |
| **5.4** | Compare layer 5 with plain Claude: same model, same two projects, 3 runs each, 12 runs, 10 minutes at most for each | See "What better means" below | |
| **5.5** | Run again after a change | Only changed files, and what uses them, are read again | |
| **6.1** | Write the six files for Phase 2: inventory, project overview, products he likes, findings, open questions, problems | A script finds no missing file, no fact without proof, and no fix | Done 23 Dec: `scripts/problems.js` and `scripts/summary.js`. A wrong quote is dropped, and a problem that no second AI checked stops the list. The files have no place for a fix |
| **6.2** | One page: what exists, the problems, what was not read, yes or no. "No" leads to a correction | A later change to the results asks for a new yes | Done 23 Dec: one page, under 400 words on the shop project, and a page for the idea. A yes needs the words of the owner; a later change to the results asks for a new yes; a no is kept with its reason |
| **6.3** | Connect all of it to the skill: one command first asks if anything is built, picks the path, and runs steps 1 to 6. The old long run stays in git but no longer starts | On the shop project, from start to approval, in under 1 hour | Done 23 Dec: `scripts/discover.js`, and `/zi-platform` starts it. The shop project passes from start to approval by script. Live on a public app of 1,090 files: 6 minutes to the page, then a "no" that was corrected, then a yes. The old long run is kept in `references/long-run.md` and does not start. Not done: the 2 old tests with the real gitleaks, and `follow.js` is not used by the command, because SCIP is not installed for the owner; an AI follows the action and a script opens every step |
| **7.1** | The owner's project, all layers, with the network off for every tool that reads it | He and his agent find no important mistake | |
| **7.2** | One project never seen, and one idea without code | The same. Then the goal above is reached | |
| **8** | **Find most of what is broken.** Two ways, because each finds what the other cannot: running shows what breaks on the screen, reading shows what goes wrong only in rare cases. The cheap part comes first. Each part is done once by hand on a real project, and only what found real problems is built into the skill | | |
| **8.0** | Nothing learned is lost. Lasting results are kept apart from temporary work files, and a new run clears only the temporary ones. One way to save, used everywhere: a file is whole or not there. Old results stay until the new ones are complete. Each result remembers the code it came from, so only changed code is checked again. Plain files, no database and no new library | Two faults proven on 29 Dec each have a test that failed before: a button the AI showed to be wrong became "proven" again after a rerun, and a round started twice lost the list of problems. A run stopped halfway goes on in a new session. Every place where the skill deletes something was looked at. A fresh AI reviewed the code | |
| **8.1** | Start the app on a copy, outside the project, with a new empty database and stand-ins for payments, email and other services. Never a real key, a real customer or a live address. Packages are installed only in the copy, after the owner's yes. After that the network is off | On a test project with a key that looks real: the key is not used, nothing leaves the computer, and no file of the project changed. An app that cannot start is told as "not run", with the reason | |
| **8.2** | Run the checks and tests the project already has | A planted failing test is shown with its real message. What did not run is named. No test is changed to make it pass | |
| **8.3** | A browser opens every screen and uses every button, once as each kind of user. The list of screens and buttons from layer 2 says what there is to visit. A button that was "best guess" becomes "proven" when the running app shows its API | The page says how many of the known screens and buttons were reached, and names the rest. Each problem has the steps to repeat it, and happened twice | |
| **STOP** | **The owner sees what running found, and says yes to the cost of 8.4 and 8.5** | | |
| **8.4** | AI thinks of ways to break each important action, and tries them on the running copy: twice at once, the wrong person, a wrong value, stopped halfway, an old link, messages in the wrong order. It also tries the serious problems that reading found | The list of tries is written before the first one, with a limit. Each serious problem from reading becomes "happened", "did not happen" or "could not be tried" | |
| **8.5** | Read every code file with logic, in rounds, so that it can stop after any round and go on later | Every such file is "read" or named with a reason. The owner sees the cost first. The estimate is corrected from measured runs: the last one cost well over its estimate. The check of the buttons does not start again when only the list of APIs grew | |
| **8.6** | The Claude Security plugin, on a copy in the results folder. The skill calls it and copies nothing from it | First a tiny folder shows that the skill can start it and wait for it. If not, the skill gives the owner the one command and reads the results after. Only the owner answers the plugin's question about cost. Missing, refused or failed: the page says "security scan not done" | |
| **8.7** | One list: each problem once, the worst first, with how it was found: read, run or scan | A mistake found in three ways, also in two files, stands there once. The page says what was not read, not run and not scanned. The dashboard shows the same list | |
| **8.8** | Measure on a public app with known, repaired mistakes, never seen before. The list of mistakes and the rule for counting are written first, and no helper sees them | For each way: mistakes found, mistakes only it found, wrong reports, cost. A way that adds nothing is taken out | |

**What better means (5.4).** Each side can find 30 planted problems: 2 projects, 5 problems, 3 runs. A judge gets both lists without knowing which is which.
- **Better:** layer 5 finds at least 3 more of the 30, and reports no more false problems.
- **Equal but more consistent:** within 2 of each other, no more false problems, and layer 5 finds the same planted problems in all 3 runs while plain Claude does not.
- **Anything else:** layer 5 is rethought. 12 runs are a sign, not proof.

## The risk signs (5.1)
Risk = how bad it would be x how likely it is. These signs choose what is read first. Reading everything is step 8.5.

- **How bad:** money; keys and secrets; login; who may do what; personal data; changes or reads saved data; something that cannot be undone, such as sending money or deleting; receives requests; takes in files or messages from outside; calls outside services; work at the same time or tried again; time limits and schedules; differs between test and real use; uses AI; used by many files.
- **How likely:** repaired before; changed often; hidden errors; unfinished work; may show made-up data.
- **Tried and dropped, no effect:** complicated code, no test.
- **Not in the code, so ask the owner:** what earns the money, what broke before, what may never stop, which laws apply, who knows this part.
- **How good is it?** Compared with the repairs of the next 6 months on 4 public projects: the top 20% of the code held 20 to 41% of them. Luck gives 20%. So it is a help, not a measure.

## What step 8 cannot promise
No way of testing finds every problem. Running misses what nobody tried. Reading misses what only shows when the app runs. The page always says what was not covered.

## Rules
1. One small change, one small test that fails first, a real project, show the owner before and after. After 3 failed tries, undo it.
2. Script tests take seconds. AI tests stop at 10 minutes.
3. Use a proven tool before writing our own. Test it before trusting it.
4. Scripts read every file. AI reads only what matters, with a limit, and says what it did not read.
5. The writer never checks its own work.
6. Every change is tried on several kinds of projects, not only the owner's. A part is done when it also passes on projects never seen.
7. Never "not found" when it could not read. Never change the project or show a secret.
8. **Every tool we did not write runs with the network off when it reads the owner's project. Always, also after it passed 1.1.** AI steps cannot run offline: they send the files they read to Anthropic, so the owner says yes to that first.
9. Nothing about his project goes into the public repository: no names, no counts, not in tests or examples either. His own `architecture/` folder is never written to.
10. One plan file: this one. A new line replaces an old line.

## Do not forget
- `agents/reader.md` gives away two answers of the shop test. Remove them before step 5.2.
- "Used" means an app includes it, not that it works. A used screen can show made-up data. Step 5.2 must look for it.
- The project's own login, payment and checking code is found by its names only. The list is long on large projects and holds some that do not belong.
- Not read yet: page templates of Python and others, Gradle and Maven packages, tables and APIs made while the program runs. Also only the branch that is checked out, and no CSS imports. The page must say so.
- gitleaks: the workspace uses a stand-in, so 2 of the 98 old tests fail there. Run them with the real one before 6.3.
- For the independent link check, link a repository's own packages into `node_modules` first, or it passes a broken scanner.

## Log
- 2026-12-22: the map and its picture. 2026-12-22: screens. 2026-12-23: the inventory. Tried on 12 public projects; tables and APIs compared with real counts on 8. 52 new tests pass, old tests 96 of 98.
- 2026-12-23: blind test on 5 projects never seen. It failed on PHP, Ruby and Go: "not found" where there was a lot. The fix is built, not yet tried again (step 2.1).
- 2026-12-23: the owner found 7 gaps in this plan; 2 more were found while checking them: private names in our tests, and new tools that the skill does not start. All 9 are in the steps above. An independent reviewer then found 8 more points, 3 of them serious; all are fixed. It has not read this last version.
- 2026-12-29: step 8 added. The owner asked for it ("Can you write that into the plan so we can start implementing that?"), after a run that read only the riskiest files.
