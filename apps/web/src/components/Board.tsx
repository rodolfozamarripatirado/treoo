import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';

/** Coordinates go from 0 to 1000 on both sides, so every screen draws the same board. */
export type BoardItem = { id: string; c: number } & ({ p: number[] } | { t: string; y: number });
export interface BoardState { v: number; items?: BoardItem[] }

const COLOURS = [['Black', '#1b2340'], ['Blue', '#2346d8'], ['Red', '#c8322a']] as const;
const LINE = 92, TEXT = 66, LEFT = 40;
const FONT = `700 ${TEXT}px 'Atkinson Hyperlegible', system-ui, sans-serif`;

function paint(canvas: HTMLCanvasElement, items: BoardItem[], size: number) {
  if (canvas.width !== size) { canvas.width = size; canvas.height = size; }
  const g = canvas.getContext('2d')!;
  g.setTransform(size / 1000, 0, 0, size / 1000, 0, 0);
  g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 1000);
  g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = 9; g.font = FONT; g.textBaseline = 'middle';
  for (const it of items) {
    g.strokeStyle = g.fillStyle = COLOURS[it.c]?.[1] ?? COLOURS[0][1];
    if ('t' in it) { g.fillText(it.t, LEFT, it.y + LINE / 2, 1000 - LEFT * 2); continue; }
    const p = it.p;
    g.beginPath(); g.moveTo(p[0]!, p[1]!);
    if (p.length === 2) g.lineTo(p[0]! + 0.1, p[1]!);
    // Curves through the middle of each pair of points: a finger's line looks smooth.
    for (let i = 2; i < p.length - 2; i += 2) g.quadraticCurveTo(p[i]!, p[i + 1]!, (p[i]! + p[i + 2]!) / 2, (p[i + 1]! + p[i + 3]!) / 2);
    if (p.length > 2) g.lineTo(p[p.length - 2]!, p[p.length - 1]!);
    g.stroke();
  }
}

const wordsOn = (items: BoardItem[]) => items.flatMap((x) => ('t' in x ? [x] : [])).sort((a, b) => a.y - b.y).map((x) => x.t);

/** The board as a picture, to keep it with the class. */
export async function boardPng(items: BoardItem[]) {
  await document.fonts.load(FONT).catch(() => undefined);
  const c = document.createElement('canvas');
  paint(c, items, 1000);
  return c.toDataURL('image/png');
}

function useCanvas(items: BoardItem[]) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  const [, fontReady] = useState(false);
  useEffect(() => { void document.fonts.load(FONT).then(() => fontReady(true)).catch(() => undefined); }, []);
  useEffect(() => {
    const fit = () => ref.current && setSize(Math.round(ref.current.clientWidth * devicePixelRatio));
    fit();
    const ro = new ResizeObserver(fit); if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { if (ref.current && size) paint(ref.current, items, size); });
  return ref;
}

/** What students see. The words are also read out by a screen reader. */
export function BoardView({ items }: { items: BoardItem[] }) {
  const ref = useCanvas(items);
  const words = wordsOn(items);
  return <canvas ref={ref} className="live-board" role="img" aria-label={`Board. ${words.join('. ') || 'Drawing'}`} />;
}

/** Splits a sentence into the lines that fit on the board. */
function wrap(text: string) {
  const g = document.createElement('canvas').getContext('2d')!; g.font = FONT;
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && g.measureText(`${last} ${word}`).width <= 1000 - LEFT * 2) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
  }
  return lines;
}

/** The first height with room for these lines below or between what is already on the board. */
function freeRow(items: BoardItem[], rows: number) {
  const taken = items.map((x) => { if ('t' in x) return [x.y, x.y + LINE] as const; const ys = x.p.filter((_, i) => i % 2); return [Math.min(...ys), Math.max(...ys)] as const; });
  for (let y = 24; y + rows * LINE <= 1000; y += 12) if (taken.every(([a, b]) => b <= y || a >= y + rows * LINE)) return y;
  return null;
}

interface Op { add: BoardItem[]; remove: string[] }
const apply = (items: BoardItem[], op: Op) => { const gone = new Set(op.remove), kept = items.filter((x) => !gone.has(x.id)), have = new Set(kept.map((x) => x.id)); return [...kept, ...op.add.filter((x) => !have.has(x.id))]; };
const near = (it: BoardItem, x: number, y: number) => {
  if ('t' in it) return x < LEFT + it.t.length * 36 && y > it.y && y < it.y + LINE;
  for (let i = 0; i < it.p.length; i += 2) {
    const ax = it.p[i]!, ay = it.p[i + 1]!, bx = it.p[i + 2] ?? ax, by = it.p[i + 3] ?? ay, dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(ax + t * dx - x, ay + t * dy - y) < 32) return true;
  }
  return false;
};

/** The board the teacher writes on. Changes appear here at once and are sent in order; without signal they wait and go later. */
export function BoardEditor({ sessionId, server, onServer }: { sessionId: string; server: { v: number; items: BoardItem[] }; onServer: (b: { v: number; items: BoardItem[] }) => void }) {
  const [queue, setQueue] = useState<Op[]>([]);
  const [undo, setUndo] = useState<Op[]>([]);
  const [colour, setColour] = useState(0);
  const [erasing, setErasing] = useState(false);
  const [draft, setDraft] = useState<BoardItem | null>(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const line = useRef<number[] | null>(null);
  const rubbed = useRef<BoardItem[]>([]);
  const items = queue.reduce(apply, server.items);
  const ref = useCanvas(draft ? [...items, draft] : items);

  const send = queue[0];
  useEffect(() => {
    if (!send) return;
    let alive = true, timer: ReturnType<typeof setTimeout>;
    void api<BoardState>(`/live/${sessionId}/board`, { body: { v: server.v, ...send } })
      .then((b) => { if (!alive) return; onServer({ v: b.v, items: b.items ?? apply(server.items, send) }); setQueue((q) => q.slice(1)); setNote(null); })
      .catch((e: Error) => {
        if (!alive) return;
        const wait = !(e instanceof ApiError) || e.status === 0 || e.status >= 500;
        if (wait) { setNote('No connection. Keep writing: it will reach your students when it’s back.'); timer = setTimeout(() => setRetry((n) => n + 1), 2500); }
        else { setNote(e.message); setQueue((q) => q.slice(1)); setUndo((u) => u.filter((x) => !x.remove.some((id) => send.add.some((a) => a.id === id)))); }
      });
    return () => { alive = false; clearTimeout(timer); };
    // Sends one change at a time; the server's answer to this one does not send it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send, retry, sessionId]);

  const run = useCallback((op: Op, back: Op | null) => { setQueue((q) => [...q, op]); if (back) setUndo((u) => [...u.slice(-49), back]); }, []);
  const add = (list: BoardItem[]) => run({ add: list, remove: [] }, { add: [], remove: list.map((x) => x.id) });

  const at = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect(), n = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
    return [n(((e.clientX - r.left) / r.width) * 1000), n(((e.clientY - r.top) / r.height) * 1000)] as const;
  };
  const rub = (x: number, y: number) => {
    const hit = items.filter((it) => near(it, x, y) && !rubbed.current.some((r) => r.id === it.id));
    if (hit.length) { rubbed.current.push(...hit); setQueue((q) => [...q, { add: [], remove: hit.map((h) => h.id) }]); }
  };
  const down = (e: React.PointerEvent) => {
    if (!e.isPrimary || e.button > 0) return;
    ref.current!.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    line.current = [x, y];
    if (erasing) { rubbed.current = []; rub(x, y); } else setDraft({ id: 'draft', c: colour, p: [x, y] });
  };
  const move = (e: React.PointerEvent) => {
    const p = line.current;
    if (!p || !e.isPrimary) return;
    if (erasing) { rub(...at(e)); return; }
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const one of all.length ? all : [e.nativeEvent]) {
      const [x, y] = at(one);
      if (p.length < 3998 && Math.hypot(x - p[p.length - 2]!, y - p[p.length - 1]!) >= 5) p.push(x, y);
    }
    setDraft({ id: 'draft', c: colour, p: [...p] });
  };
  const up = () => {
    const p = line.current; line.current = null;
    if (!p) return;
    if (erasing) { const back = rubbed.current; rubbed.current = []; if (back.length) setUndo((u) => [...u.slice(-49), { add: back, remove: [] }]); return; }
    setDraft(null); add([{ id: crypto.randomUUID(), c: colour, p }]);
  };
  const write = () => {
    const lines = wrap(text);
    if (!lines[0]) return;
    const y = freeRow(items, lines.length);
    if (y === null) { setNote('There’s no room for that. Erase something or clear the board.'); return; }
    add(lines.map((t, i) => ({ id: crypto.randomUUID(), c: colour, t: t.slice(0, 120), y: y + i * LINE }))); setText(''); setNote(null);
  };

  return (
    <div className="board-edit">
      <canvas ref={ref} className="live-board" role="img" aria-label={`Board. ${wordsOn(items).join('. ') || 'Draw here with your finger, or write below'}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      <div className="board-side">
        <div className="board-pens">
          {COLOURS.map(([name, hex], i) => <button key={name} className="pen" style={{ '--pen': hex } as React.CSSProperties} aria-label={`${name} pen`} aria-pressed={!erasing && colour === i} onClick={() => { setColour(i); setErasing(false); }} />)}
          <button className="btn" aria-pressed={erasing} onClick={() => setErasing(!erasing)}>Erase</button>
          <button className="btn" disabled={!undo.length} onClick={() => { const op = undo[undo.length - 1]!; setUndo(undo.slice(0, -1)); run(op, null); }}>Undo</button>
        </div>
        <form className="board-write" onSubmit={(e) => { e.preventDefault(); write(); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} aria-label="Write on the board" placeholder="Type a word or sentence" autoComplete="off" enterKeyHint="done" />
          <button className="btn primary" disabled={!text.trim()}>Write</button>
        </form>
        <p className="muted" role="status">{note ?? 'Your students see this on their phones.'}</p>
        {items.length > 0 && <button className="btn quiet" onClick={() => run({ add: [], remove: items.map((x) => x.id) }, { add: items, remove: [] })}>Clear the board</button>}
      </div>
    </div>
  );
}
