// `factory setup`: the codebase breakdown, run once when the agent system is
// installed on a repository: init, sections, cards, map build, rank train and
// check, in that order. It stops at the first hard error and ends with one
// review list: init's list plus every check error a person must settle.
// Exit 0 when check passes, 3 when only review items block it, 1 otherwise.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { configPath, readJson } from './repo.js';
import { init } from './init.js';
import { checkSections } from './sections.js';
import { checkCards } from './cards.js';
import { buildAll, mapFile, mapProblems, serialize } from './map/build.js';
import { allowRules, coverageFile, coverageProblems, languageOf, unexplainedCode } from './map/coverage.js';
import { train } from './rank/model.js';

const UNOWNED = /^(.+): belongs to no section$/;
const folderOf = (f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : './');
const fileCount = (n) => `${n} file${n === 1 ? '' : 's'}`;
// A language the map has no name for is named by its extension (.grit), so each kind gets its own reason.
const langOf = (f) => (languageOf(f).lang === 'unknown' && /\.([^./]+)$/.exec(f)?.[1]) || languageOf(f).lang;

const hardOn = (errors) => {
  if (errors.length) throw new Error(errors.join('\n'));
};

// Files no section owns, one line per folder; a folder init already listed is not listed again.
function unownedLines(errors, initReview) {
  const listed = initReview.map((l) => /^needs a section: (\S+)/.exec(l)?.[1]).filter(Boolean);
  const files = errors.map((e) => UNOWNED.exec(e)?.[1]).filter((f) => f && !listed.some((d) => f === d || f.startsWith(d)));
  return Object.entries(Object.groupBy(files, folderOf)).sort().map(([dir, l]) => `needs a section: ${dir} (${fileCount(l.length)})`);
}

// Code the map cannot read and no written reason covers, by language and folder, each with a
// coverage.allow entry to paste. Its reason is empty on purpose: the check refuses it until a person writes one.
function unreadLines(map, rules) {
  const groups = Object.groupBy(unexplainedCode(map, rules), (u) => `${langOf(u.file)}\0${folderOf(u.file)}`);
  return Object.entries(groups).sort().map(([key, list]) => {
    const [lang, dir] = key.split('\0');
    const allow = { paths: list.map((u) => u.file).sort(), reason: '' };
    return `unread code: ${list.length} ${lang} file(s) in ${dir}; write why it may stay unread in factory/map/settings.json "coverage.allow": ${JSON.stringify(allow)}`;
  });
}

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
    const { review } = await step('init', () => init(root, { force: existsSync(configPath(root, 'sections.json')) }));
    const sections = await step('sections', () => {
      const r = checkSections(root);
      hardOn(r.errors.filter((e) => !UNOWNED.test(e)));
      return r;
    });
    await step('cards', () => hardOn(checkCards(root).errors));
    const { map, coverage } = await step('map build', () => {
      const built = buildAll(root);
      for (const [path, obj] of [[mapFile(root), built.map], [coverageFile(root), built.coverage]]) {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, serialize(obj));
      }
      return built;
    });
    await step('rank train', async () => {
      const r = await train(root);
      // An uncalibrated ranker is written and impact keeps its plain order: a note, not a stop.
      if (!r.ok) result.notes.push(r.text);
    });
    await step('check', () => {
      // The map was just written, so it is up to date and unread code cannot have risen since.
      const settings = readJson(configPath(root, 'map', 'settings.json')) || {};
      const { rules } = allowRules(settings);
      const unread = unreadLines(map, rules);
      const problems = [...mapProblems(map), ...coverageProblems(map, coverage, coverage, settings).filter((p) => !/not read and no reason written/.test(p))];
      // Written by people: a malformed allow entry and a declared link to nothing are theirs to settle.
      hardOn(problems.filter((p) => !/^settings\.json: |^declared link/.test(p)));
      result.review = [...review, ...unownedLines(sections.errors, review), ...problems, ...unread];
      const blockers = sections.errors.length + problems.length + unread.length;
      result.exit = blockers ? 3 : 0;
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
  const review = r.review.length ? [`To review (${r.review.length} item(s)):`, ...r.review.map((l) => `  ${l}`)] : ['Nothing to review.'];
  const verdict = r.exit === 0 ? 'factory check passes.' : 'factory check fails until a person settles the items above; run "factory setup" again after.';
  return ['factory setup', ...lines, '', ...r.notes.map((n) => `note: ${n}`), ...review, '', verdict].join('\n');
}
