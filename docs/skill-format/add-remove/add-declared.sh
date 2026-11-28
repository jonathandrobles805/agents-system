mkdir -p kit/skills/zi-dummy
printf -- '---\nname: zi-dummy\ndescription: "Prints hello. Use when testing that a new skill can be added."\nallowed-tools: Read\n---\n\n# Dummy\n\nSay hello.\n' > kit/skills/zi-dummy/SKILL.md
node -e 'const f="kit/manifest.json",fs=require("fs");const m=JSON.parse(fs.readFileSync(f));m.components["skill:zi-dummy"]={purpose:"test skill",writes:"nothing"};fs.writeFileSync(f,JSON.stringify(m,null,2)+"\n")'
node kit/scripts/arch_manifest.js --out kit/architecture.json
