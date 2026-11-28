mkdir -p kit/skills/zi-status/references
printf '# Notes\n\nextra detail\n' > kit/skills/zi-status/references/notes.md
printf '\nSee [references/notes.md](references/notes.md) when needed.\n' >> kit/skills/zi-status/SKILL.md
node kit/scripts/arch_manifest.js --out kit/architecture.json
