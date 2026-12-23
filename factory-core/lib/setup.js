// `factory setup`: the codebase breakdown, run once when the agent system is
// installed on a repository: init, sections, cards, map build, rank train and
// check, in that order. It stops at the first hard error and ends with one
// review list: init's list plus every check error a person must settle. Each
// item has an id; `factory review` records a person's decision on it in
// factory/decisions.json, and a settled item is not listed again.
// Exit 0 when check passes and nothing is left to settle, 3 when items are left, 1 otherwise.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { configPath, readJson } from './repo.js';
import { capReview, init } from './init.js';
import { checkSections } from './sections.js';
import { checkCards } from './cards.js';
import { buildAll, mapFile, mapProblems, readMap, serialize } from './map/build.js';
import { allowRules, buildCoverage, coverageFile, coverageProblems, languageOf, unexplainedCode } from './map/coverage.js';
import { train } from './rank/model.js';
import { readDecisions, staleNotes } from './decisions.js';

const UNOWNED = /^(.+): belongs to no section$/;
const folderOf = (f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : './');
const fileCount = (n) => `${n} file${n === 1 ? '' : 's'}`;
// A language the map has no name for is named by its extension (.grit), so each kind gets its own reason.
const langOf = (f) => (languageOf(f).lang === 'unknown' && /\.([^./]+)$/.exec(f)?.[1]) || languageOf(f).lang;

const hardOn = (errors) => {
  if (errors.length) throw new Error(errors.join('\n'));
};

// Files no section owns, one line per folder; a folder init listed (or a person settled) is not listed again.
function unownedLines(errors, initReview) {
  const listed = initReview.map((i) => /^needs a section: (\S+)/.exec(i.text)?.[1]).filter(Boolean);
  const files = errors.map((e) => UNOWNED.exec(e)?.[1]).filter((f) => f && !listed.some((d) => f === d || f.startsWith(d)));
  return Object.entries(Object.groupBy(files, folderOf)).sort().map(([dir, l]) => ({ id: null, text: `needs a section: ${dir} (${fileCount(l.length)}); add a pattern for it to factory/sections.json` }));
}

// Code the map cannot read and no reason of the person's covers, one item per language and folder.
// An allow_unread decision becomes a coverage.allow entry marked with its item and kept in step
// with the folder's files; the entries a person wrote by hand are left as they are.
function unreadItems(map, settings, decisions) {
  const raw = settings.coverage?.allow ?? [];
  const theirs = Array.isArray(raw) ? raw.filter((a) => !a?.item) : raw;
  const { rules } = allowRules({ coverage: { allow: theirs } });
  const groups = Object.groupBy(unexplainedCode(map, rules), (u) => `${langOf(u.file)}\0${folderOf(u.file)}`);
  const items = Object.entries(groups).sort().map(([key, list]) => {
    const [lang, dir] = key.split('\0');
    const id = `unread:${dir}:${lang}`;
    const paths = list.map((u) => u.file).sort();
    return { id, text: `unread code: ${list.length} ${lang} file(s) in ${dir}: ${paths.join(', ')}; why may it stay unread?`, paths, settled: decisions.get(id)?.action };
  });
  const allow = Array.isArray(theirs) ? [...theirs, ...items.filter((i) => i.settled).map((i) => ({ item: i.id, paths: i.paths, reason: decisions.get(i.id).reason }))] : raw;
  return { items, allow, stale: staleNotes(decisions, new Set(items.map((i) => i.id)), (id) => id.startsWith('unread:')) };
}

const settingsFile = (root) => configPath(root, 'map', 'settings.json');

export async function setup(root) {
  const steps = [];
  const result = { steps, review: [], notes: [], exit: 1 };
  const step = async (name, fn) => {
    const s = { name, ok: true, ms: 0 };
    steps.push(s);
    const t = performance.now();
    try {
      return await fn();
    } catch (err) {
      s.ok = false;
      throw err;
    } finally {
      s.ms = Math.round(performance.now() - t);
    }
  };
  try {
    const { review, items, stale } = await step('init', () => init(root, { force: existsSync(configPath(root, 'sections.json')) }));
    result.notes.push(...stale);
    const sections = await step('sections', () => {
      const r = checkSections(root);
      hardOn(r.errors.filter((e) => !UNOWNED.test(e)));
      return r;
    });
    await step('cards', () => hardOn(checkCards(root).errors));
    const { map, coverage, settings, unread } = await step('map build', () => {
      const built = buildAll(root);
      // A person's allow_unread decisions go into coverage.allow first: the coverage report counts them.
      const settings = readJson(settingsFile(root)) || {};
      const unread = unreadItems(built.map, settings, readDecisions(root));
      if (JSON.stringify(unread.allow) !== JSON.stringify(settings.coverage?.allow ?? [])) {
        settings.coverage = { ...settings.coverage, allow: unread.allow };
        writeFileSync(settingsFile(root), JSON.stringify(settings, null, 2) + '\n');
        built.coverage = { ...buildCoverage(built.map, built.coverage.ignored, settings), classifier_version: built.coverage.classifier_version };
      }
      for (const [path, obj] of [[mapFile(root), built.map], [coverageFile(root), built.coverage]]) {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, serialize(obj));
      }
      return { ...built, settings, unread };
    });
    await step('rank train', async () => {
      const r = await train(root);
      // An uncalibrated ranker is written and impact keeps its plain order: a note, not a stop.
      if (!r.ok) result.notes.push(r.text);
    });
    await step('check', () => {
      // The map was just written, so it is up to date and unread code cannot have risen since.
      result.notes.push(...unread.stale);
      const problems = [...mapProblems(map), ...coverageProblems(map, coverage, coverage, settings).filter((p) => !/not read and no reason written/.test(p))];
      // Written by people: a malformed allow entry and a declared link to nothing are theirs to settle.
      hardOn(problems.filter((p) => !/^settings\.json: |^declared link/.test(p)));
      result.review = capReview([...review, ...unownedLines(sections.errors, items), ...problems.map((text) => ({ id: null, text })), ...unread.items.filter((i) => !i.settled)]);
      result.exit = result.review.length || sections.errors.length ? 3 : 0;
    });
  } catch (err) {
    result.failed = steps.at(-1).name;
    result.error = String(err?.message ?? err);
  }
  return result;
}

export function formatSetup(r) {
  const lines = r.steps.map((s) => `  ${s.name.padEnd(11)} ${String(s.ms).padStart(6)} ms  ${s.ok ? 'ok' : 'FAILED'}`);
  if (r.failed) return ['factory setup', ...lines, '', `error:   step "${r.failed}" failed:`, ...r.error.split('\n').map((l) => `         ${l}`)].join('\n');
  const review = r.review.length ? [`To review (${r.review.length} item(s)):`, ...r.review.map(itemLine)] : ['Nothing to review.'];
  const verdict = r.exit === 0 ? 'factory check passes and nothing is left to settle.' : 'Settle each item with "factory review <id> <action>" (an item with no id: fix the file it names), then run "factory setup" again.';
  return ['factory setup', ...lines, '', ...r.notes.map((n) => `note: ${n}`), ...review, '', verdict].join('\n');
}

const itemLine = (i) => `  ${i.id ? `${i.id} ` : ''}${i.settled ? `[${i.settled}] ` : ''}${i.text}`;

// `factory review`: every item of the last setup with its id, settled ones marked, without
// running the map or the ranker again (unread code is read from the map setup wrote).
export function reviewList(root) {
  const { items, stale } = init(root, { check: true });
  if (!existsSync(mapFile(root))) return { items, notes: [...stale, 'no factory/map/map.json yet: run "factory setup" to list unread code'] };
  const unread = unreadItems(readMap(root), readJson(settingsFile(root)) || {}, readDecisions(root));
  return { items: [...items, ...unread.items], notes: [...stale, ...unread.stale] };
}

export const formatReview = ({ items, notes }) =>
  [...notes.map((n) => `note: ${n}`), `${items.filter((i) => !i.settled).length} of ${items.length} item(s) left to settle:`, ...items.map(itemLine)].join('\n');
