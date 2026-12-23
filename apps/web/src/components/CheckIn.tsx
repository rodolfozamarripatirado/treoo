import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { Treo } from './Treo';

type Saved = 'at_school' | 'unverified';
type Answer = { result: Saved | 'away' | 'unsure' };
type Step = 'ask' | 'looking' | 'away' | 'unsure' | 'blocked' | 'failed' | 'closed';

const position = () => new Promise<GeolocationPosition>((resolve, reject) => {
  if (!navigator.geolocation) reject(new Error('unsupported'));
  else navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 });
});

/** Safari and Chrome both answer this; where it is missing we simply wait for the tap. */
const alreadyAllowed = async () => {
  try { return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted'; } catch { return false; }
};

const SAY: Record<Exclude<Step, 'ask' | 'looking' | 'closed'>, [title: string, text: string]> = {
  away: ['You’re not at school yet', 'Try again when you arrive.'],
  unsure: ['I can’t tell where you are', 'This happens inside buildings. Try near a window, or tell your teacher.'],
  blocked: ['Your location is off', 'You can still tell your teacher you’re here.'],
  failed: ['That didn’t go through', 'Check your connection and try again.'],
};

/**
 * Arrival at school. Location is read only while checking in: after the student taps, or straight away
 * when they open Treoo and have already allowed it. The server keeps the result, never the position.
 */
export function CheckIn({ sessionId, usesLocation, name, detail, onDone, onLater, onClosed }: { sessionId: string; usesLocation: boolean; name: string; detail: string; onDone: (r: Saved) => void; onLater: () => void; onClosed: () => void }) {
  const [step, setStep] = useState<Step>('ask');
  const [closed, setClosed] = useState('');
  const started = useRef(false);

  const send = useCallback(async (pos: GeolocationPosition | null) => {
    try {
      const { result } = await api<Answer>(`/portal/sessions/${sessionId}/check-in`, {
        body: { position: pos && { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracyM: pos.coords.accuracy } },
      });
      if (result === 'away' || result === 'unsure') setStep(result); else onDone(result);
    } catch (e) {
      // The class has finished, or the teacher has already taken attendance: trying again would not help.
      if (e instanceof ApiError && e.status === 409) { setClosed(e.message); setStep('closed'); } else setStep('failed');
    }
  }, [sessionId, onDone]);

  const look = useCallback(async () => {
    setStep('looking');
    if (!usesLocation) return send(null);
    let pos: GeolocationPosition;
    try { pos = await position(); }
    catch (e) { return setStep((e as GeolocationPositionError).code === 1 || (e as Error).message === 'unsupported' ? 'blocked' : 'unsure'); }
    return send(pos);
  }, [usesLocation, send]);

  useEffect(() => {
    if (!usesLocation || started.current) return;
    started.current = true;
    void alreadyAllowed().then((ok) => { if (ok) void look(); });
  }, [usesLocation, look]);

  const told = () => { setStep('looking'); void send(null); };
  const [title, text] = step === 'ask' || step === 'looking' ? [`Hi ${name}, are you at school?`, detail] : step === 'closed' ? ['You can’t check in now', closed] : SAY[step];
  return (
    <div className="arrive" aria-live="polite">
      <Treo mood={step === 'ask' ? 'hello' : step === 'looking' ? 'think' : 'oops'} />
      <h1>{title}</h1>
      <p>{text}</p>
      {step === 'blocked'
        ? <button className="go" onClick={told}>Tell my teacher I’m here</button>
        : step === 'closed' ? <button className="go" onClick={onClosed}>Continue</button>
        : <button className="go" disabled={step === 'looking'} onClick={() => void look()}>{step === 'looking' ? 'Checking…' : step === 'ask' ? 'I’m here' : 'Try again'}</button>}
      {(step === 'away' || step === 'unsure') && <button className="plain" onClick={told}>I’m here, tell my teacher</button>}
      {step === 'blocked' && <button className="plain" onClick={() => void look()}>I turned it on, try again</button>}
      {step !== 'looking' && step !== 'closed' && <button className="plain" onClick={onLater}>I’m not there yet</button>}
      {step === 'ask' && usesLocation && <p className="fine">Treoo checks once and never saves where you are.</p>}
    </div>
  );
}
