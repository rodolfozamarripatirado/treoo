import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api, fmtDate, saveWithRetry, today, type Group, type Lesson } from '../api';
import { AskField } from '../components/Ask';
import { TreoSays } from '../components/Treo';
import { AiPill, ErrorNote, Loading } from '../components/ui';
import { CLASS_STEPS, isFiveSteps } from '../components/Steps';
import { useLoad, useMyGroups, useSession } from '../session';
import { splitNotes } from './CloseClass';
import { classMinutes } from './TeacherHome';

interface Topic { id: string; title: string; objective: string | null; taught: { lastTaught: string; classes: number } | null }
interface Coverage { level: string | null; units: { id: string; title: string; topics: Topic[] }[]; taught: number; total: number }
interface SessionRow { id: string; scheduledOn: string; startTime: string | null; endTime: string | null; status: string; lessonId: string | null; publishedAt: string | null; topic: string | null }
interface Step { title: string; instructions: string; minutes: number }
interface PlanBody { goalCheck: string; steps: Step[] }
interface Draft { plan: PlanBody; origin: string | null; lessonId: string | null; revision: number | null; topic: string; goal: string; saved: boolean }
interface PlanReply { reply: string; plan: PlanBody | null; totalMinutes: number; origin: string }

const FREE = 'free';
const QUICK = ['Easier', 'Harder', 'Shorter'];
const blank = (): PlanBody => ({ goalCheck: '', steps: CLASS_STEPS.map(() => ({ title: '', instructions: '', minutes: 10 })) });
const fromLesson = (l: Lesson): Draft => ({
  plan: { goalCheck: l.teacherGuide?.goalCheck ?? '', steps: l.activities.map((a) => ({ title: a.title ?? '', instructions: a.instructions ?? '', minutes: a.durationMinutes ?? 10 })) },
  origin: l.aiOrigin, lessonId: l.id, revision: l.revision, topic: l.topic ?? l.title, goal: l.objective ?? '', saved: true,
});
// Unsaved work survives a phone call or a tab change; it is dropped once saved.
const store = {
  read: (k: string): Draft | null => { try { return JSON.parse(sessionStorage.getItem(k) ?? 'null'); } catch { return null; } },
  write: (k: string, d: Draft | null) => { try { if (d && !d.saved) sessionStorage.setItem(k, JSON.stringify(d)); else sessionStorage.removeItem(k); } catch { /* storage may be full or blocked */ } },
};
const same2 = (a: string | null, b: string) => a?.toLowerCase() === b.toLowerCase();
const slot = (s: SessionRow) => [fmtDate(s.scheduledOn), s.startTime?.slice(0, 5)].filter(Boolean).join(', ');

/** Prepare a class from its goal: pick the topic of the course, see the goal, get five steps, change them by saying so. */
export function Plan() {
  const { me } = useSession();
  const [params, setParams] = useSearchParams();
  const groups = useMyGroups();
  const groupId = params.get('group') ?? groups.data?.[0]?.id ?? '';
  const setGroup = (id: string) => setParams({ group: id }, { replace: true });
  if (groups.error) return <ErrorNote msg={groups.error} />;
  if (!groups.data) return <Loading />;
  if (!groupId) return <div className="phone"><h1>Prepare</h1><div className="empty"><p>You have no groups yet. {me?.active?.role === 'admin' ? 'Create one to plan its classes.' : 'Your academy administrator can assign you one.'}</p><Link className="btn" to="/prepare">Lessons and material</Link></div></div>;
  return (
    <div className="phone plan">
      <PlanGroup key={groupId} groupId={groupId} groups={groups.data} onGroup={setGroup} />
    </div>
  );
}

function PlanGroup({ groupId, groups, onGroup }: { groupId: string; groups: Group[]; onGroup: (id: string) => void }) {
  const group = groups.find((g) => g.id === groupId);
  const level = group?.level ?? null;
  const { me } = useSession();
  const [params, setParams] = useSearchParams();
  const classParam = params.get('class');
  const about = params.get('about')?.trim().replace(/^[a-z]/, (x) => x.toUpperCase()) || null;
  // What the teacher asked for on the start page. It is used once, for the class this page opened on.
  const asked1 = useRef((useLocation().state as { ask?: string } | null)?.ask ?? null);
  const auto = useRef(true);
  const takeAuto = () => { if (!auto.current) return null; auto.current = false; return { request: asked1.current }; };
  const base = useLoad(async () => {
    const [cov, sessions, lessons, ai, lastClass] = await Promise.all([
      api<Coverage>(`/curriculum/coverage?groupId=${groupId}`),
      api<SessionRow[]>(`/sessions?groupId=${groupId}&from=${today()}`),
      api<{ id: string; curriculumTopicId: string | null; ownerId: string; updatedAt: string }[]>('/lessons'),
      api<{ mode: string; available: boolean }>('/ai/status').catch(() => ({ mode: 'manual', available: false })),
      api<{ last: { privateNotes: string | null } | null }>(`/assistant/last-class?groupId=${groupId}`),
    ]);
    const upcoming = sessions.filter((s) => s.status === 'planned' && !s.publishedAt)
      .sort((a, b) => `${a.scheduledOn.slice(0, 10)}${a.startTime ?? ''}`.localeCompare(`${b.scheduledOn.slice(0, 10)}${b.startTime ?? ''}`));
    // A class that already has a lesson opens on that lesson, whatever its topic.
    const linkedId = upcoming.find((s) => s.id === classParam)?.lessonId;
    const classLesson = linkedId ? await api<Lesson>(`/lessons/${linkedId}`).catch(() => null) : null;
    return { cov, upcoming, lessons: lessons.filter((l) => l.ownerId === me?.user.id), ai, classLesson, left: splitNotes(lastClass.last?.privateNotes ?? null).next };
  }, [groupId, classParam]);
  const d = base.data;
  const topics = useMemo(() => d?.cov.units.flatMap((u) => u.topics.map((t) => ({ ...t, unit: u.title }))) ?? [], [d]);
  const forClass = d?.upcoming.find((s) => s.id === classParam) ?? null;
  if (base.error) return <ErrorNote msg={base.error} />;
  if (!d) return <Loading />;

  const same = (t: Topic) => { const a = t.title.toLowerCase(), b = about?.toLowerCase() ?? ''; return !!b && (a.includes(b) || b.includes(a)); };
  const asked = params.get('topic') ?? (about ? topics.find(same)?.id ?? FREE : null);
  // A topic of the teacher's own is found again through the class it was saved for.
  const ownTopic = asked === FREE && !!d.classLesson && !d.classLesson.curriculumTopicId && (!about || same2(d.classLesson.topic, about));
  const linked = (!asked || ownTopic) && forClass?.lessonId && d.classLesson?.id === forClass.lessonId ? d.classLesson : null;
  // The next topic is the first one neither taught nor already planned for an upcoming class.
  const planned = new Set(d.lessons.filter((l) => d.upcoming.some((s) => s.lessonId === l.id)).map((l) => l.curriculumTopicId));
  const next = topics.find((t) => !t.taught && !planned.has(t.id)) ?? topics.find((t) => !t.taught) ?? topics[0];
  const topicId = asked ?? (linked ? linked.curriculumTopicId ?? FREE : next?.id ?? FREE);
  const topic = topics.find((t) => t.id === topicId) ?? null;
  const lessonId = linked?.id ?? (topic ? [...d.lessons].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).find((l) => l.curriculumTopicId === topic.id)?.id : undefined) ?? null;
  const go = (id: string) => setParams((p) => { const q = new URLSearchParams(p); q.set('group', groupId); q.set('topic', id); q.delete('about'); return q; }, { replace: true });

  const picker = (
    <section className="stack">
      {groups.length > 1 && <label className="field">Group<select value={groupId} onChange={(e) => onGroup(e.target.value)}>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
      {topics.length > 0 ? (
        <>
          <p className="small muted" style={{ margin: 0 }}>{d.cov.level} course: {d.cov.taught} of {d.cov.total} topics taught</p>
          <Topics topics={topics} selected={topicId} onPick={go} />
          <p style={{ margin: 0 }}><strong>{topic?.title ?? linked?.topic ?? 'Your own topic'}</strong>{topic?.taught ? `, taught on ${fmtDate(topic.taught.lastTaught)}` : topic && topic.id === next?.id ? ', next in the course' : ''}</p>
          {topicId === FREE ? next && <button className="btn" onClick={() => go(next.id)}>Back to the course</button> : <button className="btn" onClick={() => go(FREE)}>Teach something else</button>}
        </>
      ) : <p className="small muted" style={{ margin: 0 }}>{level ? `There is no course plan for ${level} yet.` : 'This group has no level yet.'} You can still plan a class by its goal.</p>}
    </section>
  );
  return (
    <PlanClass key={`${topicId}:${forClass?.id ?? ''}:${topicId === FREE ? about ?? '' : ''}`} storeKey={`treoo-plan:${me?.user.id}:${groupId}:${topicId}`} topic={topic} about={topicId === FREE ? about : null} lessonId={lessonId} level={level ?? d.cov.level}
      heading={[group?.name, forClass && slot(forClass)].filter(Boolean).join('. ')} picker={picker} left={d.left} takeAuto={takeAuto}
      upcoming={d.upcoming} classId={forClass?.id ?? null} ai={d.ai} onSaved={() => { if (topicId === FREE) setParams((p) => new URLSearchParams(p), { replace: true }); else go(topicId); base.reload(); }} />
  );
}

function Topics({ topics, selected, onPick }: { topics: Topic[]; selected: string; onPick: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const b = box.current, el = b?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (b && el) b.scrollLeft = el.offsetLeft - b.clientWidth / 2;
  }, [selected]);
  const n = topics.length;
  return (
    <div className="topic-stairs" role="group" aria-label="Topics of the course" ref={box}>
      {topics.map((t, i) => (
        <button key={t.id} aria-pressed={t.id === selected} className={t.taught ? 'done' : ''} aria-label={`${i + 1}. ${t.title}${t.taught ? ', taught' : ''}`} onClick={() => onPick(t.id)} style={{ paddingTop: n > 1 ? ((n - 1 - i) / (n - 1)) * 44 : 22 }}>
          <i />{t.taught ? '✓' : i + 1}
        </button>
      ))}
    </div>
  );
}

function PlanClass({ storeKey, topic, about, lessonId, level, heading, picker, left, takeAuto, upcoming, classId, ai, onSaved }: {
  storeKey: string; topic: Topic | null; about: string | null; heading: string; picker: ReactNode; left: string; takeAuto: () => { request: string | null } | null; lessonId: string | null; level: string | null; upcoming: SessionRow[]; classId: string | null; ai: { mode: string; available: boolean }; onSaved: () => void;
}) {
  const lesson = useLoad(() => (lessonId ? api<Lesson>(`/lessons/${lessonId}`) : Promise.resolve(null)), [lessonId]);
  const existing = lesson.data;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [free, setFree] = useState({ topic: about ?? '', goal: topic?.objective ?? '' });
  const [open, setOpen] = useState(-1);
  const [busy, setBusy] = useState<'ai' | 'save' | null>(null);
  const [tip, setTip] = useState<string | null>(null);
  const [prev, setPrev] = useState<{ draft: Draft; minutes: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // The answer appears at the top, away from the button that asked for it.
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => { if (tip || err) said.current?.scrollIntoView({ block: 'center' }); }, [tip, err]);

  const [target, setTarget] = useState(classId ?? upcoming.find((s) => lessonId && s.lessonId === lessonId)?.id ?? upcoming.find((s) => !s.lessonId)?.id ?? '');
  const session = upcoming.find((s) => s.id === target) ?? null;
  const [length, setLength] = useState(() => (session && classMinutes(session)) || (upcoming[0] && classMinutes(upcoming[0])) || 60);
  const ready = !lessonId || !!existing || !!lesson.error;

  // Without a class on the calendar, a class is as long as its plan.
  const fit = (d: Draft) => { if (!session || !classMinutes(session)) setLength(Math.max(20, d.plan.steps.reduce((a, s) => a + s.minutes, 0))); };
  useEffect(() => {
    if (!ready) return;
    const kept = store.read(storeKey);
    if (kept && (!about || kept.topic === about) && (kept.lessonId ? kept.lessonId === existing?.id && kept.revision === existing.revision : true)) { setDraft(kept); fit(kept); setFree({ topic: kept.topic, goal: kept.goal }); setTip('Your unsaved changes are still here.'); return; }
    if (existing && isFiveSteps(existing.activities)) { const x = fromLesson(existing); setDraft(x); fit(x); setFree({ topic: x.topic, goal: x.goal }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, existing]);
  // Opening the page brings a finished proposal; a class that already has a plan only changes if the teacher asked.
  const opened = useRef(false);
  useEffect(() => {
    if (!ready || opened.current || !title || !ai.available) return;
    const kept = store.read(storeKey), has = !!existing;
    if (has && !draft) return;
    opened.current = true;
    const a = takeAuto();
    if (!a || locked || (has || kept ? !a.request : false)) return;
    void askAi(a.request);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, draft]);

  const change = (d: Draft) => { const n = { ...d, saved: false }; setDraft(n); store.write(storeKey, n); setDoneFor(null); };
  const setStep = (i: number, s: Partial<Step>) => draft && change({ ...draft, plan: { ...draft.plan, steps: draft.plan.steps.map((x, j) => (j === i ? { ...x, ...s } : x)) } });
  const title = topic?.title ?? (free.topic.trim() || draft?.topic || '');
  const goal = free.goal.trim();
  const locked = !!existing && existing.canEdit === false;
  const start = (plan: PlanBody, origin: string | null) => change({ plan, origin, lessonId: draft?.lessonId ?? null, revision: draft?.revision ?? null, topic: title, goal, saved: false });

  const askAi = async (request: string | null) => {
    if (busy) return;
    if (!title) { setErr('Write what the class is about first.'); return; }
    setBusy('ai'); setErr(null); setTip(null); setPrev(null);
    try {
      const r = await api<PlanReply>('/ai/class-plan', { body: { topic: title, goal: goal || null, level, totalMinutes: length, request, current: draft?.plan.steps.every((s) => s.title.trim()) ? draft.plan : null } });
      if (!alive.current) return;
      if (r.plan) { if (draft) setPrev({ draft, minutes: length }); start(r.plan, r.origin); setLength(r.totalMinutes); }
      setTip(r.reply);
    } catch (e) { if (alive.current) setErr((e as Error).message); } finally { if (alive.current) setBusy(null); }
  };

  const save = async (): Promise<boolean> => {
    if (!draft || busy) return false;
    const empty = draft.plan.steps.findIndex((s) => !s.title.trim());
    if (!title) { setErr('Write what the class is about first.'); return false; }
    if (empty >= 0) { setErr(`Give the ${CLASS_STEPS[empty]} step an activity first.`); setOpen(empty); return false; }
    setBusy('save'); setErr(null);
    try {
      const old = existing && existing.id === draft.lessonId ? existing : null;
      let saved = old && draft.saved && draft.goal === goal ? old : null;
      if (!saved) {
        const guide = old?.teacherGuide ?? { overview: '', preparation: [], boardPlan: '', keyQuestions: [], anticipatedDifficulties: [], homework: '' };
        const body = {
          title: old?.title ?? title, topic: old?.topic ?? title, level: old?.level ?? level, objective: goal || null, methodology: old?.methodology ?? null, notes: old?.notes ?? null,
          teacherGuide: { ...guide, goalCheck: draft.plan.goalCheck.trim() }, status: 'ready', materialId: old?.materialId ?? null, curriculumTopicId: topic?.id ?? old?.curriculumTopicId ?? null,
          activities: draft.plan.steps.map((s, i) => ({ kind: CLASS_STEPS[i], title: s.title, instructions: s.instructions || null, durationMinutes: s.minutes })),
        };
        saved = old ? await saveWithRetry<Lesson>(`/lessons/${old.id}`, 'PUT', { ...body, expectedRevision: draft.revision })
          : await saveWithRetry<Lesson>('/lessons', 'POST', { ...body, aiOrigin: draft.origin });
        store.write(storeKey, null);
        setDraft(fromLesson(saved)); lesson.setData(saved);
      }
      if (session && session.lessonId !== saved.id) {
        const s = await api<SessionRow & { roomId: string | null }>(`/sessions/${session.id}`);
        // The time does not change here, so a clash the teacher already accepted is not asked again.
        await api(`/sessions/${session.id}`, { method: 'PUT', body: { scheduledOn: s.scheduledOn.slice(0, 10), topic: s.topic ?? title, lessonId: saved.id, startTime: s.startTime?.slice(0, 5) ?? null, endTime: s.endTime?.slice(0, 5) ?? null, roomId: s.roomId, confirmClash: true } });
      }
      if (!alive.current) return false;
      setPrev(null); setTip(null); setOpen(-1); setDoneFor(session ? slot(session) : '');
      return true;
    } catch (e) { if (alive.current) setErr((e as Error).message); return false; } finally { if (alive.current) setBusy(null); }
  };

  if (!ready) return <Loading />;
  const total = draft?.plan.steps.reduce((a, s) => a + s.minutes, 0) ?? 0;
  const over = total - length;
  const other = existing && !isFiveSteps(existing.activities) ? existing : null;
  const replaces = !!session?.lessonId && session.lessonId !== draft?.lessonId;
  // Saved and already on its class: nothing left to press.
  const inPlace = !!draft?.saved && !!session && session.lessonId === draft.lessonId;
  const readyFor = doneFor ?? (inPlace ? slot(session) : null);
  const goalText = goal || topic?.objective || '';

  return (
    <>
      <p className="muted plan-when">{heading}</p>
      {goalText && (draft || topic) ? <h1 className="plan-goal"><span>Your students will</span> {goalText.replace(/^(to|can|will)\s+/i, '').replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}</h1> : <h1 className="plan-goal">{title || 'What is the class about?'}</h1>}
      {!topic && !draft && (
        <div className="stack">
          <label className="field">Topic<input value={free.topic} maxLength={200} onChange={(e) => setFree({ ...free, topic: e.target.value })} /></label>
          <label className="field">What will students be able to do? (optional)<textarea rows={2} maxLength={500} value={free.goal} onChange={(e) => setFree({ ...free, goal: e.target.value })} /></label>
        </div>
      )}

      <div ref={said}><ErrorNote msg={err ?? lesson.error} />
        {busy === 'ai' ? <TreoSays mood="think" role="status">{draft ? 'Changing your class…' : 'Making your class…'}</TreoSays>
          : tip && <TreoSays mood="tell" role="status"><p>{tip.replace(/^Simulated AI: (.)/, (_, x: string) => x.toUpperCase())}</p>{prev && <button className="btn quiet" onClick={() => { if (prev.draft.saved) { setDraft(prev.draft); store.write(storeKey, null); } else change(prev.draft); setLength(prev.minutes); setPrev(null); setTip(null); }}>Undo</button>}</TreoSays>}
      </div>

      {!draft ? busy !== 'ai' && (
        <section className="stack">
          {other && <div className="sheet stack"><p style={{ margin: 0 }}>You already have a lesson for this topic: <strong>{other.title}</strong>.</p><Link className="btn" to={`/lessons/${other.id}`}>Open that lesson</Link></div>}
          {ai.available && <button className="btn primary wide" onClick={() => askAi(null)}>Make the class for me</button>}
          <button className={`btn wide ${ai.available ? '' : 'primary'}`} onClick={() => { if (!title) setErr('Write what the class is about first.'); else { setErr(null); start(blank(), null); setOpen(0); } }}>Write it myself</button>
        </section>
      ) : (
        <>
          <ol className="plan-steps">
            {draft.plan.steps.map((s, i) => (
              <li key={CLASS_STEPS[i]}>
                <button className="plan-step" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
                  <span><span className="plan-name">{CLASS_STEPS[i]}</span>{s.title || <span className="muted">Choose an activity</span>}</span>
                  <span className="plan-min">{s.minutes} min</span>
                </button>
                {open === i && (locked ? <p className="plan-more">{s.instructions}</p> : (
                  <div className="plan-more stack">
                    <label className="field">Activity<input value={s.title} maxLength={200} onChange={(e) => setStep(i, { title: e.target.value })} /></label>
                    <label className="field">What to do<textarea rows={4} maxLength={2000} value={s.instructions} onChange={(e) => setStep(i, { instructions: e.target.value })} /></label>
                    <div className="row"><button className="btn" disabled={s.minutes <= 5} onClick={() => setStep(i, { minutes: Math.max(5, s.minutes - 5) })}>5 min less</button><button className="btn" onClick={() => setStep(i, { minutes: s.minutes + 5 })}>5 min more</button></div>
                    {ai.available && ai.mode !== 'mock' && <button className="btn" disabled={!!busy} onClick={() => askAi(`Give me a different activity for the step "${CLASS_STEPS[i]}". Keep its minutes.`)}>Another idea</button>}
                  </div>
                ))}
              </li>
            ))}
          </ol>
          {over > 0 && <p className="plan-over" role="status">This is {over} min longer than your class.</p>}

          {!locked && ai.available && (
            <div className="stack plan-change">
              {left && !draft.plan.steps[0]!.instructions.includes(left) && <button className="btn left" disabled={!!busy} onClick={() => askAi(`Start with what we left in the last class: ${left}`.slice(0, 1000))}><span>Start with what you left last time<small>{left}</small></span></button>}
              <div className="chips">{QUICK.map((q) => <button key={q} type="button" className="btn" disabled={!!busy} onClick={() => askAi(q)}>{q}</button>)}</div>
              <AskField label="Change something" placeholder="Or tell me what to change" busy={!!busy} onAsk={(t) => void askAi(t)} />
              <AiPill origin={draft.origin} />
            </div>
          )}

          {locked ? <p className="muted">This lesson belongs to {existing?.ownerName}. You can read it here.</p> : (
            <section className="stack plan-save">
              {readyFor !== null
                ? <><p className="saved" role="status"><strong>{readyFor ? `Ready for ${readyFor}.` : 'Saved in your lessons.'}</strong></p><Link className="btn primary wide" to="/today">Home</Link>{draft.lessonId && <Link className="btn quiet wide" to={`/lessons/${draft.lessonId}`}>Add exercises</Link>}</>
                : <>{replaces && <p className="small muted" style={{ margin: 0 }}>This replaces the lesson that class has now.</p>}<button className="btn primary wide" disabled={!!busy} onClick={async () => { if (await save()) onSaved(); }}>{busy === 'save' ? 'Saving…' : session ? `Use it on ${slot(session)}` : 'Save this class'}</button></>}
            </section>
          )}
        </>
      )}

      <details className="plan-options">
        <summary>More options</summary>
        <div className="stack">
          {picker}
          {upcoming.length > 0 && !locked && <label className="field">Use it in<select value={target} onChange={(e) => { setTarget(e.target.value); setDoneFor(null); const s = upcoming.find((x) => x.id === e.target.value); const m = s && classMinutes(s); if (m) setLength(m); }}>
            {upcoming.map((s) => <option key={s.id} value={s.id}>{slot(s)}</option>)}
            <option value="">No class yet, just save it</option>
          </select></label>}
          <LengthField length={length} onChange={setLength} />
          {draft && !locked && <label className="field">Your students will<textarea rows={2} maxLength={500} value={free.goal} placeholder={topic?.objective ?? ''} onChange={(e) => { setFree({ ...free, goal: e.target.value }); change({ ...draft, goal: e.target.value }); }} /></label>}
          {draft && <label className="field">How you’ll know they got it<textarea rows={2} maxLength={500} disabled={locked} value={draft.plan.goalCheck} onChange={(e) => change({ ...draft, plan: { ...draft.plan, goalCheck: e.target.value } })} /></label>}
          <Link to="/library">Start from one of my sheets</Link>
          <Link to="/prepare">Your lessons</Link>
        </div>
      </details>
    </>
  );
}

function LengthField({ length, onChange }: { length: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(length));
  useEffect(() => setText(String(length)), [length]);
  const commit = () => { const n = Math.round(Number(text)); if (n >= 20 && n <= 600) onChange(n); else setText(String(length)); };
  return <label className="field inline">Class length in minutes<input inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} /></label>;
}
