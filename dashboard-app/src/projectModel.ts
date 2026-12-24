// The Project tab's data (GET /api/project, made by zi-platform/scripts/dashboard_data.js) and what the views count from it.
export interface PPart { dir: string; name: string; type: string; owner: string | null }
export interface PFile {
  path: string; part: number; role: 'code' | 'test' | 'settings' | 'document' | 'other' | 'outside' | 'closed'; lines: number; owner: string | null;
  uses: number[]; tests: number; screen?: string; closed?: string; why?: string; count?: number; more?: boolean; ai: 'read' | 'left out' | null;
}
export interface PProblem { id: string; title: string; file: string; line: number; harm: 'high' | 'medium' | 'low'; sure: string; what_happens: string; cause: string; checker_said?: string; against?: string }
export interface PData {
  name: string; root: string; made: string; branch: string | null; commit: string | null;
  parts: PPart[]; files: PFile[]; problems: PProblem[]; searched: boolean;
  left_out: { path: string; files: number; why: string }[];
  counts: Record<string, { title: string; n: number; status: string }>; screens: number;
}

export interface Box { key: string; name: string; note: string; files: number[]; open: boolean; owner: string | null; why?: string }
export interface Link { from: string; to: string; n: number }
export interface Level { boxes: Box[]; links: Link[]; outside: { usedBy: number; uses: number } }

export const HARMS = ['high', 'medium', 'low'] as const;
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

export function usersOf(d: PData): number[][] {
  const out: number[][] = d.files.map(() => []);
  d.files.forEach((f, i) => f.uses.forEach((u) => out[u]?.push(i)));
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

/** The folders directly in `dir` that hold nothing but files that were not analysed. Installed packages and hidden folders are left to the Folders view. */
export function outsideIn(d: PData, dir: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const mixed = new Set<string>();
  d.files.forEach((f, i) => {
    if (dir && !f.path.startsWith(`${dir}/`)) return;
    const rest = dir ? f.path.slice(dir.length + 1) : f.path;
    const cut = rest.indexOf('/');
    const name = cut < 0 ? (f.role === 'closed' ? rest : '') : rest.slice(0, cut);
    if (!name || name.startsWith('.') || name === 'node_modules') return;
    if (!isOutside(f)) mixed.add(name); else if (out.has(name)) out.get(name)!.push(i); else out.set(name, [i]);
  });
  for (const m of mixed) out.delete(m);
  return new Map([...out].map(([n, l]) => [dir ? `${dir}/${n}` : n, l]));
}

const oneOwner = (d: PData, files: number[]) => {
  const who = new Set(files.map((i) => d.files[i]!.owner));
  return who.size === 1 ? [...who][0]! : who.size ? 'several' : null;
};

/** The folder shown when `dir` is opened: a step where nearly everything is in one folder is skipped (apps/web → apps/web/src). */
export function settle(d: PData, dir: string): string {
  for (;;) {
    const heads = new Map<string, number>();
    let all = 0;
    for (const f of d.files) if (f.role === 'code' && (!dir || f.path.startsWith(`${dir}/`))) {
      const rest = dir ? f.path.slice(dir.length + 1) : f.path;
      const cut = rest.indexOf('/');
      all += 1;
      if (cut > 0) heads.set(rest.slice(0, cut), (heads.get(rest.slice(0, cut)) ?? 0) + 1);
    }
    const [name, n] = [...heads].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (!n || n < all * 0.9 || outsideIn(d, dir).size) return dir;
    dir = dir ? `${dir}/${name}` : name;
  }
}

/** What one step of the map shows. '' is the whole project: its parts. Any other value is a folder: its folders and files. */
export function levelOf(d: PData, dir: string, tests = false): Level {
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
  for (const [key, files] of outsideIn(d, dir)) boxes.set(key, { key, name: `${key.split('/').pop()}/`, note: '', files, open: true, owner: null, why: d.files[files[0]!]!.why ?? 'not analysed' });
  const links = new Map<string, Link>();
  const outside = { usedBy: 0, uses: 0 };
  d.files.forEach((f, i) => f.uses.forEach((u) => {
    const [a, b] = [at.get(i), at.get(u)];
    if (!codeOf(i) || !codeOf(u)) return;
    if (a && b) { if (a !== b) { const k = `${a}\0${b}`; const l = links.get(k); if (l) l.n += 1; else links.set(k, { from: a, to: b, n: 1 }); } } else if (a) outside.uses += 1; else if (b) outside.usedBy += 1;
  }));
  for (const b of boxes.values()) {
    if (b.why) { b.note = plural(countOf(d, b.files), 'file'); continue; }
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
  const alone = level.boxes.filter((b) => !linked.has(b.key)).map((b) => b.key).sort();
  return alone.length ? [...sorted, alone] : sorted;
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
