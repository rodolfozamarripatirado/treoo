import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, fmtDate, today, type Group, type Material } from '../api';
import { Dialog, ErrorNote, Loading } from '../components/ui';
import { useLoad, useSession } from '../session';

interface Use { groupId: string; groupName: string; usedOn: string; shared: boolean }
interface Sheet { id: string; title: string; source: string | null; createdAt: string; hasOriginal: boolean; isImage: boolean; mimeType: string | null; text: string | null; groups: Use[] }

const FILES = 'image/png,image/jpeg,image/webp,.pdf,.doc,.docx,.md,.txt';
/** A phone photo is far bigger than a sheet needs to be read; a smaller one uploads and opens faster for everybody. */
async function lighter(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
    if (k === 1) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
    return blob && blob.size < file.size ? new File([blob], 'sheet.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; } finally { URL.revokeObjectURL(url); }
}
const withGroups = (s: Sheet) => (s.groups.length ? s.groups.map((g) => `${g.groupName}, ${fmtDate(g.usedOn, { day: 'numeric', month: 'short' })}`).join('; ') : 'Not used yet');

/** The teacher's sheets: photograph one, find it again, see who already had it. */
export function SheetList() {
  const { data, error } = useLoad(() => api<Sheet[]>('/library'), []);
  const nav = useNavigate();
  const camera = useRef<HTMLInputElement>(null), files = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const add = async (file: File | undefined, photo: boolean) => {
    if (!file) return;
    setBusy(true); setErr(null);
    try {
      const form = new FormData();
      form.append('title', photo ? `Sheet from ${fmtDate(today(), { day: 'numeric', month: 'long' })}` : file.name.replace(/\.[^.]+$/, ''));
      form.append('file', photo ? await lighter(file) : file);
      const m = await api<Material>('/materials', { form, method: 'POST' });
      nav(`/library/${m.id}`, { state: { fresh: true } });
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const words = q.trim().toLowerCase();
  const rows = (data ?? []).filter((s) => !words || [s.title, s.source, ...s.groups.map((g) => g.groupName)].some((x) => x?.toLowerCase().includes(words)));
  return (
    <div className="phone">
      <h1>My sheets</h1>
      <input ref={camera} type="file" hidden accept="image/png,image/jpeg,image/webp" capture="environment" onChange={(e) => { void add(e.target.files?.[0], true); e.target.value = ''; }} />
      <input ref={files} type="file" hidden accept={FILES} onChange={(e) => { void add(e.target.files?.[0], false); e.target.value = ''; }} />
      <div className="stack">
        <button className="btn primary wide" disabled={busy} onClick={() => camera.current?.click()}>{busy ? 'Saving the sheet…' : 'Take a photo of a sheet'}</button>
        <button className="btn quiet wide" disabled={busy} onClick={() => files.current?.click()}>Choose a file</button>
        <ErrorNote msg={err ?? error} />
      </div>
      {!data ? !error && <Loading /> : data.length === 0 ? <p className="muted">Your worksheets stay here, so students can open them again if they lose the copy.</p> : (
        <>
          {data.length > 6 && <label className="field">Find a sheet<input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>}
          {rows.length === 0 && <p className="muted">No sheet matches “{q}”.</p>}
          <ul className="sheet-list">{rows.map((s) => (
            <li key={s.id}><Link to={`/library/${s.id}`}>
              {s.isImage ? <img src={`/api/materials/${s.id}/original`} alt="" loading="lazy" /> : <span className="sheet-kind" aria-hidden="true">{s.mimeType === 'application/pdf' ? 'PDF' : s.hasOriginal ? 'File' : 'Text'}</span>}
              <span><strong>{s.title}</strong><small>{withGroups(s)}</small></span>
            </Link></li>
          ))}</ul>
        </>
      )}
    </div>
  );
}

/** One sheet: one tap per group to let its students open it. */
export function SheetPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { me } = useSession();
  const { data, error, setData } = useLoad(() => api<Sheet>(`/library/${id}`), [id]);
  const groups = useLoad(async () => (await api<Group[]>('/groups')).filter((g) => me?.active?.role === 'admin' || g.teacherId === me?.user.id), []);
  const [title, setTitle] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const run = async (what: string, fn: () => Promise<void>) => { setBusy(what); setErr(null); try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); } };
  const rename = () => { const t = title?.trim(); if (t && t !== data.title) void run('title', async () => { setData(await api<Sheet>(`/library/${id}/title`, { method: 'PUT', body: { title: t } })); setTitle(null); }); else setTitle(null); };
  return (
    <div className="phone">
      <label className="field">Name<input value={title ?? data.title} maxLength={200} onChange={(e) => setTitle(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
      {data.isImage ? <a className="sheet-photo" href={`/api/materials/${id}/original`} target="_blank" rel="noreferrer"><img src={`/api/materials/${id}/original`} alt={`Open ${data.title}`} /></a>
        : data.hasOriginal ? <a className="btn wide" href={`/api/materials/${id}/original`} target="_blank" rel="noreferrer">Open the file</a>
        : <div className="source-text sheet-text">{data.text}</div>}
      <section>
        <h2>Who can open it?</h2>
        <ErrorNote msg={err ?? groups.error} />
        {groups.data?.length === 0 && <p className="muted">You have no groups yet.</p>}
        <ul className="roll-list calm">{(groups.data ?? []).map((g) => {
          const use = data.groups.find((u) => u.groupId === g.id);
          return (
            <li key={g.id}><button type="button" role="switch" aria-checked={!!use?.shared} disabled={!!busy} onClick={() => run(g.id, async () => setData(await api<Sheet>(`/library/${id}/groups/${g.id}`, { method: 'PUT', body: { shared: !use?.shared, usedOn: today() } })))}>
              <span>{g.name}{use && <small>Used on {fmtDate(use.usedOn, { day: 'numeric', month: 'short' })}</small>}</span>
              <span className={`att ${use?.shared ? 'present' : 'none'}`}>{busy === g.id ? 'Saving…' : use?.shared ? 'Can open it' : 'Share'}</span>
            </button></li>
          );
        })}</ul>
      </section>
      <div className="stack">
        <Link className="btn wide" to={`/prepare/capture?material=${id}`}>Make a class from it</Link>
        <button className="btn quiet wide" onClick={() => setRemoving(true)}>Remove from my sheets</button>
      </div>
      <Dialog open={removing} onClose={() => setRemoving(false)} label="Remove this sheet">
        <div className="stack">
          <p>Remove “{data.title}”? Groups you shared it with here can no longer open it. Classes you already shared keep it.</p>
          <button className="btn primary wide" disabled={!!busy} onClick={() => run('remove', async () => { await api(`/library/${id}`, { method: 'DELETE' }); nav('/library', { replace: true }); })}>Remove the sheet</button>
          <button className="btn quiet wide" onClick={() => setRemoving(false)}>Keep it</button>
        </div>
      </Dialog>
    </div>
  );
}
