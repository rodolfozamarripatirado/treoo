import { useMemo, useState } from 'react';
import { api } from '../api';
import { ErrorNote, Loading } from '../components/ui';
import { useLoad } from '../session';

interface Card { id: string; term: string; partOfSpeech: string | null; meaning: string | null; example: string | null; lessonTitle: string; topic: string | null; box: number; due: boolean }

const Boxes = ({ n }: { n: number }) => <span className="boxes" aria-label={`Strength ${n} of 5`}>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>;

/** Vocabulary Lab: words from published classes, reviewed with spaced repetition (Leitner boxes). */
export function VocabLab() {
  const { data, error, setData } = useLoad(() => api<Card[]>('/portal/vocab'), []);
  const [flipped, setFlipped] = useState(false);
  const [done, setDone] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const queue = useMemo(() => (data ?? []).filter((c) => c.due), [data]);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const card = queue[0];

  const answer = async (result: 'known' | 'again') => {
    if (!card) return;
    setErr(null);
    try {
      const r = await api<{ box: number }>(`/portal/vocab/${card.id}/review`, { body: { result } });
      setData(data.map((c) => (c.id === card.id ? { ...c, box: r.box, due: false } : c)));
      setDone(done + 1); setFlipped(false);
    } catch (e) { setErr((e as Error).message); }
  };

  return (
    <>
      <h1>Vocabulary</h1>
      <ErrorNote msg={err} />
      {data.length === 0 ? <div className="empty"><p>No words yet. New words from your classes will show here.</p></div> : (
        <section className="stack" style={{ maxWidth: 620, marginBottom: 28 }}>
          {card ? (<>
            <p className="muted" style={{ margin: 0 }}>{queue.length} {queue.length === 1 ? 'word' : 'words'} to review{done ? `, ${done} done` : ''}</p>
            <button className="flashcard" onClick={() => setFlipped(!flipped)} aria-label={flipped ? 'Hide meaning' : 'Show meaning'}>
              <div>
                <div className="term">{card.term}</div>
                {card.partOfSpeech && <div className="small" style={{ opacity: .7 }}>{card.partOfSpeech}</div>}
                {flipped ? (<>{card.meaning && <div className="meaning">{card.meaning}</div>}{card.example && <div className="example">{card.example}</div>}</>)
                  : <div className="small" style={{ marginTop: 14, opacity: .7 }}>Do you know it?</div>}
              </div>
            </button>
            {flipped ? <div className="halves">
              <button className="btn primary" onClick={() => answer('known')}>I knew it</button>
              <button className="btn" onClick={() => answer('again')}>Not yet</button>
            </div> : <button className="btn primary wide" onClick={() => setFlipped(true)}>Show the meaning</button>}
          </>) : <div className="notice info"><p>All done for today. Come back tomorrow for more words.</p></div>}
        </section>
      )}
      {data.length > 0 && (<>
        <details><summary className="summary-head">All my words</summary><div className="word-list">
          {data.map((c) => <div key={c.id}><div className="row" style={{ justifyContent: 'space-between' }}><strong>{c.term}</strong><Boxes n={c.box} /></div><div className="small">{c.meaning}</div><div className="muted small">{c.lessonTitle}</div></div>)}
        </div></details>
      </>)}
    </>
  );
}
