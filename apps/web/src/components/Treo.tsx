import type { ReactNode, SVGProps } from 'react';
import '../treo.css';

/**
 * rest: nothing is happening, so it does not move. hello: waves once. listen: the person is writing.
 * think: the AI is working (the only one that keeps moving). tell: it has an answer.
 * cheer: something went well. encourage: try again. oops: something failed.
 */
export type Mood = 'rest' | 'hello' | 'listen' | 'think' | 'tell' | 'cheer' | 'encourage' | 'oops';

const MOUTH: Record<Mood, string> = {
  rest: 'M50 84q7 7 14 0', hello: 'M48 82q9 14 18 0z', listen: 'M51 84q6 5 12 0', think: 'M53 85q5 1 9-2',
  tell: 'M49 83q8 10 16 0z', cheer: 'M46 81q11 18 22 0z', encourage: 'M49 83q8 9 16 0', oops: 'M50 88q7-7 14 0',
};

const DOWN = 'M95 78c9 3 11 9 9 17', UP = 'M95 78q15-3 19-22';
const ARM: Partial<Record<Mood, string>> = { hello: UP, cheer: UP, encourage: UP, tell: 'M95 79q12 4 20-6' };

/** Treo, the little book in a beret: the face of the assistant. Decorative, because the words beside it say the same. */
export function Treo({ mood = 'rest', className = '', ...svg }: { mood?: Mood } & Omit<SVGProps<SVGSVGElement>, 'viewBox'>) {
  return (
    <svg viewBox="0 0 116 124" aria-hidden="true" focusable="false" {...svg} className={`treo is-${mood} ${className}`}>
      <g className="t-body">
        <g className="t-feet"><path d="M42 106v8M70 106v8" /><path className="t-shoe" d="M35 117h9M66 117h9" /></g>
        <rect x="26" y="41" width="72" height="68" rx="8" fill="#e0b41c" />
        <path d="M28 46h62a4 4 0 014 4v51a4 4 0 01-4 4H28z" fill="#fff" />
        <g className="t-leaves"><path d="M30 46h56a4 4 0 014 4v47a4 4 0 01-4 4H30z" /><path d="M30 46h56a4 4 0 014 4v47a4 4 0 01-4 4H30z" /></g>
        <path className="t-arm t-left" d={mood === 'cheer' ? 'M21 78q-15-3-19-22' : 'M22 78c-9 3-11 9-9 17'} />
        <path d="M26 36h50a8 8 0 018 8v52a8 8 0 01-8 8H26a8 8 0 01-8-8V44a8 8 0 018-8z" fill="#ffe45c" />
        <path d="M26 36h5v68h-5a8 8 0 01-8-8V44a8 8 0 018-8z" fill="#f2c62b" />
        <g className="t-face">
          <g fill="#ff9d86"><ellipse cx="41" cy="81" rx="5" ry="3.4" /><ellipse cx="74" cy="81" rx="5" ry="3.4" /></g>
          {mood === 'cheer'
            ? <path className="t-line" d="M41 70q5-8 10 0M63 70q5-8 10 0" />
            : <g className="t-eyes"><ellipse cx="47" cy="68" rx="4.6" ry="6.4" /><ellipse cx="68" cy="68" rx="4.6" ry="6.4" /><g fill="#fff"><circle cx="48.7" cy="65.4" r="1.7" /><circle cx="69.7" cy="65.4" r="1.7" /></g></g>}
          {mood === 'oops' && <path className="t-line t-brow" d="M40 60l8-4M75 60l-8-4" />}
          <path className={`t-line ${MOUTH[mood].endsWith('z') ? 't-open' : ''}`} d={MOUTH[mood]} />
        </g>
        <path className="t-arm t-right" d={ARM[mood] ?? DOWN} />
        <g className="t-beret">
          <path d="M59 12l3-8" fill="none" stroke="#a82a20" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M22 38C8 33 11 17 32 12c21-5 53-3 62 9 7 9-1 17-14 18-19 3-42 3-58-1z" fill="#e8503d" />
          <path d="M23 38c17 4 40 4 57 1" fill="none" stroke="#a82a20" strokeWidth="5" strokeLinecap="round" />
          <path d="M25 22c4-4 10-6 17-7" fill="none" stroke="#ff8d78" strokeWidth="4" strokeLinecap="round" />
        </g>
      </g>
      {mood === 'cheer' && <g className="t-spark"><path d="M5 38l-6-5M12 23l-3-7M111 38l6-5M104 23l3-7" /></g>}
    </svg>
  );
}

/** Treo with something to say next to it. */
export const TreoSays = ({ mood, children, role }: { mood: Mood; children: ReactNode; role?: 'status' | 'alert' }) => (
  <div className="theirs" role={role}><Treo mood={mood} />{typeof children === 'string' ? <p>{children}</p> : <div>{children}</div>}</div>
);
