import { useEffect, useMemo, useState } from "react";
import ToliCard from "../components/ToliCard";
import { api, inr } from "../api";
import type { Pool } from "../types";

export default function Tolis() {
  const [pools, setPools] = useState<Pool[] | null>(null);
  const [city, setCity] = useState("All");
  useEffect(() => {
    api.pools().then(setPools).catch(() => setPools([]));
  }, []);
  const cities = useMemo(() => ["All", ...Array.from(new Set((pools ?? []).map((p) => p.city)))], [pools]);
  const shown = (pools ?? []).filter((p) => city === "All" || p.city === city);
  const buyers = (pools ?? []).reduce((a, p) => a + p.committed, 0);
  const saving = (pools ?? []).reduce((a, p) => a + p.committed * p.savingEstimate, 0);

  return (
    <div className="page wrap">
      <div className="section-head">
        <div className="eyebrow" data-fade>// live tolis across india</div>
        <h1 className="h1" data-split style={{ fontSize: "clamp(38px,6vw,76px)" }}>
          Your groups. <em>Your leverage.</em>
        </h1>
        <p className="muted" data-fade>
          {pools ? `${pools.length} Tolis in ${cities.length - 1} cities · ${buyers} buyers committed · ${inr(saving)} of dealer padding avoided together (indicative).` : "Loading…"}
        </p>
      </div>
      <div className="row city-filter" data-fade>
        {cities.map((c) => (
          <button key={c} className={`chip ${c === city ? "hud" : ""}`} onClick={() => setCity(c)}>{c}</button>
        ))}
      </div>
      <div className="tgrid" style={{ marginTop: 18 }}>
        {shown.map((p) => <ToliCard key={p.id} p={p} />)}
        {pools === null && [0, 1, 2].map((k) => <div key={k} className="skeleton" style={{ height: 380 }} />)}
      </div>
    </div>
  );
}
