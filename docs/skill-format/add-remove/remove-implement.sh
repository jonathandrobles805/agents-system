rm -rf kit/skills/zi-implement
node -e 'const f="kit/manifest.json",fs=require("fs");const m=JSON.parse(fs.readFileSync(f));delete m.components["skill:zi-implement"];fs.writeFileSync(f,JSON.stringify(m,null,2)+"\n")'
node kit/scripts/arch_manifest.js --out kit/architecture.json
