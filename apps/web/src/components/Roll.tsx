export type Att = 'present' | 'late' | 'absent' | 'excused';
export interface RollStudent { id: string; displayName: string; status: Att | null; checkIn?: { result: 'at_school' | 'unverified'; suggested: 'present' | 'late' } | null }

const ORDER: Att[] = ['present', 'late', 'absent', 'excused'];
const LABEL: Record<Att, string> = { present: 'Here', late: 'Late', absent: 'Absent', excused: 'Excused' };

/** Where the register starts: what is saved, then what the student's phone recorded. Without any check-in, everyone is here. */
export function startRoll(roster: RollStudent[]): Record<string, Att | null> {
  const used = roster.some((s) => s.checkIn || s.status);
  return Object.fromEntries(roster.map((s) => [s.id, s.status ?? (s.checkIn?.result === 'at_school' ? s.checkIn.suggested : used ? null : 'present')]));
}
export const rollRecords = (roll: Record<string, Att | null>) => Object.entries(roll).filter(([, v]) => v).map(([studentId, status]) => ({ studentId, status }));
export const countHere = (roll: Record<string, Att | null>) => Object.values(roll).filter((v) => v === 'present' || v === 'late').length;

/** The register: one tap on a name changes it. */
export function Roll({ roster, value, onChange }: { roster: RollStudent[]; value: Record<string, Att | null>; onChange: (v: Record<string, Att | null>) => void }) {
  return (
    <ul className="roll-list">{roster.map((s) => {
      const v = value[s.id] ?? null;
      return (
        <li key={s.id}><button type="button" onClick={() => onChange({ ...value, [s.id]: v ? ORDER[(ORDER.indexOf(v) + 1) % ORDER.length]! : 'present' })}>
          <span>{s.displayName}{!s.status && s.checkIn?.result === 'unverified' && <small>Says they are here. Check.</small>}</span>
          <span className={`att ${v ?? 'none'}`}>{v ? LABEL[v] : 'Not marked'}</span>
        </button></li>
      );
    })}</ul>
  );
}
