/** Code-drawn people graphics: no images, no AI. A Toli is a car with seats being filled. */

const HUES = [28, 200, 280, 160, 340, 48, 220, 120];
export function hueFor(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

export function Avatar({ name, size = 30, ring = true }: { name: string; size?: number; ring?: boolean }) {
  const h = hueFor(name);
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: `radial-gradient(circle at 30% 25%, hsl(${h} 90% 82%), hsl(${h} 70% 52%) 55%, hsl(${(h + 40) % 360} 65% 30%))`,
        boxShadow: ring ? "0 0 0 2px rgba(8,12,22,.9)" : undefined,
      }}
      aria-hidden
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const DEMO = ["Aarav", "Priya", "Rohan", "Sneha", "Vikram", "Ananya", "Kabir", "Meera", "Isha", "Neel", "Zoya", "Tanvi"];

/** Compact seat strip for cards: filled seats glow, the unlock seat is marked. */
export function SeatStrip({ committed, members, minMembers, cap }: { committed: number; members: number; minMembers: number; cap?: number }) {
  const total = Math.max(cap ?? 0, members, minMembers + 2);
  return (
    <div className="seatstrip" role="img" aria-label={`${committed} committed of ${total} seats; dealers unlock at ${minMembers}`}>
      {Array.from({ length: total }, (_, i) => {
        const state = i < committed ? "on" : i < members ? "maybe" : "empty";
        return (
          <span key={i} className={`seat ${state} ${i === minMembers - 1 ? "unlock" : ""}`}>
            {state === "on" && <Avatar name={DEMO[i % DEMO.length]} size={22} ring={false} />}
          </span>
        );
      })}
    </div>
  );
}

/** Cinema-style seat map for the Toli detail page. */
export function SeatMap({ committed, members, minMembers }: { committed: number; members: number; minMembers: number }) {
  const total = Math.max(12, Math.ceil(Math.max(members + 2, minMembers * 2) / 4) * 4);
  const perRow = 4;
  return (
    <div className="seatmap">
      <div className="seatmap-screen"><span>DEALERS</span></div>
      <div className="seatmap-grid" style={{ gridTemplateColumns: `repeat(${perRow}, 1fr)` }}>
        {Array.from({ length: total }, (_, i) => {
          const state = i < committed ? "on" : i < members ? "maybe" : "empty";
          return (
            <div key={i} className={`mseat ${state}`} style={{ animationDelay: `${i * 0.05}s` }}>
              {state === "on" ? <Avatar name={DEMO[i % DEMO.length]} size={30} ring={false} /> : state === "maybe" ? "?" : ""}
              {i === minMembers - 1 && <em className="unlock-tag">unlock</em>}
            </div>
          );
        })}
      </div>
      <div className="seatmap-legend">
        <span><i className="lg on" /> committed ({committed})</span>
        <span><i className="lg maybe" /> watching ({members - committed})</span>
        <span><i className="lg empty" /> open</span>
      </div>
    </div>
  );
}
