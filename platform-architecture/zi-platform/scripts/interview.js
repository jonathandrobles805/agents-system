// What the owner wants, in the owner's own words. Claude asks and writes; this script keeps the rules and the file.
//   node interview.js start PROJECT existing|idea   begin (writes discover.json, see store.js for where)
//   node interview.js next PROJECT                  what to ask now, three questions at most, with what the code already shows
//   node interview.js add PROJECT FILE              save one round: { answers, topics, products, wishes, facts, guesses, conflicts }
//   node interview.js check PROJECT                 is everything answered, proven, and in the right list?
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildMap } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { readHistory } from './reading_list.js';
import { checkCode, loadGuard } from './check_proof.js';
import { folderOf, makeFolder } from './store.js';

export const TOPICS = {
  main_jobs: 'The main jobs people do with it, and what earns the money',
  users_now_and_in_3_years: 'How many users or orders now, and in 3 years (numbers)',
  must_feel_instant: 'What must feel instant, in seconds',
  if_it_is_down: 'What happens if it is down, how long is acceptable, and what may never stop',
  private_data: 'What data is private, and who may see it',
  changes_most_often: 'What changes most often',
  budget_laws_and_what_must_stay: 'Budget, laws, and what must stay as it is',
};
const LISTS = ['answers', 'products', 'wishes', 'facts', 'guesses', 'conflicts'];
const same = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const fileOf = (project) => path.join(folderOf(project), 'discover.json');

export function read(project) {
  const file = fileOf(project);
  if (!fs.existsSync(file)) throw new Error('Not started. First ask if anything is built, then run: interview.js start PROJECT existing|idea');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function write(project, data) {
  makeFolder(project);
  const file = fileOf(project);
  fs.writeFileSync(`${file}.new`, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(`${file}.new`, file);
}

export function start(project, kind, said) {
  if (!['existing', 'idea'].includes(kind)) throw new Error('Say existing (something is built) or idea (nothing is built).');
  if (fs.existsSync(fileOf(project))) throw new Error('Already started. Go on with: interview.js next PROJECT');
  write(project, { path: kind, ...(said ? { yes_to_ai_reading: said } : {}), round: 0, answers: [], topics: {}, products: null, wishes: [], facts: [], guesses: [], conflicts: [] });
}

// What the code already shows about a topic. The question starts from it, so the owner is never asked for it.
export function shown(project) {
  const map = buildMap(project);
  const inventory = takeInventory(project, map);
  const names = (id, n = 12) => { const items = inventory.sections.find((s) => s.id === id)?.items ?? []; return items.slice(0, n).map((i) => `${i.name} (${i.file}:${i.line})`).concat(items.length > n ? [`and ${items.length - n} more`] : []); };
  const personal = [];
  for (const f of map.files) {
    if (personal.length >= 12 || f.not_read || !/(schema|model|entit|table|migration)|\.(prisma|sql)$/i.test(f.path)) continue;
    fs.readFileSync(path.join(project, f.path), 'utf8').split('\n').forEach((l, i) => {
      const word = l.match(/\b\w*(e_?mail|password|phone|address|birth|passport|iban|ssn|card|token|secret)\w*/i)?.[0];
      if (word && personal.length < 12 && !personal.some((p) => p.startsWith(`${word} `))) personal.push(`${word} (${f.path}:${i + 1})`);
    });
  }
  const folders = new Map();
  for (const [file, h] of readHistory(project) ?? []) { const d = file.split('/').slice(0, 3).join('/'); folders.set(d, (folders.get(d) ?? 0) + h.changes); }
  return {
    main_jobs: names('apis'),
    private_data: personal,
    changes_most_often: [...folders].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([d, n]) => `${d}: ${n} changes in a year`),
    budget_laws_and_what_must_stay: [...names('payments', 5), ...names('hosting', 5)],
  };
}

// The next things to ask, the most urgent first: unclear answers, conflicts, topics, products.
export function next(data) {
  const followed = new Set(data.answers.map((a) => a.follow_up_of).filter(Boolean));
  const unknown = (t) => ['unknown', 'partly'].includes(data.topics[t]?.status);
  const list = [
    ...data.answers.filter((a) => !a.clear && !a.not_known && !a.follow_up_of && !followed.has(a.id) && !unknown(a.topic)).map((a) => ({ kind: 'unclear', id: a.id, topic: a.topic, about: `${a.id} is not clear: ${a.why}. Ask once more.` })),
    ...data.conflicts.filter((c) => c.status === 'open').map((c) => ({ kind: 'conflict', about: `Two sides disagree: ${c.text}. Say both back and ask which one holds.` })),
    ...Object.keys(TOPICS).filter((t) => !data.topics[t]).map((t) => ({ kind: 'topic', topic: t, about: TOPICS[t] })),
    ...(data.products === null ? [{ kind: 'products', about: 'Up to three products the owner likes: name, link, and what is good about each. None is fine.' }] : []),
    ...data.guesses.filter((g) => g.status === 'open').map((g) => ({ kind: 'guess', about: `A guess: ${g.text}. Ask if it is true.` })),
  ];
  // An unclear answer and its topic are one question.
  const seen = new Set();
  return list.filter((x) => { const k = x.topic ?? x.about; if (seen.has(k)) return false; seen.add(k); return true; });
}

export function add(project, batch) {
  const data = read(project);
  const extra = Object.keys(batch).filter((k) => !LISTS.includes(k) && !['topics', 'sorted', 'against_owner', 'against_code', 'same_problem'].includes(k));
  if (extra.length) throw new Error(`Not understood: ${extra.join(', ')}. Use ${LISTS.join(', ')}, topics.`);
  const answers = batch.answers ?? [];
  if (new Set(answers.map((a) => same(a.question))).size > 3) throw new Error('More than three questions in one message. Ask at most three.');
  if (answers.length) data.round += 1;
  for (const a of answers) {
    if (!a.question?.trim() || !a.answer?.trim()) throw new Error('Every answer needs the question and the words of the owner.');
    if (typeof a.clear !== 'boolean') throw new Error(`Say if the answer is clear (true or false): ${a.question}`);
    if (a.not_known && a.clear) throw new Error(`"Not known" is not a clear answer: ${a.question}`);
    if (!a.clear && !a.not_known && !a.why) throw new Error(`Say why it is not clear: ${a.question}`);
    const before = data.answers.find((x) => x.id === a.follow_up_of);
    if (a.follow_up_of && !before) throw new Error(`${a.follow_up_of} is not an answer.`);
    if (before?.follow_up_of) throw new Error(`${before.id} was already asked again. Ask once, then write "unknown".`);
    data.answers.push({ id: `A${data.answers.length + 1}`, round: data.round, ...a });
  }
  for (const [t, v] of Object.entries(batch.topics ?? {})) {
    if (!TOPICS[t]) throw new Error(`No such topic: ${t}. The seven are ${Object.keys(TOPICS).join(', ')}.`);
    data.topics[t] = v;
  }
  if (batch.products) {
    data.products = batch.products;
    if (data.products.length > 3) throw new Error('At most three products.');
  }
  // One with the same text takes the place of the old one: an open conflict becomes a settled one.
  for (const k of ['wishes', 'facts', 'guesses', 'conflicts']) for (const x of batch[k] ?? []) {
    const at = data[k].findIndex((y) => same(y.text) === same(x.text));
    if (at < 0) data[k].push(x); else data[k][at] = x;
  }
  for (const k of ['against_owner', 'against_code', 'same_problem']) if (batch[k]) data[k] = batch[k];
  if (typeof batch.sorted === 'boolean') data.sorted = batch.sorted;
  write(project, data);
  return data;
}

export function check(project) {
  const data = read(project);
  const problems = [];
  const answers = new Map(data.answers.map((a) => [a.id, a]));
  const guard = loadGuard(project);
  const cache = new Map();
  const proven = (label, proof, kinds) => {
    if (!Array.isArray(proof) || !proof.length) { problems.push(`${label}: no proof.`); return; }
    for (const p of proof) {
      if (!p.quote?.trim()) problems.push(`${label}: the proof has no quote.`);
      else if (p.answer) {
        if (!kinds.includes('owner')) problems.push(`${label}: needs proof from the code.`);
        if (!answers.has(p.answer)) problems.push(`${label}: ${p.answer} is not an answer.`);
        else if (!same(answers.get(p.answer).answer).includes(same(p.quote))) problems.push(`${label}: ${p.answer} does not contain "${p.quote}". Use the owner's own words.`);
      } else if (data.path === 'idea') problems.push(`${label}: nothing is built, so nothing can be proven by code.`);
      else { const wrong = checkCode(project, { label, evidence: p }, cache, guard); if (wrong) problems.push(wrong); }
    }
  };
  const both = ['owner', 'code'];
  for (const n of next(data)) if (n.kind !== 'topic') problems.push(`Still to ask: ${n.about}`);
  for (const t of Object.keys(TOPICS)) {
    const v = data.topics[t];
    if (!v) { problems.push(`Topic ${t}: not answered.`); continue; }
    if (!['answered', 'partly', 'from_code', 'unknown'].includes(v.status)) { problems.push(`Topic ${t}: status must be answered, partly, from_code or unknown.`); continue; }
    if (v.status === 'partly' && !v.missing?.trim()) problems.push(`Topic ${t}: say which part is not known (missing).`);
    if (!v.short?.trim()) problems.push(`Topic ${t}: write the answer in one short sentence (short).`);
    proven(`Topic ${t}`, v.proof, both);
    if (v.status !== 'from_code' && !(v.proof ?? []).some((p) => p.answer)) problems.push(`Topic ${t}: "${v.status}" needs the owner's own words.`);
    if (v.status === 'answered' && (v.proof ?? []).every((p) => p.answer && answers.get(p.answer)?.clear === false)) problems.push(`Topic ${t}: rests only on an answer that was not clear.`);
  }
  for (const p of data.products ?? []) {
    if (!p.name || !/^https?:\/\//.test(p.url ?? '')) problems.push(`Product ${p.name ?? '?'}: needs a name and a link.`);
    proven(`Product ${p.name}`, p.proof, ['owner']);
  }
  for (const w of data.wishes) proven(`Wish "${w.text}"`, w.proof, ['owner']);
  for (const f of data.facts) {
    proven(`Fact "${f.text}"`, f.proof, both);
    // A README says what someone believed; it does not prove what the code does.
    if ((f.proof ?? []).length && f.proof.every((p) => /\.(md|mdx|txt|rst)$/i.test(p.file ?? ''))) problems.push(`Fact "${f.text}": only a document says so. Make it a guess, or show the code.`);
  }
  for (const g of data.guesses) {
    if (!g.why?.trim()) problems.push(`Guess "${g.text}": say why you think so.`);
    if (!['open', 'unknown', 'not_asked'].includes(g.status)) problems.push(`Guess "${g.text}": status is open, unknown or not_asked. A proven one goes to facts.`);
  }
  for (const c of data.conflicts) {
    if ((c.sides ?? []).length < 2) { problems.push(`Conflict "${c.text}": needs both sides.`); continue; }
    for (const s of c.sides) proven(`Conflict "${c.text}"`, s.proof, both);
    if (!['open', 'settled', 'unknown'].includes(c.status)) problems.push(`Conflict "${c.text}": status is open, settled or unknown.`);
    if (c.status === 'settled') proven(`Conflict "${c.text}", how it was settled`, c.settled_by, both);
  }
  const list = path.join(folderOf(project), 'problems.json');
  const ids = new Set(fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')).problems.map((p) => p.id) : []);
  for (const a of data.against_owner ?? []) {
    if (!ids.has(a.id)) problems.push(`against_owner: there is no problem ${a.id}.`);
    proven(`against_owner ${a.id}`, a.proof, ['owner']);
  }
  for (const a of data.against_code ?? []) {
    if (!data.wishes.some((w) => same(w.text) === same(a.wish))) problems.push(`against_code: there is no wish "${a.wish}".`);
    if (!a.says?.trim()) problems.push(`against_code "${a.wish}": say what does not fit.`);
    proven(`against_code "${a.wish}"`, a.proof, ['code']);
  }
  for (const group of data.same_problem ?? []) if (!Array.isArray(group) || group.length < 2 || group.some((i) => !ids.has(i))) problems.push(`same_problem: ${JSON.stringify(group)} must be two or more ids from problems.json.`);
  const whole = fs.readFileSync(fileOf(project), 'utf8');
  for (const f of fs.readdirSync(project).filter((n) => /^\.env(\.|$)/.test(n) && !/example|sample|template/.test(n))) for (const l of fs.readFileSync(path.join(project, f), 'utf8').split('\n')) {
    const value = l.match(/^\s*(?:export\s+)?\w+\s*=\s*["']?([^"'\s#]{8,})/)?.[1];
    if (value && whole.includes(value)) problems.push(`A secret value from ${f} is in the file. Remove it.`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [command, folder, arg] = process.argv.slice(2);
  const project = path.resolve(folder ?? '.');
  try {
    if (command === 'start') { start(project, arg); console.log('Started. Now run: interview.js next PROJECT'); } else if (command === 'next') {
      const data = read(project);
      const todo = next(data);
      if (!todo.length) console.log('Nothing left to ask. Sort what you know (facts, guesses, conflicts), then run: interview.js check PROJECT');
      else {
        const now = todo.slice(0, 3);
        let code = {};
        if (data.path === 'existing' && now.some((n) => n.kind === 'topic')) try { code = shown(project); } catch (error) { console.log(`What the code shows could not be listed (${error.message.split('\n')[0]}). Read the code yourself before you ask, and tell the owner.`); }
        console.log(`Ask these now, in one message, one idea in each question (${todo.length} left in all):`);
        now.forEach((n, i) => { console.log(`${i + 1}. [${n.topic ?? n.kind}] ${n.about}`); if (n.kind === 'topic' && code[n.topic]?.length) console.log(`   The code already shows, so do not ask for it: ${code[n.topic].join('; ')}`); });
      }
    } else if (command === 'add') { const data = add(project, JSON.parse(fs.readFileSync(arg, 'utf8'))); console.log(`Saved. Answers: ${data.answers.map((a) => a.id).join(' ') || 'none'}. Left to ask: ${next(data).length}.`); } else if (command === 'check') {
      const problems = check(project);
      console.log(problems.length ? problems.join('\n') : 'PASS: every topic is answered or unknown, and every line has its proof.');
      if (problems.length) process.exitCode = 1;
    } else { console.error('Usage: interview.js start|next|add|check PROJECT [existing|idea|FILE]'); process.exitCode = 1; }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
