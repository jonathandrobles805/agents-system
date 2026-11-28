rm -rf kit/skills/zi-sync
node -e 'const f="kit/manifest.json",fs=require("fs");const m=JSON.parse(fs.readFileSync(f));delete m.components["skill:zi-sync"];fs.writeFileSync(f,JSON.stringify(m,null,2)+"\n")'
node kit/scripts/arch_manifest.js --out kit/architecture.json
