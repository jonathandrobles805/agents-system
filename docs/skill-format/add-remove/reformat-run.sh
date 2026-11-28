# zi-run's stage table rewritten as numbered headings (same words), the shape the template asks for
python3 -I - <<'PY'
import re
p='kit/skills/zi-run/SKILL.md'; t=open(p).read().split('\n'); out=[]; n=0
for l in t:
    m=re.match(r'^\| `([a-z-]+)` \| (.*) \|$', l)
    if m: n+=1; out += [f'### {n}. `{m.group(1)}`', '', m.group(2), '']
    elif l.startswith('| stage |') or l.startswith('|---|'): continue
    else: out.append(l)
open(p,'w').write('\n'.join(out))
PY
node kit/scripts/arch_manifest.js --out kit/architecture.json
