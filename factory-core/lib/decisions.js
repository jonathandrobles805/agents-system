// factory/decisions.json: what a person decided about each review item of
// `factory setup`, by its id (place:<pattern>, root:<file>, risk:<section>:<tag>,
// contract:<section>:<id>, unread:<folder>:<lang>, empty:<section>, ...).
// Only `factory review` (or a person) writes it; init and setup apply it after
// their own proposals, on every run, so a decision is never worked out away.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const DECISIONS_FILE = 'factory/decisions.json';

// The kinds of item (an id up to its first ":") each action applies to.
const KINDS = {
  confirm: ['place', 'root', 'risk', 'contract', 'empty', 'evidence', 'conflict'],
  move: ['place', 'root'],
  drop: ['place', 'root', 'risk', 'contract'],
  drop_paths: ['risk', 'contract'],
  allow_unread: ['unread'],
};
const words = (v) => Array.isArray(v) && v.length && v.every((p) => typeof p === 'string' && p);

export function decisionError(d) {
  const kind = typeof d?.item === 'string' ? d.item.split(':')[0] : null;
  if (!kind) return 'needs an "item": the id factory review prints';
  if (!Object.hasOwn(KINDS, d.action)) return `${d.item}: "action" must be one of ${Object.keys(KINDS).join(', ')}`;
  if (!KINDS[d.action].includes(kind)) return `${d.item}: ${d.action} does not apply to a ${kind} item (it takes: ${Object.keys(KINDS).filter((a) => KINDS[a].includes(kind)).join(', ')})`;
  if (d.action === 'move' && !(typeof d.to === 'string' && d.to)) return `${d.item}: move needs "to": a section`;
  if (d.action === 'drop_paths' && !words(d.paths)) return `${d.item}: drop_paths needs "paths": the paths to take out`;
  if (d.action === 'allow_unread' && !(typeof d.reason === 'string' && d.reason.trim())) return `${d.item}: allow_unread needs a "reason" in the person's words`;
  return null;
}

// item -> decision. A file a person broke is an error, never read as "no decisions".
export function readDecisions(root) {
  const path = join(root, DECISIONS_FILE);
  if (!existsSync(path)) return new Map();
  let list;
  try {
    list = JSON.parse(readFileSync(path, 'utf8')).decisions;
  } catch (err) {
    throw new Error(`${DECISIONS_FILE} is not valid JSON (${err.message.split('\n')[0]})`);
  }
  if (!Array.isArray(list)) throw new Error(`${DECISIONS_FILE}: "decisions" must be a list`);
  const errors = list.map(decisionError).filter(Boolean);
  if (errors.length) throw new Error(errors.map((e) => `${DECISIONS_FILE}: ${e}`).join('\n'));
  return new Map(list.map((d) => [d.item, d]));
}

export function recordDecision(root, d) {
  const all = [...readDecisions(root).values()].filter((x) => x.item !== d.item);
  all.push(d);
  all.sort((a, b) => (a.item < b.item ? -1 : 1));
  writeFileSync(join(root, DECISIONS_FILE), JSON.stringify({ decisions: all }, null, 2) + '\n');
}

// Decisions of the kinds taken whose item is gone: reported, never dropped. A drop wants its item gone.
export function staleNotes(decisions, known, takes) {
  return [...decisions.values()]
    .filter((d) => takes(d.item) && d.action !== 'drop' && !known.has(d.item))
    .map((d) => `stale decision: ${d.item} (${d.action}): no such item now; change or remove it in ${DECISIONS_FILE}`);
}
