import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BoardEditor } from '../components/Board';
import { Countdown, allowSound, ring } from '../components/Countdown';
import { ErrorNote, Loading } from '../components/ui';
import { useTeacherLive } from '../components/useLive';

const MINUTES = [1, 2, 3, 5, 10, 15];
type Live = ReturnType<typeof useTeacherLive>;

/** What a teacher uses during class: a board, a timer and pairs. Students see each one on their phones. */
export function ClassTools() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const tool = params.get('tool');
  const live = useTeacherLive(id, 3000);
  const { data, error } = live;
  const base = `/classes/${id}/tools`;
  return (
    <main className={`teach tools ${tool === 'board' ? 'tools-board' : ''}`}>
      <header>{tool ? <Link to={base}>Class tools</Link> : <span />}<Link to={`/classes/${id}/teach`}>Back to class</Link></header>
      {!data ? (error ? <ErrorNote msg={error} /> : <Loading />)
        : !data.open ? <><h1>This class is finished</h1><p>You can use the board and the timer again in your next class.</p></>
        : tool === 'board' ? <BoardEditor sessionId={id} server={data.board} onServer={live.setBoard} />
        : tool === 'timer' ? <TimerTool live={live} />
        : tool === 'pairs' ? <PairsTool live={live} />
        : <>
          <h1>Class tools</h1>
          <p className="muted">Your students see these on their phones.</p>
          <nav className="tool-tiles" aria-label="Class tools">
            <Link className="t-prepare" to={`${base}?tool=board`}><svg viewBox="0 0 64 48" aria-hidden="true"><rect x="4" y="4" width="56" height="36" rx="5" fill="#fff" /><path d="M13 28c5-14 9-14 11-4s6 8 9 0 7-9 18-4" /></svg>Board</Link>
            <Link className="t-teach" to={`${base}?tool=timer`}><svg viewBox="0 0 64 48" aria-hidden="true"><circle cx="32" cy="27" r="18" fill="#fff" /><path d="M32 17v10l7 5M27 4h10M32 4v5" /></svg>Timer</Link>
            <Link className="t-students" to={`${base}?tool=pairs`}><svg viewBox="0 0 64 48" aria-hidden="true"><circle cx="21" cy="15" r="8" fill="#fff" /><circle cx="43" cy="15" r="8" fill="#fff" /><path d="M7 43c0-19 28-19 28 0M29 43c0-19 28-19 28 0" /></svg>Pairs</Link>
            <Link className="t-mark" to={`/classes/${id}/quiz`}><svg viewBox="0 0 64 48" aria-hidden="true"><path d="M10 5h44a5 5 0 015 5v20a5 5 0 01-5 5H34l-11 9v-9H10a5 5 0 01-5-5V10a5 5 0 015-5z" fill="#fff" /><path d="M26 15c1-7 13-6 12 1 0 4-6 4-6 8M32 29v.2" /></svg>Quiz</Link>
          </nav>
        </>}
      {data && error && <p className="muted" role="status">No connection. Trying again…</p>}
    </main>
  );
}

function useTool(live: Live, what: 'timer' | 'teams') {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = async (body: object) => { setBusy(true); setErr(null); try { await live.put(what, body); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return { put, err, busy };
}

function TimerTool({ live }: { live: Live }) {
  const { put, err, busy } = useTool(live, 'timer');
  const t = live.data!.timer;
  const act = (what: string) => { allowSound(); void put({ do: what }); };
  if (!t) return (
    <>
      <h1>How long?</h1>
      <div className="minutes">{MINUTES.map((m) => <button key={m} disabled={busy} onClick={() => { allowSound(); void put({ do: 'start', seconds: m * 60 }); }}><b>{m}</b>min</button>)}</div>
      <ErrorNote msg={err} />
      <p className="muted">It starts when you tap.</p>
    </>
  );
  return (
    <>
      <Countdown timer={t} onUp={ring} />
      <footer>
        <ErrorNote msg={err} />
        <div className="teach-two">
          <button className="btn" disabled={busy} onClick={() => act(t.running ? 'pause' : 'resume')}>{t.running ? 'Pause' : 'Carry on'}</button>
          <button className="btn" disabled={busy} onClick={() => act('add')}>Add 1 min</button>
        </div>
        <button className="btn primary wide" disabled={busy} onClick={() => act('stop')}>Stop the timer</button>
      </footer>
    </>
  );
}

function PairsTool({ live }: { live: Live }) {
  const { put, err, busy } = useTool(live, 'teams');
  const teams = live.data!.teams;
  return (
    <>
      <h1>{teams ? 'Who works together' : 'Make pairs'}</h1>
      {teams ? <ul className="team-list">{teams.map((t) => <li key={t.join()}>{t.join(' and ')}</li>)}</ul> : <p className="muted">Treoo mixes the students who are here today.</p>}
      <footer>
        <ErrorNote msg={err} />
        <div className="teach-two">
          {[2, 3, 4].map((n) => <button key={n} className="btn" disabled={busy} onClick={() => put({ size: n })}>{n === 2 ? 'Pairs' : n === 3 ? 'Threes' : 'Fours'}</button>)}
        </div>
        {teams && <button className="btn quiet wide" disabled={busy} onClick={() => put({ size: null })}>Hide from students</button>}
      </footer>
    </>
  );
}

/** The same board and timer on the projector. */
export function ClassScreen({ id, onClose }: { id: string; onClose: () => void }) {
  const live = useTeacherLive(id, 2000);
  const { data, error } = live;
  return (
    <div className="class-screen">
      <div className="row"><span>{data?.timer && <Countdown timer={data.timer} />}</span><button className="btn on" onClick={onClose}>Close</button></div>
      {!data ? (error ? <ErrorNote msg={error} /> : <Loading />) : data.open ? <BoardEditor sessionId={id} server={data.board} onServer={live.setBoard} /> : <p>This class is finished.</p>}
    </div>
  );
}
