# zi-platform, Phase 1: the only plan

**Goal:** give Phase 2 true, approved files about any project, built or only an idea: what exists, what the owner wants, facts with proof, open questions, problems. No fixes yet. It follows the owner's Phase 1 diagram.
**For:** projects that keep growing, at a professional level. TypeScript first. Another language: an honest "could not read", until a project needs it.
**Now:** 1.1 to 1.4 done; at step 5.2. Layer 5 is built before layers 2 to 4, as agreed with the owner. Nothing private is written in this file; results on the owner's project go in `PRIVATE-log.md`, which stays out of every repository.

## The design
| Layer | Job | With |
|---|---|---|
| 1. Index | Which code uses which, exactly | SCIP, one reader for each language |
| 2. Inventory | Apps, packages, screens, APIs, tables, permissions, and what is not explained | What we built. Nothing is removed |
| 3. Catalog | One standard format for every project, with owners | Backstage's format, `catalog-info.yaml` |
| 4. The owner | What he wants. Facts apart from guesses | 3 questions at a time; scripts check the proof |
| 5. Checks | Proven problems, and what was not read | Scripts, then AI on the files that matter |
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
| **2.1** | Try the inventory on 6 projects never seen: 4 TypeScript, 2 in other languages, and again on the 5 of the first blind test | All 4 TypeScript projects reach 95% of the real tables and APIs; what is left is marked "could not read". The others say "could not read" wherever something exists. Login, roles, hosting and tests are right or "could not read". One silent "not found" fails the step | |
| **2.2** | A project with its own `architecture/` folder or inventory: read it, compare, and write ours in another folder | The gaps are listed. Its files are unchanged. Needs the owner's yes for the new folder name | |
| **3.1** | Write `catalog-info.yaml` from the inventory: one entry for each app, package, API and database, never for each file | Backstage's own checker accepts every entry | |
| **3.2** | Run it again after a change: a part added, changed, removed | New ones are added, owners are kept, missing ones are flagged and never deleted without a yes | |
| **3.3** | Ask who owns each new part | No owner is made up. Without an answer it says "unknown" | |
| **STOP** | **The owner looks at the catalog** | | |
| **4.1** | Find what the code cannot answer, and ask 3 at a time: the 7 topics of the diagram, and up to 3 products he likes, with links | On the shop project with written answers: every topic is answered or "unknown", in his own words. Nothing is asked that the code shows | |
| **4.2** | The path for only an idea, with no code | A made-up idea with written answers gives the same files, with no invented code facts | |
| **4.3** | Sort everything: facts with proof; guesses and conflicts apart. Ask again once, then "unknown" | A script opens the proof of every fact. A planted conflict (README against code) lands in open questions | |
| **5.1** | A script ranks the files: money, keys, login and permissions first, then real actions, then odd findings | The list says why each file is on it | Built 23 Dec: `scripts/reading_list.js`, 4 tests. Every file on the list says why, and every file left out is counted. Weak point: see 5.2 |
| **5.2** | AI reads that list only, within a limit set before it starts | Two projects with 5 planted problems each: the shop, and one never seen, where a separate agent plants them and keeps the answers apart. At least 4 of 5 found in each. After a failure, the next try uses a new project that nobody has seen | **Not passed.** 23 Dec, two projects never seen: 4 of 5, then 3 of 5 planted problems. All 5 on the list were found, and 2 of the 5 in other files, because a reader followed the code there. The 3 missed were in files the limit left out. So reading works; choosing within a limit does not find everything. List and limit improved since, not yet tried on a new project. Waiting for the owner: one limited round, or rounds until all files with a sign are read |
| **5.3** | A second AI checks each reported problem, and we look again once | A checker opens the proof of every problem. Each one says where it is, what it causes and how sure we are. Not proven: follow that action again once, then it goes to open questions | Built 23 Dec: `agents/problem-checker.md`. It refused 4 of 4 false reports that were mixed in, and marked 9 of 89 real reports as partly true or unsure. Not built yet: looking again once |
| **5.4** | Compare layer 5 with plain Claude: same model, same two projects, 3 runs each, 12 runs, 10 minutes at most for each | See "What better means" below | |
| **5.5** | Run again after a change | Only changed files, and what uses them, are read again | |
| **6.1** | Write the six files for Phase 2: inventory, project overview, products he likes, findings, open questions, problems | A script finds no missing file, no fact without proof, and no fix | |
| **6.2** | One page: what exists, the problems, what was not read, yes or no. "No" leads to a correction | A later change to the results asks for a new yes | |
| **6.3** | Connect all of it to the skill: one command first asks if anything is built, picks the path, and runs steps 1 to 6. The old long run stays in git but no longer starts | On the shop project, from start to approval, in under 1 hour | |
| **7.1** | The owner's project, all layers, with the network off for every tool that reads it | He and his agent find no important mistake | |
| **7.2** | One project never seen, and one idea without code | The same. Then the goal above is reached | |

**What better means (5.4).** Each side can find 30 planted problems: 2 projects, 5 problems, 3 runs. A judge gets both lists without knowing which is which.
- **Better:** layer 5 finds at least 3 more of the 30, and reports no more false problems.
- **Equal but more consistent:** within 2 of each other, no more false problems, and layer 5 finds the same planted problems in all 3 runs while plain Claude does not.
- **Anything else:** layer 5 is rethought. 12 runs are a sign, not proof.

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
- Not read yet: who may do what (roles), page templates of Python and others, Gradle and Maven packages, tables and APIs made while the program runs. Also only the branch that is checked out, and no CSS imports. The page must say so.
- gitleaks: the workspace uses a stand-in, so 2 of the 98 old tests fail there. Run them with the real one before 6.3.
- For the independent link check, link a repository's own packages into `node_modules` first, or it passes a broken scanner.

## Log
- 2026-12-22: the map and its picture. 2026-12-22: screens. 2026-12-23: the inventory. Tried on 12 public projects; tables and APIs compared with real counts on 8. 52 new tests pass, old tests 96 of 98.
- 2026-12-23: blind test on 5 projects never seen. It failed on PHP, Ruby and Go: "not found" where there was a lot. The fix is built, not yet tried again (step 2.1).
- 2026-12-23: the owner found 7 gaps in this plan; 2 more were found while checking them: private names in our tests, and new tools that the skill does not start. All 9 are in the steps above. An independent reviewer then found 8 more points, 3 of them serious; all are fixed. It has not read this last version.
