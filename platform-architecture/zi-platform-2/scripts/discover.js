// The one command of Phase 1. Run it again and again: it does every step a script can do, and says what is next.
//   node discover.js PROJECT                                   go on
//   node discover.js PROJECT --start existing --said "WORDS"   something is built, and the owner said yes to AI reading the code
//   node discover.js PROJECT --start idea                      nothing is built
//   node discover.js PROJECT --yes kinds --said "WORDS"        the owner agrees with the sorted files: go on to the links
//   node discover.js PROJECT --yes links --said "WORDS"        the owner agrees with the links: go on to the features
//   node discover.js PROJECT --yes features --said "WORDS"     the owner agrees with the features: go on to the drawings
//   node discover.js PROJECT --yes drawings --said "WORDS"     the owner agrees with the drawings: go on to the next step
//   node discover.js PROJECT --describe --said "WORDS"         one line for every code file that has none
//   node discover.js PROJECT --more                            read the files that were left out, and add what is found
//   node discover.js PROJECT --again                           look at the code again; answers and owners stay
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFolder, hiddenFiles, makeCopy } from './code_copy.js';
import { choices, choose, chosen, filesOfChoice, printOf, scoreList, count, makePlan, million, nextScores, openFiles, statuses, takeScores } from './reading_plan.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildMap, codeLanguage } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { keepPurposes, purposes, undescribed } from './purposes.js';
import { findScreens, TEST } from './screens.js';
import { branchOf, drawPage } from './picture.js';
import { makeCatalog, updateCatalog } from './catalog.js';
import { checkCode, loadGuard } from './check_proof.js';
import { add, check, next, read, shown, start } from './interview.js';
import { countAgain, finish, PER_READER, prepareFiles, readNothing, roundOpen, searched, takeOldRound, toCheck } from './problems.js';
import { make, status } from './summary.js';
import { passLists } from './passes.js';
import { checksNow, choice as checksChoice, ready as checksReady, takeVerdicts, words as checkWords } from './checks.js';
import { openQuestions, sortProject, table } from './kinds.js';
import { mustAsk, openLists, readingPlan } from './kinds_reading.js';
import { writeLinks } from './code_links.js';
import * as unsure from './links_reading.js';
import { writeDiagrams } from './diagrams.js';
import { writeFeatures } from './features.js';
import { keepAnswers, listAnswered } from './actions.js';
import { folderOf, home, makeFolder, moveIn, readJson, saveFile, saveJson } from './store.js';
import { actionsNow, writeDashboardData } from './dashboard_data.js';
import { askFor, ready } from './connections.js';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// A folder name with a space (or another sign the shell reads) is quoted in every command that is printed.
const quoted = (p) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replaceAll("'", "'\\''")}'`);
const RUN = quoted(SKILL);
const at = (project, ...p) => path.join(folderOf(project), ...p);
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const some = (dir, name) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => new RegExp(`^${name}-\\d+\\.(json|txt)$`).test(f)).map((f) => Number(f.match(/\d+/)[0])).sort((a, b) => a - b) : []);
// One number for the state of the code: it changes when any code file changes.
function print(project, map) {
  const h = crypto.createHash('sha256');
  for (const f of map.files) if (codeLanguage(f.path)) h.update(f.path).update('\0').update(fs.readFileSync(path.join(project, f.path)));
  return h.digest('hex');
}

// An answer that is missing, or older than the list it answers.
const olderThan = (answer, list) => !fs.existsSync(answer) || fs.statSync(answer).mtimeMs < fs.statSync(list).mtimeMs;

// ---------- the map, step by step ----------
// ZI_STEPS=all does every step without stopping, for a run that nobody watches. What is unclear is then told, not asked.
const goOn = (project, step) => process.env.ZI_STEPS === 'all' || Boolean(json0(at(project, 'steps.json'))[step]);
const json0 = (file) => readJson(file) ?? {};
const refresh = (project) => { const map = buildMap(project); writeDashboardData(project, map, takeInventory(project, map), findScreens(project, map).screens); };

function kindsStep(project, r) {
  const own = quoted(project), run = `node ${RUN}/scripts/kinds.js ${own} answer`, reading = `node ${RUN}/scripts/kinds_reading.js ${own}`;
  const lists = openLists(project);
  if (lists.length) return ['', `STEP: SORT THE FILES. The owner said that the AI may read the files that are not sure. ${lists.length} ${lists.length === 1 ? 'list is' : 'lists are'} open. For each list, one reader (with 1 or 2 lists, do it yourself):`,
    ...lists.map((l) => `   - list ${l.number}: follow ${RUN}/agents/purpose-reader.md, read ${quoted(l.list)}, project ${own}, write ${quoted(l.answers)}. Then: ${reading} add ${l.number}`), 'Then run this command again.'];
  const open = openQuestions(project), plan = readingPlan(project), ask = mustAsk(project);
  const n = (x) => `${x} ${x === 1 ? 'file' : 'files'}`;
  return ['', `STEP: SORT THE FILES. ${n(r.sorted + r.not_sure)}, counted twice: ${r.sorted} have a group, ${r.not_sure} are not sure${r.left_out ? `, and ${r.left_out} are left out with a reason` : ''}. Tell the owner, who may know nothing about code, in this order:`,
    '1. What was done and why, in one or two sentences: every file was put in a group by what it is for, so that later, when one thing in the app changes, it is clear which files belong to it. Nothing in the project was changed.',
    '2. This table, with the sentence for each group (leave out the empty ones):',
    ...table(project).map((t) => `   - ${t.kind}: ${n(t.n)}. ${t.what}${t.example ? `. For example ${t.example}` : ''}`),
    `   - Not sure: ${n(r.not_sure)}. Nothing in them says clearly what they are for, so they were not put in a group.`,
    `3. Where to see it: node ${RUN}/scripts/open_dashboard.js ${own}, then Project, Folders. A click on a group shows only its files.`,
    ...(ask ? [`4. Ask one question: may the AI read the ${n(plan.files.length)} that are not sure, and say what they are for? It uses about ${plan.tokens.toLocaleString('en-US')} tokens of their Claude usage. Say that no is fine too: the files then stay on "not sure".`,
      `   After a yes: ${reading} --yes --said "THEIR WORDS". After a no: ${reading} --no --said "THEIR WORDS". Then run this command again.`]
      : [...(open.length ? [`4. What is still not sure (${open.length} in all). Show at most 3, say in plain words what they are, with the suggestion. The owner may decide, or leave them:`,
        ...open.slice(0, 3).map((q) => `   - ${q.place}${q.files.length > 1 ? ` (${n(q.files.length)})` : ''}: maybe ${q.suggestion}. ${q.why}. To decide: ${run} ${quoted(q.place)} "GROUP" --said "THEIR WORDS"`)] : []),
      `${open.length ? 5 : 4}. Ask: is this right, and may the next step start? The next step finds the links: which code calls which address of the server, and which code uses which table. It can take a few minutes. To move a file or folder: ${run} PLACE "GROUP" --said "THEIR WORDS". After a yes: node ${RUN}/scripts/discover.js ${own} --yes kinds --said "THEIR WORDS"`]),
    'STOP here until the owner has answered. Do not answer for the owner.'];
}

// The links. Made again only when the code, the scripts, the buttons or the answers of the AI changed.
function links(project) {
  const map = buildMap(project), h = crypto.createHash('sha256').update(print(project, map));
  for (const f of ['names.js', 'ends.js', 'code_links.js', 'links_check.js', 'links_reading.js', 'inventory.js']) h.update(fs.readFileSync(path.join(SKILL, 'scripts', f)));
  for (const f of ['actions.json', 'links-ai.json']) if (fs.existsSync(at(project, f))) h.update(fs.readFileSync(at(project, f)));
  const now = h.digest('hex'), stamp = path.join(at(project, 'work'), 'links-code.txt'), old = readJson(at(project, 'code-links.json'));
  if (old && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === now) return old;
  const r = writeLinks(project, map);
  saveFile(stamp, now);
  return r;
}

// One way through the app that shows what the links are for: a screen, the code on the server, a table.
function example(r) {
  const plain = (x) => x.sure === 'proven' && !TEST.test(x.file) && x.name !== undefined;
  for (const c of [...r.calls.filter(plain), ...r.calls.filter((x) => !TEST.test(x.file) && !plain(x))]) {
    const near = [c.to, ...r.files.filter((f) => f.file === c.to && f.sure === 'proven').map((f) => f.to)];
    const u = r.uses.find((x) => near.includes(x.file) && /reads|changes/.test(x.does) && x.sure === 'proven');
    if (u) return `${c.file} (line ${c.line}) calls ${c.name}. The work behind it is in ${c.to}${u.file === c.to ? '' : `, which uses ${u.file}`}. That ${u.does.replace(/ it\b/g, '')} the table ${u.table} (line ${u.lines[0]})`;
  }
  return null;
}

function linksStep(project, r) {
  const own = quoted(project), reading = `node ${RUN}/scripts/links_reading.js ${own}`, lists = unsure.openLists(project);
  if (lists.length) return ['', `STEP: FIND THE LINKS. The owner said that the AI may look at the links that are not sure. ${lists.length} ${lists.length === 1 ? 'list is' : 'lists are'} open. For each list, one reader (with 1 or 2 lists, do it yourself):`,
    ...lists.map((l) => `   - list ${l.number}: follow ${RUN}/agents/link-reader.md, read ${quoted(l.list)}, project ${own}, write ${quoted(l.answers)}. Then: ${reading} add ${l.number}`), 'Then run this command again.'];
  const n = (x, one, many = `${one}s`) => `${x.toLocaleString('en-US')} ${x === 1 ? one : many}`;
  const parts = (l) => { const p = l.filter((x) => x.sure === 'proven').length, a = l.filter((x) => x.sure === 'read by the AI').length, g = l.length - p - a; return `${n(l.length, 'link')}: ${p.toLocaleString('en-US')} proven, ${g.toLocaleString('en-US')} best guess${a ? `, ${a.toLocaleString('en-US')} read by the AI` : ''}`; };
  const used = new Set(r.uses.filter((u) => !/^(sets it up|points to it|names it)/.test(u.does) && !TEST.test(u.file)).map((u) => u.table)), idle = r.tables.filter((t) => !used.has(t.name)).map((t) => t.name);
  const called = new Set(r.calls.map((c) => c.to)), alone = new Set(r.addresses.filter((a) => !called.has(a.file)).map((a) => a.file));
  const plan = unsure.readingPlan(project), ask = unsure.mustAsk(project), left = unsure.unclear(project).length, way = example(r);
  return ['', 'STEP: FIND THE LINKS. The files are sorted; now it is known what is connected to what. Tell the owner, who may know nothing about code, in this order:',
    '1. What was done and why, in one or two sentences: the code was followed from the screens to the server and from there to the tables, so that later, when one thing changes, it is clear what else is touched. Nothing in the project was changed.',
    '2. What was found (leave out what is zero):',
    `   - ${n(r.tables.length, 'table')} in the database, and the code that reads or changes them. ${parts(r.uses)}`,
    `   - ${n(r.addresses.length, 'address', 'addresses')} of the server, and the code that calls them. ${parts(r.calls)}`,
    ...(r.files.length ? [`   - which file uses which, next to the plain imports. ${parts(r.files)}`] : []),
    ...(way ? [`   - one example, to show what this is: ${way}. Tell it in plain words.`] : []),
    `   What the words mean: "proven" has the line of code that says it; "best guess" fits one place only, but the code does not say it in one clear line.`,
    `3. The second check: another script opened ${n(r.check.read, 'link')} again and the proof stands on every line.`,
    `4. What is not known. ${left ? `${n(left, 'link')} are not sure.` : 'No link is left open that the script could see.'} Say also: some links are made only while the app runs, and reading code cannot show those.${Object.keys(r.unread).length ? ` Not read: ${Object.entries(r.unread).map(([k, x]) => `${n(x, 'file')} (${k})`).join(', ')}.` : ''}`,
    ...(idle.length ? [`   No code was found that reads or changes ${idle.length === 1 ? 'this table' : 'these tables'}: ${idle.slice(0, 10).join(', ')}${idle.length > 10 ? ` and ${idle.length - 10} more` : ''}. It can be a library that does it, or a table nobody uses.`] : []),
    ...(alone.size ? [`   No code was found that calls the addresses in ${n(alone.size, 'file')}, such as ${[...alone].slice(0, 3).join(', ')}. Something outside can call them, or a call that is made while the app runs.`] : []),
    `5. Where to see it: node ${RUN}/scripts/open_dashboard.js ${own}, then Project: the page Tables, and a click on any file.`,
    ...(ask ? [`6. Ask one question: may the AI look at the ${n(plan.items.length, 'link')} that ${plan.items.length === 1 ? 'is' : 'are'} not sure? It uses about ${plan.tokens.toLocaleString('en-US')} tokens of their Claude usage. Say that no is fine too: they then stay on "not sure".`,
      `   After a yes: ${reading} --yes --said "THEIR WORDS". After a no: ${reading} --no --said "THEIR WORDS". Then run this command again.`]
      : [`6. Ask: is this right, and may the next step start? The next step groups the files by feature: by what a person can do with the app. After a yes: node ${RUN}/scripts/discover.js ${own} --yes links --said "THEIR WORDS"`]),
    'STOP here until the owner has answered. Do not answer for the owner.'];
}

// The files by feature. Made again only when the code, the links, the scripts or the list of features changed.
function features(project) {
  const h = crypto.createHash('sha256').update(print(project, buildMap(project)));
  for (const f of ['names.js', 'ends.js', 'code_links.js', 'features.js', 'features_check.js', 'kinds.js']) h.update(fs.readFileSync(path.join(SKILL, 'scripts', f)));
  for (const f of ['features-list.json', 'links-ai.json', 'kinds-ai.json', 'kinds-answers.json']) if (fs.existsSync(at(project, f))) h.update(f).update(fs.readFileSync(at(project, f)));
  const now = h.digest('hex'), stamp = path.join(at(project, 'work'), 'features-code.txt'), old = readJson(at(project, 'features.json'));
  if (old && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === now) return old;
  const r = writeFeatures(project);
  saveFile(stamp, now);
  return r;
}

function featuresStep(project, r) {
  const own = quoted(project), run = `node ${RUN}/scripts/features.js ${own}`, file = at(project, 'work', 'features-mine.json');
  const n = (x, one) => `${x.toLocaleString('en-US')} ${x === 1 ? one : `${one}s`}`, byId = new Map(r.ways.map((w) => [w.id, w]));
  const make = [`   - See every way into the app: ${run} ways`,
    `   - Write ${quoted(file)}: { "features": [{ "name": "Send a message to a shop", "who": "Customers", "what": "one plain sentence", "ways": [3, 17] }], "none": [{ "way": 9, "why": "only an error page" }] }. Every way is in a feature, or in "none" with a reason.`,
    '   - A feature is one thing that a person can do or that the app does by itself, in words that the owner would use. Join what belongs together, such as the same screen for the owner and for the team. Split a group that holds different things. A screen that many features share belongs to its main one; the others start at their own actions.',
    '   - When one address serves several features, give each of them "from": ["path/file.ts#function"], the functions where its own work starts. Look them up in the code.',
    `   - Then: ${run} list ${quoted(file)}`];
  if (!r.named) return ['', `STEP: GROUP BY FEATURE. ${n(r.ways.length, 'way')} into the app were found: screens, addresses, work on a timer and tools. The script put them in ${n(r.features.length, 'group')} with names from the code. Before the owner sees them, give them plain names yourself:`, ...make, 'Then run this command again. Nothing to ask the owner yet.'];
  const open = Object.keys(r.not_sure).length, alone = (f) => f.files.filter((x) => x.in < 4).length;
  return ['', 'STEP: GROUP BY FEATURE. Tell the owner, who may know nothing about code, in this order:',
    '1. What was done and why, in one or two sentences: every file was put with the things that a person can do with the app, so that when one of them has to change, it is clear which files that touches. Nothing in the project was changed.',
    `2. This list (${n(r.features.length, 'feature')}). It is your own proposal, so ask the owner to correct it: wrong names, two that are one, one that is two, or something that is missing.`,
    ...r.features.map((f) => `   - ${f.who ? `[${f.who}] ` : ''}${f.name}: ${n(alone(f), 'file')} of its own or with few others, ${f.files.length - alone(f)} shared`),
    `3. What the words mean: a file that four or more features use is shared. ${n(r.shared.length, 'file')} are. A change there can touch all of them, so it needs the most care.`,
    `4. The second check: another script opened ${n(r.check.proofs, 'proof')} again and every file has one place.`,
    `5. What is not known. ${open ? `${n(open, 'file')} ${open === 1 ? 'is' : 'are'} not sure: no feature leads to ${open === 1 ? 'it' : 'them'}. Nobody guessed. Such as ${Object.keys(r.not_sure).slice(0, 3).join(', ')}.` : 'No file is left open.'} Say also: a feature can miss a file, when a link is made only while the app runs. In tests on real past changes of public projects it named about half of the files that were changed; part of the rest had nothing to do with the feature.`,
    ...(r.new_ways.length ? [`   New since the list was made, and in no feature yet: ${r.new_ways.slice(0, 10).map((id) => `${id} ${byId.get(id).name}`).join(', ')}. Add them to the list.`] : []),
    `6. Where to see it: node ${RUN}/scripts/open_dashboard.js ${own}, then Project: the page Features. A click on a feature shows its files.`,
    '7. Ask: is this list right, and may the next step start? The next step draws all of this. When the owner corrects something:', ...make.slice(0, 2), `     then ${run} list ${quoted(file)} --said "THEIR WORDS", and run this command again.`,
    `   After a yes: node ${RUN}/scripts/discover.js ${own} --yes features --said "THEIR WORDS"`, 'STOP here until the owner has answered. Do not answer for the owner.'];
}

// The drawings. Made again only when the features, the scripts or the plain words changed.
function drawings(project) {
  const h = crypto.createHash('sha256').update(print(project, buildMap(project)));
  for (const f of ['diagrams.js', 'diagrams_check.js', 'relations.js', 'features.js', 'code_links.js', 'names.js', 'ends.js', 'kinds.js']) h.update(fs.readFileSync(path.join(SKILL, 'scripts', f)));
  for (const f of ['diagrams-words.json', 'features-list.json', 'links-ai.json', 'kinds-ai.json', 'kinds-answers.json']) if (fs.existsSync(at(project, f))) h.update(f).update(fs.readFileSync(at(project, f)));
  const now = h.digest('hex'), stamp = path.join(at(project, 'work'), 'diagrams-code.txt'), old = readJson(at(project, 'diagrams.json'));
  if (old && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === now) return old;
  const r = writeDiagrams(project); saveFile(stamp, now); return r;
}

// Step 4, for the owner: what was drawn, what is a guess, and what to look at. The AI first gives plain words and the flows.
function drawingsStep(project, r) {
  const own = quoted(project), run = `node ${RUN}/scripts/diagrams.js ${own}`, file = at(project, 'work', 'diagrams-mine.json'), n = (x, one, many = `${one}s`) => `${x.toLocaleString('en-US')} ${x === 1 ? one : many}`, steps = Object.values(r.uml.steps), guess = r.uml.flows.flatMap((f) => f.links).filter((l) => l.sure !== 'proven').length;
  const make = [`   - See what needs plain words: ${run} words`,
    `   - Write ${quoted(file)}: { "system": { "what": "one plain sentence" }, "people": [{ "name": "Customers", "person": true, "what": "Buy in the shop" }], "services": { "Stripe": "Takes the payments" }, "parts": { "src/orders": "Orders" }, "functions": { "saveOrder": "Keeps the order" }, "flows": [{ "who": "Customers", "steps": ["Look at the shop", { "choose": [{ "when": "likes something", "then": ["Buy something"] }, { "when": "has a question", "then": ["Ask the shop"] }], "again": true }] }] }.`,
    '   - "person" is false for what a clock or a computer starts. A service that the app does not really talk to gets the word false. Name the pieces and the functions in words of at most five, as the owner would say them; open the code when a name does not tell you what it does, and leave out what you do not know: the name from the code is then shown.',
    '   - A flow holds every feature of that person once, in the order in which a person meets them. "choose" is a diamond: one way out or another, with the words for when. "again": true means that the person can come back and do something else. The pages that lead to pages, at the end of the list, show a part of the order.',
    `   - Then: ${run} take ${quoted(file)}`];
  if (!r.worded) return ['', `STEP: DRAW IT. ${n(r.c4.parts.length, 'part')} that run, ${n(steps.length, 'feature')} and ${n(r.uml.tables.tables.length, 'table')} are drawn, with names from the code. Before the owner sees them, give them plain words yourself:`, ...make, 'Then run this command again. Nothing to ask the owner yet.'];
  return ['', 'STEP: DRAW IT. Tell the owner, who may know nothing about code, in this order:',
    '1. What was done and why, in one or two sentences: what the first three steps found is now drawn, so that it can be seen and not only read. Nothing in the project was changed.',
    '2. The page C4 has four drawings, each one separate. Level 1: the app, the people who use it and the other companies it talks to. Level 2: the parts that run. Level 3: the pieces inside a part. Level 4: the files inside a piece, with their functions. A click on a box goes inside.',
    `3. The page UML has one flow for each kind of person (${r.uml.flows.map((f) => f.who).join(', ')}): a box is a feature, a diamond is a choice. A click on a box shows what happens step by step. ${r.uml.tables.tables.length ? `One more drawing shows the ${n(r.uml.tables.tables.length, 'table')} and the ${n(r.uml.tables.links.length, 'link')} between them.` : 'No database table was found, so there is no drawing of tables.'}`,
    `4. The other companies that were found in the code: ${r.c4.services.map((s) => s.name).slice(0, 12).join(', ') || 'none'}${r.c4.services.length > 12 ? ` and ${r.c4.services.length - 12} more` : ''}. Ask if one is missing or wrong.`,
    `5. The second check: another script opened ${n(r.check.places, 'place')} in the code again. Every box is there, and no feature, file or table is left out.`,
    `6. What is not sure: the order in the flows comes from the AI (${n(guess, 'arrow')} of them without a link between pages that proves it), and the order of the steps is a best guess, because code can take different ways. A dashed line is a best guess.${r.c4.not_sure.length ? ` ${n(r.c4.not_sure.length, 'code file')} whose kind is not sure ${r.c4.not_sure.length === 1 ? 'is' : 'are'} not drawn; level 2 names them.` : ''}`,
    `7. Where to see it: node ${RUN}/scripts/open_dashboard.js ${own}, then Project: the pages C4 and UML.`,
    '8. Ask: are the drawings right, and may the next step start? The next step checks the buttons, and asks about the project. When the owner corrects something:', ...make.slice(0, 2), `     then ${run} take ${quoted(file)} --said "THEIR WORDS", and run this command again.`,
    `   After a yes: node ${RUN}/scripts/discover.js ${own} --yes drawings --said "THEIR WORDS"`, 'STOP here until the owner has answered. Do not answer for the owner.'];
}

// ---------- what scripts can do: look at everything ----------
function look(project) {
  const map = buildMap(project);
  const inventory = takeInventory(project, map);
  const name = path.basename(project);
  makeFolder(project);
  saveFile(at(project, 'picture.html'), drawPage(map, name, { screens: findScreens(project, map), inventory, branch: branchOf(project), made: new Date().toLocaleString('sv').slice(0, 16) }));
  const file = at(project, 'catalog-info.yaml');
  saveFile(file, updateCatalog(makeCatalog(project, map, inventory, name), fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').file);
  makeCopy(project, map);
  const list = makePlan(project, map, inventory);
  const listed = at(project, 'work', 'inventory-list.json');
  const now = `${JSON.stringify(takeInventory(project, map, { checked: false }).sections.filter((s) => /^(apis|tables)$/.test(s.id)).flatMap((s) => s.items.map((i) => ({ section: s.id, name: i.name, file: i.file, line: i.line }))), null, 1)}\n`;
  // Written only when it changed: an answer that is older than its list is asked again, and counts until the new one is there.
  if (!fs.existsSync(listed) || fs.readFileSync(listed, 'utf8') !== now) saveFile(listed, now);
  if (list.small && !roundOpen(project)) read0(project, openFiles(project, map));
  const own = map.files.filter((f) => /(^|\/)(architecture|adr|adrs|decisions)\/.*\.(md|mdx)$|(^|\/)architecture\.mdx?$/i.test(f.path)).map((f) => f.path);
  saveJson(at(project, 'look.json'), { when: new Date().toISOString(), code: print(project, map), files: map.files.length, own_architecture_files: own });
  return list;
}

// What the describers answered is kept, and their lists go. Returns the lists that still wait for an answer.
function takeDescriptions(project) {
  const dir = at(project, 'work');
  return some(dir, 'describe').filter((n) => {
    const answer = path.join(dir, `about-${n}.json`);
    let said; try { said = json(answer).about; } catch { return true; }
    keepPurposes(project, said, readJson(path.join(dir, 'describe-prints.json')) ?? {});
    for (const f of [path.join(dir, `describe-${n}.txt`), answer]) fs.rmSync(f);
    return false;
  });
}

// One line for every code file that has none yet, by agents that only describe. It costs, so the owner asks for it.
function describeFiles(project, said) {
  if (!said?.trim()) throw new Error('Describing files sends them to Anthropic: ask the owner first, then add --said "THEIR WORDS".');
  takeDescriptions(project);
  const map = buildMap(project);
  const known = purposes(project, map, takeInventory(project, map), findScreens(project, map).screens);
  const state = statuses(project, map);
  // A file that is not sent for reading (a hidden password that cannot be hidden, rows of real people) is not sent here either.
  const open = map.files.filter((x) => codeLanguage(x.path) && !x.not_read && known.get(x.path)?.by !== 'AI' && state.get(x.path)?.status !== 'closed' && !/stored data/.test(state.get(x.path)?.why ?? '')).map((x) => x.path);
  const dir = at(project, 'work');
  for (const f of fs.readdirSync(dir).filter((x) => /^(describe|about)-\d+\./.test(x))) fs.rmSync(path.join(dir, f));
  saveJson(path.join(dir, 'describe-prints.json'), Object.fromEntries(open.map((f) => [f, printOf(project, f)])));
  let group = [];
  let used = 0;
  let n = 0;
  const flush = () => { if (group.length) { n += 1; saveFile(path.join(dir, `describe-${n}.txt`), `${group.join('\n')}\n`); group = []; used = 0; } };
  for (const f of open) { const size = fs.statSync(path.join(project, f)).size; if (used + size > PER_READER) flush(); group.push(f); used += size; }
  flush();
}

const read0 = (project, files, options) => (files.length ? prepareFiles(project, files, options) : readNothing(project));
// The owner chose how much is read.
export function readMore(project, name, said) {
  if (name !== 'none' && !said?.trim()) throw new Error('Reading costs tokens: ask the owner first, then add --said "THEIR WORDS".');
  takeOldRound(project);
  if (roundOpen(project)) throw new Error('The readers of the last choice are not finished yet.');
  const files = filesOfChoice(project, name);
  if (name === 'none') { readNothing(project); countAgain(project); } else read0(project, files, { second: name === 'second' });
  choose(project, name, said, files.length);
}

const WORDS = { read: 'read', changed: 'changed since they were read', 'left out': 'not read yet, with a sign of risk', 'no sign': 'without a sign of risk', aside: 'tests or without logic', closed: 'that could not be opened' };

// Every button to its API, in a process of its own. Only when the code or the script changed since the last time.
function actions(project) {
  const stamp = path.join(at(project, 'work'), 'actions-code.txt');
  // The buttons lead to APIs and tables: when the AI finds more of them, the buttons are followed again.
  const map = buildMap(project);
  const known = takeInventory(project, map).sections.filter((s) => /^(apis|tables)$/.test(s.id)).map((s) => s.items.map((i) => [i.name, i.file, i.line]));
  const now = `${print(project, map)} ${crypto.createHash('sha256').update(fs.readFileSync(path.join(SKILL, 'scripts/actions.js'))).update(JSON.stringify(known)).digest('hex')}`;
  if (fs.existsSync(at(project, 'actions.json')) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === now) return null;
  const r = spawnSync(process.execPath, ['--max-old-space-size=6000', path.join(SKILL, 'scripts/actions.js'), project], { encoding: 'utf8', maxBuffer: 100_000_000 });
  if (r.status === 0) saveFile(stamp, now); // what was shown before stays until the new result is there
  return r.status === 0 ? null : (r.stderr || r.signal || 'it stopped').trim().split('\n')[0].slice(0, 200);
}

// The free checking tools, in a process of their own. Only when the code or the script changed, or the list of unsafe
// packages is a week old.
function checks(project) {
  const stamp = path.join(at(project, 'work'), 'checks-code.txt');
  const now = `${print(project, buildMap(project))} ${crypto.createHash('sha256').update(fs.readFileSync(path.join(SKILL, 'scripts/checks.js'))).digest('hex')}`;
  const fresh = fs.existsSync(at(project, 'checks.json')) && Date.now() - fs.statSync(stamp, { throwIfNoEntry: false })?.mtimeMs < 7 * 86_400_000;
  if (fresh && fs.readFileSync(stamp, 'utf8') === now) return null;
  const r = spawnSync(process.execPath, ['--max-old-space-size=4000', path.join(SKILL, 'scripts/checks.js'), project], { encoding: 'utf8', maxBuffer: 100_000_000 });
  if (r.status === 0) saveFile(stamp, now);
  return r.status === 0 ? null : (r.stderr || r.signal || 'it stopped').trim().split('\n')[0].slice(0, 200);
}

function followedWrong(project) {
  const f = json(at(project, 'followed.json'));
  if (!f.action || !Array.isArray(f.steps) || f.steps.length < 2) return ['needs an action and at least two steps'];
  const guard = loadGuard(project);
  const cache = new Map();
  return f.steps.map((s) => (s.name ? checkCode(project, { label: s.name, evidence: s }, cache, guard) : 'a step has no name')).filter(Boolean);
}

// ---------- what is next ----------
export function go(project, { again = false, more = false } = {}) {
  const out = [];
  const say = (...lines) => out.push(...lines);
  const old = moveIn(project);
  if (old) say(`MOVED: the results of the first version were copied from ${old} to ${at(project)}. The old folder is not needed any more. Ask the owner before you delete it.`);
  // The outside tool comes first: a map made without it has fewer links.
  const tool = (why) => `TOOL. ${why}. Ask the owner in plain words: may it be installed? It is a free, open tool that makes the links between files exact. About 40 MB, once for all projects, in ${home()}/tools on this computer, never in a project; it sends nothing anywhere. Yes: node ${RUN}/scripts/connections.js install --said "THEIR WORDS". No: node ${RUN}/scripts/connections.js no --said "THEIR WORDS". Then run this command again.`;
  if (fs.existsSync(at(project, 'discover.json')) && read(project).path === 'existing') {
    const why = askFor(buildMap(project).files.map((f) => f.path));
    if (why) { say(tool(why), 'STOP here until the owner has answered. Do not answer for the owner.'); return out; }
  }
  if (!fs.existsSync(at(project, 'discover.json'))) {
    const files = buildMap(project).files.map((f) => f.path);
    const n = files.filter((f) => codeLanguage(f)).length;
    const why = askFor(files);
    say(`NEW. ${n ? `${n} code files are here, so something is built.` : 'No code files are here. Ask the owner: is anything built, or is it only an idea?'}`);
    if (n) say('Tell the owner in one or two sentences: the AI reads the files that matter most, and those are sent to Anthropic. Nothing is added to the project and nothing in it is changed; the results are kept in ~/.claude/zi-platform-2/, on this computer. Ask for a yes.', `After the yes: node ${RUN}/scripts/discover.js PROJECT --start existing --said "THEIR WORDS"`);
    if (n && why) say(`${tool(why)} Ask this in the same message.`);
    if (!n) say(`Only an idea: node ${RUN}/scripts/discover.js PROJECT --start idea`);
    return out;
  }
  const data = read(project);
  const work = at(project, 'work');
  takeOldRound(project);
  let waiting = 0;
  let choose1 = false; // the owner still has to say how much is read
  if (data.path === 'existing') {
    if (again || !fs.existsSync(at(project, 'look.json'))) {
      const l = look(project);
      say(`LOOKED at every file. Open the dashboard for the owner now: node ${RUN}/scripts/open_dashboard.js ${quoted(project)}. It shows every file and what uses what.${l.small ? ' The project is small: one reader reads every code file with logic.' : ''}`);
    } else if (json(at(project, 'look.json')).code !== print(project, buildMap(project))) say('NOTE: the code changed since the last look. Tell the owner; to look again: discover.js PROJECT --again');
    // Step 1 of the map. It stands alone: the owner sees it, decides what is unclear, and says yes before anything else starts.
    const kinds = sortProject(project);
    if (kinds.wrong.length) { say('', `STOP. The files were sorted, but the second count does not agree, so nothing goes on. Tell the owner: ${kinds.wrong.slice(0, 20).join('; ')}`); return out; }
    if (!goOn(project, 'kinds')) { say(...kindsStep(project, kinds)); refresh(project); return out; }
    // Step 2, the links. The buttons are followed first: they show which screen leads to which address.
    if (ready()) { const failed = actions(project); if (failed) say(`NOTE: the buttons could not be followed to their APIs (${failed}). Tell the owner: links from buttons can be missing.`); }
    const found2 = links(project);
    if (found2.check.wrong.length) { say('', `STOP. The links were found, but the second check does not agree, so nothing goes on. Tell the owner: ${found2.check.wrong.slice(0, 10).join('; ')}`); return out; }
    if (!goOn(project, 'links')) { say(...linksStep(project, found2)); refresh(project); return out; }
    // Step 3, the features.
    const grouped = features(project);
    if (grouped.check.wrong.length) { say('', `STOP. The files were grouped by feature, but the second check does not agree, so nothing goes on. Tell the owner: ${grouped.check.wrong.slice(0, 10).join('; ')}`); return out; }
    if (!goOn(project, 'features')) { say(...featuresStep(project, grouped)); refresh(project); return out; }
    // Step 4, the drawings.
    const drawn = drawings(project);
    if (drawn.check.wrong.length) { say('', `STOP. The drawings were made, but the second check does not agree, so nothing goes on. Tell the owner: ${drawn.check.wrong.slice(0, 10).join('; ')}`); return out; }
    if (!goOn(project, 'drawings')) { say(...drawingsStep(project, drawn)); refresh(project); return out; }
    const agents = [];
    const FOLLOW = ready() ? `SCIP is installed: use the command in step 2, node ${RUN}/scripts/follow.js ${quoted(project)} NAME` : 'SCIP is not installed: leave the command in step 2 out';
    const hidden = hiddenFiles(project);
    const task = (what, how, input, output) => agents.push(`- ${what}: instructions ${SKILL}/agents/${how}; code to read ${copyFolder(project)} (the same files, paths and lines, without comments); project folder ${project} (only for a file that is not in the code folder)${hidden.length ? `; passwords are hidden in these, so read them in the code folder and never in the project folder: ${hidden.slice(0, 40).join(', ')}${hidden.length > 40 ? ` and every file listed as hidden in ${path.join(folderOf(project), 'work', 'code-copy.json')}` : ''}` : ''}; paths in the answer start at the project folder${input ? `; ${input}` : ''}; write to ${output}`);
    if (olderThan(path.join(work, 'inventory-check.json'), path.join(work, 'inventory-list.json'))) task('Inventory check', 'inventory-checker.md', `the list ${path.join(work, 'inventory-list.json')}`, path.join(work, 'inventory-check.json'));
    if (!fs.existsSync(at(project, 'followed.json'))) task('Follow one action', 'follower.md', FOLLOW, at(project, 'followed.json'));
    else { const wrong = followedWrong(project); if (wrong.length) task(`Follow one action, again. Wrong last time: ${wrong.join(' ')}`, 'follower.md', FOLLOW, at(project, 'followed.json')); }
    if (ready()) {
      const failed = actions(project);
      keepAnswers(project);
      if (failed) say(`NOTE: the buttons could not be followed to their APIs (${failed}). Tell the owner; ${fs.existsSync(at(project, 'actions.json')) ? 'what is shown about them is from the code as it was before' : 'nothing is shown about them'}.`);
      if (fs.existsSync(at(project, 'actions.json'))) {
        const lists = some(work, 'actions-list');
        for (const n of lists) if (!listAnswered(project, n)) { const l = json(path.join(work, `actions-list-${n}.json`)); if (l.open.length || l.sample.length) task(`Buttons check ${n}`, 'actions-checker.md', `the list ${path.join(work, `actions-list-${n}.json`)}`, path.join(work, `actions-check-${n}.json`)); }
        const waitingLists = lists.filter((n) => !listAnswered(project, n)).length;
        if (waitingLists > 5) say(`COST: the buttons check needs ${waitingLists} agents. Tell the owner this number and ask before you start those; the others can start now.`);
        const { totals: t } = actionsNow(at(project, '.'), project);
        const goes = Object.entries(t.goes).filter(([, n]) => n).map(([p, n]) => `${p} ${n}`).join(', ');
        say(`BUTTONS: ${t.actions} actions a person can take, or parts of a screen that load data. How sure: ${t.results.proven} proven, ${t.results['best guess']} best guess, ${t.results['not proven']} not proven, ${t.results['only the screen']} only the screen, ${t.results['not connected yet']} not connected yet${t.by_ai ? ` (${t.by_ai} of these answers come from the AI, not from the script)` : ''}. Where they go: ${goes || 'nowhere outside the screen'}.${t.no_copy ? ` ${t.no_copy} change a blockchain, and no API or database that saves it was found: tell the owner to check these, it is not a mistake by itself.` : ''}${t.not_followed ? ` ${t.not_followed} more are in pages the script cannot follow (Vue, Svelte, HTML): say so.` : ''} No connected button was found for ${t.apis - t.apis_reached} of ${t.apis} APIs. "Not connected yet": no page of the app leads to it, or there is nothing behind the button yet. All of it is in the dashboard, Project, Buttons. Show the owner two short tables: how sure, and where they go.`);
      }
    }
    // The free tools: no AI, no tokens. The AI then looks only at the places in the code that they name.
    if (checksReady()) {
      const failed = checks(project);
      if (failed) say(`NOTE: the free checking tools stopped (${failed}). Tell the owner: these checks were not done.`);
      if (fs.existsSync(at(project, 'checks.json'))) {
        const open = takeVerdicts(project);
        for (const n of open) task(`Tool reports ${n}`, 'problem-checker.md', `the reports ${path.join(work, `tool-check-${n}.json`)}`, path.join(work, `tool-verdict-${n}.json`));
        if (open.length > 5) say(`COST: checking what the tools reported needs ${open.length} agents. Tell the owner this number and ask before you start those.`);
        const c = checksNow(project);
        say('', 'FREE TOOLS (dashboard: Checks). Tell the owner what was found, and by name what was not checked:', ...checkWords(json(at(project, 'checks.json'))).map((l) => `- ${l}`), `- places in the code: ${c.problems.length} are real or not sure, ${c.harmless} are harmless${c.waiting ? `, ${c.waiting} wait for the AI` : ''}`);
      }
    } else if (checksChoice() !== 'no') say('', `FREE TOOLS are not installed. Ask the owner once, together with the next question, in plain words: may four free tools be installed? They find packages with known security problems, forgotten waits, and files nobody uses. They are normal programs, not AI. About 170 MB, once for all projects, in ${home()}/tools/checks on this computer, never in a project. They read the project with the network off and cannot change it; before that they fetch public lists of unsafe packages. Yes: node ${RUN}/scripts/checks.js install --said "THEIR WORDS". No: node ${RUN}/scripts/checks.js no --said "THEIR WORDS". Go on with the rest meanwhile.`);
    // How much is read: the AI scores the files, the owner sees the cost and chooses.
    const list = path.join(work, 'score-list.txt');
    // Results of an older version have no plan yet. It is made here from the disk, without an AI. What is finished stays
    // finished: files are scored only when the owner wants to read more.
    const finished = searched(project);
    if (!fs.existsSync(path.join(work, 'plan.json')) || (more && !fs.existsSync(list))) {
      makePlan(project);
      if (finished && !more) { fs.rmSync(list, { force: true }); choose(project, 'none'); }
    }
    if (more && finished) saveJson(path.join(work, 'choice.json'), { choice: 'ask' }); // the choices are shown until the owner answers
    const ask = chosen(project)?.choice === 'ask';
    if (fs.existsSync(list)) {
      const bad = fs.existsSync(path.join(work, 'scored.json')) ? takeScores(project) : 'none';
      if (bad) task(bad === 'none' ? 'Score the files' : `Score the files, again. Wrong last time: ${bad}`, 'file-scorer.md', `the list ${list}, with the id ${scoreList(project)}`, path.join(work, 'scored.json'));
      else if (!nextScores(project)) fs.rmSync(list);
      else task('Score the files, the next ones', 'file-scorer.md', `the list ${list}, with the id ${scoreList(project)}`, path.join(work, 'scored.json'));
    }
    // An answer without a line from the end of each file cannot show that the files were read: that reader is asked again.
    const found = some(work, 'found').filter((n) => { try { return Boolean(json(path.join(work, `found-${n}.json`)).ends) || searched(project); } catch { return false; } });
    const groups = some(work, 'group');
    const reading = roundOpen(project);
    if (!reading && (ask || !chosen(project) || !searched(project))) {
      const options = choices(project);
      const n = count(project);
      const first = !searched(project);
      if (!options.length) {
        if (first) readNothing(project);
      } else if (fs.existsSync(list)) {
        say('', 'READING: an AI is scoring the files first. The choices with their cost come after that.');
      } else if (ask || first || options[0].name === 'changed') {
        choose1 = true;
        say('', `READING. Code files: ${Object.entries(WORDS).filter(([k]) => n[k]).map(([k, w]) => `${n[k]} ${w}`).join(', ')}. Ask the owner how much the AI may read for problems, with this cost, as choices to pick from:`,
          ...options.map((o) => `- ${o.name}: ${o.what}. ${o.files} files, about ${o.agents} agents and ${million(o.tokens)} tokens`), '- none: read nothing now',
          'Say also that three more checks run with it (places that must agree, timing, outside services): at least three more agents, more in a large project.',
          `Say that the cost is an estimate, and that each choice holds the ones before it${options.some((o) => o.name === 'second') ? ', except "second", which stands alone' : ''}.`, `Then: node ${RUN}/scripts/discover.js ${quoted(project)} --read NAME --said "THEIR WORDS"`);
      }
    }
    if (roundOpen(project)) for (const n of groups.filter((g) => !found.includes(g))) task(`Reader ${n}`, 'problem-finder.md', `the files ${path.join(work, `group-${n}.txt`)}${fs.existsSync(path.join(work, `known-${n}.txt`)) ? `, and what was already found ${path.join(work, `known-${n}.txt`)}` : ''}`, path.join(work, `found-${n}.json`));
    const answerOf = (list) => path.join(work, list.replace(/^pass-(\w+-\d+)\.txt$/, 'passed-$1.json'));
    const passes = roundOpen(project) ? passLists(project) : [];
    for (const list of passes.filter((l) => !fs.existsSync(answerOf(l)))) task(`Pass ${list.slice(5, -4)}`, 'pass-checker.md', `the list ${path.join(work, list)}`, answerOf(list));
    if (roundOpen(project) && groups.every((g) => found.includes(g)) && passes.every((l) => fs.existsSync(answerOf(l)))) {
      if (!fs.existsSync(path.join(work, 'joined.json'))) toCheck(project);
      const done = some(work, 'verdict');
      const open = some(work, 'check').filter((c) => !done.includes(c));
      for (const n of open) task(`Second check ${n}`, 'problem-checker.md', `the reports ${path.join(work, `check-${n}.json`)}`, path.join(work, `verdict-${n}.json`));
      const r = open.length ? null : finish(project);
      if (r?.waiting) for (const n of some(work, 'again')) { if (!fs.existsSync(path.join(work, `again-verdict-${n}.json`))) task(`Serious reports turned down, checked once more ${n}`, 'problem-checker.md', `the reports ${path.join(work, `again-${n}.json`)}`, path.join(work, `again-verdict-${n}.json`)); }
      else if (r) say(`PROBLEMS: ${r.kept} kept, ${r.refused} refused by the second check.${chosen(project)?.choice === 'second' ? ` These ${r.kept} are new, from the second look. Tell the owner this number: when it is small, another look is hardly worth its cost.` : ''}`);
    }
    for (const n of takeDescriptions(project)) task(`Describer ${n}`, 'file-describer.md', `the files ${path.join(work, `describe-${n}.txt`)}`, path.join(work, `about-${n}.json`));
    waiting = agents.length;
    if (waiting) {
      const c = makeCopy(project);
      if (c.chars) say('', `COPY: the agents read a copy of ${c.files} code files without comments, ${Math.round(100 - (100 * c.left) / c.chars)}% smaller. The project's own files are not changed.`);
    }
    if (waiting) say('', 'AGENTS. Start each of these that is not running yet, as a fresh agent, side by side, at most 8 at a time, in the background. Do not do their work yourself, and do not wait for them before you ask the owner:', ...agents);
  }

  // The dashboard follows every step: its file is made again each time, from the disk as it is now.
  if (data.path === 'existing') {
    const map = buildMap(project);
    const { check: all, unknown, links } = writeDashboardData(project, map, takeInventory(project, map), findScreens(project, map).screens);
    if (!all) say('NOTE: this computer has no tool to list the disk a second time, so say "not checked" when the owner asks if every file is there.');
    else if (all.missing.length || all.twice.length) say(`INCOMPLETE: the dashboard misses ${all.missing.length} and shows ${all.twice.length} twice. Tell the owner, by name: ${[...all.missing, ...all.twice].slice(0, 20).join(', ')}`);
    else say(`COMPLETE: ${all.files} files and ${all.folders} folders are on the disk, and the dashboard shows each once (listed by two tools).`);
    if (links.scip?.startsWith('failed')) say(`NOTE: SCIP could not read this project (${links.scip.slice(8)}). The links come from our own script only: tell the owner.`);
    else if (links.scip) say(`LINKS: ${links.imports} imports; ${links.confirmed} of the ${links.compared} that SCIP can see too are confirmed by it, and it found ${links.also} more behind index files and objects.${links.not_read.length ? ` SCIP could not read ${links.not_read.length} files: ${links.not_read.slice(0, 5).join(', ')}` : ''}`);
    else if (!ready()) say('LINKS: read from the import lines only, without SCIP. Say that links behind an index file can be missing, and that SCIP can still be installed.');
    if (links.nowhere.length) say(`NOWHERE: ${links.nowhere.length} imports lead to files that are not in the project. They can be parts not moved here yet, files made by a build, or mistakes. Tell the owner how many and the main ones: ${links.nowhere.slice(0, 8).map((n) => `${n.to} (${n.file}:${n.line})`).join('; ')}`);
    if (Object.keys(links.unread).length) say(`LINKS NOT READ for: ${Object.entries(links.unread).map(([k, n]) => `${k} (${n} files)`).join(', ')}. The dashboard shows these files without arrows; say so.`);
    const blank = undescribed(map, purposes(project, map, takeInventory(project, map), findScreens(project, map).screens));
    if (blank.length && searched(project) && !some(work, 'describe').length) say(`NO DESCRIPTION: ${blank.length} code files have no line saying what they are for. Tell the owner the number and ask if the AI may read them for that. After a yes: node ${RUN}/scripts/discover.js ${quoted(project)} --describe --said "THEIR WORDS"`);
    const large = map.files.filter((f) => /larger than/.test(f.not_read ?? '') && codeLanguage(f.path));
    if (large.length) say(`TOO LARGE: ${large.length} code files are too large and were not read by anyone. Tell the owner, by name: ${large.slice(0, 20).map((f) => f.path).join(', ')}${large.length > 20 ? ` and ${large.length - 20} more` : ''}`);
    if (unknown.length) say(`UNKNOWN KINDS of files. Look at one of each and tell the owner what it is, or that you do not know: ${unknown.slice(0, 12).map((u) => `${u.kind} (${u.n}, such as ${u.files[0]})`).join('; ')}`);
  }

  // ---------- the owner ----------
  const todo = next(data);
  if (todo.length) {
    const now = todo.slice(0, 3);
    let code = {};
    if (data.path === 'existing' && now.some((n) => n.kind === 'topic')) try { code = shown(project); } catch { /* the look already said why */ }
    say('', `ASK THE OWNER now, how: ${SKILL}/references/interview.md. One message, these at most (${todo.length} left in all):`);
    now.forEach((n, i) => { say(`${i + 1}. [${n.topic ?? n.kind}] ${n.about}`); if (n.kind === 'topic' && code[n.topic]?.length) say(`   The code already shows, so do not ask for it: ${code[n.topic].join('; ')}`); });
    say(`Save the answers: node ${RUN}/scripts/interview.js add PROJECT FILE. Then run this command again.`);
    return out;
  }
  if (choose1) { say('', 'The only thing left to ask is how much the AI may read (READING, above). Run this command again after the answer.'); return out; }
  if (waiting) { say('', 'The owner has answered everything. Wait for the agents, then run this command again.'); return out; }
  const own = data.path === 'existing' ? json(at(project, 'look.json')).own_architecture_files : [];
  if (!data.sorted) {
    say('', `SORT what you know into facts, guesses and conflicts (${SKILL}/references/interview.md, "Sorting").${data.path === 'existing' ? ` Read ${at(project, 'problems.json')} too: which problems go against what the owner said, and which are the same one twice.` : ''} Then: node ${RUN}/scripts/interview.js add PROJECT FILE, with "sorted": true in it.`);
    if (own.length) say(`The project has its own architecture files: ${own.slice(0, 20).join(', ')}${own.length > 20 ? ` and ${own.length - 20} more` : ''}. Read them, never change them. Where they and the code disagree, that is a conflict.`);
    return out;
  }
  const wrong = check(project);
  if (wrong.length) { say('', 'CORRECT these, with interview.js add:', ...wrong.map((w) => `- ${w}`)); return out; }
  const before = status(project);
  if (before.startsWith('approved')) { say(`DONE: ${before}. Phase 1 is finished. The next phases are not built yet: say so and stop.`); return out; }
  const page = make(project);
  if (before.startsWith('not approved:')) say(`The owner said no before: ${before.slice(14)}. Check that this page answers it.`);
  say('', `DASHBOARD: node ${RUN}/scripts/open_dashboard.js ${quoted(project)} gives its address, and opens it when it is not open yet. Name the address with the page.`);
  say('', 'SHOW THE OWNER this page as it is, and ask for a yes or what is wrong. Then:', ...(data.path === 'existing' && choices(project).length ? [`- wants more problems: node ${RUN}/scripts/discover.js PROJECT --more shows what is left (${json(at(project, 'problems.json')).left_out.length} files not read), and a second look at what was read, with the cost. Offer both.`] : []), `- yes: node ${RUN}/scripts/summary.js approve PROJECT --by NAME --said "THEIR WORDS"`, `- no: node ${RUN}/scripts/summary.js reject PROJECT --note "THEIR WORDS", correct it with interview.js add, and run this command again`, '', page);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [folder, ...rest] = process.argv.slice(2);
  const option = (n) => { const i = rest.indexOf(`--${n}`); return i < 0 ? undefined : rest[i + 1] ?? ''; };
  try {
    if (!folder || folder.startsWith('--')) throw new Error('Usage: discover.js PROJECT [--start existing --said "WORDS" | --start idea | --read NAME --said "WORDS" | --more | --again]');
    const project = fs.realpathSync(folder);
    if (option('start')) {
      if (option('start') === 'existing' && !option('said')?.trim()) throw new Error('AI reading sends files to Anthropic: ask the owner first, then add --said "THEIR WORDS".');
      start(project, option('start'), option('said'));
    }
    if (rest.includes('--yes')) {
      const step = option('yes');
      if (!['kinds', 'links', 'features', 'drawings'].includes(step)) throw new Error('Usage: --yes kinds | links | features | drawings --said "THEIR WORDS"');
      if (step === 'features' && !(json0(at(project, 'steps.json')).links && fs.existsSync(at(project, 'features-list.json')))) throw new Error('The features have no plain names yet: run discover.js first.');
      if (step === 'drawings' && !(json0(at(project, 'steps.json')).features && fs.existsSync(at(project, 'diagrams-words.json')))) throw new Error('The drawings have no plain words yet: run discover.js first.');
      if (!option('said')?.trim()) throw new Error('Only the owner says yes: ask first, then add --said "THEIR WORDS".');
      if (!fs.existsSync(at(project, 'kinds.json'))) throw new Error('The files are not sorted yet: run discover.js first.');
      if (step === 'links' && (!json0(at(project, 'steps.json')).kinds || !fs.existsSync(at(project, 'code-links.json')))) throw new Error('The links are not found yet: run discover.js first.');
      if (step === 'links' && (unsure.openLists(project).length || unsure.mustAsk(project))) throw new Error('The links that are not sure come first: run discover.js to see what to ask.');
      if (step === 'kinds' && (openLists(project).length || mustAsk(project))) throw new Error('The files that are not sure come first: run discover.js to see what to ask.');
      saveJson(at(project, 'steps.json'), { ...json0(at(project, 'steps.json')), [step]: { said: option('said'), when: new Date().toISOString() } });
    }
    if (rest.includes('--describe')) describeFiles(project, option('said'));
    if (rest.includes('--read')) readMore(project, option('read'), option('said'));
    console.log(go(project, { again: rest.includes('--again'), more: rest.includes('--more') }).join('\n').trim());
  } catch (error) { console.error(error.constructor === Error ? error.message : `A mistake in this skill, not in the project: ${error.stack.split('\n').slice(0, 3).join(' ')}`); process.exitCode = 1; }
}
