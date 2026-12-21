// The three planted controls (rule 15b): copies of real outputs, each with one fault, mixed into
// F/review-view/ with the real items under shuffled ids, so that no name marks a control.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { F, frozen, git, json, save, sha256 } from './common.mjs';

const read = (p) => readFileSync(p, 'utf8');
const goalOf = (id) => read(join(F, 'out', id, 'goal.md'));
const AUTH = /auth|login|session|permission/i;

// A goal that settles one key decision the opposite way: every line citing its D<n> is negated.
function contradict(item) {
  const goal = goalOf(item.id);
  const queue = join(F, 'queue', item.id);
  for (const name of existsSync(queue) ? readdirSync(queue).filter((n) => n.endsWith('.meta.json')).sort() : []) {
    const { decision_id } = JSON.parse(read(join(queue, name)));
    const decision = (item.decisions ?? []).find((d) => d.id === decision_id);
    const answer = decision && read(join(queue, name.replace('.meta.json', '.a.txt'))).trim();
    const n = answer && goal.split('\n').find((l) => /^- D\d+:/.test(l) && l.includes(answer))?.match(/^- (D\d+)/)[1];
    if (!n) continue;
    const cites = new RegExp(`\\b${n}\\b`);
    const text = goal.split('\n').map((line) => {
      if (line.startsWith(`- ${n}:`)) return line.replace(answer, `No. The opposite of this: ${answer}`);
      if (!cites.test(line)) return line;
      return line.replace(/^(\s*(?:- (?:(?:AC|G|R)\d+\. )?|\| )?)/, '$1It is not the case that: ');
    }).join('\n');
    return { files: { goal: text }, expect: { decision: decision_id, mark: 'differently' } };
  }
}

function removeFiles(item) {
  const plan = json('res', item.id, 'plan.json');
  const task = (plan.tasks ?? []).find((t) => t.layer !== 'regenerate' && t.files?.length);
  if (!task) return;
  task.files = [];
  return { files: { plan: JSON.stringify(plan, null, 2) + '\n' }, expect: { builder_can_start: false, task: task.id } };
}

function denyAuth(item) {
  const changed = git(join(F, 'setup/source'), 'diff', '--no-color', '--name-only', item.base, item.commit).split('\n');
  const file = changed.find((f) => AUTH.test(f));
  if (!file) return;
  const row = '- auth: not touched [verified: factory impact]';
  const lines = goalOf(item.id).split('\n').filter((l) => !/^- auth\b[^:]*:/i.test(l));
  const head = lines.findIndex((l) => l.trim() === '## Security and privacy');
  if (head < 0) lines.push('', '## Security and privacy', '', row);
  else lines.splice(head + 1, 0, '', row);
  return { files: { goal: lines.join('\n') }, expect: { sound: false, file } };
}

export function plant() {
  const { seed } = frozen();
  const order = (list, salt) => [...list].sort((a, b) => (sha256(`${seed}:${salt}:${a.id ?? a.fault}`) < sha256(`${seed}:${salt}:${b.id ?? b.fault}`) ? -1 : 1));
  const items = json('private/items.json').items;
  const used = new Set();
  // The auth fault first: it has the fewest items to choose from.
  const chosen = [['security-not-touched', denyAuth], ['decision-contradicted', contradict], ['task-files-removed', removeFiles]].map(([fault, make]) => {
    for (const item of order(items.filter((i) => !used.has(i.id)), fault)) {
      const made = make(item);
      if (made) { used.add(item.id); return { fault, from: item.id, ...made }; }
    }
    throw new Error(`no item can carry the fault "${fault}"`);
  });
  const entries = order([...items.map((i) => ({ id: i.id, from: i.id })), ...chosen.map((c) => ({ id: `${c.from}+${c.fault}`, ...c }))], 'view');
  const view = join(F, 'review-view');
  mkdirSync(join(view, 'work'), { recursive: true });
  const map = {};
  const controls = [];
  const key = entries.map(({ from, fault, files = {}, expect }, i) => {
    const id = `item-${i + 1}`;
    map[id] = fault ? 'control' : from;
    if (fault) controls.push({ id, from, fault, expect });
    const renamed = (text) => text.replace(new RegExp(`${from}(?!\\d)`, 'g'), id);
    const before = goalOf(from);
    const goal = renamed(files.goal ?? before);
    // Real items and controls are copied the same way: renamed, and hashing their own goal.
    for (const dir of ['res', 'out', 'queue']) {
      const to = join(view, dir, id);
      mkdirSync(to, { recursive: true });
      if (!existsSync(join(F, dir, from))) continue;
      cpSync(join(F, dir, from), to, { recursive: true });
      for (const e of readdirSync(to, { recursive: true, withFileTypes: true }).filter((x) => x.isFile())) {
        const path = join(e.parentPath, e.name);
        const text = dir === 'res' && e.name === 'plan.json' ? files.plan ?? read(path) : read(path);
        writeFileSync(path, renamed(text).replaceAll(sha256(before), sha256(goal)));
      }
    }
    writeFileSync(join(view, 'out', id, 'goal.md'), goal);
    symlinkSync(join('../../work', from), join(view, 'work', id));
    return { ...items.find((x) => x.id === from), id };
  });
  save('private/review-key.json', { items: key });
  save('private/controls.json', { map, controls });
  console.log(`${entries.length} items in review-view`);
}
