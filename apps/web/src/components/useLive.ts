import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { BoardItem, BoardState } from './Board';
import type { TimerState } from './Countdown';

export interface FullBoard { v: number; items: BoardItem[] }
interface Shared { board: BoardState; timer: TimerState | null }
export interface TeacherLive extends Shared { open: boolean; teams: string[][] | null }
export interface StudentLive extends Shared { sessionId: string; group: string; team: string[] | null }
type WithBoard<T> = Omit<T, 'board'> & { board: FullBoard };

/** Asks again and again while the page is on screen. The board is only downloaded when it changed. */
function usePoll<T extends Shared & { sessionId?: string }>(ask: (v: number, sessionId?: string) => Promise<T | null>, everyMs: number) {
  const [data, setData] = useState<WithBoard<T> | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const board = useRef<FullBoard>({ v: -1, items: [] });
  const from = useRef<string | undefined>(undefined);
  const turn = useRef(0);
  const take = useCallback((d: T | null) => {
    if (!d) { board.current = { v: -1, items: [] }; setData(null); return; }
    if (d.sessionId !== from.current) { from.current = d.sessionId; board.current = { v: -1, items: [] }; }
    // An answer that left before a newer change must not bring the old board back.
    if (d.board.items && d.board.v >= board.current.v) board.current = { v: d.board.v, items: d.board.items };
    setData({ ...d, board: board.current });
  }, []);
  const setBoard = useCallback((b: FullBoard) => { if (b.v < board.current.v) return; board.current = b; setData((d) => d && { ...d, board: b }); }, []);
  /** A change made here wins over any question that was already on its way. */
  const change = useCallback(async (fn: () => Promise<T>) => { turn.current++; const d = await fn(); turn.current++; take(d); }, [take]);
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        const mine = turn.current;
        try { const d = await ask(board.current.v, from.current); if (alive && mine === turn.current) { take(d); setError(null); } } catch (e) { if (alive) setError((e as Error).message); }
      }
      if (alive) { clearTimeout(timer); timer = setTimeout(loop, everyMs); }
    };
    const seen = () => { if (document.visibilityState === 'visible') void loop(); };
    void loop(); document.addEventListener('visibilitychange', seen);
    return () => { alive = false; clearTimeout(timer); document.removeEventListener('visibilitychange', seen); };
  }, [ask, everyMs, take]);
  return { data, error, change, setBoard };
}

export function useTeacherLive(id: string, everyMs: number) {
  const live = usePoll<TeacherLive>(useCallback((v) => api<TeacherLive>(`/live/${id}?v=${v}`), [id]), everyMs);
  const { change } = live;
  const put = useCallback((what: 'timer' | 'teams', body: object) => change(() => api<TeacherLive>(`/live/${id}/${what}`, { method: 'PUT', body })), [change, id]);
  return { ...live, put };
}
const askMine = (v: number, sessionId?: string) => api<{ live: StudentLive | null }>(`/portal/live${sessionId ? `?v=${v}&sessionId=${sessionId}` : ''}`).then((r) => r.live);
export const useStudentLive = (everyMs: number) => usePoll<StudentLive>(askMine, everyMs);
