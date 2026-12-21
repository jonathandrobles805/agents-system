// After the planter agent (rule 15b): recompute the controls' exit codes, mix all 11 items into
// F/review-view/ under shuffled ids, and draw the auditor's targets (rule 15c).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHECKOUT, F, frozen, json, run, save, sha256 } from './common.mjs';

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

export function plant() {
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
    symlinkSync(join('../../work', item.id), join(view, 'work', id));
    return { ...item, id };
  });
  const viewOf = Object.fromEntries(Object.entries(map).map(([v, real]) => [real, v]));
  const controls = planted.map((c) => {
    const id = viewOf[c.id];
    const renamed = (v) => JSON.parse(JSON.stringify(v ?? null).replace(new RegExp(`${c.id}(?!\\d)`, 'g'), id));
    const file = renamed(c.file).replace(`${F}/`, '').replace(/^F\//, '').replace(/^review-view\//, '');
    return { ...c, id, from: c.id, file, field: renamed(c.field), expect: renamed(c.expect), exits: exits[c.id] };
  });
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
