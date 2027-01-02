// Step 4: the pages C4 and UML. The skill's diagrams.js made the data from the code; here it is only drawn.
// Solid line: proven in the code. Dashed line: best guess, or put there by the AI.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Ctx } from './Project';
import { plural, rowsOf, type FlowItem, type Level } from './projectModel';

const press = (f: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } };
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Words in lines of at most `n` letters, at most `max` lines. */
const wrap = (s: string, n: number, max: number) => { const out = ['']; for (const w of s.split(/\s+/)) { const l = out.at(-1)!; if (l && l.length + 1 + w.length > n) out.push(w); else out[out.length - 1] = l ? `${l} ${w}` : w; } return out.length > max ? [...out.slice(0, max - 1), clip(out.slice(max - 1).join(' '), n)] : out.map((l) => clip(l, n)); };
const Arrows = () => <defs><marker id="dhead" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" /></marker><marker id="dheadon" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path className="on" d="M0,0 L10,5 L0,10 z" /></marker></defs>;
const Legend = ({ children }: { children?: ReactNode }) => <p className="muted dlegend"><svg width="34" height="8" aria-hidden="true"><line className="dline" x1="0" y1="4" x2="34" y2="4" /></svg> proven in the code <svg width="34" height="8" aria-hidden="true"><line className="dline guess" x1="0" y1="4" x2="34" y2="4" /></svg> best guess {children}</p>;
const Place = ({ c, file, line }: { c: Ctx; file: string; line: number }) => <button className="plink src" onClick={() => c.go({ sel: file })}>{file}, line {line}</button>;

interface Spot { x: number; y: number; w: number; h: number }
/** A line from box to box that goes around the boxes between them: in each row that it passes it takes the nearest free gap. */
function around(a: Spot, b: Spot, x1: number, x2: number, all: Spot[]): string {
  if (a.y === b.y) { const y = a.y + a.h, y2 = b.y + b.h; return `M${x1},${y} C${x1},${y + 40} ${x2},${y2 + 40} ${x2},${y2}`; }
  const down = b.y > a.y, y1 = down ? a.y + a.h : a.y, y2 = down ? b.y : b.y + b.h, pts: [number, number][] = [[x1, y1]], rows = new Map<number, Spot[]>();
  for (const s of all) if (s !== a && s !== b && (down ? s.y >= y1 && s.y + s.h <= y2 + 1 : s.y + s.h <= y1 && s.y >= y2 - 1)) rows.set(s.y, [...(rows.get(s.y) ?? []), s]);
  for (const [y, row] of [...rows].sort((p, q) => (down ? p[0] - q[0] : q[0] - p[0]))) {
    const bottom = y + Math.max(...row.map((s) => s.h)), want = x1 + ((x2 - x1) * ((y + bottom) / 2 - y1)) / (y2 - y1), sorted = [...row].sort((p, q) => p.x - q.x); if (!sorted.some((s) => want > s.x - 8 && want < s.x + s.w + 8)) { pts.push([want, down ? y : bottom], [want, down ? bottom : y]); continue; }
    const gaps = [sorted[0]!.x - 15, ...sorted.slice(1).map((s, i) => (sorted[i]!.x + sorted[i]!.w + s.x) / 2), sorted.at(-1)!.x + sorted.at(-1)!.w + 15], shift = ((x1 + x2) % 13) - 6, near = gaps.reduce((p, q) => (Math.abs(q - want) < Math.abs(p - want) ? q : p)) + shift; pts.push([near, down ? y : bottom], [near, down ? bottom : y]);
  }
  pts.push([x2, y2]); return pts.slice(1).reduce((s, [x, y], i) => { const [px, py] = pts[i]!, m = (y - py) / 2; return `${s} C${px},${py + m} ${x},${y - m} ${x},${y}`; }, `M${x1},${y1}`);
}
/** Two boxes that use each other get one line, in the stronger direction; of very many lines only the strongest are drawn. */
function calm<T extends { from: string; to: string; n: number }>(links: T[], most: number): { links: T[]; left: number } {
  const by = new Map(links.map((l) => [`${l.from}\u0000${l.to}`, l])), one = links.filter((l) => { const o = by.get(`${l.to}\u0000${l.from}`); return !o || l.n > o.n || (l.n === o.n && l.from < l.to); }).sort((a, b) => b.n - a.n); return { links: one.slice(0, most), left: links.length - Math.min(one.length, most) };
}

/** A drawing keeps its real size and can be moved sideways, or is made to fit the page. */
function Stage({ w, h, label, children }: { w: number; h: number; label: string; children: ReactNode }) {
  const [fit, setFit] = useState(false), box = useRef<HTMLDivElement>(null), [room, setRoom] = useState(0);
  useEffect(() => { const el = box.current; if (!el) return undefined; const o = new ResizeObserver(() => setRoom(el.clientWidth)); o.observe(el); return () => o.disconnect(); }, []);
  const wide = room > 0 && w > room + 4;
  return (
    <div className="dstage">
      {wide || fit ? <div className="pbar"><button className="chip" aria-pressed={fit} onClick={() => setFit(!fit)}>{fit ? 'Real size' : 'Fit on the page'}</button>{fit ? null : <span className="pnote">The drawing is wider than the page: move it sideways.</span>}</div> : null}
      <div className="dscroll" ref={box} tabIndex={wide && !fit ? 0 : undefined} role="group" aria-label={label}><svg width={fit ? '100%' : w} height={fit ? undefined : h} viewBox={`0 0 ${w} ${h}`} role="group" aria-label={label}><Arrows />{children}</svg></div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ C4
interface DBox { id: string; name: string; note: string; tone: string; enter?: string; what?: string; file?: string; line?: number; count?: string }
interface DLink { from: string; to: string; n: number; file: string; line: number; sure: string; what?: string }
const BW = 190, BH = 66, GX = 30, GY = 74, ROW = 4;

function BoxDrawing({ c, rows, links, frame, label, sel, pick, enter }: { c: Ctx; rows: { boxes: DBox[]; inside?: boolean }[]; links: DLink[]; frame?: string; label: string; sel: string; pick: (id: string) => void; enter: (to: string) => void }) {
  const at = new Map<string, { x: number; y: number; b: DBox }>(), W = ROW * BW + (ROW - 1) * GX + 48; let y = 14, top = 0, end = 0;
  rows.forEach((r, n) => {
    if (r.inside && !top) { top = y; y += 38; } if (!r.inside && top && !end) { end = y - GY + 22; y += 16; }
    for (let i = 0; i < r.boxes.length; i += ROW) { const line = r.boxes.slice(i, i + ROW), x0 = (W - (line.length * BW + (line.length - 1) * GX)) / 2; line.forEach((b, j) => at.set(b.id, { x: x0 + j * (BW + GX), y, b })); y += BH + (i + ROW < r.boxes.length ? 22 : 0); }
    if (r.boxes.length || n === 0) y += GY;
  });
  if (top && !end) { end = y - GY + 22; y += 22; } const H = y - GY + 20;
  const shown = links.filter((l) => at.has(l.from) && at.has(l.to)), quiet = calm(shown, Math.max(16, Math.round(at.size * 1.6))), picked = sel && at.has(sel), mine = picked ? shown.filter((l) => l.from === sel || l.to === sel) : quiet.links, left = picked ? 0 : quiet.left, spots = new Map([...at].map(([k, v]) => [k, { x: v.x, y: v.y, w: BW, h: BH }])), near = new Set(mine.flatMap((l) => [l.from, l.to]));
  // Lines that leave one side of a box are spread over that side.
  const ends = new Map<string, string[]>(), spot = (id: string, side: string, key: string) => { const k = `${id}${side}`, l = ends.get(k)!; return at.get(id)!.x + (BW * (l.indexOf(key) + 1)) / (l.length + 1); };
  const sides = (l: DLink) => { const a = at.get(l.from)!, b = at.get(l.to)!; return b.y > a.y ? ['b', 't'] : b.y < a.y ? ['t', 'b'] : ['b', 'b']; };
  for (const l of [...mine].sort((a, b) => at.get(a.to)!.x - at.get(b.to)!.x)) { const k = `${l.from}>${l.to}`, [s, t] = sides(l); for (const [id, side] of [[l.from, s], [l.to, t]]) ends.set(`${id}${side}`, [...(ends.get(`${id}${side}`) ?? []), k]); }
  const some = mine.length <= 14, one = sel ? at.get(sel)?.b : undefined;
  return (
    <>
      <Stage w={W} h={H} label={label}>
        {top ? <><rect className="dframe" x={6} y={top} width={W - 12} height={end - top} rx={14} /><text className="dcap" x={22} y={top + 24}>{frame}</text></> : null}
        {mine.map((l) => {
          const k = `${l.from}>${l.to}`, a = at.get(l.from)!, b = at.get(l.to)!, [s, t] = sides(l), x1 = spot(l.from, s!, k), x2 = spot(l.to, t!, k), y1 = s === 'b' ? a.y + BH : a.y, y2 = t === 't' ? b.y : b.y + BH, flat = a.y === b.y;
          const say = l.what && l.what !== 'uses' ? l.what : '';
          return <g key={k} className={sel ? 'dl on' : 'dl'}><path className={l.sure === 'proven' ? 'dline' : 'dline guess'} style={{ strokeWidth: Math.min(1.1 + Math.log2(l.n) / 5, 2.2) }} markerEnd={sel ? 'url(#dheadon)' : 'url(#dhead)'} d={around(spots.get(l.from)!, spots.get(l.to)!, x1, x2, [...spots.values()])}><title>{`${a.b.name} ${l.what ?? 'uses'} ${b.b.name}: ${plural(l.n, 'place')}`}</title></path>{some && say && !flat ? <text className="dsay" x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 3} textAnchor="middle">{say}</text> : null}</g>;
        })}
        {[...at].map(([id, { x, y: y0, b }]) => {
          const go = () => (sel !== id ? pick(id) : b.enter ? enter(b.enter) : pick('')), two = wrap(b.name, 23, 2);
          return <g key={id} className={`dbox ${b.tone}${sel === id ? ' sel' : ''}${sel && at.has(sel) && !near.has(id) && sel !== id ? ' dim' : ''}`} tabIndex={0} role="button" aria-label={`${b.name}, ${b.note}${b.enter ? ', can be opened' : ''}`} onClick={go} onKeyDown={press(go)}><rect x={x} y={y0} width={BW} height={BH} rx={10} />{two.map((t, i) => <text key={t} className="b" x={x + 12} y={y0 + (two.length > 1 ? 20 : 27) + i * 16}>{t}</text>)}<text className="s" x={x + 12} y={y0 + 54}>{clip(b.note, b.enter ? 27 : 30)}</text>{b.enter ? <text className="s" x={x + BW - 18} y={y0 + 54}>›</text> : null}<title>{`${b.name}\n${b.note}`}</title></g>;
        })}
      </Stage>
      {one ? <div className="dinfo" aria-live="polite"><b>{one.name}</b>{one.what ? <span> {one.what}</span> : null}{one.enter ? <> <button className="chip" onClick={() => enter(one.enter!)}>Go inside</button></> : null}
        {one.file && one.line ? <p className="muted">In the code: <Place c={c} file={one.file} line={one.line} /></p> : null}
        {mine.length ? <ul className="plist">{mine.slice(0, 24).map((l) => <li key={`${l.from}>${l.to}`}>{at.get(l.from)!.b.name} {l.what ?? 'uses'} {at.get(l.to)!.b.name} <span className="muted">{plural(l.n, 'place')}{l.sure === 'proven' ? '' : ', best guess'}, such as</span> <Place c={c} file={l.file} line={l.line} /></li>)}</ul> : <p className="muted">No arrow leads to it or away from it in this drawing.</p>}</div> : <Legend>{mine.some((l) => l.n > 1) ? '· a thicker line stands for more places' : null}{left ? ` · the ${mine.length} strongest lines are drawn, ${left} more show when you click a box` : ''} · click a box to see where it is in the code, click it again to go inside</Legend>}
    </>
  );
}

const LEVELS: [string, string, string][] = [['1', 'Level 1: System context', 'The app, the people who use it, and the services of other companies it talks to'], ['2', 'Level 2: Container', 'The parts that run or keep something, and how they talk to each other'], ['3', 'Level 3: Component', 'The main pieces inside one part'], ['4', 'Level 4: Code', 'The files inside one piece, with their functions']];
export function C4({ c }: { c: Ctx }) {
  const { d, p, go } = c, g = d.diagrams?.c4, [sel, setSel] = useState(''), [all, setAll] = useState(false);
  const [lv = '1', part0 = '', box0 = ''] = p.dir.split('\u0001');
  const to = (dir: string) => { setSel(''); setAll(false); go({ dir, sel: '' }); };
  if (!g) return <div className="empty">The drawings are not made yet.</div>;
  const level = LEVELS.some(([n]) => n === lv) ? lv : '1', parts = g.parts.filter((x) => g.inside[x.id]?.boxes.length), part = parts.find((x) => x.id === part0) ?? parts.find((x) => x.kind === 'server') ?? parts[0], inside = part ? g.inside[part.id]! : { boxes: [], links: [] }, piece = inside.boxes.find((x) => x.id === box0) ?? inside.boxes[0];
  const service = (s: (typeof g.services)[number]): DBox => ({ id: `service:${s.name}`, name: s.name, note: s.what, what: s.what, tone: 'out', file: s.file, line: s.line }), people = g.people.filter((x) => x.person), person = (x: (typeof g.people)[number]): DBox => ({ id: `who:${x.name}`, name: x.name, note: x.what ?? plural(x.features.length, 'feature'), what: `${x.what ?? ''} ${plural(x.features.length, 'feature')}: ${x.features.join(', ')}.`, tone: 'who', file: x.proof.file, line: x.proof.line });
  // Of very many services the most used ones are drawn; the rest is named in words.
  const MOST = 12, services = g.services.slice(0, all ? undefined : MOST), rest = g.services.slice(services.length); let body: ReactNode = null;
  if (level === '1') {
    const links: DLink[] = [...people.map((x) => ({ from: `who:${x.name}`, to: 'app', n: x.features.length, file: x.proof.file, line: x.proof.line, sure: 'proven', what: 'uses' })), ...services.map((s) => ({ from: 'app', to: `service:${s.name}`, n: s.n, file: s.file, line: s.line, sure: 'proven', what: 'uses' }))];
    body = <BoxDrawing c={c} label="Level 1, system context" sel={sel} pick={setSel} enter={to} rows={[{ boxes: people.map(person) }, { boxes: [{ id: 'app', name: g.system.name, note: 'your app', tone: 'l1', enter: '2', ...(g.system.what ? { what: g.system.what } : {}) }] }, { boxes: services.map(service) }]} links={links} />;
  } else if (level === '2') {
    const box = (x: (typeof g.parts)[number]): DBox => ({ id: x.id, name: x.name, note: x.tech ? `${x.tech} · ${x.what}` : x.what, what: `${x.what}${x.files.length ? `, ${plural(x.files.length, 'file')}` : ''}`, tone: x.kind === 'database' ? 'l2 data' : 'l2', file: x.proof.file, line: x.proof.line, ...(g.inside[x.id]?.boxes.length ? { enter: `3\u0001${x.id}` } : {}) }), of = (...k: string[]) => g.parts.filter((x) => k.includes(x.kind)).map(box);
    const links: DLink[] = [...people.flatMap((x) => x.to.slice(0, 1).map((t) => ({ from: `who:${x.name}`, to: t, n: x.features.length, file: x.proof.file, line: x.proof.line, sure: 'proven', what: 'uses' }))), ...g.links];
    body = <BoxDrawing c={c} label="Level 2, containers" sel={sel} pick={setSel} enter={to} frame={g.system.name} links={links} rows={[{ boxes: people.map(person) }, { inside: true, boxes: of('ui') }, { inside: true, boxes: of('server', 'jobs', 'tools') }, { inside: true, boxes: of('database') }, { boxes: services.map(service) }].filter((r) => r.boxes.length)} />;
  } else if (level === '3' && part) {
    const boxes: DBox[] = inside.boxes.map((b) => ({ id: b.id, name: b.name, note: plural(b.files.length, 'file'), what: `${b.id.replace(/\/\*$/, '')}, ${plural(b.files.length, 'file')}`, tone: 'l3', enter: `4\u0001${part.id}\u0001${b.id}`, file: b.files[0]!, line: 1 }));
    const lay: Level = { boxes: inside.boxes.map((b) => ({ key: b.id, name: b.name, note: '', files: b.files.map((_, i) => i), open: true, owner: null })), links: inside.links.map((l) => ({ from: l.from, to: l.to, n: l.n })), outside: { usedBy: 0, uses: 0 } }, by = new Map(boxes.map((b) => [b.id, b]));
    const next = g.links.filter((l) => l.from === part.id), near = next.map((l) => { const x = g.parts.find((y) => y.id === l.to), s = g.services.find((y) => `service:${y.name}` === l.to); return { id: `next:${l.to}`, name: x?.name ?? s?.name ?? l.to, note: l.what ?? 'uses', what: 'outside this part', tone: 'out', file: l.file, line: l.line }; });
    body = <><Pick label="Part" value={part.id} list={parts.map((x) => [x.id, `${x.name} (${plural(x.files.length, 'file')})`])} set={(v) => to(`3\u0001${v}`)} /><BoxDrawing c={c} label={`Level 3, components of ${part.name}`} sel={sel} pick={setSel} enter={to} frame={part.name} links={inside.links} rows={rowsOf(lay).map((r) => ({ inside: true, boxes: r.map((k) => by.get(k)!) }))} />{near.length ? <p className="muted">This part also uses: {near.map((n, i) => <span key={n.id}>{i ? ', ' : ''}<b>{n.name}</b> ({n.note}, <Place c={c} file={n.file} line={n.line} />)</span>)}.</p> : null}</>;
  } else if (part && piece) body = <><div className="pbar"><Pick label="Part" value={part.id} list={parts.map((x) => [x.id, x.name])} set={(v) => to(`4\u0001${v}`)} /><Pick label="Piece" value={piece.id} list={inside.boxes.map((b) => [b.id, `${b.name} (${plural(b.files.length, 'file')})`])} set={(v) => to(`4\u0001${part.id}\u0001${v}`)} /></div><CodeDrawing c={c} files={piece.files} name={piece.name} all={all} showAll={() => setAll(true)} /></>;
  return (
    <>
      <div className="dtabs" role="tablist" aria-label="Levels">{LEVELS.map(([n, t]) => <button key={n} role="tab" aria-selected={level === n} className={`dtab l${n}`} onClick={() => to(n === '3' && part0 ? `3\u0001${part0}` : n === '4' && part0 ? `4\u0001${part0}${box0 ? `\u0001${box0}` : ''}` : n)}>{t}</button>)}</div>
      <p className="muted">{LEVELS[Number(level) - 1]![2]}.</p>
      {body}
      {(level === '1' || level === '2') && rest.length ? <p className="muted">{plural(rest.length, 'more service')}: {rest.map((s) => s.name).join(', ')}. <button className="plink" onClick={() => setAll(true)}>Draw all</button></p> : null}
      {level === '2' && g.not_sure.length ? <p className="muted">{plural(g.not_sure.length, 'code file')} not drawn, because step 1 left {g.not_sure.length === 1 ? 'its' : 'their'} kind at “not sure”: {g.not_sure.slice(0, 5).map((f, i) => <span key={f}>{i ? ', ' : ''}<button className="plink src" onClick={() => go({ sel: f })}>{f}</button></span>)}{g.not_sure.length > 5 ? ` and ${g.not_sure.length - 5} more` : ''}.</p> : null}
    </>
  );
}
const Pick = ({ label, value, list, set }: { label: string; value: string; list: (readonly [string, string])[]; set: (v: string) => void }) => <label className="dpick">{label} <select value={value} onChange={(e) => set(e.target.value)}>{list.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>;

const CW = 250, MANY = 24, FN = 7;
function CodeDrawing({ c, files, name, all, showAll }: { c: Ctx; files: string[]; name: string; all: boolean; showAll: () => void }) {
  const { d, p, go } = c, code = d.diagrams!.c4.code;
  const use = useMemo(() => { const set = new Set(files), links: { from: string; to: string; n: number }[] = []; for (const f of files) { const x = d.files[c.index.get(f) ?? -1]; for (const u of x?.uses ?? []) { const t = d.files[u]!.path; if (set.has(t) && t !== f) links.push({ from: f, to: t, n: 1 }); } } return links; }, [d, files]); // eslint-disable-line react-hooks/exhaustive-deps -- the index is made from d
  const weight = new Map(files.map((f) => [f, use.filter((l) => l.to === f).length * 2 + (code[f]?.length ?? 0)])), show = all ? files : [...files].sort((a, b) => weight.get(b)! - weight.get(a)!).slice(0, MANY), has = new Set(show), drawn = use.filter((l) => has.has(l.from) && has.has(l.to));
  const rows = rowsOf({ boxes: show.map((f) => ({ key: f, name: f, note: '', files: [0], open: false, owner: null })), links: drawn, outside: { usedBy: 0, uses: 0 } }), tall = (f: string) => 34 + Math.max(1, Math.min(code[f]?.length ?? 0, FN) + ((code[f]?.length ?? 0) > FN ? 1 : 0)) * 19 + 8;
  const at = new Map<string, { x: number; y: number; h: number }>(), per = 3, W = per * CW + (per - 1) * 34 + 24; let y = 12;
  for (const r of rows) { for (let i = 0; i < r.length; i += per) { const line = r.slice(i, i + per), x0 = (W - (line.length * CW + (line.length - 1) * 34)) / 2, h = Math.max(...line.map(tall)); line.forEach((f, j) => at.set(f, { x: x0 + j * (CW + 34), y, h: tall(f) })); y += h + (i + per < r.length ? 26 : 0); } y += 56; }
  const sel = has.has(p.sel) ? p.sel : '', only = new Set(show.filter((f) => !code[f]?.length)), quiet = calm(drawn.filter((l) => !only.has(l.from)), Math.max(14, show.length * 2)).links, mine = sel ? drawn.filter((l) => l.from === sel || l.to === sel) : quiet, spots = new Map([...at].map(([k, v]) => [k, { ...v, w: CW }])), near = new Set(mine.flatMap((l) => [l.from, l.to]));
  return (
    <>
      <Stage w={W} h={y - 40} label={`Level 4, code of ${name}`}>
        {mine.map((l) => { const a = spots.get(l.from)!, b = spots.get(l.to)!, off = (k: string) => (((k.length * 37) % 9) - 4) * 11; return <g key={`${l.from}>${l.to}`} className={sel ? 'dl on' : 'dl'}><path className="dline" markerEnd={sel ? 'url(#dheadon)' : 'url(#dhead)'} d={around(a, b, a.x + CW / 2 + off(l.to), b.x + CW / 2 + off(l.from), [...spots.values()])}><title>{`${l.from} uses ${l.to}`}</title></path></g>; })}
        {show.map((f) => { const { x, y: y0, h } = at.get(f)!, list = code[f] ?? [], pick = () => go({ sel: sel === f ? '' : f }); return (
          <g key={f} className={`dbox l4${sel === f ? ' sel' : ''}${sel && !near.has(f) && sel !== f ? ' dim' : ''}`} tabIndex={0} role="button" aria-label={`${f}, ${plural(list.length, 'function')}`} onClick={pick} onKeyDown={press(pick)}>
            <rect x={x} y={y0} width={CW} height={h} rx={10} /><line className="drule" x1={x} x2={x + CW} y1={y0 + 30} y2={y0 + 30} /><text className="b" x={x + 12} y={y0 + 20}>{clip(f.split('/').slice(-1)[0]!, 30)}</text>
            {list.length ? list.slice(0, FN).map(([n], i) => <text key={n} className="m" x={x + 12} y={y0 + 48 + i * 19}>{clip(n, 30)}</text>) : <text className="s" x={x + 12} y={y0 + 48}>no functions of its own</text>}{list.length > FN ? <text className="s" x={x + 12} y={y0 + 48 + FN * 19}>and {list.length - FN} more</text> : null}<title>{`${f}\n${list.map(([n, l]) => `${n} (line ${l})`).join('\n')}`}</title>
          </g>); })}
      </Stage>
      {files.length > show.length ? <p className="muted">The {show.length} most used of {files.length} files are drawn. <button className="plink" onClick={showAll}>Draw all</button></p> : null}
      <Legend>{drawn.length > mine.length && !sel ? '· only the main lines are drawn' : ''} · a box is a file, its lines are its functions · click a file to see everything about it on the right</Legend>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ UML: flows
const FW = 158, FH = 62, D = 17, GAP = 30;
interface Lay { w: number; h: number; mid: number; draw: (x: number, y: number) => ReactNode[] }
const line = (key: string, d: string, sure = 'proven', head = true) => <path key={key} className={sure === 'proven' ? 'dline' : 'dline guess'} d={d} markerEnd={head ? 'url(#dhead)' : undefined} />;
const diamond = (key: string, x: number, y: number) => <path key={key} className="ddia" d={`M${x},${y} l${D},${-D} l${D},${D} l${-D},${D} z`} />;

function layFlow(steps: FlowItem[], key: string, box: (name: string, x: number, y: number) => ReactNode, sure: (a: FlowItem, b: FlowItem) => string): Lay {
  const items = steps.map((s, i): Lay => (typeof s === 'string' ? { w: FW, h: FH, mid: FH / 2, draw: (x, y) => [box(s, x, y)] } : layChoice(s, `${key}.${i}`, box, sure)));
  if (!items.length) return { w: 0, h: 20, mid: 10, draw: () => [] };
  const mid = Math.max(...items.map((i) => i.mid)), h = mid + Math.max(...items.map((i) => i.h - i.mid)), w = items.reduce((n, i) => n + i.w, 0) + GAP * (items.length - 1);
  return { w, h, mid, draw: (x, y) => { const out: ReactNode[] = []; let at = x; items.forEach((i, n) => { out.push(...i.draw(at, y + mid - i.mid)); at += i.w; if (n < items.length - 1) { out.push(line(`${key}-${n}`, `M${at},${y + mid} H${at + GAP - 1}`, sure(steps[n]!, steps[n + 1]!))); at += GAP; } }); return out; } };
}
function layChoice(ch: Exclude<FlowItem, string>, key: string, box: (name: string, x: number, y: number) => ReactNode, sure: (a: FlowItem, b: FlowItem) => string): Lay {
  const arms = ch.choose.map((a, i) => ({ when: a.when, lay: layFlow(a.then, `${key}/${i}`, box, sure) })), head = ch.again ? 34 : 0, GUARD = Math.max(60, ...ch.choose.map((a) => Math.min(a.when.length, 26) * 6.1 + 34)), wide = Math.max(...arms.map((a) => a.lay.w)), w = D * 2 + GUARD + wide + 26 + D * 2; let y = head; const tops = arms.map((a) => { const t = y; y += Math.max(a.lay.h, 34) + 22; return t; }), h = y - 22 + (ch.again ? 4 : 0), mid = (tops[0]! + arms[0]!.lay.mid + tops.at(-1)! + arms.at(-1)!.lay.mid) / 2;
  return { w, h, mid, draw: (x, y0) => {
    const m = y0 + mid, x1 = x + D * 2, join = x + w - D * 2, out: ReactNode[] = [diamond(`${key}s`, x, m), diamond(`${key}j`, join, m)];
    arms.forEach((a, i) => { const yy = y0 + tops[i]! + a.lay.mid, flat = Math.abs(yy - m) < 1, up = yy < m, from = flat ? `M${x1},${m}` : `M${x + D},${up ? m - D : m + D} V${yy + (up ? 8 : -8)} Q${x + D},${yy} ${x + D + 8},${yy}`, start = x1 + GUARD; out.push(line(`${key}a${i}`, `${from} H${start - 1}`)); out.push(<text key={`${key}w${i}`} className="dwhen" x={x1 + 6} y={yy - 7}>[{clip(a.when, 26)}]</text>); out.push(...a.lay.draw(start, yy - a.lay.mid)); const end = start + a.lay.w; out.push(line(`${key}b${i}`, flat ? `M${end},${yy} H${join - 1}` : `M${end},${yy} H${join + D - 8} Q${join + D},${yy} ${join + D},${yy + (up ? 8 : -8)} V${up ? m - D - 1 : m + D + 1}`)); });
    // Something else: back to the first diamond, over the top or through the free side.
    if (ch.again) { const t = y0 + 10; out.push(line(`${key}r`, `M${join + D * 2 - 4},${m - 4} L${join + D * 2 + 8},${m - 16} V${t + 8} Q${join + D * 2 + 8},${t} ${join + D * 2},${t} H${x - 4} Q${x - 12},${t} ${x - 12},${t + 8} V${m - 14} L${x + 3},${m - 4}`)); out.push(<text key={`${key}rt`} className="dwhen" x={x + w / 2} y={t - 4} textAnchor="middle">[something else]</text>); }
    return out; } };
}
const first = (s: FlowItem): string[] => (typeof s === 'string' ? [s] : s.choose.flatMap((a) => (a.then[0] ? first(a.then[0]) : [])));
const last = (s: FlowItem): string[] => (typeof s === 'string' ? [s] : s.choose.flatMap((a) => (a.then.length ? last(a.then.at(-1)!) : [])));

function Flow({ c, who }: { c: Ctx; who: string }) {
  const u = c.d.diagrams!.uml, f = u.flows.find((x) => x.who === who) ?? u.flows[0]; if (!f) return <div className="empty">No flow is known.</div>;
  const sure = (a: FlowItem, b: FlowItem) => (last(a).some((x) => first(b).some((y) => f.links.some((l) => l.from === x && l.to === y && l.sure === 'proven'))) ? 'proven' : 'guess');
  const open = (n: string) => c.go({ dir: `steps\u0001${n}`, sel: '' });
  const box = (n: string, x: number, y: number) => { const t = wrap(n, 21, 3); return <g key={n} className="dbox ref" tabIndex={0} role="button" aria-label={`${n}, opens its steps`} onClick={() => open(n)} onKeyDown={press(() => open(n))}><rect x={x} y={y} width={FW} height={FH} rx={4} /><path className="dtag" d={`M${x},${y + 17} H${x + 24} L${x + 32},${y + 9} V${y}`} /><text className="s" x={x + 7} y={y + 12}>ref</text>{t.map((l, i) => <text key={l} className="b" x={x + FW / 2 + 4} y={y + (t.length === 1 ? 38 : t.length === 2 ? 32 : 26) + i * 14} textAnchor="middle">{l}</text>)}<title>{`${n}\nClick to see its steps`}</title></g>; };
  const l = layFlow(f.steps, 'f', box, sure), left = 60, W = left + l.w + 96, H = l.h + 56, y = 34, m = y + l.mid, end = left + l.w, loops = typeof f.steps.at(-1) !== 'string' && (f.steps.at(-1) as Exclude<FlowItem, string>).again;
  return (
    <>
      <Stage w={W} h={H} label={`What ${f.who} can do, as a flow`}>
        <path className="dframe" d={`M2,2 H${W - 2} V${H - 2} H2 z`} /><path className="dtag" d={`M2,24 H${Math.min(W - 20, 40 + f.who.length * 8)} l10,-10 V2`} /><text className="b" x={10} y={18}><tspan className="dsd">sd</tspan> {f.who}</text>
        <circle className="ddot" cx={24} cy={m} r={8} />{line('start', `M32,${m} H${left - 1}`)}{l.draw(left, y)}
        {line('end', `M${end},${m} H${end + 62}`)}{loops ? <text className="dwhen" x={end + 14} y={m + 18}>[done]</text> : null}<circle className="dring" cx={end + 74} cy={m} r={11} /><circle className="ddot" cx={end + 74} cy={m} r={6} />
      </Stage>
      <p className="muted">{f.by === 'AI' ? 'The choices, the green words and the order come from the AI, which read the code: correct what is wrong.' : 'The order is not known, so the boxes stand side by side.'} Between two boxes, a solid arrow means that the code proves the order, because one page links to the next. A dashed arrow is a best guess. Click a box to see its steps.</p>
      {f.links.some((x) => x.file) ? <details><summary className="muted">Links between pages that prove a part of the order ({f.links.filter((x) => x.file).length})</summary><ul className="plist">{f.links.filter((x) => x.file).map((x) => <li key={`${x.from}${x.to}`}>{x.from} → {x.to} <Place c={c} file={x.file!} line={x.line!} /></li>)}</ul></details> : null}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ UML: steps of one feature
const LW = 158;
function Steps({ c, name }: { c: Ctx; name: string }) {
  const u = c.d.diagrams!.uml, names = Object.keys(u.steps), n = u.steps[name] ? name : names[0]!, s = u.steps[n]!, f = c.d.features?.find((x) => x.name === n), [on, setOn] = useState(-1);
  const x = (l: string) => s.lanes.indexOf(l) * LW + LW / 2 + 6, W = s.lanes.length * LW + 12, H = 74 + s.steps.length * 40 + 24, one = s.steps[on];
  const outside = new Set(c.d.diagrams!.c4.services.map((y) => y.name));
  return (
    <>
      <div className="pbar"><Pick label="Feature" value={n} list={names.map((y) => [y, y])} set={(v) => { setOn(-1); c.go({ dir: `steps\u0001${v}`, sel: '' }); }} /></div>
      {f?.what ? <p>{f.what}</p> : null}
      <Stage w={W} h={H} label={`${n}, step by step`}>
        {s.lanes.map((l, i) => <g key={l} className={`dbox ${i === 0 ? 'who' : outside.has(l) ? 'out' : l === 'Database' ? 'l2 data' : 'l1'} still`}><line className="dlife" x1={x(l)} x2={x(l)} y1={56} y2={H - 8} /><rect x={x(l) - LW / 2 + 8} y={8} width={LW - 16} height={48} rx={8} />{wrap(l, 18, 2).map((t, k, a) => <text key={t} className="b" x={x(l)} y={(a.length > 1 ? 28 : 36) + k * 15} textAnchor="middle">{t}</text>)}</g>)}
        {s.steps.map((t, i) => { const y = 90 + i * 40, a = x(t.from), b = x(t.to), self = a === b, pick = () => setOn(on === i ? -1 : i), room = self ? 30 : Math.max(29, Math.round((Math.abs(b - a) - 12) / 6.1)); return (
          <g key={i} className={`dstep${on === i ? ' on' : ''}`} tabIndex={0} role="button" aria-label={`${i + 1}. ${t.from} to ${t.to}: ${t.say}`} onClick={pick} onKeyDown={press(pick)}><rect className="dhit" x={Math.min(a, b) - 4} y={y - 22} width={Math.max(Math.abs(b - a), 90) + 8} height={34} /><text className="dsay" x={self ? a + 40 : (a + b) / 2} y={y - 7} textAnchor={self ? 'start' : 'middle'}>{clip(`${i + 1}. ${t.say[0]?.toUpperCase()}${t.say.slice(1)}`, room)}</text><path className={t.sure === 'proven' ? 'dline' : 'dline guess'} markerEnd={on === i ? 'url(#dheadon)' : 'url(#dhead)'} d={self ? `M${a},${y - 8} H${a + 30} V${y + 8} H${a + 3}` : `M${a},${y} H${b + (b > a ? -2 : 2)}`} /><title>{`${t.say}\n${t.file}, line ${t.line}`}</title></g>); })}
      </Stage>
      {one ? <div className="dinfo" aria-live="polite"><b>{on + 1}. {one.from} → {one.to}: {one.say}</b><p className="muted">{one.fn ? <>Function <code>{one.fn}</code>. </> : null}{one.tables ? `Tables: ${one.tables.join(', ')}. ` : null}In the code: <Place c={c} file={one.file} line={one.line} />{one.target && one.target !== one.file ? <>, which leads to <button className="plink src" onClick={() => c.go({ sel: one.target! })}>{one.target}</button></> : null}{one.sure === 'proven' ? '' : '. Best guess'}.</p></div> : null}
      <Legend>· read from top to bottom; the code can also take other ways, so the order is a best guess{s.not_drawn ? ` · ${plural(s.not_drawn, 'smaller step')} not drawn` : ''} · click a step to see its place in the code</Legend>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ UML: tables
const TW = 244, TC = 8;
function TableDrawing({ c }: { c: Ctx }) {
  const t = c.d.diagrams!.uml.tables, [sel, setSel] = useState(''), [query, setQuery] = useState('');
  const into = new Map(t.tables.map((x) => [x.name, t.links.filter((l) => l.to === x.name && l.from !== x.name).length])), busy = new Set([...into].filter(([, n]) => n > 6).map(([n]) => n));
  // Tables that are described in the same place stand in one column.
  const groups = new Map<string, typeof t.tables>(); for (const x of t.tables) { const k = x.file; groups.set(k, [...(groups.get(k) ?? []), x]); }
  const cols: { name: string; list: typeof t.tables }[][] = [[], [], [], []], high = [0, 0, 0, 0], rows = (x: (typeof t.tables)[number]) => { const keys = t.links.filter((l) => l.from === x.name && l.column).map((l) => l.column!), seen = new Set(keys); return { keys, rest: x.columns.filter((y) => !seen.has(y.name)).slice(0, Math.max(2, TC - keys.length)), more: Math.max(0, x.columns.filter((y) => !seen.has(y.name)).length - Math.max(2, TC - keys.length)) }; }, tall = (x: (typeof t.tables)[number]) => { const r = rows(x); return 34 + (r.keys.length + r.rest.length + (r.more ? 1 : 0)) * 17 + 10; };
  const many = t.tables.length > 80 && !query, keep = (x: string) => !query || x.toLowerCase().includes(query.toLowerCase()) || t.links.some((l) => (l.from === x && l.to.toLowerCase().includes(query.toLowerCase())) || (l.to === x && l.from.toLowerCase().includes(query.toLowerCase())));
  let list = [...groups].map(([name, l]) => ({ name, list: l.filter((x) => keep(x.name)) })).filter((g) => g.list.length); if (list.length < 4 || list.some((g) => g.list.length > 14)) { const flat = list.flatMap((g) => g.list), per = Math.ceil(flat.length / 4); list = [0, 1, 2, 3].map((i) => ({ name: '', list: flat.slice(i * per, (i + 1) * per) })).filter((g) => g.list.length); }
  if (many) { const top = [...t.tables].sort((a, b) => into.get(b.name)! - into.get(a.name)!).slice(0, 80); list = [0, 1, 2, 3].map((i) => ({ name: '', list: top.filter((_, k) => k % 4 === i) })); }
  for (const g of list.sort((a, b) => b.list.reduce((n, x) => n + tall(x), 0) - a.list.reduce((n, x) => n + tall(x), 0))) { const i = high.indexOf(Math.min(...high)); cols[i]!.push(g); high[i]! += g.list.reduce((n, x) => n + tall(x) + 18, 30); }
  const at = new Map<string, { x: number; y: number; h: number }>(), caps: [string, number, number][] = []; cols.forEach((col, i) => { let y = 12; for (const g of col) { if (g.name) { caps.push([g.name.split('/').slice(-2).join('/'), 10 + i * (TW + 62), y + 12]); y += 22; } for (const x of g.list) { at.set(x.name, { x: 10 + i * (TW + 62), y, h: tall(x) }); y += tall(x) + 18; } y += 10; } });
  const links = t.links.filter((l) => at.has(l.from) && at.has(l.to) && l.from !== l.to), mine = sel && at.has(sel) ? links.filter((l) => l.from === sel || l.to === sel) : links.filter((l) => !busy.has(l.to)), near = new Set(mine.flatMap((l) => [l.from, l.to])), W = 4 * (TW + 62) - 42, H = Math.max(120, ...[...at.values()].map((a) => a.y + a.h)) + 14, one = t.tables.find((x) => x.name === sel);
  return (
    <>
      <div className="pbar"><input type="search" aria-label="Find a table" placeholder="Find a table" value={query} onChange={(e) => { setQuery(e.target.value); setSel(''); }} /><span className="pnote">{plural(t.tables.length, 'table')}, {plural(t.links.length, 'link')} between them</span></div>
      <p className="muted">An arrow goes from the table that points to the table it points to.{busy.size ? ` Many tables point to ${[...busy].join(' and ')}: those arrows are drawn when you click a table.` : ''}{many ? ' Only the 80 most used tables are drawn: search for the others.' : ''}</p>
      <Stage w={W} h={H} label="The database tables and how they point to each other">
        {caps.map(([n, x, y]) => <text key={`${n}${x}${y}`} className="dcap" x={x} y={y}>{clip(n, 32)}</text>)}
        {mine.map((l) => { const a = at.get(l.from)!, b = at.get(l.to)!, r = rows(t.tables.find((x) => x.name === l.from)!), i = l.column ? r.keys.indexOf(l.column) : -1, y1 = a.y + (i < 0 ? 17 : 34 + i * 17 + 9), y2 = b.y + 17, right = b.x > a.x, same = a.x === b.x, x1 = same || right ? a.x + TW : a.x, x2 = same ? b.x + TW : right ? b.x : b.x + TW, off = same ? 34 : Math.max(24, Math.abs(x2 - x1) / 2); return <g key={`${l.from}${l.to}${l.column}`} className={sel ? 'dl on' : 'dl'}><path className={l.sure === 'proven' ? 'dline' : 'dline guess'} markerEnd={sel ? 'url(#dheadon)' : 'url(#dhead)'} d={`M${x1},${y1} C${x1 + (same || right ? off : -off)},${y1} ${x2 + (same || !right ? off : -off)},${y2} ${x2},${y2}`}><title>{`${l.from}${l.column ? `.${l.column}` : ''} points to ${l.to}`}</title></path></g>; })}
        {t.tables.filter((x) => at.has(x.name)).map((x) => { const a = at.get(x.name)!, r = rows(x), pick = () => setSel(sel === x.name ? '' : x.name); return (
          <g key={x.name} className={`dbox l4${sel === x.name ? ' sel' : ''}${sel && sel !== x.name && !near.has(x.name) ? ' dim' : ''}`} tabIndex={0} role="button" aria-label={`Table ${x.name}, ${plural(x.columns.length, 'column')}`} onClick={pick} onKeyDown={press(pick)}>
            <rect x={a.x} y={a.y} width={TW} height={a.h} rx={8} /><line className="drule" x1={a.x} x2={a.x + TW} y1={a.y + 27} y2={a.y + 27} /><text className="b" x={a.x + 10} y={a.y + 18}>{clip(x.name, 27)}</text>
            {r.keys.map((k, i) => <text key={k} className="m key" x={a.x + 10} y={a.y + 43 + i * 17}>{clip(`${k} → ${t.links.find((l) => l.from === x.name && l.column === k)!.to}`, 33)}</text>)}{r.rest.map((k, i) => <text key={k.name} className="m" x={a.x + 10} y={a.y + 43 + (r.keys.length + i) * 17}>{clip(k.name, 30)}</text>)}{r.more ? <text className="s" x={a.x + 10} y={a.y + 43 + (r.keys.length + r.rest.length) * 17}>and {r.more} more</text> : null}<title>{`${x.name}\n${x.columns.map((k) => k.name).join(', ')}`}</title>
          </g>); })}
      </Stage>
      {one ? <div className="dinfo" aria-live="polite"><b>{one.name}</b> <span className="muted">{plural(one.columns.length, 'column')}, described in</span> <Place c={c} file={one.file} line={one.line} />{mine.length ? <ul className="plist">{mine.map((l) => <li key={`${l.from}${l.to}${l.column}`}>{l.from}{l.column ? `.${l.column}` : ''} → {l.to} <span className="muted">{l.sure === 'proven' ? '' : 'best guess, '}</span><Place c={c} file={l.file} line={l.line} /></li>)}</ul> : <p className="muted">It points to no other table, and none points to it.</p>}<p className="muted">The page Tables shows which code uses it.</p></div> : null}
      <Legend>· click a table to see all its arrows</Legend>
    </>
  );
}

export function Uml({ c }: { c: Ctx }) {
  const { d, p, go } = c, u = d.diagrams?.uml, [kind = 'flow', what = ''] = p.dir.split('\u0001'); if (!u) return <div className="empty">The drawings are not made yet.</div>;
  const view = ['flow', 'steps', 'tables'].includes(kind) ? kind : 'flow', who = u.flows.some((f) => f.who === what) ? what : u.flows[0]?.who ?? '';
  return (
    <>
      <div className="dtabs" role="tablist" aria-label="UML drawings">{([['flow', 'Flows'], ['steps', 'Step by step'], ['tables', 'Tables']] as const).filter(([k]) => k !== 'tables' || u.tables.tables.length).map(([k, t]) => <button key={k} role="tab" aria-selected={view === k} className="dtab l2" onClick={() => go({ dir: k, sel: '' })}>{t}</button>)}</div>
      {view === 'flow' ? <><p className="muted">What each kind of person can do, from start to end. A diamond is a choice, and the green words say when each way is taken.</p><div className="pbar">{u.flows.map((f) => <button key={f.who} className="chip" aria-pressed={f.who === who} onClick={() => go({ dir: `flow\u0001${f.who}`, sel: '' })}>{f.who}</button>)}</div><Flow key={who} c={c} who={who} /></> : view === 'steps' ? <><p className="muted">What happens in the app when somebody uses one feature. Each column is a person or a part of the app.</p><Steps key={what} c={c} name={what} /></> : <TableDrawing c={c} />}
    </>
  );
}
