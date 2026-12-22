interface PoreMeterProps {
  done: number;
  total: number;
  label: string;
}

/** Past this many items the dots would be noise, so a bar takes over. */
const MAX_DOTS = 40;

/** Progress as one dot per item, so "how many are left" can be counted at a glance. */
export function PoreMeter({ done, total, label }: PoreMeterProps) {
  if (total === 0) return null;
  return (
    <div className={`pore-meter${total > MAX_DOTS ? ' pore-meter--bar' : ''}`} role="img" aria-label={label}>
      {total > MAX_DOTS ? (
        <span style={{ width: `${(done / total) * 100}%` }} />
      ) : (
        Array.from({ length: total }, (_, i) => <span key={i} className={i < done ? 'is-full' : undefined} />)
      )}
    </div>
  );
}
