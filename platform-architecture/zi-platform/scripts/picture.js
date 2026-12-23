#!/usr/bin/env node
// picture.js: draws the project's main areas and how they connect, from architecture/map.json. No AI, no network.
//
//   node picture.js [--project DIR]     write architecture/picture.html

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { codeLanguage, coverageLines } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { TEST, findScreens } from './screens.js';

// More than 15 boxes or arrows cannot be read at a glance; on Saleor every arrow together was 170.
const MAX_BOXES = 15;
const MAX_ARROWS = 15;
// A repository of packages is already divided by its owners, so each package gets a box, up to this many.
const MAX_PACKAGES = 24;
// A box with over a quarter of the code hides too much, so it is split into its folders.
const TOO_BIG = 0.25;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function chooseBoxes(map) {
  const code = map.files.filter((f) => codeLanguage(f.path)).map((f) => f.path);
  const split = (dir, files) => {
    const out = new Map();
    for (const f of files) {
      const rest = dir ? f.slice(dir.length + 1) : f;
      const cut = rest.indexOf('/');
      const key = cut < 0 ? `${dir}/*` : `${dir ? `${dir}/` : ''}${rest.slice(0, cut)}`;
      out.set(key, [...(out.get(key) ?? []), f]);
    }
    return out;
  };
  const packages = (map.own_packages ?? []).filter((d) => code.some((f) => f.startsWith(`${d}/`))).sort((a, b) => b.length - a.length);
  const byPackage = packages.length >= 4;
  const max = byPackage ? MAX_PACKAGES : MAX_BOXES;
  let groups = split('', code);
  if (byPackage) {
    const inside = new Map(packages.map((d) => [d, []]));
    const outside = [];
    for (const f of code) (inside.get(packages.find((d) => f.startsWith(`${d}/`))) ?? outside).push(f);
    groups = new Map([...inside, ...split('', outside)]);
  }
  while (groups.size < max) {
    const [dir, files] = [...groups].filter(([k, list]) => !k.endsWith('/*') && !(byPackage && packages.includes(k)) && list.some((f) => f.slice(k.length + 1).includes('/'))).sort((a, b) => b[1].length - a[1].length)[0] ?? [];
    if (!files || files.length <= code.length * TOO_BIG) break;
    groups.delete(dir);
    groups = new Map([...groups, ...split(dir, files)]);
  }
  const sorted = [...groups].sort((a, b) => b[1].length - a[1].length);
  const kept = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
  const rest = sorted.slice(kept.length);
  if (rest.length) kept.push(['other', rest.flatMap(([, f]) => f)]);
  const boxOf = new Map();
  const boxes = kept.map(([key, files]) => {
    files.forEach((f) => boxOf.set(f, key));
    const name = key === '/*' ? 'top folder' : key.endsWith('/*') ? `${key.slice(0, -2)} (loose files)` : key === 'other' ? `other (${rest.length} small areas)` : key;
    return { key, name, files: files.length, holds: key === 'other' ? rest.map(([k]) => k.replace('/*', ' (loose files)')) : [] };
  });
  return { boxes, boxOf };
}

export function countArrows(map, boxOf) {
  const arrows = new Map();
  for (const f of map.files) {
    for (const i of f.imports ?? []) {
      const [from, to] = [boxOf.get(f.path), boxOf.get(i.resolved)];
      if (!to || from === to) continue;
      const key = JSON.stringify([from, to]);
      const { links = 0, tests = 0 } = arrows.get(key) ?? {};
      arrows.set(key, { from, to, links: links + 1, tests: tests + (TEST.test(f.path) ? 1 : 0) });
    }
  }
  return [...arrows.values()].sort((a, b) => b.links - a.links);
}

// Boxes that use others go left; what they use goes right. Boxes with no drawn arrow get their own row below.
function layout(boxes, arrows) {
  const level = new Map(boxes.map((b) => [b.key, 0]));
  const next = new Map(boxes.map((b) => [b.key, []]));
  const reaches = (a, b, seen = new Set()) => a === b || (!seen.has(a) && (seen.add(a), next.get(a).some((n) => reaches(n, b, seen))));
  // Strongest arrows set the order; an arrow that would close a circle is drawn but does not move a box.
  for (const { from, to } of arrows) if (!reaches(to, from)) next.get(from).push(to);
  for (let i = 0; i < boxes.length; i += 1) for (const [from, list] of next) for (const to of list) level.set(to, Math.max(level.get(to), level.get(from) + 1));
  const linked = new Set(arrows.flatMap((a) => [a.from, a.to]));
  const [W, H, GX, GY, LANE] = [210, 62, 130, 26, 18];
  const levels = [...new Set([...linked].map((k) => level.get(k)))].sort((a, b) => a - b);
  const col = new Map([...linked].map((k) => [k, levels.indexOf(level.get(k))]));
  // Each column holds its boxes, and a free lane for every arrow that only passes through, so no arrow runs behind a box.
  const columns = levels.map((_, c) => boxes.filter((b) => col.get(b.key) === c).map((b) => ({ key: b.key, h: H })));
  arrows.forEach((a, n) => {
    const [lo, hi] = [col.get(a.from), col.get(a.to)].sort((x, y) => x - y);
    for (let c = lo + 1; c < hi; c += 1) columns[c].push({ key: `lane${n}`, h: LANE, near: a.from });
  });
  const place = new Map();
  const heightOf = (list) => list.reduce((n, x) => n + x.h + GY, -GY);
  const tallest = Math.max(0, ...columns.map(heightOf));
  columns.forEach((list, c) => {
    // Lanes go to the top of the column, above the boxes, in the order of where they start.
    list.sort((a, b) => (a.near ? 0 : 1) - (b.near ? 0 : 1) || (a.near && b.near ? (place.get(a.near)?.y ?? 0) - (place.get(b.near)?.y ?? 0) : 0));
    let y = 20 + (tallest - heightOf(list)) / 2;
    for (const item of list) {
      place.set(item.key + (item.near ? `@${c}` : ''), { x: 20 + c * (W + GX), y, h: item.h });
      y += item.h + GY;
    }
  });
  // Arrow ends are spread along the side of a box, sorted by where they come from, so they do not meet in one point.
  const ends = new Map();
  const paths = arrows.map((a, n) => {
    const [f, t] = [col.get(a.from), col.get(a.to)];
    const step = t > f ? 1 : -1;
    const via = [];
    for (let c = f + step; c !== t; c += step) via.push(place.get(`lane${n}@${c}`));
    const path = { ...a, step, via };
    const end = (key, side, other) => {
      const id = `${key}|${side}`;
      ends.set(id, [...(ends.get(id) ?? []), { path, y: other.y + other.h / 2, key }]);
      return id;
    };
    path.startAt = end(a.from, step > 0 ? 'right' : 'left', via[0] ?? place.get(a.to));
    path.endAt = end(a.to, step > 0 ? 'left' : 'right', via.at(-1) ?? place.get(a.from));
    return path;
  });
  for (const list of ends.values()) list.sort((a, b) => a.y - b.y).forEach((e, i) => { e.at = place.get(e.key).y + ((i + 1) * H) / (list.length + 1); });
  for (const p of paths) {
    const [s, e] = [p.startAt, p.endAt].map((id) => ends.get(id).find((x) => x.path === p).at);
    const [from, to] = [place.get(p.from), place.get(p.to)];
    const points = [[p.step > 0 ? from.x + W : from.x, s], ...p.via.flatMap((v) => (p.step > 0 ? [[v.x, v.y + v.h / 2], [v.x + W, v.y + v.h / 2]] : [[v.x + W, v.y + v.h / 2], [v.x, v.y + v.h / 2]])), [p.step > 0 ? to.x : to.x + W, e]];
    p.d = `M${points[0].map(Math.round)}` + points.slice(1).map(([x, y], i) => ` C${Math.round((points[i][0] + x) / 2)},${Math.round(points[i][1])} ${Math.round((points[i][0] + x) / 2)},${Math.round(y)} ${Math.round(x)},${Math.round(y)}`).join('');
    // The number stands at the end of the arrow where fewer arrows meet.
    const atStart = ends.get(p.startAt).length < ends.get(p.endAt).length;
    const [x, y] = atStart ? points[0] : points.at(-1);
    const right = atStart ? p.step > 0 : p.step < 0;
    p.label = { x: Math.round(x + (right ? (atStart ? 6 : 12) : (atStart ? -6 : -12))), y: Math.round(y - 5), anchor: right ? 'start' : 'end' };
  }
  const width = Math.max(columns.length * (W + GX) - GX + 40, 4 * (W + 20) + 20);
  const perRow = Math.floor((width - 20) / (W + 20));
  const alone = boxes.filter((b) => !linked.has(b.key));
  const top = tallest ? tallest + 80 : 40;
  alone.forEach((b, i) => place.set(b.key, { x: 20 + (i % perRow) * (W + 20), y: top + Math.floor(i / perRow) * (H + 16), h: H }));
  return { place, paths, W, H, width, aloneTop: alone.length ? top : null, height: alone.length ? top + Math.ceil(alone.length / perRow) * (H + 16) + 10 : tallest + 40 };
}

const STATUS = ['not used', 'previews only', 'tests only', 'unknown', 'used'];
function screensPart({ screens, counts, apps, notes }) {
  const rows = [...screens].sort((a, b) => STATUS.indexOf(a.status) - STATUS.indexOf(b.status));
  const said = [`${counts.used} used`, `${counts['not used']} not used by any app`, counts['tests only'] ? `${counts['tests only']} used only in tests` : '', counts['previews only'] ? `${counts['previews only']} only in Storybook previews, so no app opens them` : '', counts.unknown ? `${counts.unknown} unknown` : ''].filter(Boolean).join(', ');
  const table = (list) => `<table><tr><th>Screen</th><th>Status</th><th>Used by</th><th>File</th></tr>${list.map((s) => `<tr><td>${esc(s.name)}</td><td>${s.status}</td><td>${esc(s.used_by.join(', ') || '-')}</td><td>${esc(s.file)}:${s.line}</td></tr>`).join('')}</table>`;
  const [open, used] = [rows.filter((s) => s.status !== 'used'), rows.filter((s) => s.status === 'used')];
  return `<h2>${screens.length} screens</h2><p>${screens.length ? `${said}. ` : ''}${apps.length ? `Apps that were followed: ${esc(apps.join(', '))}. ` : ''}"Not used" means no app imports it. It can be unfinished work, not always a mistake.</p>${notes.length ? `<ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}${open.length ? table(open) : ''}${used.length ? `<details><summary>The ${used.length} screens that are used</summary>${table(used)}</details>` : ''}`;
}

// What exists, and first of all what nobody has explained: those are the parts no list asked about.
function inventoryPart({ sections, unexplained }) {
  const cell = (i) => `<tr><td>${esc(i.name)}</td><td>${i.places}</td><td>${esc(i.how ?? '')}</td><td>${esc(i.file)}:${i.line}</td></tr>`;
  const odd = unexplained.length ? `<details open><summary>Not explained yet (${unexplained.length})</summary><p>The tool does not know what these are for. Each can be a part nobody has thought of. Ask what it does.</p><table><tr><th>What</th><th>Name</th><th>Files</th><th>First seen</th></tr>${unexplained.map((u) => `<tr><td>${u.what}</td><td>${esc(u.name)}</td><td>${u.files}</td><td>${esc(u.file)}:${u.line}</td></tr>`).join('')}</table></details>` : '<p>Every outside package and file type was recognized.</p>';
  const missing = sections.filter((s) => s.status === 'not found');
  const unread = sections.filter((s) => s.status === 'could not read');
  const shown = sections.filter((s) => s.status === 'found');
  return `<h2>What exists</h2><p>From the code only. A name shows that something is there, not that it works.</p>${odd}${unread.length ? `<ul>${unread.map((s) => `<li><b>${esc(s.title)}: could not read.</b> There are signs (${esc(s.why)}), but nothing could be listed.</li>`).join('')}</ul>` : ''}${shown.map((s) => `<details><summary>${esc(s.title)} (${s.items.length}${s.partly ? `, ${esc(s.partly)}` : ''})</summary><table><tr><th>Name</th><th>Places</th><th>Note</th><th>First seen</th></tr>${s.items.map(cell).join('')}</table></details>`).join('')}${missing.length ? `<p><b>No known tool or name found for:</b> ${missing.map((s) => esc(s.title.split(':')[0].toLowerCase())).join('; ')}. This is not proof that they do not exist: the project can do it in its own way, or on another branch.</p>` : ''}`;
}

// The branch and commit that are checked out: work on another branch is not in the picture.
export function branchOf(project) {
  const git = (...args) => spawnSync('git', ['-C', project, ...args], { encoding: 'utf8' }).stdout?.trim();
  const commit = git('rev-parse', '--short', 'HEAD');
  return commit ? `${git('branch', '--show-current') || 'no branch'} at ${commit}` : null;
}

export function drawPage(map, name, { screens = null, inventory = null, branch = null, made = null } = {}) {
  const { boxes, boxOf } = chooseBoxes(map);
  const all = countArrows(map, boxOf);
  const arrows = all.slice(0, MAX_ARROWS);
  const { place, paths, W, H, width, height, aloneTop } = layout(boxes, arrows);
  const total = boxes.reduce((n, b) => n + b.files, 0);
  const strongest = arrows[0]?.links ?? 1;
  const short = (s) => (s.length > 27 ? `…${s.slice(-26)}` : s);
  const lines = paths.map((a) => `<g class="arrow" data-from="${esc(a.from)}" data-to="${esc(a.to)}"><title>${esc(a.from)} uses ${esc(a.to)}: ${a.links} links</title><path d="${a.d}" stroke-width="${(1.2 + 3 * (a.links / strongest)).toFixed(1)}" marker-end="url(#tip)"/><text x="${a.label.x}" y="${a.label.y}" text-anchor="${a.label.anchor}">${a.links}</text></g>`);
  const cards = boxes.map((b) => {
    const p = place.get(b.key);
    const share = b.files / total;
    return `<g class="box" data-key="${esc(b.key)}" tabindex="0"><title>${esc(b.name)}</title><rect x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="8"/><text class="name" x="${p.x + 12}" y="${p.y + 24}">${esc(short(b.name))}</text><text class="small" x="${p.x + 12}" y="${p.y + 42}">${b.files} files, ${share < 0.01 ? 'under 1' : Math.round(share * 100)}%</text><rect class="bar" x="${p.x + 12}" y="${p.y + 50}" width="${Math.max(2, (W - 24) * share).toFixed(0)}" height="4" rx="2"/></g>`;
  });
  const hidden = all.slice(MAX_ARROWS);
  const notes = [...coverageLines(map.coverage)];
  if (hidden.length) notes.push(`${hidden.length} more connections are not drawn; none is stronger than those that are (${hidden.reduce((n, a) => n + a.links, 0)} links). They are in the list below.`);
  const fromTests = all.reduce((n, a) => n + a.tests, 0);
  if (fromTests) notes.push(`${fromTests} of the ${all.reduce((n, a) => n + a.links, 0)} links between areas come from test files. The arrows count them; the list below shows them apart.`);
  notes.push('Size and connections only: it does not say if a part works, is finished or is safe.');
  for (const b of boxes) if (b.holds.length) notes.push(`"Other" holds: ${b.holds.join(', ')}.`);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(name)}: the main areas</title><style>
:root{--bg:#fff;--ink:#1c2430;--soft:#5b6676;--line:#8a96a8;--card:#f4f6f9;--edge:#c9d1dc;--hot:#1f5fd0;--warn:#8a4b00;--warnbg:#fff6e8}
@media(prefers-color-scheme:dark){:root{--bg:#14181f;--ink:#e8ecf2;--soft:#a3adbb;--line:#6f7b8d;--card:#1e242e;--edge:#3a4453;--hot:#7fb0ff;--warn:#ffcf8a;--warnbg:#2c2416}}
body{margin:0 auto;padding:24px;max-width:1500px;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}h1{font-size:24px;margin:0}p{margin:4px 0 16px;color:var(--soft)}
.wrap{overflow-x:auto}svg{display:block;width:100%;min-width:900px;height:auto}svg text{fill:var(--ink);font-size:13px}.small,.head{fill:var(--soft)!important}.name{font-weight:600}
.box rect:first-of-type{fill:var(--card);stroke:var(--edge)}.box{cursor:pointer;outline:none}.box .bar{fill:var(--hot)}.arrow path{fill:none;stroke:var(--line);opacity:.75}.arrow text{font-size:12px;paint-order:stroke;stroke:var(--bg);stroke-width:4px}#tip path{fill:var(--line)}
.pick .arrow:not(.on),.pick .box:not(.on){opacity:.15}.arrow.on path{stroke:var(--hot);opacity:1}
h2{font-size:17px;margin:24px 0 6px}ul{margin:0;padding:12px 16px 12px 34px;background:var(--warnbg);border-radius:8px}li{margin:3px 0}details{margin:20px 0}summary{cursor:pointer;font-weight:600}td,th{text-align:left;padding:4px 24px 4px 0;border-bottom:1px solid var(--edge)}</style>
<h1>${esc(name)}: the main areas</h1><p>Draft. Each box is a ${boxes.filter((b) => map.own_packages?.includes(b.key)).length >= 4 ? 'package, an app or a folder' : 'folder'}. An arrow from A to B means A uses B; the number is how many links. Point at a box to see only its connections.${branch ? ` Read from the branch ${esc(branch)}; work on other branches is not here.` : ''}</p>
<div class="wrap"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Main areas of ${esc(name)} and their links"><defs><marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L8,4 L0,8 z"/></marker></defs>
${aloneTop ? `<text class="head" x="20" y="${aloneTop - 12}">No drawn connection</text>` : ''}${lines.join('')}${cards.join('')}</svg></div>
<h2>What this picture does not show</h2><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
<details><summary>All ${all.length} connections</summary><table><tr><th>This area</th><th>uses</th><th>Links</th><th>From tests</th></tr>${all.map((a) => `<tr><td>${esc(a.from)}</td><td>${esc(a.to)}</td><td>${a.links}</td><td>${a.tests}</td></tr>`).join('')}</table></details>
${map.coverage.left_out.length ? `<details><summary>Everything left out (${map.coverage.left_out.length})</summary><table><tr><th>Folder or shortcut</th><th>Files</th><th>Why</th></tr>${map.coverage.left_out.map((l) => `<tr><td>${esc(l.path)}</td><td>${l.files}</td><td>${esc(l.why)}</td></tr>`).join('')}</table></details>` : ''}
${screens ? screensPart(screens) : ''}
${inventory ? inventoryPart(inventory) : ''}
<p>Made by the zi-platform picture tool${made ? ` on ${esc(made)}` : ''}. This is a snapshot: it does not change when the code changes.</p>
<script>const s=document.querySelector('svg');const show=k=>{s.classList.toggle('pick',k!=null);const on=new Set([k]);s.querySelectorAll('.arrow').forEach(a=>{const h=a.dataset.from===k||a.dataset.to===k;a.classList.toggle('on',h);if(h){on.add(a.dataset.from);on.add(a.dataset.to)}});s.querySelectorAll('.box').forEach(b=>b.classList.toggle('on',on.has(b.dataset.key)))};s.querySelectorAll('.box').forEach(b=>{for(const e of['mouseenter','focus'])b.addEventListener(e,()=>show(b.dataset.key));for(const e of['mouseleave','blur'])b.addEventListener(e,()=>show(null))});</script></html>
`;
}

function main() {
  const at = process.argv.indexOf('--project');
  const project = path.resolve(at >= 0 ? process.argv[at + 1] : process.cwd());
  const file = path.join(project, 'architecture', 'map.json');
  if (!fs.existsSync(file)) {
    console.log('Make the map first: inspect_project.js map');
    return 1;
  }
  const out = path.join(project, 'architecture', 'picture.html');
  const map = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(out, drawPage(map, path.basename(project), { screens: findScreens(project, map), inventory: takeInventory(project, map), branch: branchOf(project), made: new Date().toLocaleString('sv').slice(0, 16) }));
  console.log(`Picture written: ${out}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
