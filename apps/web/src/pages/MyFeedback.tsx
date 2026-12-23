import { api, fmtDate } from '../api';
import { ErrorNote, Loading } from '../components/ui';
import { useLoad } from '../session';

interface AboutMe {
  feedback: { students: number; minimum: number; average: number | null; answers: number | null; comments: string[] };
  observations: { id: string; observedOn: string; observerName: string; groupName: string | null; strengths: string | null; nextSteps: string | null }[];
}

/** The teacher's own results: what students think, without names, and the class visits the academy shared. */
export function MyFeedback() {
  const { data, error } = useLoad(() => api<AboutMe>('/teacher-feedback/about-me'), []);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const f = data.feedback;
  return (
    <div className="phone">
      <h1>{f.average == null ? 'My feedback' : `Your students give you ${f.average} of 5`}</h1>
      <p className="muted">{f.average == null ? `You’ll see what your students think once ${f.minimum} of them have answered. So far: ${f.students}.` : `From ${f.answers} answers. You never see who wrote what.`}</p>
      {f.comments.length > 0 && <section><h2>What they say</h2>{f.comments.map((c, i) => <blockquote key={i} className="answer">{c}</blockquote>)}</section>}
      <section>
        <h2>Class visits</h2>
        {data.observations.length === 0 ? <p className="muted">Your academy has not shared any yet.</p> : data.observations.map((o) => (
          <div key={o.id} className="sheet stack" style={{ marginBottom: 12 }}>
            <p className="muted small" style={{ margin: 0 }}>{[fmtDate(o.observedOn), o.groupName, o.observerName].filter(Boolean).join(', ')}</p>
            {o.strengths && <p style={{ margin: 0 }}><strong>Going well:</strong> {o.strengths}</p>}
            {o.nextSteps && <p style={{ margin: 0 }}><strong>Try next:</strong> {o.nextSteps}</p>}
          </div>
        ))}
      </section>
    </div>
  );
}
