// The end of Phase 1: six files with everything, one page to read, and the owner's yes or no.
//   node summary.js make PROJECT                              write the files and the page
//   node summary.js approve PROJECT --by NAME --said "WORDS"  only after the owner said yes in the chat
//   node summary.js reject PROJECT --note "WORDS"             the owner said no: keep why
//   node summary.js status PROJECT                            does the yes still hold?
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { buildMap } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { checksNow } from './checks.js';
import { hiddenFiles } from './code_copy.js';
import { statuses } from './reading_plan.js';
import { purposes, undescribed } from './purposes.js';
import { findScreens } from './screens.js';
import { check, read, TOPICS } from './interview.js';
import { searched } from './problems.js';
import { folderOf, saveFile, saveJson } from './store.js';

const NAMES = {
  main_jobs: 'What people do with it', users_now_and_in_3_years: 'Size, now and in 3 years', must_feel_instant: 'Must feel instant', if_it_is_down: 'If it stops working',
  private_data: 'Private data', changes_most_often: 'Changes most often', budget_laws_and_what_must_stay: 'Budget, laws, what must stay',
};
const DATA = ['discover.json', 'problems.json', 'followed.json', 'catalog-info.yaml', 'work/inventory-check.json'];
const FILES = ['current-system-inventory.md', 'project-overview.md', 'reference-platforms.md', 'findings.md', 'open-questions.md', 'initial-assessment.md', 'summary.md'];
const at = (project, name) => path.join(folderOf(project), name);
const has = (project, name) => fs.existsSync(at(project, name));
const json = (project, name) => JSON.parse(fs.readFileSync(at(project, name), 'utf8'));
const line = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').replace(/</g, '&lt;').trim();
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const proof = (list) => (list ?? []).map((p) => (p.answer ? `${p.answer}: "${line(p.quote)}"` : `\`${p.file}:${p.line}\``)).join(', ');

// What nobody looked at, said on the page itself: a page that is silent about it reads as if everything was checked.
function notChecked(project, map, found) {
  const state = [...statuses(project, map).values()];
  const n = (s) => state.filter((x) => x.status === s).length;
  const rest = [n('aside') ? `${count(n('aside'), 'code file')} set aside (tests, settings, made by a build)` : null, n('no sign') ? `${n('no sign')} showing no sign of risk` : null].filter(Boolean);
  const out = [`The AI read ${count(found.read.length, 'file')} for problems. ${found.left_out.length ? `${count(found.left_out.length, 'file')} with a sign of risk ${found.left_out.length === 1 ? 'was' : 'were'} not read, so there can be more problems.` : 'No file with a sign of risk was left out. There can still be problems it did not see.'}${rest.length ? ` Not read either: ${rest.join(', and ')}.` : ''}`];
  const closed = new Map();
  for (const c of found.could_not_read) closed.set(c.why, [...(closed.get(c.why) ?? []), c.file]);
  for (const [why, files] of closed) out.push(`- ${count(files.length, 'file')} not opened, ${line(why)}: ${files.slice(0, 3).map((f) => `\`${f}\``).join(', ')}${files.length > 3 ? ' and more' : ''}`);
  if (found.rejected?.length) out.push(`- ${count(found.rejected.length, 'report')} ${found.rejected.length === 1 ? 'was' : 'were'} turned down by the second check. They are listed in \`initial-assessment.md\`.`);
  const hidden = hiddenFiles(project).length;
  if (hidden) out.push(`- Passwords were hidden from the AI in ${count(hidden, 'file')}.`);
  const checks = checksNow(project);
  if (!checks) out.push('- **Unsafe packages: not checked.** The free tools did not run.');
  else {
    const serious = checks.packages.filter((p) => ['critical', 'high'].includes(p.level));
    const direct = serious.filter((p) => p.use === 'used directly');
    const skipped = checks.tools.filter((t) => t.state !== 'checked');
    if (!skipped.some((t) => t.tool === 'OSV-Scanner')) out.push(`- **Unsafe packages:** ${checks.packages.length} with a known security problem, ${serious.length} serious, ${direct.length} of those used directly${direct.length ? `: ${direct.slice(0, 5).map((p) => `${line(p.name)} ${line(p.version)}`).join(', ')}` : ''}.`);
    for (const t of skipped) out.push(`- ${line(t.tool)} (${line(t.what)}): ${line(t.state)}${t.why ? `. ${line(t.why)}` : ''}`);
    if (checks.waiting) out.push(`- ${count(checks.waiting, 'report')} of the free tools still wait for the second check.`);
  }
  let nowhere = [];
  try { nowhere = JSON.parse(fs.readFileSync(at(project, 'dashboard.json'), 'utf8')).links.nowhere; } catch { /* no dashboard yet */ }
  if (nowhere.length) out.push(`- ${count(nowhere.length, 'import')} ${nowhere.length === 1 ? 'leads' : 'lead'} to files that are not in the project, such as \`${nowhere[0].to}\`.`);
  if (found.undecided?.length) out.push(`- ${count(found.undecided.length, 'question')} could not be decided by reading, such as: ${found.undecided.slice(0, 3).map((u) => line(`${u.about.slice(0, 90)} (${u.why})`)).join('; ')}. All are in \`initial-assessment.md\`.`);
  out.push('- The app was not run. Problems of timing, and of outside services, can be missed by reading alone.');
  return out;
}

export function make(project) {
  const d = read(project);
  const wrong = check(project);
  if (wrong.length) throw new Error(`The interview is not finished:\n${wrong.join('\n')}`);
  const built = d.path === 'existing';
  if (built && !searched(project)) throw new Error('The list of problems is not finished: look for problems first (problems.js).');
  const found = built ? json(project, 'problems.json') : { problems: [], left_out: [], no_sign: 0, could_not_read: [] };
  // The same problem found twice is one problem. What goes against the owner's own words comes first.
  const drop = new Map((d.same_problem ?? []).flatMap(([keep, ...rest]) => rest.map((id) => [id, keep])));
  const against = new Map((d.against_owner ?? []).map((a) => [drop.get(a.id) ?? a.id, a.proof]));
  found.problems = found.problems.filter((p) => !drop.has(p.id)).map((p) => ({ ...p, against: against.get(p.id) })).sort((a, b) => (b.against ? 1 : 0) - (a.against ? 1 : 0));
  const map = built ? buildMap(project) : null;
  const inv = built ? takeInventory(project, map) : { sections: [], unexplained: [] };
  const screens = built ? findScreens(project, map).screens : [];
  const section = (id) => inv.sections.find((s) => s.id === id);
  const name = path.basename(path.resolve(project));
  // What the AI check found that the fixed rules did not.
  const missed = (built && has(project, 'work/inventory-check.json') ? json(project, 'work/inventory-check.json').ways ?? [] : [])
    .map((w, i) => ({ ...w, listed: inv.added?.[i] ?? 0 })).filter((w) => !w.complete && w.in_code > w.in_list);
  const short = (w) => Math.max(0, w.in_code - w.in_list - w.listed); // counted by the AI, and still not listed by name
  const more = (id) => missed.filter((w) => w.section === id).reduce((n, w) => n + short(w), 0);
  const out = {};

  const known = built ? purposes(project, map, inv, screens) : new Map();
  const blank = built ? undescribed(map, known) : [];
  const everyFile = built ? ['', '## Every file, and what it is for', '', `${map.files.length} files. ${known.size} have a line, ${map.files.length - known.size} have none.${blank.length ? ` ${blank.length} of those without a line are code.` : ''}`, '',
    'A line said by the AI was not checked by a second AI. Tool folders and files that git ignores are in the dashboard.', '',
    '| File | What it is for | Said by |', '|---|---|---|', ...map.files.map((f) => `| \`${f.path}\` | ${known.has(f.path) ? line(known.get(f.path).what).replaceAll('|', '/') : '**not described**'} | ${known.get(f.path)?.by ?? ''} |`)].join('\n') : '';

  out['current-system-inventory.md'] = built ? [`# What exists in ${name}`, '', 'From the code only. A name shows that something is there, not that it works.', '',
    ...inv.sections.flatMap((s) => [`## ${s.title}`, '', s.status === 'found' ? `${count(s.items.length, 'item')}${s.partly ? `, ${s.partly}` : ''}.` : s.status === 'could not read' ? `**Could not read:** ${s.why}.` : s.unconfirmed ? '**Not checked yet:** the fixed rules found none, and no AI has looked for it.' : 'Not found.', '',
      ...(s.items.length ? ['| Name | First seen |', '|---|---|', ...s.items.map((i) => `| ${line(i.name)} | \`${i.file}:${i.line}\` |`), ''] : [])]),
    ...(missed.length ? ['## What the rules missed, found by the AI check', '', ...missed.map((w) => `- ${w.section === 'apis' ? 'APIs' : 'Tables'}: ${line(w.how)}. ${w.listed} listed above by name${short(w) ? `, about ${short(w)} more not listed` : ''}${w.example?.file ? ` (\`${w.example.file}:${w.example.line}\`)` : ''}`), ''] : []),
    `## Screens`, '', screens.length ? '' : 'Not found.', ...(screens.length ? ['| Screen | Used | File |', '|---|---|---|', ...screens.map((s) => `| ${line(s.name)} | ${s.status} | \`${s.file}:${s.line}\` |`)] : []), everyFile].join('\n') : null;

  const topic = (t) => { const v = d.topics[t]; return `${line(v.short)}${v.status === 'partly' ? ` **Not known:** ${line(v.missing)}.` : v.status === 'unknown' ? ' **Not known yet.**' : ''}`; };
  out['project-overview.md'] = [`# What the owner wants for ${name}`, '', '| Topic | Answer | In whose words |', '|---|---|---|', ...Object.keys(TOPICS).map((t) => `| ${NAMES[t]} | ${topic(t)} | ${proof(d.topics[t].proof)} |`), '',
    '## Wishes', '', 'Wishes are not decisions. They are weighed later.', '', ...(d.wishes.length ? d.wishes.map((w) => `- ${line(w.text)} (${proof(w.proof)})`) : ['None.']), '',
    '## Every answer, word for word', '', ...d.answers.flatMap((a) => [`**${a.id}. ${line(a.question)}**`, '', `> ${line(a.answer)}`, ''])].join('\n');
  out['reference-platforms.md'] = [`# Products the owner likes`, '', ...(d.products.length ? d.products.map((p) => `- [${line(p.name)}](${p.url}): ${proof(p.proof)}`) : ['None named.'])].join('\n');
  out['findings.md'] = [`# Facts, with proof`, '', ...(d.facts.length ? d.facts.map((f) => `- ${line(f.text)} (${proof(f.proof)})`) : ['None beside the inventory and the answers.'])].join('\n');
  const openTopics = Object.keys(TOPICS).filter((t) => ['partly', 'unknown'].includes(d.topics[t].status));
  const openConflicts = d.conflicts.filter((c) => c.status === 'unknown');
  out['open-questions.md'] = ['# Not known yet', '', '## From the 7 topics', '', ...(openTopics.length ? openTopics.map((t) => `- ${NAMES[t]}: ${line(d.topics[t].missing ?? d.topics[t].short)}`) : ['None.']), '',
    '## Guesses, not proven', '', ...(d.guesses.length ? d.guesses.map((g) => `- ${line(g.text)}. Why: ${line(g.why)}`) : ['None.']), '',
    '## Two sides that disagree', '', ...(d.conflicts.length ? d.conflicts.flatMap((c) => [`- **${line(c.text)}** ${c.status === 'settled' ? `Settled by ${proof(c.settled_by)}` : 'Still open'}`, ...c.sides.map((s) => `  - ${line(s.says)} (${proof(s.proof)})`)]) : ['None.'])].join('\n');
  out['initial-assessment.md'] = built ? ['# Problems', '', 'What is wrong today, and how sure we are. No fixes in this phase.', '', ...(found.problems.length ? found.problems.flatMap((p) => [`## ${line(p.title)}`, '', `- **Where:** \`${p.file}:${p.line}\``, `- **What happens:** ${line(p.what_happens)}`, `- **Cause:** ${line(p.cause)}`, ...(p.against ? [`- **Goes against what you said:** ${proof(p.against)}`] : []), ...(p.holds_if ? [`- **Only if:** ${line(p.holds_if)}`] : []), `- **Harm:** ${p.harm}`, `- **How sure:** ${p.sure}${p.checker_said ? `. ${line(p.checker_said)}` : ''}`, '']) : ['None found in the files that were read.', '']),
    ...(found.rejected?.length ? ['## Turned down by the second check', '', 'Each was called wrong, with the line that was given against it.', '', ...found.rejected.map((r) => `- ${line(r.title)} (\`${r.file}:${r.line}\`): ${line(r.why)}${r.proof ? ` (\`${r.proof.file}:${r.proof.line}\`)` : ''}`), ''] : []),
    ...(found.undecided?.length ? ['## Not checked without running the app', '', ...found.undecided.map((u) => `- ${line(u.about)}: ${line(u.why)}`), ''] : []),
    '## What was not read', '', `Read by AI: ${count(found.read.length, 'file')}. ${count(found.left_out.length, 'file')} with a sign of risk ${found.left_out.length === 1 ? 'was' : 'were'} left out, and ${count(found.no_sign, 'file')} showed no sign.`, '', ...found.left_out.map((f) => `- \`${f}\``)].join('\n')
    : ['# Problems', '', 'Nothing is built, so there is nothing to check yet. What could go wrong is in `open-questions.md`.'].join('\n');

  const sure = (p) => `${p.sure}${p.holds_if ? ', only if a condition holds' : ''}${p.mark === 'not built yet' ? ', looks not built yet' : p.mark ? ', may not be a mistake' : ''}`;
  const rows = (list, from) => ['| # | Problem | Harm | How sure | File |', '|---|---|---|---|---|', ...list.map((p, i) => `| ${from + i + 1} | ${line(p.title)} | ${p.harm} | ${sure(p)} | \`${p.file}:${p.line}\`${p.also?.length ? ` and ${p.also.length} more ${p.also.length === 1 ? 'place' : 'places'}` : ''} |`)];
  const [product, helpers] = [found.problems.filter((p) => !p.helper), found.problems.filter((p) => p.helper)];
  const table = found.problems.length ? [...(product.length ? rows(product, 0) : ['None in the product.']), ...(helpers.length ? ['', '### In helper scripts and tools, which no user of the product runs', '', ...rows(helpers, product.length)] : [])] : [];
  if (built && table.length) out['initial-assessment.md'] = out['initial-assessment.md'].replace('No fixes in this phase.\n', `No fixes in this phase.\n\n${table.join('\n')}\n`);

  // ---------- the one page ----------
  const things = [];
  if (built) {
    const parts = has(project, 'catalog-info.yaml') ? (fs.readFileSync(at(project, 'catalog-info.yaml'), 'utf8').match(/^kind: Component$/gm) ?? []).length : 0;
    if (parts) things.push(count(parts, 'part'));
    if (screens.length) things.push(`${count(screens.length, 'screen')} (${screens.filter((s) => s.status === 'used').length} used)`);
    for (const [id, one] of [['apis', 'API'], ['tables', 'table']]) things.push(section(id).status === 'could not read' ? `${one}s: could not read` : `${count(section(id).items.length, one)}${more(id) ? ` (and about ${more(id)} more that the rules missed)` : ''}`);
  }
  const first = (id, n, of = (i) => i.name) => [...new Set((section(id)?.items ?? []).filter((i) => i.how !== 'probably only a link' && !i.own).map(of).filter(Boolean))].slice(0, n);
  const made = [...first('server', 2), ...first('tables', 2, (i) => i.how), ...first('payments', 2), ...first('hosting', 2)].map(line);
  const TOP = 5;
  // Four at most that break the owner's words, so that other serious ones are still seen: seven in all, or five when none does.
  const broken = found.problems.filter((p) => p.against).slice(0, 4);
  const top = [...broken, ...found.problems.filter((p) => !p.against && !p.helper), ...found.problems.filter((p) => !p.against && p.helper)].slice(0, broken.length ? 7 : TOP);
  const questions = [...openTopics.map((t) => `${NAMES[t]}: ${line(d.topics[t].missing ?? 'not known')}`), ...openConflicts.map((c) => line(c.text)), ...d.guesses.map((g) => `Not proven: ${line(g.text)}`)];
  const settled = d.conflicts.filter((c) => c.status === 'settled');
  const partly = inv.sections.filter((s) => s.partly).map((s) => `${s.title}: ${s.partly}`);
  const followed = has(project, 'followed.json') ? json(project, 'followed.json') : null;
  out['summary.md'] = [`# ${name}: what we understood`, '',
    ...(built ? ['## What exists', '', `${things.join(', ')}.${made.length ? ` Seen in the code: ${[...new Set(made)].join(', ')}.` : ''}`, ...(partly.length ? ['', ...partly.map((p) => `- ${p}`)] : []), ''] : ['Nothing is built yet.', '']),
    ...(followed ? [`## One action, followed: ${line(followed.action)}`, '', ...followed.steps.map((s, i) => `${i + 1}. ${line(s.name)} (\`${s.file}:${s.line}\`)`), ...(followed.gaps?.length ? ['', `Not followed: ${followed.gaps.slice(0, 2).map((g) => line(g).replace(/\.$/, '')).join('; ')}`] : []), ''] : []),
    '## What you want', '', ...Object.keys(TOPICS).map((t) => `- **${NAMES[t]}:** ${line(d.topics[t].short)}`), ...(d.wishes.length ? [`- **Wishes, not decided:** ${d.wishes.map((w) => line(w.text)).join('; ')}`] : []), ...(d.products.length ? [`- **You like:** ${d.products.map((p) => line(p.name)).join(', ')}`] : []), '',
    ...(built ? [`## Biggest problems${found.problems.length > top.length ? ` (${top.length} of ${found.problems.length})` : ''}`, '', ...(top.length ? top.map((p, i) => `${i + 1}. **${line(p.title)}** (${p.harm} harm, ${sure(p)}, \`${p.file}:${p.line}\`)${p.against ? `. You said: "${line(p.against[0].quote)}"` : ''}`) : ['None found in the files that were read.']), '', ...(found.problems.length > top.length ? ['## All problems, by name and file', '', 'What happens and why is in `initial-assessment.md`.', '', ...table, ''] : [])] : []),
    ...(settled.length ? ['## Where two sides disagreed', '', ...settled.map((c) => `- ${line(c.text)}: ${c.sides.map((s) => line(s.says).replace(/\.$/, '')).join(' / ')}. Settled by ${c.settled_by[0].answer ? 'you' : 'the code'}: ${proof([c.settled_by[0]])}`), ''] : []),
    `## Not known yet${questions.length > TOP + 1 ? ` (${TOP + 1} of ${questions.length}, the rest is in open-questions.md)` : ''}`, '', ...(questions.length ? questions.slice(0, TOP + 1).map((q) => `- ${q}`) : ['Nothing open.']), '',
    ...(d.against_code?.length ? ['## Wishes that do not fit the code today', '', ...d.against_code.map((a) => `- **${line(a.wish)}:** ${line(a.says)} (${proof(a.proof)})`), ''] : []),
    ...(built ? ['## Not checked', '', ...notChecked(project, map, found), ''] : []),
    '**Is this right? Say yes, or say what is wrong.** Nothing was changed or fixed.'].join('\n');

  for (const [file, text] of Object.entries(out)) if (text) saveFile(at(project, file), `${text.trimEnd()}\n`); else fs.rmSync(at(project, file), { force: true });
  return out['summary.md'];
}

const fingerprint = (project) => crypto.createHash('sha256').update([...DATA, ...FILES].map((f) => `${f}\0${has(project, f) ? fs.readFileSync(at(project, f), 'utf8') : ''}`).join('\0')).digest('hex');
const history = (project) => (has(project, 'approval.json') ? json(project, 'approval.json') : []);

export function decide(project, entry) {
  if (!has(project, 'summary.md')) throw new Error('There is no summary yet. Run: summary.js make PROJECT');
  if (entry.yes && (!entry.by?.trim() || !entry.said?.trim())) throw new Error('A yes needs the name of the owner and the words the owner typed.');
  if (!entry.yes && !entry.note?.trim()) throw new Error('Write what the owner says is wrong.');
  saveJson(at(project, 'approval.json'), [...history(project), { ...entry, when: new Date().toISOString(), of: fingerprint(project) }]);
}

export function status(project) {
  const last = history(project).at(-1);
  if (!last) return 'not approved yet';
  if (!last.yes) return `not approved: ${last.note}`;
  return last.of === fingerprint(project) ? `approved by ${last.by}` : 'the results changed after the yes: show the page again and ask for a new yes';
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [command, folder, ...rest] = process.argv.slice(2);
  const option = (n) => { const i = rest.indexOf(`--${n}`); return i < 0 ? undefined : rest[i + 1]; };
  const project = path.resolve(folder ?? '.');
  try {
    if (command === 'make') console.log(make(project));
    else if (command === 'approve') { decide(project, { yes: true, by: option('by'), said: option('said') }); console.log(status(project)); } else if (command === 'reject') { decide(project, { yes: false, note: option('note') }); console.log('Kept. Correct it, then make the page again.'); } else if (command === 'status') console.log(status(project));
    else { console.error('Usage: summary.js make|approve|reject|status PROJECT'); process.exitCode = 1; }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
