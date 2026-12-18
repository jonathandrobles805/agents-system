# Reader request (step 1.4)

Start one Reader agent, in the foreground, with:

- Instructions file: /tmp/zi-run2/skill/agents/reader.md
- Project folder: /tmp/zi-run2/umami
- Skill folder: /tmp/zi-run2/skill

The Reader must write architecture/today.json and architecture/data/reader-notes.json inside the project folder, as its instructions say.
Environment: prefix any inspect_project.js, check_proof.js or runner.js command with ZI_GITLEAKS=/tmp/tools/gitleaks.
