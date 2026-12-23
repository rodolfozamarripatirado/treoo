import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BoardView } from '../components/Board';
import { Countdown } from '../components/Countdown';
import { Treo } from '../components/Treo';
import { ErrorNote, Loading } from '../components/ui';
import { useStudentLive } from '../components/useLive';

/** What the teacher is showing in class. It changes by itself, so there is nothing to press. */
export function StudentLive() {
  const { data, error } = useStudentLive(2500);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  if (data === undefined) return error ? <ErrorNote msg={error} /> : <Loading />;
  if (!data) return (
    <div className="stack ready">
      <Treo mood="rest" />
      <h1>Nothing to see right now</h1>
      <p>When your teacher uses the board or the timer, it shows here.</p>
      <Link className="btn primary" to="/me">Home</Link>
    </div>
  );
  return (
    <div className="stack live">
      <h1>{data.group}</h1>
      {data.timer && <Countdown timer={data.timer} />}
      {data.team && <div className="next"><span><span>You’re working with</span><b>{data.team.join(' and ')}</b></span></div>}
      {data.board.items.length > 0 && <BoardView items={data.board.items} />}
      {error && <p className="muted" role="status">No connection. Trying again…</p>}
    </div>
  );
}
