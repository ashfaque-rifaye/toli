type Props = { committed: number; members: number; minMembers: number; size?: number; showCenter?: boolean };

/** Signature element: every committed buyer is a lit dot on the ring. Collective power, visible. */
export default function ToliRing({ committed, members, minMembers, size = 150, showCenter = true }: Props) {
  const slots = Math.max(12, Math.ceil(Math.max(members, minMembers * 2) / 4) * 4);
  const c = 50;
  const R = 40;
  const unlocked = committed >= minMembers;
  const pct = Math.min(1, committed / minMembers);
  const circ = 2 * Math.PI * (R - 8);
  const gid = `ringglow-${size}`;
  return (
    <div className="ring-wrap" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden>
        <defs>
          <radialGradient id={gid} cx="50%" cy="50%" r="50%">
            <stop offset="55%" stopColor="rgba(255,217,160,0)" />
            <stop offset="100%" stopColor={unlocked ? "rgba(255,217,160,0.2)" : "rgba(255,217,160,0.06)"} />
          </radialGradient>
        </defs>
        <circle cx={c} cy={c} r={48} fill={`url(#${gid})`} />
        <circle cx={c} cy={c} r={R - 8} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="2.2" />
        <circle
          cx={c}
          cy={c}
          r={R - 8}
          fill="none"
          stroke="var(--amber)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray={`${circ * pct} ${circ}`}
          transform={`rotate(-90 ${c} ${c})`}
          style={{ transition: "stroke-dasharray .8s cubic-bezier(.2,.8,.2,1)" }}
        />
        {Array.from({ length: slots }, (_, i) => {
          const a = -Math.PI / 2 + (i * 2 * Math.PI) / slots;
          const x = c + R * Math.cos(a);
          const y = c + R * Math.sin(a);
          const isCommitted = i < committed;
          const isInterested = !isCommitted && i < members;
          return (
            <circle
              key={i}
              className={`ring-dot ${isCommitted && i === committed - 1 ? "ring-pulse" : ""}`}
              cx={x}
              cy={y}
              r={isCommitted ? 3.4 : 2.6}
              fill={isCommitted ? "var(--amber)" : "transparent"}
              stroke={isCommitted ? "none" : isInterested ? "var(--amber)" : "rgba(255,255,255,0.18)"}
              strokeWidth={isInterested ? 1 : 1.2}
              strokeDasharray={isInterested ? "1.4 1.2" : undefined}
            />
          );
        })}
      </svg>
      {showCenter && (
        <div className="ring-center">
          <div className="num">{committed}</div>
          <div className="tiny muted">{unlocked ? "committed" : `of ${minMembers} to unlock`}</div>
        </div>
      )}
    </div>
  );
}
