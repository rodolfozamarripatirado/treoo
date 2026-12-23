import { useCallback, useEffect, useRef, useState } from 'react';

/** Asks the server again every few seconds while the screen is in use. `null` for `ms` stops asking. */
export function usePoll<T>(fn: () => Promise<T>, ms: number | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);
  const ask = useRef(fn);
  ask.current = fn;
  /** Shows what an action returned. Answers asked for before it are old and get dropped. */
  const put = useCallback((d: T) => { turn.current++; setData(d); setError(null); }, []);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    try { const d = await ask.current(); if (mine === turn.current) { setData(d); setError(null); } }
    catch (e) { if (mine === turn.current) setError((e as Error).message); }
  }, []);
  useEffect(() => {
    if (ms === null) return;
    let timer = 0, off = false;
    const loop = async () => { if (document.visibilityState === 'visible') await reload(); if (!off) timer = window.setTimeout(loop, ms); };
    const back = () => { if (document.visibilityState === 'visible') void reload(); };
    void loop();
    document.addEventListener('visibilitychange', back);
    return () => { off = true; turn.current++; clearTimeout(timer); document.removeEventListener('visibilitychange', back); };
  }, [ms, reload]);
  return { data, error, put, reload };
}
