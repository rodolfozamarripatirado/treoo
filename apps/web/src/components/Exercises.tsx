import { useState } from 'react';
import type { Exercise } from '../api';
import { ErrorNote } from './ui';

export type ExerciseDraft = { type: Exercise['type']; prompt: string; options?: string[] | null; correctAnswer?: number | boolean | string | string[][] | null; topic?: string | null; points?: number };
const TYPE_LABEL: Record<Exercise['type'], string> = { single_choice: 'Multiple choice', true_false: 'True or false', short_answer: 'Short answer', gap_fill: 'Fill the gaps' };
/** Teacher view of a gap-fill prompt: answers shown in brackets. */
export const showGaps = (p: string) => p.replace(/\{\{([^{}]+)\}\}/g, (_m, a: string) => `[${a.split('|').join(' / ')}]`);
export const maskGaps = (p: string) => p.replace(/\{\{[^{}]+\}\}/g, '_____');

export function ExerciseSummary({ e }: { e: ExerciseDraft }) {
  return (
    <div>
      <div className="muted small">{TYPE_LABEL[e.type]}{e.points ? `, ${e.points} pt${e.points > 1 ? 's' : ''}` : ''}</div>
      <div>{e.type === 'gap_fill' ? showGaps(e.prompt) : e.prompt}</div>
      {e.type === 'single_choice' && <ol type="a" style={{ margin: '4px 0 0', paddingLeft: 20 }}>{(e.options ?? []).map((o, i) => <li key={i} style={{ fontWeight: i === e.correctAnswer ? 700 : 400 }}>{o}{i === e.correctAnswer ? ' (correct)' : ''}</li>)}</ol>}
      {e.type === 'true_false' && <div className="small">Answer: <strong>{e.correctAnswer ? 'True' : 'False'}</strong></div>}
      {e.type === 'short_answer' && e.correctAnswer && <div className="small">Model answer: {String(e.correctAnswer)}</div>}
    </div>
  );
}

const BLANK = /_{2,}/g;
/** Teachers write ___ for a gap and its answers below; the {{answer|other}} notation stays inside. */
const openGaps = (p: string) => ({ text: p.replace(/\{\{[^{}]+\}\}/g, '_____'), answers: [...p.matchAll(/\{\{([^{}]+)\}\}/g)].map((m) => m[1]!.split('|').join(' / ')) });
const accepted = (a: string) => a.replace(/[{}]/g, '').split(/[/|]/).map((x) => x.trim()).filter(Boolean);
const closeGaps = (text: string, answers: string[]) => { let k = 0; return text.replace(BLANK, () => `{{${accepted(answers[k++] ?? '').join('|')}}}`); };

/** `simple` leaves out the type and points: enough to correct a question the AI wrote. */
export function ExerciseEditor({ initial, simple = false, onSave, onCancel }: { initial?: ExerciseDraft; simple?: boolean; onSave: (e: ExerciseDraft) => void | Promise<void>; onCancel: () => void }) {
  const [e, setE] = useState<ExerciseDraft>(initial ?? { type: 'single_choice', prompt: '', options: ['', '', ''], correctAnswer: 0, points: 1 });
  const [gaps, setGaps] = useState(() => openGaps(initial?.type === 'gap_fill' ? initial.prompt : ''));
  const [err, setErr] = useState<string | null>(null);
  const opts = e.options ?? ['', ''];
  const blanks = gaps.text.match(BLANK)?.length ?? 0;
  const save = () => {
    if (e.type === 'gap_fill') {
      if (!blanks) return setErr('Write ___ where the student has to fill in a word.');
      if (Array.from({ length: blanks }).some((_, i) => !accepted(gaps.answers[i] ?? '').length)) return setErr('Write the right answer for each gap.');
      setErr(null);
      return void onSave({ ...e, prompt: closeGaps(gaps.text, gaps.answers).trim() });
    }
    if (!e.prompt.trim()) return setErr('Write the question.');
    if (e.type === 'single_choice') {
      const right = typeof e.correctAnswer === 'number' ? opts[e.correctAnswer]?.trim() : '';
      if (!right) return setErr('Choose which option is right.');
      if (opts.filter((o) => o.trim()).length < 2) return setErr('Write at least two options.');
      setErr(null);
      // Empty options are dropped, so the right one may move up.
      return void onSave({ ...e, options: opts.map((o) => o.trim()).filter(Boolean), correctAnswer: opts.slice(0, e.correctAnswer as number).filter((o) => o.trim()).length });
    }
    setErr(null);
    void onSave(e);
  };
  return (
    <div className="stack" style={simple ? undefined : { borderTop: '1px solid var(--rule)', paddingTop: 12 }}>
      {!simple && <div className="grid-2">
        <label className="field">Type
          <select value={e.type} onChange={(x) => {
            const type = x.target.value as Exercise['type'];
            if (type === 'gap_fill') setGaps({ text: e.prompt, answers: [] });
            setE({ ...e, type, prompt: e.type === 'gap_fill' ? gaps.text : e.prompt, correctAnswer: type === 'single_choice' ? 0 : type === 'true_false' ? true : null, options: type === 'single_choice' ? opts : null });
          }}>
            {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field">Points<input type="number" min={1} max={100} value={e.points ?? 1} onChange={(x) => setE({ ...e, points: Math.max(1, Number(x.target.value) || 1) })} /></label>
      </div>}
      {e.type === 'gap_fill' ? <>
        <label className="field">What students see <span className="hint">___ is the gap. End with the base word in brackets, so only one answer fits.</span>
          <textarea rows={2} maxLength={1000} value={gaps.text} placeholder="She ___ to Paris last summer. (go)" onChange={(x) => setGaps({ ...gaps, text: x.target.value })} />
        </label>
        {Array.from({ length: blanks }, (_, i) => (
          <label key={i} className="field">{blanks > 1 ? `Right answer for gap ${i + 1}` : 'Right answer'} {i === 0 && <span className="hint">If two are right, write both: did not go / didn’t go</span>}
            <input value={gaps.answers[i] ?? ''} autoCapitalize="none" onChange={(x) => setGaps({ ...gaps, answers: Array.from({ length: Math.max(blanks, gaps.answers.length) }, (_v, j) => (j === i ? x.target.value : gaps.answers[j] ?? '')) })} />
          </label>
        ))}
      </> : <label className="field">Question<textarea rows={2} maxLength={1000} value={e.prompt} onChange={(x) => setE({ ...e, prompt: x.target.value })} /></label>}
      {e.type === 'single_choice' && (
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small" style={{ fontWeight: 700, marginBottom: 6 }}>Tap the circle of the right answer</legend>
          {opts.map((o, i) => (
            <div key={i} className="row option-row">
              <label><input type="radio" name="correct" checked={e.correctAnswer === i} onChange={() => setE({ ...e, correctAnswer: i })} aria-label={`Option ${i + 1} is correct`} /></label>
              <input value={o} maxLength={300} onChange={(x) => setE({ ...e, options: opts.map((p, j) => (j === i ? x.target.value : p)) })} aria-label={`Option ${i + 1}`} />
              {opts.length > 2 && <button type="button" className="btn quiet" aria-label={`Remove option ${i + 1}`} onClick={() => { const c = e.correctAnswer as number | null; setE({ ...e, options: opts.filter((_, j) => j !== i), correctAnswer: c === i || c == null ? null : c > i ? c - 1 : c }); }}>Remove</button>}
            </div>
          ))}
          {opts.length < 6 && <button type="button" className="btn quiet" style={{ justifySelf: 'start' }} onClick={() => setE({ ...e, options: [...opts, ''] })}>Add option</button>}
        </fieldset>
      )}
      {e.type === 'true_false' && (
        <div className="row" role="radiogroup" aria-label="Correct answer">
          <label className="check"><input type="radio" checked={e.correctAnswer === true} onChange={() => setE({ ...e, correctAnswer: true })} />True</label>
          <label className="check"><input type="radio" checked={e.correctAnswer === false} onChange={() => setE({ ...e, correctAnswer: false })} />False</label>
        </div>
      )}
      {e.type === 'short_answer' && <label className="field">Model answer <span className="hint">Optional. You mark short answers yourself.</span><input value={String(e.correctAnswer ?? '')} onChange={(x) => setE({ ...e, correctAnswer: x.target.value })} /></label>}
      <ErrorNote msg={err} />
      <div className="row"><button type="button" className="btn primary" onClick={save}>{simple ? 'Done' : 'Save exercise'}</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </div>
  );
}

export type Checked = ExerciseDraft & { keep: boolean };
const GAP = /(\{\{[^{}]+\}\})/;

/** Questions the AI wrote, with their answers marked: the teacher corrects or removes them before anyone gets them. */
export function QuestionCheck({ items, onChange, editing, onEditing }: { items: Checked[]; onChange: (items: Checked[]) => void; editing: number | null; onEditing: (i: number | null) => void }) {
  const put = (i: number, patch: Partial<Checked>) => onChange(items.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  return (
    <ol className="question-check">
      {items.map((x, i) => !x.keep ? (
        <li key={i} className="removed"><span className="muted">Question {i + 1} removed</span><button type="button" className="btn quiet" aria-label={`Put question ${i + 1} back`} onClick={() => put(i, { keep: true })}>Put it back</button></li>
      ) : editing === i ? (
        <li key={i}><ExerciseEditor simple initial={x} onCancel={() => onEditing(null)} onSave={(e) => { put(i, e); onEditing(null); }} /></li>
      ) : (
        <li key={i}>
          <p>{i + 1}. {x.type === 'gap_fill' ? x.prompt.split(GAP).map((part, k) => GAP.test(part) ? <mark key={k}>{part.slice(2, -2).split('|').join(' / ')}</mark> : part) : x.prompt}</p>
          {x.type === 'single_choice' && <ul>{(x.options ?? []).map((o, k) => <li key={k}>{k === x.correctAnswer ? <mark>{o}</mark> : o}</li>)}</ul>}
          {x.type === 'true_false' && <p><mark>{x.correctAnswer ? 'True' : 'False'}</mark></p>}
          {x.type === 'short_answer' && <p className="muted">{x.correctAnswer ? `Model answer: ${String(x.correctAnswer)}` : 'You mark this one.'}</p>}
          {x.type === 'gap_fill' && !/\([^()]+\)/.test(x.prompt) && <p className="small"><strong>No base word in brackets.</strong> More than one word may fit.</p>}
          <div className="row">
            <button type="button" className="btn" disabled={editing !== null} aria-label={`Change question ${i + 1}`} onClick={() => onEditing(i)}>Change</button>
            <button type="button" className="btn quiet" disabled={editing !== null} aria-label={`Remove question ${i + 1}`} onClick={() => put(i, { keep: false })}>Remove</button>
          </div>
        </li>
      ))}
    </ol>
  );
}
