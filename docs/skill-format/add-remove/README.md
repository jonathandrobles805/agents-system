# Adding and removing skills: what breaks today

Run on `main` 61c4762, 2026-11-28. Each scenario changes a copy of the repo (a git worktree) and runs every
kit check: `npm test`, the architecture check, planted faults, audit, and the CI install check (kit.yml:61-70).

## Run it again

```
cd docs/skill-format/add-remove
bash run_scenario.sh baseline "$PWD/baseline.sh"
bash run_scenario.sh remove-sync "$PWD/remove-sync.sh"
cat results/remove-sync.txt
```

One scenario takes about 4 minutes. Run them one at a time: in parallel, the timing test
"the state directory does not grow" fails from CPU load alone.

## Results

Baseline (no change): 575 pass, 0 fail; 70/70 planted faults caught; architecture, audit, CI install, eval all pass.

| Scenario | What broke |
|---|---|
| add-undeclared: new skill folder only | 4 tests: fixed list of 23 (commands_and_pipeline.test.js:16); `undeclared` (arch_manifest.js:647), which also fails architecture:check and dashboard test 228 |
| add-declared: folder + one line in kit/manifest.json + `npm run architecture:update` | only the fixed-list test |
| remove-sync (folder + manifest line, snapshot regenerated) | only the fixed-list test |
| remove-dashboard | only the fixed-list test; dashboard/server.js becomes an "unreferenced" warning |
| remove-fix | fixed list; "every work type writes the same four goal fields"; "profiles ... consistent with the skills" (workflows.test.js:323, each workflow's `command`) |
| remove-implement | fixed list; bypass.test.js:1314 and commands_and_pipeline.test.js:108, :136 read it by name; planted-faults/run.js:786 crashes on the missing file, so no fault is checked |
| add-reference-file (a .md inside a skill folder) | 6 tests: four skill tests treat every .md as a skill (205, 206, 207, 211); the manifest requires the file declared as a component (arch_manifest.js:372); dashboard test |
| reformat-run (zi-run's stage table as numbered headings) | stage-mismatch (arch_manifest.js:461, 617); dashboard pipeline tests 224, 228, 230, 232 |
| reinstall after removing a skill (tested by hand) | install.sh leaves a dead link in ~/.claude/skills |

Not breaking any check: skill names hard-coded in messages (lane.js, pr_gate.js, ci_guards_present.js, kit_status.js,
hooks, agents, templates) only go stale. The CI install check fails only if zi-run or zi-plan is removed (kit.yml:69).

## Not done yet

The fix was not designed: only the lines that broke were read, not the whole files. Before changing anything, read in
full: commands_and_pipeline.test.js, bypass.test.js, workflows.test.js, arch_manifest.js, dashboard/model.js,
planted-faults/run.js, install.sh. Then make the checks read the skill folders instead of names, and re-run all
scenarios here until add and remove need only the folder and one manifest line.
