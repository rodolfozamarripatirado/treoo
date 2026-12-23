import { useState, type FormEvent } from 'react';

/** One line to say what you need, in your own words. */
export function AskField({ label, placeholder, busy, onAsk, onListen }: { label: string; placeholder: string; busy: boolean; onAsk: (text: string) => void; onListen?: (on: boolean) => void }) {
  const [text, setText] = useState('');
  const send = (e: FormEvent) => { e.preventDefault(); const t = text.trim(); if (t && !busy) { onAsk(t); setText(''); } };
  return (
    <form className="ask" onSubmit={send}>
      <input value={text} onChange={(e) => setText(e.target.value)} onFocus={() => onListen?.(true)} onBlur={() => onListen?.(false)} aria-label={label} placeholder={placeholder} maxLength={1000} autoComplete="off" enterKeyHint="send" />
      <button aria-label="Send" disabled={busy}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg></button>
    </form>
  );
}
