// The Project tab: the open project's own files, down to each one. Data: GET /api/project (see projectModel.ts).
// Unlike the ported screens it is an ordinary React component with its own state, and the place is kept in the address:
// #/project/<view>/<open folder>/<selected file or folder>.
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { C4, Uml } from './Drawings';
import { getJson, useSection } from './store';
import { countOf, HARMS, isOutside, levelOf, LOOSE, plural, problemsByFile, readBy, readWords, rowsOf, settle, treeOf, usersOf, type Box, type Action, type PData, type PProblem, type Goes, type Reach, type TableUse, type Feature, type Call, type Together } from './projectModel';

const VIEWS: [string, string, string][] = [
  ['map', 'Map', 'What uses what. What stands higher uses what stands lower. Click a box to see its links, click it again to go inside'],
  ['folders', 'Folders', 'Everything that is on the disk. Grey: shown, but not analysed, with the reason'],
  ['buttons', 'Buttons', 'Every action a person can take, and where it goes'],
  ['features', 'Features', 'What people can do with the app, and the files each part is made of'],
  ['c4', 'C4', 'What the app is made of, in four drawings: from far away to the code'],
  ['uml', 'UML', 'What happens when somebody uses the app'],
  ['tables', 'Tables', 'Every database table, and the code that reads or changes it'],
  ['problems', 'Problems', 'What the last look found. Nothing is fixed from here'],
  ['checks', 'Checks', 'What the free tools found, and what they could not check'],
];
const PER_ROW = 5, W = 176, H = 62, GX = 22, GY = 58, MAX_LINKS = 90, MAX_FILES = 80;
const tone: Record<string, string> = { high: 'r', medium: 'a', low: 'static' };
const press = (f: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } };
const code = (d: PData, file: string, line = 1) => `vscode://file${encodeURI(`${d.root}/${file}`)}:${line}`;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

interface Place { view: string; dir: string; sel: string }
const readPlace = (): Place => {
  const [, , view, dir, sel] = location.hash.split('/');
  return { view: VIEWS.some(([v]) => v === view) ? view! : 'map', dir: decodeURIComponent(dir ?? ''), sel: decodeURIComponent(sel ?? '') };
};
const goTo = (p: Place) => { location.hash = `#/project/${p.view}/${encodeURIComponent(p.dir)}/${encodeURIComponent(p.sel)}`; };

export interface Ctx { d: PData; p: Place; go: (p: Partial<Place>) => void; users: number[][]; also: number[][]; problems: Map<string, PProblem[]>; index: Map<string, number> }

const problemsIn = (c: Ctx, files: number[]) => files.flatMap((i) => c.problems.get(c.d.files[i]!.path) ?? []).sort((a, b) => HARMS.indexOf(a.harm) - HARMS.indexOf(b.harm));
const worst = (list: PProblem[]) => HARMS.find((h) => list.some((p) => p.harm === h));

// ------------------------------------------------------------------------------------------------ map
function MapView({ c }: { c: Ctx }) {
  const { d, go } = c;
  // A project that is one package has no parts to show: it starts where its folders are.
  const start = useMemo(() => (d.parts.length > 1 ? '' : settle(d, '')), [d]);
  const p = c.p.dir ? c.p : { ...c.p, dir: start };
  const [tests, setTests] = useState(false);
  const [also, setAlso] = useState(true);
  const level = useMemo(() => levelOf(d, p.dir, tests, also), [d, p.dir, tests, also]);
  const rows = useMemo(() => rowsOf(level), [level]);
  const [all, setAll] = useState(false);
  // A folder with hundreds of loose files is a list, not a drawing: the most used ones are drawn, the rest is one click away.
  const heavy = level.boxes.length > MAX_FILES && !all;
  const show = useMemo(() => {
    if (!heavy) return null;
    const weight = (b: Box) => (b.open ? 1e6 : 0) + problemsIn(c, b.files).length * 1000 + b.files.reduce((n, i) => n + c.users[i]!.length, 0);
    return new Set([...level.boxes].sort((a, b) => weight(b) - weight(a)).slice(0, MAX_FILES).map((b) => b.key));
  }, [heavy, level, c]);
  const boxes = new Map(level.boxes.map((b) => [b.key, b]));
  const place = new Map<string, { x: number; y: number }>();
  let y = 8, wide = 0;
  for (const row of rows) {
    const keys = row.filter((k) => !show || show.has(k));
    for (let i = 0; i < keys.length; i += PER_ROW) {
      const line = keys.slice(i, i + PER_ROW);
      const x0 = ((PER_ROW - line.length) * (W + GX)) / 2;
      line.forEach((k, j) => place.set(k, { x: x0 + j * (W + GX), y }));
      wide = Math.max(wide, line.length);
      y += H + (i + PER_ROW < keys.length ? 14 : 0);
    }
    if (keys.length) y += GY;
  }
  const visible = level.links.filter((l) => place.has(l.from) && place.has(l.to));
  const mine = p.sel && place.has(p.sel) ? visible.filter((l) => l.from === p.sel || l.to === p.sel) : [];
  const drawn = p.sel && place.has(p.sel) ? mine : visible.slice(0, MAX_LINKS);
  const near = new Set(mine.flatMap((l) => [l.from, l.to]));
  const bits = p.dir ? p.dir.split('/') : [];
  const part = d.parts.find((x) => x.dir !== '.' && (p.dir === x.dir || p.dir.startsWith(`${x.dir}/`)));
  const crumbs: [string, string][] = part ? [[part.name, part.dir], ...part.dir === p.dir ? [] : p.dir.slice(part.dir.length + 1).split('/').filter(Boolean).map((b, i, a): [string, string] => [b, `${part.dir}/${a.slice(0, i + 1).join('/')}`])] : bits.map((b, i): [string, string] => [b, bits.slice(0, i + 1).join('/')]);
  const width = PER_ROW * (W + GX) - GX;
  return (
    <>
      <nav className="pcrumbs" aria-label="Where you are">
        <button className="plink" disabled={p.dir === start} onClick={() => go({ dir: '', sel: '' })}>{d.name}</button>
        {crumbs.map(([name, dir]) => <span key={dir}><i>/</i><button className="plink" disabled={dir === p.dir} onClick={() => go({ dir, sel: '' })}>{name}</button></span>)}
        <label className="pcheck"><input type="checkbox" checked={tests} onChange={(e) => setTests(e.target.checked)} /> Include tests</label>
        {d.links?.also ? <label className="pcheck" title="Found by SCIP: used through an index file or an object, without an import of the file itself"><input type="checkbox" checked={also} onChange={(e) => setAlso(e.target.checked)} /> Indirect links</label> : null}
        <span className="pnote">{plural(level.boxes.length, 'box', 'boxes')}{p.dir ? ` · used by ${plural(level.outside.usedBy, 'link')} from outside · uses ${plural(level.outside.uses, 'link')} outside` : ''}</span>
      </nav>
      <svg className="pmap" viewBox={`0 0 ${width} ${Math.max(y - GY + 12, H + 16)}`} style={{ maxWidth: width * 1.25 }} role="group" aria-label={`Map of ${p.dir || d.name}`} onClick={(e) => { if (e.target === e.currentTarget) go({ sel: '' }); }}>
        {drawn.map((l) => {
          const a = place.get(l.from)!, b = place.get(l.to)!;
          const down = b.y > a.y, flat = b.y === a.y;
          const [x1, y1, x2, y2] = flat ? [a.x + W / 2, a.y + H, b.x + W / 2, b.y + H] : down ? [a.x + W / 2, a.y + H, b.x + W / 2, b.y] : [a.x + W / 2, a.y, b.x + W / 2, b.y + H];
          const bend = flat ? 34 : (y2 - y1) / 2;
          return <path key={`${l.from}>${l.to}`} className={`edge ${p.sel ? (l.from === p.sel ? 'out' : 'in') : 'pquiet'}`} style={p.sel ? undefined : { strokeWidth: Math.min(1 + Math.log2(l.n) / 3, 3.2) }} d={`M${x1},${y1} C${x1},${y1 + bend} ${x2},${flat ? y2 + bend : y2 - bend} ${x2},${y2}`}><title>{`${boxes.get(l.from)!.name} uses ${boxes.get(l.to)!.name}: ${plural(l.n, 'link')}`}</title></path>;
        })}
        {[...place].map(([key, at]) => {
          const b = boxes.get(key)!;
          const found = problemsIn(c, b.files), bad = worst(found);
          const enter = () => (b.why || b.quiet ? go({ view: 'folders', sel: key.replace(LOOSE, '') }) : go({ dir: settle(d, key), sel: '' }));
          const pick = () => (p.sel !== key ? go({ sel: key }) : b.open ? enter() : go({ sel: '' }));
          const seen = b.why || b.quiet ? null : readBy(d, b.files);
          const cls = ['node', p.sel === key ? 'sel' : '', p.sel && place.has(p.sel) && p.sel !== key && !near.has(key) ? 'dim' : '', bad === 'high' ? 't-bad' : '', b.why ? 'pout' : b.quiet ? 'pquietbox' : ''].join(' ');
          return (
            <g key={key} className={cls} data-box={key} tabIndex={0} role="button" aria-label={`${b.name}, ${b.note}${b.why ? `, not analysed: ${b.why}` : ''}${found.length ? `, ${plural(found.length, 'problem')}` : ''}`} onClick={pick} onKeyDown={press(pick)}>
              <rect className="box" x={at.x} y={at.y} width={W} height={H} rx={12} />
              <text className="b" x={at.x + 12} y={at.y + 25}>{clip(b.name, found.length ? 14 : 20)}</text>
              <text className="s" x={at.x + 12} y={at.y + 45}>{clip(b.note, 25)}</text>
              {found.length ? <g className={`pbadge ${bad}`}><rect x={at.x + W - 34} y={at.y + 10} width={24} height={18} rx={9} /><text x={at.x + W - 22} y={at.y + 23} textAnchor="middle">{found.length}</text></g> : null}
              {seen ? <><rect className="pseen" x={at.x + 12} y={at.y + H - 8} width={W - 24} height={3} rx={1.5} /><rect className="pseen on" x={at.x + 12} y={at.y + H - 8} width={(W - 24) * (seen.read / seen.of)} height={3} rx={1.5} /></> : null}
              {b.open ? <text className="s popen" x={at.x + W - 18} y={at.y + 46}>›</text> : null}
              <title>{`${key.replace('\0top', d.name).replace(LOOSE, '') || d.name}${seen ? `\nRead by AI: ${readWords(seen)}` : ''}`}</title>
            </g>
          );
        })}
      </svg>
      <p className="muted pfoot">
        {p.sel && place.has(p.sel) ? 'White lines: what it uses. Amber lines: what uses it. Click the empty space to see everything again.' : visible.length > MAX_LINKS ? `The ${MAX_LINKS} strongest of ${visible.length} connections are drawn. Click a box to see all of its own.` : `${plural(visible.length, 'connection')}${tests ? '' : '; tests are not counted'}. A number is how many problems are inside; red means one of them does serious harm.`}
        {heavy ? <> Only {MAX_FILES} of {level.boxes.length} boxes are drawn. <button className="plink" onClick={() => setAll(true)}>Draw all</button></> : null}
      </p>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ folders
const FILTERS: [string, string][] = [['all', 'All files'], ['problems', 'With problems'], ['unused', 'Nothing imports it'], ['untested', 'No test imports it'], ['nowhere', 'Imports a missing file'], ['unread', 'Risky, not read by AI'], ['changed', 'Changed after the AI read it'], ['neverread', 'Code not read by AI'], ['unknown', 'Unknown kind'], ['outside', 'Not analysed']];
const AI_WORDS: Record<string, string> = { read: 'read for problems', changed: 'to read again', 'left out': 'not read yet, risky', 'no sign': 'not read', aside: 'not read', closed: 'could not be opened' };
const KINDS = ['UI', 'API', 'Backend', 'Database', 'Security', 'Jobs', 'Outside services', 'Content', 'Settings', 'Tests', 'Documents', 'Not sure'];
function useFilter(c: Ctx, filter: string, query: string, kind: string) {
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    const lost = new Set((c.d.links?.nowhere ?? []).map((n) => n.file));
    const strange = new Set((c.d.unknown ?? []).flatMap((u) => u.files));
    return (i: number) => {
      const f = c.d.files[i]!;
      if (q && !f.path.toLowerCase().includes(q)) return false;
      if (kind && f.kind !== kind) return false;
      if (filter === 'problems') return c.problems.has(f.path);
      if (filter === 'unused') return f.role === 'code' && !c.users[i]!.length && !c.also[i]!.length;
      if (filter === 'untested') return f.role === 'code' && !f.tests;
      if (filter === 'nowhere') return lost.has(f.path);
      if (filter === 'unread') return f.ai === 'left out';
      if (filter === 'changed') return f.ai === 'changed';
      if (filter === 'neverread') return f.role === 'code' && f.ai !== 'read';
      if (filter === 'unknown') return strange.has(f.path);
      if (filter === 'outside') return isOutside(f);
      return true;
    };
  }, [c, filter, query, kind]);
}
function Folders({ c }: { c: Ctx }) {
  const { d, p, go } = c;
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => { const s = new Set<string>(); const bits = p.sel.split('/'); for (let i = 1; i <= bits.length; i += 1) s.add(bits.slice(0, i).join('/')); return s; });
  const [kind, setKind] = useState('');
  const kinds = useMemo(() => { const n = new Map<string, number>(); for (const f of d.files) if (f.kind) n.set(f.kind, (n.get(f.kind) ?? 0) + 1); return n.size ? KINDS.filter((k) => n.has(k) || d.kinds?.[k]).map((k): [string, number] => [k, n.get(k) ?? 0]) : []; }, [d]);
  const keep = useFilter(c, filter, query, kind);
  const shown = useMemo(() => d.files.map((_, i) => i).filter(keep), [d, keep]);
  // With a search the folders open by themselves, as long as the list stays short.
  const auto = query.trim() !== '' || filter !== 'all' || kind !== '';
  const opened = useMemo(() => {
    if (!auto || shown.length > 400) return open;
    const s = new Set(open);
    for (const i of shown) { const bits = d.files[i]!.path.split('/'); for (let k = 1; k < bits.length; k += 1) s.add(bits.slice(0, k).join('/')); }
    return s;
  }, [auto, shown, open, d]);
  const rows = useMemo(() => treeOf(d, opened, keep), [d, opened, keep]);
  const toggle = (path: string) => setOpen((o) => { const s = new Set(o); if (s.has(path)) s.delete(path); else s.add(path); return s; });
  return (
    <>
      <div className="pbar">
        <input type="search" aria-label="Find a file" placeholder="Find a file or folder" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value)}>{FILTERS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <span className="pnote">{plural(countOf(d, shown.filter((i) => !isOutside(d.files[i]!))), 'file')} of the project, {countOf(d, shown.filter((i) => isOutside(d.files[i]!))).toLocaleString('en')} not analysed</span>
        {open.size ? <button className="plink" onClick={() => setOpen(new Set())}>Close all folders</button> : null}
        {kinds.length ? <div role="group" aria-label="Kind"><button className="chip" aria-pressed={kind === ''} onClick={() => setKind('')}>all kinds</button>{kinds.map(([k, n]) => <button key={k} className="chip" aria-pressed={kind === k} title={d.kinds?.[k]} onClick={() => setKind(kind === k ? '' : k)}>{k} {n}</button>)}{d.kinds?.[kind] ? <p className="muted">{kind}: {d.kinds[kind]}.</p> : null}{kind === 'Not sure' ? <p className="muted">Not sure: nothing in these files says clearly what they are for. Click one to see the suggestion.</p> : null}</div> : null}
      </div>
      {!rows.length ? <div className="empty">No file matches.</div> : (
        <table className="ptree">
          <thead><tr><th>Name</th>{kinds.length ? <th>Kind</th> : null}<th>Owner</th><th className="num">Files</th><th className="num">Lines</th><th className="num">Used by</th><th className="num">Read by AI</th><th className="num">Problems</th></tr></thead>
          <tbody>{rows.map((r) => {
            const f = r.folder ? null : d.files[r.files[0]!]!;
            const found = problemsIn(c, r.files), bad = worst(found);
            const act = () => { if (r.folder) toggle(r.path); go({ sel: r.path }); };
            const owners = new Set(r.files.map((i) => d.files[i]!.owner));
            const owner = owners.size === 1 ? [...owners][0] ?? 'unknown' : 'several';
            const out = r.files.every((i) => isOutside(d.files[i]!)) ? d.files[r.files[0]!]!.why : null;
            const seen = readBy(d, r.files);
            const sorts = new Set(r.files.map((i) => d.files[i]!.kind ?? ''));
            const lines = r.files.reduce((n, i) => n + d.files[i]!.lines, 0);
            return (
              <tr key={r.path} className={`${p.sel === r.path ? 'sel' : ''} ${out ? 'pgrey' : ''}`} onClick={act}>
                <td><button className={`prow ${r.folder ? 'dir' : ''}`} style={{ paddingLeft: 6 + r.depth * 18 }} aria-expanded={r.folder ? opened.has(r.path) : undefined}><span className="pcaret">{r.folder ? (opened.has(r.path) ? '▾' : '▸') : ''}</span>{r.name}</button></td>
                {kinds.length ? <td className={sorts.size === 1 ? '' : 'muted'}>{sorts.size === 1 ? [...sorts][0] : 'several'}</td> : null}
                <td className={out || owner === 'unknown' ? 'muted' : ''}>{out ?? owner}</td>
                <td className="num">{r.folder || f?.count !== undefined ? `${countOf(d, r.files).toLocaleString('en')}${f?.more ? '+' : ''}` : ''}</td>
                <td className="num">{out ? '' : lines.toLocaleString('en')}</td>
                <td className="num">{f && f.role === 'code' ? c.users[r.files[0]!]!.length || '–' : ''}</td>
                <td className="num">{!seen ? '' : r.folder ? readWords(seen) : seen.read ? 'read' : 'not read'}</td>
                <td className="num">{found.length ? <span className={`chip static ${tone[bad!]}`}>{found.length}</span> : ''}</td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ problems
const REACH: [Reach, string][] = [['proven', 'g'], ['best guess', 'a'], ['not proven', 'r'], ['only the screen', ''], ['not connected yet', '']];
const GOES: [Goes, string][] = [['API', 'API'], ['blockchain', 'Blockchain'], ['database', 'Database'], ['outside service', 'Outside service'], ['this device', 'This device']];
const MAX_ROWS = 300;
function Buttons({ c }: { c: Ctx }) {
  const { d, go } = c;
  const [show, setShow] = useState<Reach | '' | 'unused' | 'no copy'>('');
  const [to, setTo] = useState<Goes | ''>('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Action | null>(null);
  const a = d.actions;
  if (!a) return <div className="empty">The buttons were not followed yet. It needs SCIP: run <code>/zi-platform</code> in this project, and say yes when it asks for it.</div>;
  const q = query.trim().toLowerCase();
  const list = a.list.filter((x) => (!show || (show === 'no copy' ? x.no_copy : x.result === show)) && (!to || x.goes.includes(to)) && (!q || `${x.label} ${x.element} ${x.event} ${x.file} ${x.links.map((l) => l.api ?? l.call).join(' ')}`.toLowerCase().includes(q)));
  const unused = a.unused.filter((x) => !q || `${x.name} ${x.file}`.toLowerCase().includes(q));
  const t = a.totals;
  return (
    <>
      <div className="pbar">
        <input type="search" aria-label="Find a button or an API" placeholder="Find by name, file or API" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div role="group" aria-label="Result">
          <button className="chip" aria-pressed={show === ''} onClick={() => setShow('')}>all {t.actions}</button>
          {REACH.map(([r, k]) => <button key={r} className={`chip ${k}`} aria-pressed={show === r} onClick={() => setShow(r)}>{r} {t.results[r]}</button>)}
          <button className="chip" aria-pressed={show === 'unused'} onClick={() => setShow('unused')}>APIs without a button {a.unused.length}</button>
          {t.no_copy ? <button className="chip a" aria-pressed={show === 'no copy'} onClick={() => setShow('no copy')}>check: on the blockchain, not saved {t.no_copy}</button> : null}
        </div>
        <div role="group" aria-label="Where it goes">{GOES.filter(([p]) => t.goes[p]).map(([p, name]) => <button key={p} className="chip" aria-pressed={to === p} onClick={() => setTo(to === p ? '' : p)}>{name} {t.goes[p]}</button>)}</div>
      </div>
      <p className="muted">Proven: every step was found in the code. The code was read, the app was not run. Only the screen: the button itself starts no call; a part that loads data when it opens has its own line, “is shown”. Not connected yet: no page of the app leads to it, or there is nothing behind the button yet.{t.passed_on ? ` ${plural(t.passed_on, 'more place')} only pass on a function; the button that gives it is in the list.` : ''}{a.checked ? ` The AI looked at ${a.checked.places} of the ${a.checked.of} places where the script stopped${t.by_ai ? `, and ${plural(t.by_ai, 'result')} came from that (marked AI)` : ''}. It also tested ${a.checked.sample} of the sure answers: ${a.checked.wrong.length ? `${a.checked.wrong.length} wrong` : 'none was wrong'}.` : ''}</p>
      {t.not_followed ? <p className="pwarn">{plural(t.not_followed, 'action')} in {plural(a.not_followed.length, 'page')} could not be followed (Vue, Svelte, HTML).</p> : null}
      {a.checked?.wrong.map((w) => <p className="pwarn" key={`${w.file}${w.line}`}>Wrong: {w.action} (<button className="plink src" onClick={() => go({ sel: w.file })}>{w.file}:{w.line}</button>) was called “{w.said}”. {w.truth}</p>)}
      {show === 'unused' ? (
        <table className="ptree pprob"><thead><tr><th>API</th><th>File</th></tr></thead><tbody>{unused.slice(0, MAX_ROWS).map((x) => <tr key={`${x.name}${x.file}`} onClick={() => go({ sel: x.file })}><td><button className="prow">{x.name}</button></td><td className="src">{x.file}:{x.line}</td></tr>)}</tbody></table>
      ) : !list.length ? <div className="empty">No action matches.</div> : (
        <table className="ptree pprob">
          <thead><tr><th>Action</th><th>Goes to</th><th>How sure</th><th>File</th></tr></thead>
          <tbody>{list.slice(0, MAX_ROWS).map((x, i) => {
            const own = x.links.filter((l) => !l.reload);
            const shown = open === x;
            return [
              <tr key={i} className={shown ? 'sel' : ''} onClick={() => setOpen(shown ? null : x)}>
                <td><button className="prow" aria-expanded={shown}>{x.event === 'shown' ? `${x.element} is shown` : x.label ? `“${x.label}”` : `${x.element} ${x.event}`}</button></td>
                <td>{x.goes.length ? GOES.filter(([p]) => x.goes.includes(p)).map(([, name]) => name).join(' + ') : '–'}<div className="src">{own.length ? `${own[0]!.api ?? own[0]!.call}${own.length > 1 ? ` + ${own.length - 1}` : ''}` : x.links.length ? 'loads data again' : ''}</div></td>
                <td><span className={`chip static ${REACH.find(([r]) => r === x.result)?.[1] ?? ''}`}>{x.result}{x.by_ai ? ' · AI' : ''}</span></td>
                <td className="src">{x.file.split('/').pop()}:{x.line}</td>
              </tr>,
              shown ? <tr key={`${i}+`} className="psteps"><td colSpan={4}>
                <a className="plink src" href={code(d, x.file, x.line)}>{x.file}:{x.line}</a>
                {x.links.map((l) => <div key={`${l.call}${l.api}${l.reload}`}><h3 className="cap">{GOES.find(([p]) => p === l.to)?.[1]} · {l.api ?? l.call} · {l.result}{l.reload ? ' · loads again' : ''}</h3>{l.when ? <p className="muted">Only when: <code>{l.when}</code></p> : null}{l.why ? <p className="muted">Why: {l.why}.</p> : null}{l.ai ? <p>The AI says: {l.ai.result}{l.ai.api ? `, ${l.ai.api}` : ''}. {l.ai.why}</p> : null}<ol className="plist">{l.steps.map((s, k) => <li key={k}><a className="plink src" href={code(d, s.file, s.line)}>{s.name}</a> <span className="muted">{s.file}:{s.line}</span></li>)}</ol></div>)}
                {x.gaps.length ? <><h3 className="cap">{x.result === 'not connected yet' ? 'Why' : 'Not followed'}</h3><ul className="plist">{x.gaps.map((g) => <li key={`${g.file}${g.line}`}><a className="plink src" href={code(d, g.file, g.line)}>{g.file}:{g.line}</a> {g.why}{g.ai ? `. The AI says: ${g.ai.result}. ${g.ai.why}` : ''}</li>)}</ul></> : null}
              </td></tr> : null,
            ];
          })}</tbody>
        </table>
      )}
      {(show === 'unused' ? unused : list).length > MAX_ROWS ? <p className="muted">The first {MAX_ROWS} are shown. Search to find the others.</p> : null}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ tables
const Guess = ({ sure }: { sure: string }) => (sure === 'proven' ? null : <span className="chip static a">{sure}</span>);
/** Where the proof is: a link for each line. */
const Lines = ({ d, file, lines }: { d: PData; file: string; lines: number[] }) => <span className="muted">line {lines.slice(0, 6).map((n, i) => <span key={n}>{i ? ', ' : ''}<a className="plink src" style={{ whiteSpace: 'nowrap' }} href={code(d, file, n)}>{n}</a></span>)}{lines.length > 6 ? ` and ${lines.length - 6} more` : ''}</span>;
const isTestFile = (c: Ctx, file: string) => c.d.files[c.index.get(file)!]?.role === 'test';
/** The uses of one table in the order a person asks for them. Every use is in exactly one group. */
function usesOf(c: Ctx, table: string): [string, TableUse[]][] {
  const all = (c.d.table_uses ?? []).filter((u) => u.table === table);
  const groupOf = (u: TableUse) => (isTestFile(c, u.file) ? 'Tests' : /sets it up|in a rule|points to it/.test(u.does) ? 'Database setup' : /change|list/.test(u.does) ? 'Changes it' : 'Only reads it');
  return ['Changes it', 'Only reads it', 'Tests', 'Database setup'].map((g) => [g, all.filter((u) => groupOf(u) === g)]);
}
/** Files that often changed together, from the git history: a hint and no proof. */
function Often({ c, list }: { c: Ctx; list: Together[] }) {
  return <><h3 className="cap">Often changed together ({list.length})</h3><p className="muted">The git history says so. It is a hint, not a proof: look at these files too.</p><ul className="plist">{list.map((x) => <li key={x.file}><button className="plink src" onClick={() => c.go({ sel: x.file })}>{x.file}</button> <span className="muted">{x.times} of {x.of} times{x.with ? ` when ${x.with.split('/').pop()} changed` : ''}</span></li>)}</ul></>;
}
const SHARED = 4; // the skill calls a file shared from this many features on
function Features({ c }: { c: Ctx }) {
  const { d, go } = c;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState('');
  const [all, setAll] = useState(false);
  if (!d.features) return <div className="empty">The files are not in groups by feature yet.</div>;
  const q = query.trim().toLowerCase();
  const list = d.features.filter((f) => !q || f.name.toLowerCase().includes(q) || f.files.some((x) => x.file.toLowerCase().includes(q)));
  const KINDS = ['UI', 'API', 'Backend', 'Database', 'Security', 'Jobs', 'Outside services', 'Content', 'Settings', 'Tests', 'Documents', 'Not sure'];
  const kindOf = (file: string) => d.files[c.index.get(file)!]?.kind ?? 'Not sure';
  const row = (x: Feature['files'][number]) => <li key={x.file}><button className="plink src" onClick={() => go({ sel: x.file })}>{x.file}</button> <span className="muted">{x.in === 1 ? 'only here' : `in ${x.in} features`}{x.from && x.line ? <>, {x.how} {x.from === x.file ? null : `in ${x.from.split('/').pop()} `}<Lines d={d} file={x.from} lines={[x.line]} /></> : ', the start'}</span></li>;
  return (
    <>
      <div className="pbar"><input type="search" aria-label="Find a feature" placeholder="Find a feature, or a file in it" value={query} onChange={(e) => setQuery(e.target.value)} /><span className="pnote">{plural(list.length, 'feature')}</span></div>
      <p className="muted">Click a feature to see its files. The files that only this feature uses come first: these are the ones to touch. A file that {SHARED} or more features use is shared: a change there can touch them all.{d.features_named ? '' : ' The names come from the code.'}{d.history?.why ? ` Often changed together: ${d.history.why}` : d.history?.short ? ' Only a part of the git history is here, so some files that often change together can be missing.' : ''}{d.feature_open?.length ? ` ${plural(d.feature_open.length, 'file')} not sure: no feature leads to ${d.feature_open.length === 1 ? 'it' : 'them'}.` : ''}</p>
      {!list.length ? <div className="empty">No feature matches.</div> : (
        <table className="ptree pprob">
          <thead><tr><th>Feature</th><th>Who</th><th className="num">Its own files</th><th className="num">Shared files</th><th className="num">Tests</th></tr></thead>
          <tbody>{list.map((f) => {
            const shown = open === f.name, isTest = (x: { file: string }) => isTestFile(c, x.file) || kindOf(x.file) === 'Tests';
            const rest = f.files.filter((x) => !x.part && !isTest(x)), own = rest.filter((x) => x.in < SHARED), shared = rest.filter((x) => x.in >= SHARED), changes = f.files.filter((x) => x.part === 'database' && !isTest(x)), styles = f.files.filter((x) => x.part === 'style' && !isTest(x)), tests = f.files.filter(isTest);
            return [
              <tr key={f.name} className={shown ? 'sel' : ''} onClick={() => { setOpen(shown ? '' : f.name); setAll(false); }}><td><button className="prow" aria-expanded={shown}>{f.name}</button></td><td>{f.who ?? ''}</td><td className="num">{own.length || '–'}</td><td className="num">{shared.length || '–'}</td><td className="num">{tests.length || '–'}</td></tr>,
              shown ? <tr key={`${f.name}+`} className="psteps"><td colSpan={5}>
                {f.what ? <p>{f.what}</p> : null}
                <h3 className="cap">Starts at ({f.ways.length})</h3><ul className="plist">{f.ways.map((w) => <li key={`${w.kind}${w.name}${w.file}`}>{w.kind} <button className="plink src" onClick={() => go({ sel: w.file })}>{w.name}</button></li>)}</ul>
                {KINDS.map((k) => [k, own.filter((x) => kindOf(x.file) === k)] as const).filter(([, l]) => l.length).map(([k, l]) => <div key={k}><h3 className="cap">{k} ({l.length})</h3><ul className="plist">{l.map(row)}</ul></div>)}
                {f.tables.length ? <><h3 className="cap">Tables it reaches ({f.tables.length})</h3><p className="muted">{f.tables.join(', ')}</p></> : null}
                {changes.length ? <><h3 className="cap">Database changes ({changes.length})</h3><p className="muted">The files that made or changed these tables. To change a table, you add a new one.</p><ul className="plist">{changes.map(row)}</ul></> : null}
                {styles.length ? <><h3 className="cap">Styles ({styles.length})</h3><ul className="plist">{styles.map(row)}</ul></> : null}
                {f.together?.length ? <Often c={c} list={f.together} /> : null}
                {tests.length ? <><h3 className="cap">Tests ({tests.length})</h3><ul className="plist">{tests.map(row)}</ul></> : null}
                {shared.length ? <><h3 className="cap">Shared with other features ({shared.length})</h3>{all ? <ul className="plist">{shared.map(row)}</ul> : <button className="plink" onClick={() => setAll(true)}>Show them</button>}</> : null}
              </td></tr> : null,
            ];
          })}</tbody>
        </table>
      )}
      {d.feature_open?.length && !q ? <><h3 className="cap">Not sure ({d.feature_open.length})</h3><ul className="plist">{d.feature_open.slice(0, 60).map((x) => <li key={x.file}><button className="plink src" onClick={() => go({ sel: x.file })}>{x.file}</button>{x.suggest ? <span className="muted"> maybe {x.suggest}</span> : null}</li>)}</ul></> : null}
    </>
  );
}
function Tables({ c }: { c: Ctx }) {
  const { d, go } = c;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState('');
  if (!d.tables) return <div className="empty">Nobody has linked the tables to the code of this project yet.</div>;
  const q = query.trim().toLowerCase();
  const list = d.tables.filter((t) => !q || t.name.includes(q) || (d.table_uses ?? []).some((u) => u.table === t.name && u.file.toLowerCase().includes(q)));
  return (
    <>
      <div className="pbar"><input type="search" aria-label="Find a table" placeholder="Find a table, or a file that uses it" value={query} onChange={(e) => setQuery(e.target.value)} /><span className="pnote">{plural(list.length, 'table')}</span></div>
      <p className="muted">Click a table to see its files. Every file has the line that proves it. “Best guess”: the code does not say it in one clear line.{d.links_open?.length ? ` ${plural(d.links_open.length, 'link')} not sure: shown on the files they are in.` : ''}{d.links_gone ? ` ${plural(d.links_gone, 'link')} left out: the file is gone.` : ''}</p>
      {!list.length ? <div className="empty">No table matches.</div> : (
        <table className="ptree pprob">
          <thead><tr><th>Table</th><th className="num">Changes it</th><th className="num">Only reads it</th><th className="num">Tests</th><th>Made in</th></tr></thead>
          <tbody>{list.map((t) => {
            const groups = usesOf(c, t.name), shown = open === t.name, n = (i: number) => groups[i]![1].length || '–';
            return [
              <tr key={t.name} className={shown ? 'sel' : ''} onClick={() => setOpen(shown ? '' : t.name)}><td><button className="prow" aria-expanded={shown}>{t.name}</button></td><td className="num">{n(0)}</td><td className="num">{n(1)}</td><td className="num">{n(2)}</td><td className="src">{t.file}:{t.line}</td></tr>,
              shown ? <tr key={`${t.name}+`} className="psteps"><td colSpan={5}>{groups[0]![1].length + groups[1]![1].length ? null : <p>None found in the app’s own code.</p>}{groups.filter(([, l]) => l.length).map(([g, l]) => <div key={g}><h3 className="cap">{g} ({l.length})</h3><ul className="plist">{l.map((u) => <li key={u.file}><button className="plink src" onClick={() => go({ sel: u.file })}>{u.file}</button> <Lines d={d} file={u.file} lines={u.lines} /> <Guess sure={u.sure} /></li>)}</ul></div>)}</td></tr> : null,
            ];
          })}</tbody>
        </table>
      )}
    </>
  );
}

function Problems({ c }: { c: Ctx }) {
  const { d, p, go } = c;
  const [harm, setHarm] = useState('');
  const [query, setQuery] = useState('');
  if (!d.searched) return <div className="empty">Nobody has looked for problems yet. Run <code>/zi-platform</code> in this project.</div>;
  const q = query.trim().toLowerCase();
  const list = d.problems.filter((x) => (!harm || x.harm === harm) && (!q || `${x.title} ${x.file}`.toLowerCase().includes(q))).sort((a, b) => Number(Boolean(b.against)) - Number(Boolean(a.against)) || HARMS.indexOf(a.harm) - HARMS.indexOf(b.harm));
  const [read, left] = [d.files.filter((f) => f.ai === 'read').length, d.files.filter((f) => f.ai === 'left out' || f.ai === 'changed').length];
  return (
    <>
      <div className="pbar">
        <input type="search" aria-label="Find a problem" placeholder="Find by name or file" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div role="group" aria-label="Harm">{['', ...HARMS].map((h) => <button key={h} className={`chip ${h ? tone[h] : ''}`} aria-pressed={harm === h} onClick={() => setHarm(h)}>{h || 'all'} {(h ? d.problems.filter((x) => x.harm === h) : d.problems).length}</button>)}</div>
      </div>
      {left ? <p className="pwarn">The AI read {plural(read, 'file')}. {plural(left, 'file')} with a sign of risk {left === 1 ? 'was' : 'were'} not read, or changed after it was read, so there can be more problems.</p> : null}
      {!list.length ? <div className="empty">No problem matches.</div> : (
        <table className="ptree pprob">
          <thead><tr><th>Problem</th><th>Harm</th><th>How sure</th><th>File</th></tr></thead>
          <tbody>{list.map((x) => (
            <tr key={x.id} className={p.sel === `${x.file}#${x.id}` ? 'sel' : ''} onClick={() => go({ sel: `${x.file}#${x.id}` })}>
              <td><button className="prow">{x.title}</button>{x.against ? <div className="pagainst">You said: “{x.against}”</div> : null}</td>
              <td><span className={`chip static ${tone[x.harm]}`}>{x.harm}</span></td><td>{x.sure}{x.by ? ` · ${x.by}` : ''}</td>
              <td className="src">{x.file}:{x.line}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ checks
const LEVEL: Record<string, string> = { critical: 'r', high: 'r', medium: 'a', low: '' };
const STATE: Record<string, string> = { checked: 'g', partly: 'a', 'not checked': 'r' };
function Checks({ c }: { c: Ctx }) {
  const { d, go } = c;
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState('');
  const k = d.checks;
  if (!k) return <div className="empty">The free tools have not run yet. Run <code>/zi-platform</code> in this project, and say yes when it asks for them.</div>;
  const serious = k.packages.filter((x) => (x.level === 'critical' || x.level === 'high') && x.use === 'used directly');
  const list = all ? k.packages : serious;
  const files = (title: string, note: string, rows: { file: string; line?: number; says?: string }[], n: number) => (rows.length ? <>
    <h3 className="cap">{title} ({n})</h3><p className="muted">{note}</p>
    <ul className="plist">{rows.slice(0, 100).map((r) => <li key={`${r.file}${r.line ?? ''}${r.says ?? ''}`}><button className="plink src" onClick={() => go({ sel: r.file })}>{r.file}{r.line ? `:${r.line}` : ''}</button>{r.says ? ` ${r.says}` : ''}</li>)}</ul>{n > 100 ? <p className="muted">The first 100 are shown.</p> : null}
  </> : null);
  return (
    <>
      <table className="ptree pprob"><thead><tr><th>Tool</th><th>Looks for</th><th>State</th><th className="num">Found</th></tr></thead><tbody>{k.tools.map((t) => <tr key={t.tool}><td>{t.tool}</td><td>{t.what}{t.why ? <div className="src">{t.why}</div> : null}</td><td><span className={`chip static ${STATE[t.state]}`}>{t.state}</span></td><td className="num">{t.state === 'not checked' ? '–' : t.found}</td></tr>)}</tbody></table>
      <p className="muted">After the tools, the AI looked at the places in the code: {k.problems} are in Problems, {k.harmless} are harmless{k.waiting ? `, and ${k.waiting} still wait for the AI` : ''}. These tools find other things than the AI readers. They never prove that a project has no mistakes.</p>
      <h3 className="cap">Packages with a known security problem</h3>
      <div className="pbar"><div role="group" aria-label="Packages"><button className="chip r" aria-pressed={!all} onClick={() => setAll(false)}>serious and used directly {serious.length}</button><button className="chip" aria-pressed={all} onClick={() => setAll(true)}>all {k.packages.length}</button></div></div>
      {!list.length ? <div className="empty">None.</div> : <table className="ptree pprob"><thead><tr><th>Package</th><th>Level</th><th>How it is used</th><th>Repaired in</th></tr></thead><tbody>{list.slice(0, MAX_ROWS).map((x) => {
        const id = `${x.kind} ${x.name} ${x.version}`;
        return [
          <tr key={id} className={open === id ? 'sel' : ''} onClick={() => setOpen(open === id ? '' : id)}><td><button className="prow" aria-expanded={open === id}>{x.name} {x.version}</button></td><td><span className={`chip static ${LEVEL[x.level]}`}>{x.bad ? 'made to do harm' : x.level}</span></td><td>{x.use}</td><td className="src">{x.fixed ?? 'no single version'}</td></tr>,
          open === id ? <tr key={`${id}+`} className="psteps"><td colSpan={4}><ul className="plist">{x.problems.map((v) => <li key={v.id}><span className="src">{v.id}</span> {v.says}</li>)}</ul><p className="muted">In {x.in.join(', ')}</p></td></tr> : null,
        ];
      })}</tbody></table>}
      {files('Values of the wrong type', 'From the project’s own TypeScript.', k.types, k.types_all)}
      {files('Files that nothing uses', 'Look before you delete: a file can be used in a way the tool does not see.', k.unused.files.map((file) => ({ file })), k.unused.files.length)}
      {files('Packages that nothing uses', 'Named in package.json, and no file we can read asks for them.', k.unused.packages.map((x) => ({ file: x.file, says: x.name })), k.unused.packages.length)}
      {files('Not sure: files', 'Do not delete these. The tool saw no use, but a browser, a setting or a person can start them.', (k.unused.not_sure?.files ?? []).map((x) => ({ file: x.file, says: x.why })), k.unused.not_sure?.files.length ?? 0)}
      {files('Not sure: packages', 'Do not remove these before someone looked.', (k.unused.not_sure?.packages ?? []).map((x) => ({ file: x.file, says: `${x.name}: ${x.why}` })), k.unused.not_sure?.packages.length ?? 0)}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ inspector
/** One row for each file, however many of its actions are called. */
function Calls({ c, title, calls, side }: { c: Ctx; title: string; calls: Call[]; side: 'file' | 'to' }) {
  const [more, setMore] = useState(false);
  if (!calls.length) return null;
  const files = [...new Set(calls.map((x) => x[side]))];
  const shown = more ? files : files.slice(0, 12);
  return (
    <>
      <h3 className="cap">{title} ({files.length})</h3>
      <ul className="plist">{shown.map((f) => { const l = calls.filter((x) => x[side] === f); return <li key={f}><button className="plink src" onClick={() => c.go({ sel: f })}>{f}</button>{l.map((x) => <div key={x.name} className="muted">{x.name}, <Lines d={c.d} file={x.file} lines={[x.line]} /> <Guess sure={x.sure} /></div>)}</li>; })}</ul>
      {files.length > shown.length ? <button className="plink" onClick={() => setMore(true)}>Show all {files.length}</button> : null}
    </>
  );
}
function List({ c, title, files, empty }: { c: Ctx; title: string; files: number[]; empty: string }) {
  const [more, setMore] = useState(false);
  const shown = more ? files : files.slice(0, 12);
  return (
    <>
      <h3 className="cap">{title} ({files.length})</h3>
      {files.length ? <ul className="plist">{shown.map((i) => <li key={i}><button className="plink src" onClick={() => c.go({ sel: c.d.files[i]!.path })}>{c.d.files[i]!.path}</button>{c.d.files[i]!.kind ? <span className="muted"> {c.d.files[i]!.kind}</span> : null}</li>)}</ul> : <p className="muted">{empty}</p>}
      {files.length > shown.length ? <button className="plink" onClick={() => setMore(true)}>Show all {files.length}</button> : null}
    </>
  );
}
function ProblemCard({ c, x, open }: { c: Ctx; x: PProblem; open: boolean }) {
  return (
    <details className={`vio ${x.harm === 'high' ? 'error' : x.harm === 'medium' ? 'warn' : ''}`} open={open}>
      <summary>{x.title}</summary>
      {x.against ? <p className="pagainst">You said: “{x.against}”</p> : null}
      <p>{x.what_happens}</p><p><b>CAUSE</b><br />{x.cause}</p>
      {x.checker_said ? <p><b>SECOND CHECK: {x.sure.toUpperCase()}</b><br />{x.checker_said}</p> : null}
      <a className="plink src" href={code(c.d, x.file, x.line)}>{x.file}:{x.line} · open in VS Code</a>
    </details>
  );
}
// Is everything here? Two tools listed the disk; this says whether they agree.
function Complete({ c }: { c: Ctx }) {
  const { check, unknown, links } = c.d;
  const unread = Object.entries(links?.unread ?? {});
  const wrong = check ? [...check.missing, ...check.twice] : [];
  return (
    <>
      <h3 className="cap">Is everything here?</h3>
      {!check ? <p className="muted">Not checked: this computer has no second tool to list the disk.</p> : wrong.length ? <><p className="pwarn">No. {check.missing.length} missing, {check.twice.length} shown twice:</p><ul className="plist">{wrong.slice(0, 20).map((w) => <li key={w} className="src">{w}</li>)}</ul></> : <p>Yes. The disk was listed a second time, with another tool: {plural(check.files, 'file')} and {plural(check.folders, 'folder')}, each shown once.</p>}
      {check?.deleted.length ? <p className="muted">{plural(check.deleted.length, 'file')} deleted on the disk, still in git: {check.deleted.slice(0, 5).join(', ')}{check.deleted.length > 5 ? '…' : ''}</p> : null}
      {links ? <>
        <h3 className="cap">Are the links right?</h3>
        {links.scip?.startsWith('failed') ? <p className="pwarn">SCIP could not read this project ({links.scip.slice(8)}). The links come from the import lines only.</p> : links.scip ? <p>{links.confirmed.toLocaleString('en')} of {links.compared.toLocaleString('en')} links are confirmed by a second tool, SCIP {links.scip}. It found {plural(links.also, 'more link')} that no import line shows.</p> : <p className="muted">Read from the import lines only. SCIP is not installed, so links behind an index file are missing.</p>}
        {links.not_read.length ? <p className="pwarn">SCIP could not read {plural(links.not_read.length, 'file')}: {links.not_read.slice(0, 5).join(', ')}</p> : null}
        {unread.length ? <p className="muted">Links not read for: {unread.map(([k, n]) => `${k} (${plural(n, 'file')})`).join(', ')}.</p> : null}
        {links.nowhere.length ? <><h3 className="cap">Imports that lead nowhere ({links.nowhere.length})</h3><p className="muted">The code asks for a file that is not here: not moved yet, made by a build, or a mistake.</p><ul className="plist">{links.nowhere.slice(0, 15).map((n) => <li key={`${n.file}${n.line}${n.to}`}><button className="plink src" onClick={() => c.go({ sel: n.file })}>{n.to}</button></li>)}</ul>{links.nowhere.length > 15 ? <p className="muted">All of them: Folders, “Imports a missing file”.</p> : null}</> : null}
      </> : null}
      {unknown?.length ? <><h3 className="cap">Kinds of files the skill does not know</h3><ul className="plist">{unknown.slice(0, 20).map((u) => <li key={u.kind}><button className="plink src" onClick={() => c.go({ sel: u.files[0]! })}>{u.kind}</button> · {plural(u.n, 'file')}</li>)}</ul></> : null}
    </>
  );
}
function Inspect({ c }: { c: Ctx }) {
  const { d, p, go, index, users } = c;
  const [path, id] = p.sel.split('#') as [string, string | undefined];
  const i = index.get(path);
  if (i === undefined) {
    const loose = path.endsWith(LOOSE);
    const inside = loose ? levelOf(d, path.slice(0, -LOOSE.length)).boxes.find((b) => b.key === path)?.files ?? [] : path === '\0top' ? d.files.map((_, k) => k).filter((k) => !d.files[k]!.path.includes('/')) : path ? d.files.map((_, k) => k).filter((k) => d.files[k]!.path.startsWith(`${path}/`)) : [];
    if (!inside.length) {
      const by = (h: string) => d.problems.filter((x) => x.harm === h).length;
      return (
        <>
          <div className="cap">Project</div><h2>{d.name}</h2><p className="muted">Click a box, a folder or a file.</p>
          <div className="big"><div><b>{d.files.filter((f) => !isOutside(f)).length.toLocaleString('en')}</b><span>FILES</span></div><div><b>{d.parts.length}</b><span>PARTS</span></div><div><b style={{ color: by('high') ? 'var(--red)' : undefined }}>{d.searched ? d.problems.length : '–'}</b><span>PROBLEMS</span></div></div>
          <div className="kv">{Object.entries(d.counts).filter(([k]) => ['apis', 'tables', 'login', 'testing', 'hosting'].includes(k)).flatMap(([k, v]) => [<span key={`${k}:k`}>{({ apis: 'APIs', tables: 'tables', login: 'login', testing: 'test tools', hosting: 'hosting' } as Record<string, string>)[k]}</span>, <span key={`${k}:v`}>{v.status === 'could not read' ? 'could not read' : v.n.toLocaleString('en')}</span>])}<span>screens</span><span>{d.screens}</span><span>branch</span><span>{d.branch ? `${d.branch} @ ${d.commit}` : 'not in git'}</span><span>looked at</span><span>{new Date(d.made).toLocaleString()}</span><span>folder</span><span className="src">{d.root}</span></div>
          <Complete c={c} />
        </>
      );
    }
    const set = new Set(inside);
    const part = d.parts.find((x) => x.dir === path);
    const out = inside.every((k) => isOutside(d.files[k]!)) ? d.files[inside[0]!]!.why : null;
    if (out) return (
      <>
        <div className="cap">not analysed</div><h2>{path.split('/').pop()}</h2>
        <div className="kv"><span>folder</span><span className="src">{path}</span><span>why</span><span>{out}</span><span>files</span><span>{countOf(d, inside).toLocaleString('en')}</span></div>
        <p className="muted">The files are listed, but nobody read them: no links, no problems, no owner.</p>
        <div className="btnrow"><button onClick={() => go({ view: 'folders', sel: path })}>Show in folders</button></div>
      </>
    );
    const usedBy = [...new Set(inside.flatMap((k) => users[k]!))].filter((k) => !set.has(k));
    const found = problemsIn(c, inside);
    const seen = readBy(d, inside);
    return (
      <>
        <div className="cap">{part ? part.type : 'folder'}</div><h2>{part?.name ?? (path === '\0top' ? 'files at the top' : loose ? 'other files here' : path.split('/').pop())}</h2>
        <div className="kv"><span>folder</span><span className="src">{path === '\0top' ? '.' : path.replace(LOOSE, '') || '.'}</span><span>owner</span><span>{part?.owner ?? ([...new Set(inside.map((k) => d.files[k]!.owner ?? 'unknown'))].slice(0, 4).join(', '))}</span><span>files</span><span>{countOf(d, inside).toLocaleString('en')}</span><span>lines</span><span>{inside.reduce((n, k) => n + d.files[k]!.lines, 0).toLocaleString('en')}</span>{seen ? <><span>read by AI</span><span>{seen.read === seen.of ? 'all of its code' : `${seen.read} of ${seen.of} code files`}</span></> : null}</div>
        {loose ? <List c={c} title="Files" files={inside} empty="" /> : null}
        {path !== '\0top' && !loose ? <div className="btnrow"><button onClick={() => go({ view: 'map', dir: settle(d, path), sel: '' })}>Open on the map</button><button onClick={() => go({ view: 'folders', sel: `${path}` })}>Show in folders</button></div> : null}
        {found.length ? <><h3 className="cap">Problems ({found.length})</h3>{found.map((x) => <ProblemCard key={x.id} c={c} x={x} open={false} />)}</> : null}
        {loose ? null : <List c={c} title="Used by, from outside" files={usedBy} empty="Nothing outside this folder imports it." />}
      </>
    );
  }
  const f = d.files[i]!;
  if (isOutside(f)) return (
    <>
      <div className="cap">not analysed</div><h2>{path.split('/').pop()}</h2>
      <div className="kv"><span>{f.role === 'closed' ? 'folder' : 'file'}</span><span className="src">{path}</span><span>why</span><span>{f.why}</span>{f.count ? <><span>files</span><span>{f.count.toLocaleString('en')}{f.more ? ' or more' : ''}, not listed</span></> : null}</div>
      <div className="btnrow"><a className="pbtn" href={code(d, path)}>Open in VS Code</a></div>
    </>
  );
  const own = (d.tables ?? []).filter((t) => t.file === path), uses = (d.table_uses ?? []).filter((u) => u.file === path), calledFrom = (d.calls ?? []).filter((x) => x.to === path);
  const inFeatures = (d.features ?? []).filter((x) => x.files.some((y) => y.file === path));
  const open = (d.links_open ?? []).filter((x) => x.file === path);
  const found = c.problems.get(path) ?? [];
  const lost = (d.links?.nowhere ?? []).filter((n) => n.file === path);
  const role = { code: 'code file', test: 'test', settings: 'settings', document: 'document', other: 'other file' }[f.role as 'code'];
  return (
    <>
      <div className="cap">{role}</div><h2>{path.split('/').pop()}</h2>
      <div className="kv"><span>file</span><span className="src">{path}</span>{f.kind ? <><span>kind</span><span>{f.kind}{f.kind_maybe ? `, maybe ${f.kind_maybe}` : ''}{f.kind_why ? <span className="muted"> ({f.kind_by === 'AI' ? 'the AI read it: ' : ''}{f.kind_why})</span> : null}</span></> : null}<span>for</span><span>{f.what ? `${f.what}${f.what_by === 'AI' ? ' (said by the AI)' : ''}` : 'not described'}</span><span>part</span><span>{d.parts[f.part]?.name ?? '–'}</span><span>owner</span><span>{f.owner ?? d.parts[f.part]?.owner ?? 'unknown'}</span><span>lines</span><span>{f.lines.toLocaleString('en')}</span>{f.role === 'code' ? <><span>tests</span><span>{f.tests ? plural(f.tests, 'test file') : 'no test imports it'}</span></> : null}{f.screen ? <><span>screen</span><span>{f.screen}</span></> : null}{f.closed ? <><span>not read</span><span>{f.closed}</span></> : null}<span>AI</span><span>{f.ai ? `${AI_WORDS[f.ai]}${f.ai_why ? `: ${f.ai_why}` : ''}` : f.role === 'code' || f.role === 'test' ? 'not looked at yet' : 'not read: not code'}</span></div>
      <div className="btnrow"><a className="pbtn" href={code(d, path)}>Open in VS Code</a><button onClick={() => { const dir = path.split('/').slice(0, -1).join('/'); go({ view: 'map', dir, sel: path }); }} disabled={f.role !== 'code' && f.role !== 'test'}>Show on the map</button></div>
      {found.length ? <><h3 className="cap">Problems ({found.length})</h3>{found.map((x) => <ProblemCard key={x.id} c={c} x={x} open={x.id === id || found.length === 1} />)}</> : null}
      {own.length ? <><h3 className="cap">Tables made here ({own.length})</h3><p className="muted">{own.map((t) => t.name).join(', ')}. The Tables page shows who uses them.</p></> : null}
      {inFeatures.length ? <><h3 className="cap">Part of ({inFeatures.length} {inFeatures.length === 1 ? 'feature' : 'features'})</h3><p className="muted">{inFeatures.slice(0, 12).map((x) => x.name).join(', ')}{inFeatures.length > 12 ? ` and ${inFeatures.length - 12} more` : ''}. The Features page shows each with all its files.</p></> : null}
      {d.together?.[path]?.length ? <Often c={c} list={d.together[path]!} /> : null}
      {uses.length ? <><h3 className="cap">Database tables ({uses.length})</h3><ul className="plist">{uses.map((u) => <li key={u.table}><b>{u.table}</b> <span className="muted">{u.does},</span> <Lines d={d} file={path} lines={u.lines} /> <Guess sure={u.sure} /></li>)}</ul></> : null}
      <Calls c={c} title="Calls on the server" calls={(d.calls ?? []).filter((x) => x.file === path)} side="to" />
      <Calls c={c} title="Called from" calls={calledFrom} side="file" />
      {open.length ? <><h3 className="cap">Not sure ({open.length})</h3><ul className="plist">{open.slice(0, 20).map((x) => <li key={`${x.line}${x.name}`}><b>{x.name}</b> <Lines d={d} file={path} lines={[x.line]} /><div className="muted">{x.what === 'table' ? 'The line names this table. Nothing says what it does with it.' : 'It fits more than one place:'}{x.why ? ` The AI looked and could not tell: ${x.why}.` : ''}</div>{x.options.map((o) => <div key={o}><button className="plink src" onClick={() => go({ sel: o })}>{o}</button></div>)}</li>)}</ul></> : null}
      {d.calls && f.kind === 'API' && !calledFrom.some((x) => !isTestFile(c, x.file)) ? <p className="muted">No code of the project calls it. Something outside can: a browser, a timer or another company’s service.</p> : null}
      {f.role === 'code' || f.role === 'test' ? <><List c={c} title="Used by" files={users[i]!} empty="No file imports it. It can still be started by name, by a framework or by hand." /><List c={c} title="Uses" files={f.uses} empty="It imports no other file of the project." />{f.maybe?.length ? <List c={c} title="Uses, best guess" files={f.maybe} empty="" /> : null}{c.also[i]!.length ? <List c={c} title="Used indirectly by" files={c.also[i]!} empty="" /> : null}{f.also?.length ? <List c={c} title="Uses indirectly" files={f.also} empty="" /> : null}{lost.length ? <><h3 className="cap">Imports that lead nowhere ({lost.length})</h3><ul className="plist">{lost.map((n) => <li key={`${n.line}${n.to}`}><a className="plink src" href={code(d, path, n.line)}>{n.to}</a></li>)}</ul></> : null}</> : null}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ the tab
export function ProjectTab() {
  const s = useSection('chrome');
  const shown = s.n > 0 && s.tab === 'project';
  const [p, setP] = useState<Place>(readPlace);
  const [got, setGot] = useState<{ root: string | null; d: PData | null; why: string }>({ root: null, d: null, why: '' });
  useEffect(() => { const f = () => { if (location.hash.startsWith('#/project')) setP(readPlace()); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  // s.status is a new list after every change the server reports, and after Refresh.
  useEffect(() => {
    if (!shown || !s.live) return undefined;
    let on = true;
    getJson<PData>(`/api/project?project=${encodeURIComponent(s.root ?? '')}`).then((d) => { if (on) setGot((g) => (g.d && g.d.made === d.made && g.root === s.root ? g : { root: s.root, d, why: '' })); }, () => { if (on) setGot({ root: s.root, d: null, why: 'none' }); });
    return () => { on = false; };
  }, [shown, s.live, s.root, s.status]);
  const d = got.root === s.root ? got.d : null;
  const c = useMemo<Ctx | null>(() => (d ? { d, p, users: usersOf(d), also: usersOf(d, true), problems: problemsByFile(d), index: new Map(d.files.map((f, i) => [f.path, i])), go: () => {} } : null), [d]); // eslint-disable-line react-hooks/exhaustive-deps -- p and go are added below, so the counts are not made again on every click
  if (!shown) return <div id="project" hidden></div>;
  const ctx: Ctx | null = c ? { ...c, p, go: (n) => goTo({ ...p, ...n }) } : null;
  const view = VIEWS.find(([v]) => v === p.view)!;
  let body: ReactNode;
  if (!s.live) body = <div className="empty">The Project tab needs the live server. Start it with <code>/zi-dashboard</code>.</div>;
  else if (!ctx) body = <div className="empty">{got.why ? <>Nothing is known about this project yet. Run <code>/zi-platform</code> in it, then come back.</> : 'Reading the project…'}</div>;
  else body = p.view === 'map' ? <MapView key={p.dir} c={ctx} /> : p.view === 'folders' ? <Folders c={ctx} /> : p.view === 'buttons' ? <Buttons c={ctx} /> : p.view === 'features' ? <Features c={ctx} /> : p.view === 'c4' ? <C4 c={ctx} /> : p.view === 'uml' ? <Uml c={ctx} /> : p.view === 'tables' ? <Tables c={ctx} /> : p.view === 'checks' ? <Checks c={ctx} /> : <Problems c={ctx} />;
  return (
    <div id="project">
      <aside className="side" aria-label="Project views">
        <div className="cap" style={{ marginBottom: 8 }}>Views</div>
        {VIEWS.map(([v, t], i) => <button className="vi" key={v} data-pview={v} aria-current={p.view === v ? 'true' : undefined} onClick={() => goTo({ ...p, view: v })}><span className="n">{`0${i + 1}`}</span>{t}</button>)}
        <h3 className="cap">Legend</h3>
        <div className="lg"><span className="sw bad"></span>Holds a problem of high harm</div>
        <div className="lg"><span className="chip static r">3</span>How many problems are inside</div>
        <div className="lg"><span className="pseenkey"></span>How much of the code the AI has read</div>
        <div className="lg"><span className="sw pthin"></span>A folder without code: documents, tests, settings</div>
        <div className="lg"><span className="sw pdash"></span>Shown, but not analysed: built files, or ignored by git</div>
      </aside>
      <section className="stagearea"><div className="sh"><h2>{view[1]}</h2><p>{view[2]}</p></div><div className="vp">{body}</div></section>
      <aside className="insp" aria-label="Details">{ctx ? <Inspect key={p.sel} c={ctx} /> : null}</aside>
    </div>
  );
}
