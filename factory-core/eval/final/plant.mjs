// After the planter agent (rule 15b): recompute the controls' exit codes, mix all 11 items into
// F/review-view/ under shuffled ids, and draw the auditor's targets (rule 15c).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { CHECKOUT, F, frozen, git, json, run, save, sha256 } from './common.mjs';

const read = (p) => readFileSync(p, 'utf8');
const shuffle = (list, salt, key = (x) => x) => {
  const { seed } = json('frozen.json');
  return list.map((x) => [sha256(`${seed}:${salt}:${key(x)}`), x]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((p) => p[1]);
};

// The planted files get the hash of their goal and fresh exit codes, as an unplanted item would have.
function recheck(id) {
  const res = join(F, 'res', id);
  const goal = join(F, 'out', id, 'goal.md');
  const old = json('res', id, 'plan.json').goal_sha256;
  if (old) {
    for (const name of readdirSync(res).filter((n) => n.endsWith('.json'))) {
      writeFileSync(join(res, name), read(join(res, name)).replaceAll(old, sha256(read(goal))));
    }
  }
  const factory = join(CHECKOUT, 'factory-core/bin/factory.js');
  const exits = {};
  for (const [name, a] of [['intakecheck', ['intake', 'check', goal]], ['plancheck', ['plan', '--check', join(res, 'plan.json'), goal]]]) {
    const r = run(join(F, 'work', id), process.execPath, [factory, ...a]);
    if (r.status === null) throw new Error(`${id}: ${name} crashed`);
    writeFileSync(join(res, `${name}.exit`), `${r.status}\n`);
    writeFileSync(join(res, `${name}.log`), r.stdout);
    exits[name] = r.status;
  }
  return exits;
}

// The Step 0 control (rule 15d): the view's copy of the settled map gives one sampled file the section of
// the files around its folder.
async function mapControl(view) {
  const { classify, loadSections } = await import('../../lib/sections.js');
  const source = join(F, 'setup/source');
  const copy = join(view, 'map');
  // Not decisions.json or init-provenance.json: they would show what was settled.
  for (const part of ['sections.json', 'cards', 'map']) cpSync(join(source, 'factory', part), join(copy, 'factory', part), { recursive: true });
  const files = git(source, 'ls-files').split('\n');
  const raw = read(join(copy, 'factory/sections.json'));
  const tree = loadSections(source);
  const top = (file) => classify(tree, file).section?.split('.')[0];
  for (const file of shuffle(json('sample.json').files, 'map')) {
    const real = top(file);
    if (!real) continue;
    const near = [];
    for (let dir = dirname(file); !near.length && dir !== '.'; dir = dirname(dir)) {
      const up = dirname(dir) === '.' ? '' : `${dirname(dir)}/`;
      near.push(...files.filter((f) => f.startsWith(up) && !f.startsWith(`${dir}/`)).map(top).filter((s) => s && s !== real));
    }
    const count = (s) => near.filter((x) => x === s).length;
    const wrong = near.sort((a, b) => count(b) - count(a) || a.localeCompare(b))[0] ?? Object.keys(JSON.parse(raw).sections).find((s) => s !== real);
    const sections = JSON.parse(raw);
    sections.sections[real].paths.push(`!${file}`);
    sections.sections[wrong].paths.push(file);
    writeFileSync(join(copy, 'factory/sections.json'), JSON.stringify(sections, null, 2) + '\n');
    if (classify(loadSections(copy), file).section?.split('.')[0] !== wrong) continue; // a name the patterns read as a glob
    const mapPath = join(copy, 'factory/map/map.json');
    const map = JSON.parse(read(mapPath));
    if (map.nodes[file]) map.nodes[file].section = wrong;
    writeFileSync(mapPath, JSON.stringify(map, null, 2) + '\n');
    // The view's map is F/review-view/map/ itself.
    cpSync(join(copy, 'factory'), copy, { recursive: true });
    rmSync(join(copy, 'factory'), { recursive: true });
    return { step: 'map', file, expect: { section_ok: false, shown: wrong, real } };
  }
  throw new Error('no sampled file can be given a wrong section');
}

export async function plant() {
  frozen();
  // The planter's own record is kept: a repaired run plants from it again.
  if (!existsSync(join(F, 'private/controls-planted.json'))) cpSync(join(F, 'private/controls.json'), join(F, 'private/controls-planted.json'));
  const planted = json('private/controls-planted.json').controls;
  const wanted = json('private/control-sources.json').map((c) => `${c.id}:${c.step}`).sort().join();
  if (planted.map((c) => `${c.id}:${c.step}`).sort().join() !== wanted) throw new Error(`the planter's controls do not match control-sources.json (${wanted})`);
  const exits = Object.fromEntries(planted.map((c) => [c.id, recheck(c.id)])); // for the record; reviewers see none

  const items = json('private/items.json').items;
  const view = join(F, 'review-view');
  mkdirSync(join(view, 'work'), { recursive: true });
  const map = {};
  const key = shuffle(items, 'view', (i) => i.id).map((item, n) => {
    const id = `item-${n + 1}`;
    map[id] = item.id;
    const renamed = (text) => text.replace(new RegExp(`${item.id}(?!\\d)`, 'g'), id);
    for (const dir of ['res', 'out', 'queue']) {
      const to = join(view, dir, id);
      mkdirSync(to, { recursive: true });
      if (!existsSync(join(F, dir, item.id))) continue;
      // Logs and exit codes are left out for every item: a failed check would point at the planted fault.
      cpSync(join(F, dir, item.id), to, { recursive: true, filter: (p) => !/\.(log|err|exit)$/.test(p) });
      for (const e of readdirSync(to, { recursive: true, withFileTypes: true }).filter((x) => x.isFile())) {
        const path = join(e.parentPath, e.name);
        writeFileSync(path, renamed(read(path)));
      }
    }
    // Renaming changes a goal that names its own id: its hash follows.
    const goal = join(F, 'out', item.id, 'goal.md');
    if (existsSync(goal)) {
      for (const name of readdirSync(join(view, 'res', id))) {
        const path = join(view, 'res', id, name);
        writeFileSync(path, read(path).replaceAll(sha256(read(goal)), sha256(renamed(read(goal)))));
      }
    }
    rmSync(join(F, 'work', item.id, 'docs/goals'), { recursive: true, force: true }); // for every item alike
    // A copy, not a link: a reader searching it can reach no real map (and dependencies are not reviewed).
    const work = join(F, 'work', item.id);
    cpSync(work, join(view, 'work', id), { recursive: true, verbatimSymlinks: true,
      filter: (p) => p !== join(work, 'factory') && basename(p) !== 'node_modules' });
    return { ...item, id };
  });
  const viewOf = Object.fromEntries(Object.entries(map).map(([v, real]) => [real, v]));
  const controls = planted.map((c) => {
    const id = viewOf[c.id];
    const renamed = (v) => JSON.parse(JSON.stringify(v ?? null).replace(new RegExp(`${c.id}(?!\\d)`, 'g'), id));
    const file = renamed(c.file).replace(`${F}/`, '').replace(/^F\//, '').replace(/^review-view\//, '');
    return { ...c, id, from: c.id, file, field: renamed(c.field), expect: renamed(c.expect), exits: exits[c.id] };
  });
  controls.push(await mapControl(view));
  save('private/review-key.json', { items: key });
  save('private/controls.json', { map, controls });
  console.log(`${key.length} items in review-view`);
}

const CLAIM = /\b(no impact|uses none|not touched|unchanged|additive|only|every|all|never|none|no)\b/i;

export function auditTargets() {
  const yes = [];
  for (const r of ['a', 'b']) {
    const review = json('review', `${r}.json`);
    review.step0.forEach((s, i) => ['section_ok', 'risk_ok'].forEach((k) => s[k] === true && yes.push(`${r}:step0[${i}].${k}`)));
    review.items.forEach((item, i) => {
      (item.decisions ?? []).forEach((d, j) => d.mark === 'as-key' && yes.push(`${r}:items[${i}].decisions[${j}]`));
      for (const k of ['builder_can_start', 'risk_tagged']) if (item[k] === true) yes.push(`${r}:items[${i}].${k}`);
    });
  }
  const claims = [];
  for (const id of Object.keys(json('private/controls.json').map).sort()) {
    for (const file of [`out/${id}/goal.md`, ...['triage', 'locate', 'plan'].map((s) => `res/${id}/${s}.json`)]) {
      const path = join(F, 'review-view', file);
      if (!existsSync(path)) continue;
      read(path).split('\n').forEach((line, n) => CLAIM.test(line) && claims.push(`claim:${id}:${file}:${n + 1}`));
    }
  }
  mkdirSync(join(F, 'review'), { recursive: true });
  const picked = [...shuffle(yes, 'audit-yes').slice(0, 15), ...shuffle(claims, 'audit-claim').slice(0, 15)];
  save('review/audit-targets.json', picked.map((target) => ({ target })));
  console.log(`${picked.length} audit targets`);
}
