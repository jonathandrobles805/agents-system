// The Project tab's data (GET /api/project, made by zi-platform/scripts/dashboard_data.js) and what the views count from it.
export interface PPart { dir: string; name: string; type: string; owner: string | null }
export interface PFile {
  path: string; part: number; role: 'code' | 'test' | 'settings' | 'document' | 'other' | 'outside' | 'closed'; lines: number; owner: string | null;
  uses: number[]; also?: number[]; /** Best guesses: one place fits, but the code does not say it in one clear line. */ maybe?: number[]; tests: number; screen?: string; closed?: string; why?: string; count?: number; more?: boolean; ai: 'read' | 'changed' | 'left out' | 'no sign' | 'aside' | 'closed' | null; ai_why?: string; what?: string; what_by?: 'AI' | 'script';
  /** What type of file it is: UI, API, Backend and so on. Missing: nobody sorted this project yet. */
  kind?: string;
  /** Why it is in that group, who said so when it was not the script, and the suggestion when nobody is sure. */
  kind_why?: string; kind_by?: 'AI' | 'owner'; kind_maybe?: string;
}
export interface PProblem { id: string; title: string; file: string; line: number; harm: 'high' | 'medium' | 'low'; sure: string; what_happens: string; cause: string; checker_said?: string; against?: string; by?: string }
/** What the free tools found (checks.js). A place in the code is a problem only after the second AI looked at it. */
export interface PChecks {
  when: string; tools: { tool: string; what: string; state: 'checked' | 'partly' | 'not checked'; why?: string; found: number }[];
  packages: { name: string; version: string; kind: string; level: 'critical' | 'high' | 'medium' | 'low'; bad?: boolean; use: string; fixed: string | null; problems: { id: string; says: string }[]; in: string[] }[];
  /** not_sure: the tool called it unused, but something can start it. Files of a kind the tool cannot read (Svelte) can still be missed. */
  unused: { files: string[]; packages: { name: string; file: string }[]; not_sure?: { files: { file: string; why: string }[]; packages: { name: string; file: string; why: string }[] } }; types: { file: string; line: number; rule: string; says: string }[]; types_all: number; waiting: number; harmless: number; problems: number;
}
export type Sure = 'proven' | 'best guess' | 'read by the AI';
/** Code that uses a database table, with the lines that prove it. */
export interface TableUse { file: string; table: string; does: string; lines: number[]; how: string; sure: Sure }
/** Code that calls a server action or an API address. handed: another file gave it the action or address. */
export interface Call { file: string; to: string; name: string; line: number; how: string; sure: Sure; handed?: boolean }
/** A link that nobody is sure about: a name that fits several places, or a line that only names a table. */
export interface OpenLink { what: 'file' | 'address' | 'table'; file: string; line: number; name: string; options: string[]; why?: string }
/** What a person can do with the app, and every file that has a part in it. `in`: how many features use the file. */
export interface Feature { name: string; who?: string; what?: string; ways: { kind: string; name: string; file: string }[]; tables: string[]; files: { file: string; in: number; from?: string; line?: number; how?: string; part?: 'database' | 'style' }[]; together?: Together[] }
/** Files that often changed in the same saved change, from the git history: `times` of the `of` times that `with` changed. */
export interface Together { file: string; with?: string; times: number; of: number; ids: string[] }
/** One place in the code that shows what is drawn. */
export interface Proof { file: string; line: number; word: string | null }
export interface PartLink { from: string; to: string; n: number; file: string; line: number; sure: string; what?: string }
/** A flow: features one after another, and choices between ways. */
export type FlowItem = string | { choose: { when: string; then: FlowItem[] }[]; again?: boolean };
/** The drawings of step 4, made by diagrams.js. */
export interface Diagrams {
  c4: { system: { name: string; what?: string }; people: { name: string; person: boolean; what?: string; features: string[]; proof: Proof; to: string[] }[]; services: { name: string; what: string; file: string; line: number; n: number }[]; parts: { id: string; name: string; what: string; kind: string; tech?: string; files: string[]; proof: Proof }[]; links: PartLink[]; inside: Record<string, { boxes: { id: string; name: string; files: string[] }[]; links: PartLink[] }>; code: Record<string, [string, number][]>; not_sure: string[] };
  uml: { flows: { who: string; person: boolean; by: string; steps: FlowItem[]; links: { from: string; to: string; sure: string; file?: string; line?: number }[] }[]; steps: Record<string, { lanes: string[]; not_drawn: number; steps: { from: string; to: string; say: string; fn?: string; target?: string; tables?: string[]; file: string; line: number; sure: string }[] }>; tables: { tables: { name: string; file: string; line: number; columns: { name: string; type?: string; line: number; file?: string }[] }[]; links: { from: string; to: string; column?: string; file: string; line: number; sure: string }[] } };
}
export interface PData {
  diagrams?: Diagrams;
  together?: Record<string, Together[]>; history?: { read: number; learned_from: number; short?: boolean; why?: string };
  features?: Feature[]; feature_open?: { file: string; suggest?: string }[]; features_named?: boolean;
  kinds?: Record<string, string>;
  tables?: { name: string; file: string; line: number }[]; table_uses?: TableUse[]; calls?: Call[]; links_open?: OpenLink[]; links_gone?: number;
  name: string; root: string; made: string; branch: string | null; commit: string | null;
  parts: PPart[]; files: PFile[]; problems: PProblem[]; searched: boolean;
  counts: Record<string, { title: string; n: number; status: string }>; screens: number;
  /** The disk, listed a second time by another tool, against what is shown here. Null: it could not be done on this computer. */
  check?: { files: number; folders: number; missing: string[]; twice: string[]; deleted: string[] } | null;
  /** The links: every import, checked by SCIP when it is installed. `nowhere`: imports of files that are not here. */
  links?: { scip: string | null; read: number; not_read: string[]; imports: number; compared: number; confirmed: number; also: number; nowhere: { file: string; line: number; to: string }[]; unread: Record<string, number> };
  /** Every action a person can take, and the API it reaches. Null: not followed yet, or SCIP is not installed. */
  actions?: Actions | null;
  /** The free tools. Null: they did not run, or are not installed. */
  checks?: PChecks | null;
  /** Kinds of files the skill has no name for. */
  unknown?: { kind: string; n: number; files: string[] }[];
}

export type Reach = 'proven' | 'best guess' | 'not proven' | 'only the screen' | 'not connected yet';
export type Goes = 'API' | 'blockchain' | 'database' | 'outside service' | 'this device';
export interface AiSays { result: string; to: Goes | null; api: string | null; why: string }
export interface ActionLink { to: Goes; api: string | null; call: string; result: Reach; why: string | null; when: string | null; reload?: boolean; steps: { name: string; file: string; line: number; by: string }[]; ai?: AiSays }
export interface Action { file: string; line: number; event: string; element: string | null; label: string | null; result: Reach; links: ActionLink[]; gaps: { file: string; line: number; why: string; ai?: AiSays }[]; goes: Goes[]; no_copy?: boolean; by_ai?: boolean }
export interface Actions {
  totals: { actions: number; results: Record<Reach, number>; goes: Record<Goes, number>; no_copy: number; passed_on: number; by_ai?: number; not_followed: number; apis: number; apis_reached: number };
  count_differs: { file: string }[]; not_followed: { file: string; actions: number }[]; unused: { name: string; file: string; line: number }[];
  checked: { places: number; of: number; sample: number; wrong: { file: string; line: number; action: string; said: string; truth: string }[] } | null;
  list: Action[];
}

/** How much of the code in these files the AI has read, or null when there is no code or nobody has read yet. */
export function readBy(d: PData, files: number[]): { read: number; of: number } | null {
  const code = files.filter((i) => d.files[i]!.role === 'code');
  return d.searched && code.length ? { read: code.filter((i) => d.files[i]!.ai === 'read').length, of: code.length } : null;
}
export const readWords = (r: { read: number; of: number }) => (r.read === r.of ? 'all read' : r.read ? `${r.read} of ${r.of}` : 'not read');

export interface Box { key: string; name: string; note: string; files: number[]; open: boolean; owner: string | null; why?: string; quiet?: string }
export interface Link { from: string; to: string; n: number }
export interface Level { boxes: Box[]; links: Link[]; outside: { usedBy: number; uses: number } }

export const HARMS = ['high', 'medium', 'low'] as const;
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** Who uses each file: by an import, or with `also` only behind an index file or an object. */
export function usersOf(d: PData, also = false): number[][] {
  const out: number[][] = d.files.map(() => []);
  d.files.forEach((f, i) => (also ? f.also ?? [] : f.uses).forEach((u) => out[u]?.push(i)));
  return out;
}

export function problemsByFile(d: PData): Map<string, PProblem[]> {
  const out = new Map<string, PProblem[]>();
  for (const p of d.problems) out.set(p.file, [...(out.get(p.file) ?? []), p]);
  return out;
}

/** Shown, but not analysed: built files, what git ignores, installed packages. */
export const isOutside = (f: PFile) => f.role === 'outside' || f.role === 'closed';
export const countOf = (d: PData, files: number[]) => files.reduce((n, i) => n + (d.files[i]!.count ?? 1), 0);

/** The box for the files that lie loose in a folder and are not code: README, settings, tests. */
export const LOOSE = '\0loose';

const oneOwner = (d: PData, files: number[]) => {
  const who = new Set(files.map((i) => d.files[i]!.owner));
  return who.size === 1 ? [...who][0]! : who.size ? 'several' : null;
};

/** The folder shown when `dir` is opened: a step that holds one single folder and nothing else is skipped. */
export function settle(d: PData, dir: string): string {
  for (;;) {
    const heads = new Set<string>();
    for (const f of d.files) if (!dir || f.path.startsWith(`${dir}/`)) {
      const rest = dir ? f.path.slice(dir.length + 1) : f.path;
      const cut = rest.indexOf('/');
      if (cut < 0) return dir;
      heads.add(rest.slice(0, cut));
    }
    if (heads.size !== 1) return dir;
    dir = dir ? `${dir}/${[...heads][0]}` : [...heads][0]!;
  }
}

/** What one step of the map shows. '' is the whole project: its parts. Any other value is a folder: its folders and files. */
export function levelOf(d: PData, dir: string, tests = false, also = false): Level {
  const codeOf = (i: number) => d.files[i]!.role === 'code' || (tests && d.files[i]!.role === 'test');
  const boxes = new Map<string, Box>();
  const at = new Map<number, string>();
  const put = (i: number, key: string, name: string, open: boolean) => {
    if (!boxes.has(key)) boxes.set(key, { key, name, note: '', files: [], open, owner: null });
    boxes.get(key)!.files.push(i);
    at.set(i, key);
  };
  const manyParts = d.parts.length > 1;
  d.files.forEach((f, i) => {
    if (!codeOf(i)) return;
    if (!dir && manyParts) {
      const p = d.parts[f.part];
      const head = f.path.split('/')[0]!;
      if (p && p.dir !== '.') put(i, p.dir, p.name, true); else if (f.path.includes('/')) put(i, head, head, true); else put(i, '\0top', 'files at the top', false);
      return;
    }
    if (dir && !f.path.startsWith(`${dir}/`)) return;
    const rest = dir ? f.path.slice(dir.length + 1) : f.path;
    const cut = rest.indexOf('/');
    if (cut < 0) put(i, f.path, rest, false); else put(i, `${dir ? `${dir}/` : ''}${rest.slice(0, cut)}`, `${rest.slice(0, cut)}/`, true);
  });
  // Everything else on the disk has a place too, so nothing is missing without a word: folders without code, folders that
  // were not analysed, and in one box the loose files of this step.
  const holds = new Set([...boxes.keys()].flatMap((k) => k.split('/').map((_, n, a) => a.slice(0, n + 1).join('/'))));
  const rest = new Map<string, number[]>();
  d.files.forEach((f, i) => {
    if (at.has(i) || (dir && !f.path.startsWith(`${dir}/`))) return;
    const bits = f.path.split('/');
    const folders = f.role === 'closed' ? bits.length : bits.length - 1;
    let key = `${dir}${LOOSE}`;
    for (let n = dir ? dir.split('/').length + 1 : 1; n <= folders; n += 1) {
      const k = bits.slice(0, n).join('/');
      if (boxes.has(k)) return;
      if (!holds.has(k)) { key = k; break; }
    }
    if (rest.has(key)) rest.get(key)!.push(i); else rest.set(key, [i]);
  });
  const NAMES = { code: 'code', test: 'tests', settings: 'settings', document: 'documents', other: 'other files', outside: '', closed: '' };
  for (const [key, files] of rest) {
    const loose = key.endsWith(LOOSE);
    const inside = files.filter((i) => !isOutside(d.files[i]!));
    const roles = new Map<string, number>();
    for (const i of inside) roles.set(d.files[i]!.role, (roles.get(d.files[i]!.role) ?? 0) + 1);
    const most = [...roles].sort((a, b) => b[1] - a[1])[0]?.[0] as PFile['role'] | undefined;
    const name = loose ? (boxes.size ? 'other files here' : 'files here') : `${dir ? key.slice(dir.length + 1) : key}/`;
    boxes.set(key, { key, name, note: '', files, open: true, owner: null, ...(loose ? { quiet: 'not code' } : most ? { quiet: NAMES[most] } : { why: d.files[files[0]!]!.why ?? 'not analysed' }) });
  }
  const links = new Map<string, Link>();
  const outside = { usedBy: 0, uses: 0 };
  d.files.forEach((f, i) => (also && f.also ? [...f.uses, ...f.also] : f.uses).forEach((u) => {
    const [a, b] = [at.get(i), at.get(u)];
    if (!codeOf(i) || !codeOf(u)) return;
    if (a && b) { if (a !== b) { const k = `${a}\0${b}`; const l = links.get(k); if (l) l.n += 1; else links.set(k, { from: a, to: b, n: 1 }); } } else if (a) outside.uses += 1; else if (b) outside.usedBy += 1;
  }));
  for (const b of boxes.values()) {
    if (b.why) { b.note = b.files.length === 1 && d.files[b.files[0]!]!.count === 0 ? 'empty' : plural(countOf(d, b.files), 'file'); continue; }
    if (b.quiet) { b.note = `${b.quiet} · ${plural(countOf(d, b.files), 'file')}`; b.owner = oneOwner(d, b.files); continue; }
    const part = !dir && manyParts ? d.parts.find((p) => p.dir === b.key) : null;
    b.owner = part?.owner ?? oneOwner(d, b.files);
    b.note = b.open ? `${part ? `${part.type} · ` : ''}${plural(b.files.length, 'file')}` : b.key === '\0top' ? plural(b.files.length, 'file') : plural(d.files[b.files[0]!]!.lines, 'line');
  }
  return { boxes: [...boxes.values()], links: [...links.values()].sort((a, b) => b.n - a.n), outside };
}

/** Rows from top to bottom: what uses others stands above what is used. A circle is cut where it closes. */
export function rowsOf(level: Level): string[][] {
  const out = new Map<string, string[]>(level.boxes.map((b) => [b.key, []]));
  // when two use each other, the stronger direction decides
  const n = new Map(level.links.map((l) => [`${l.from}\0${l.to}`, l.n]));
  for (const l of level.links) if (l.n > (n.get(`${l.to}\0${l.from}`) ?? 0) || (l.n === n.get(`${l.to}\0${l.from}`) && l.from < l.to)) out.get(l.from)!.push(l.to);
  const depth = new Map<string, number>();
  const busy = new Set<string>();
  const below = (k: string): number => {
    if (depth.has(k)) return depth.get(k)!;
    if (busy.has(k)) return 0;
    busy.add(k);
    const v = Math.max(0, ...out.get(k)!.map((x) => (busy.has(x) ? 0 : below(x) + 1)));
    busy.delete(k);
    depth.set(k, v);
    return v;
  };
  const linked = new Set(level.links.flatMap((l) => [l.from, l.to]));
  const rows = new Map<number, string[]>();
  for (const b of level.boxes) if (linked.has(b.key)) rows.set(below(b.key), [...(rows.get(below(b.key)) ?? []), b.key]);
  const size = new Map(level.boxes.map((b) => [b.key, b.files.length]));
  const sorted = [...rows].sort((a, b) => b[0] - a[0]).map(([, r]) => r.sort((a, b) => size.get(b)! - size.get(a)! || (a < b ? -1 : 1)));
  // Fewest crossings, roughly: each box moves under the middle of the boxes that use it.
  for (let r = 1; r < sorted.length; r += 1) {
    const place = new Map(sorted.slice(0, r).flatMap((row) => row.map((k, i) => [k, i / Math.max(1, row.length - 1)] as const)));
    const middle = (k: string) => { const u = level.links.filter((l) => l.to === k && place.has(l.from)); return u.length ? u.reduce((s, l) => s + place.get(l.from)! * l.n, 0) / u.reduce((s, l) => s + l.n, 0) : 0.5; };
    sorted[r]!.sort((a, b) => middle(a) - middle(b));
  }
  // Below what is connected: code that nothing here uses, folders without code, folders that were not analysed.
  const others = level.boxes.filter((b) => !linked.has(b.key));
  const last = (k: string) => (k.endsWith(LOOSE) ? 2 : k.startsWith('.') ? 1 : 0);
  const names = (list: Box[]) => list.map((b) => b.key).sort((a, b) => last(a) - last(b) || (a < b ? -1 : 1));
  return [...sorted, names(others.filter((b) => !b.why && !b.quiet)), names(others.filter((b) => b.quiet)), names(others.filter((b) => b.why))].filter((r) => r.length);
}

export interface TreeRow { path: string; name: string; depth: number; folder: boolean; files: number[] }
/** The rows of the folder tree that are visible with these folders open. `keep` says which files are shown at all. */
export function treeOf(d: PData, open: Set<string>, keep: (i: number) => boolean): TreeRow[] {
  interface N { dirs: Map<string, N>; files: number[]; all: number[] }
  const root: N = { dirs: new Map(), files: [], all: [] };
  d.files.forEach((f, i) => {
    if (!keep(i)) return;
    let n = root;
    n.all.push(i);
    const bits = f.path.split('/');
    for (const b of bits.slice(0, -1)) { if (!n.dirs.has(b)) n.dirs.set(b, { dirs: new Map(), files: [], all: [] }); n = n.dirs.get(b)!; n.all.push(i); }
    n.files.push(i);
  });
  const rows: TreeRow[] = [];
  const walk = (n: N, at: string, depth: number) => {
    for (const [name, c] of [...n.dirs].sort(([a], [b]) => a.localeCompare(b))) {
      const path = at ? `${at}/${name}` : name;
      rows.push({ path, name, depth, folder: true, files: c.all });
      if (open.has(path)) walk(c, path, depth + 1);
    }
    for (const i of [...n.files].sort((a, b) => d.files[a]!.path.localeCompare(d.files[b]!.path))) rows.push({ path: d.files[i]!.path, name: d.files[i]!.path.split('/').pop()! + (d.files[i]!.role === 'closed' ? '/' : ''), depth, folder: false, files: [i] });
  };
  walk(root, '', 0);
  return rows;
}
