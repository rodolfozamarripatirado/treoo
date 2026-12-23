import { useEffect, useRef, useState } from 'react';

export interface TimerState { leftMs: number; running: boolean }

/** Seconds left, counted on this device from what the server said, so phones with a wrong clock still agree. */
export function useLeft(timer: TimerState | null) {
  const [left, setLeft] = useState(() => timer?.leftMs ?? 0);
  useEffect(() => {
    if (!timer) return;
    const end = performance.now() + timer.leftMs;
    const tick = () => setLeft(timer.running ? Math.max(0, end - performance.now()) : timer.leftMs);
    tick();
    if (!timer.running) return;
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [timer]);
  return Math.ceil(left / 1000);
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The time left, big enough to read across the room. */
export function Countdown({ timer, onUp }: { timer: TimerState; onUp?: () => void }) {
  const left = useLeft(timer);
  const before = useRef(left);
  useEffect(() => { if (timer.running && before.current > 0 && left === 0) onUp?.(); before.current = left; }, [left, timer.running, onUp]);
  const up = timer.running && left === 0;
  return (
    <div className={`countdown ${up ? 'up' : left <= 10 && timer.running ? 'soon' : ''}`}>
      <b role="timer">{up ? 'Time’s up!' : clock(left)}</b>
      {!timer.running && <span>Paused</span>}
      <span className="sr-only" role="status">{up ? 'Time’s up' : ''}</span>
    </div>
  );
}

let audio: AudioContext | null = null;
/** Phones only allow sound after a tap, so the tap that starts the timer calls this. */
export const allowSound = () => { try { audio ??= new AudioContext(); void audio.resume(); } catch { /* no sound on this device */ } };
export const ring = () => {
  if (!audio) return;
  [0, 0.28, 0.56].forEach((at, i) => {
    const o = audio!.createOscillator(), g = audio!.createGain(), t = audio!.currentTime + at;
    o.frequency.value = [660, 784, 988][i]!; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g).connect(audio!.destination); o.start(t); o.stop(t + 0.52);
  });
  navigator.vibrate?.([200, 100, 200]);
};
