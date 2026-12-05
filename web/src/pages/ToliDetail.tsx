import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CalendarClock, EyeOff, PackageX, Star, AlertTriangle, Sparkles, Ticket } from "lucide-react";
import { SeatMap } from "../components/Seats";
import CarPhoto from "../components/CarPhoto";
import JoinSheet from "../components/JoinSheet";
import DealerCalls from "../components/DealerCalls";
import { useAgent } from "../agent";
import { api, fmtDate, inr, lakh, LANG } from "../api";
import type { Pool, RankedOffer } from "../types";

export default function ToliDetail() {
  const { id = "" } = useParams();
  const agent = useAgent();
  const [data, setData] = useState<{ pool: Pool; ranked: RankedOffer[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const reload = () => api.pool(id).then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    api.pool(id).then(setData).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="page wrap error">{error}</div>;
  if (!data) return <div className="page wrap"><div className="skeleton" style={{ height: 320 }} /></div>;
  const { pool, ranked } = data;
  const prices = ranked.map((r) => r.trueOnRoad);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const best = ranked[0];

  return (
    <div className="page wrap with-aside">
      <div className="stack" style={{ gap: 18 }}>
        <Link to="/tolis" className="small muted row"><ArrowLeft size={16} /> All Tolis</Link>

        <section className="detail-hero glass corner" data-reveal>
          <div className="detail-art"><CarPhoto model={`${pool.brand} ${pool.model}`} className="detail-photo" /></div>
          <div className="detail-copy">
            <span className={`chip ${pool.ready ? "hud" : ""}`}>{pool.ready ? "● dealers bidding" : "gathering buyers"}</span>
            <h1 className="h1" data-split style={{ fontSize: "clamp(36px,5vw,64px)", margin: "12px 0 6px" }}>
              {pool.brand} <em>{pool.model}</em>
            </h1>
            <div className="muted">{pool.city} · {pool.fuel} · {pool.transmission}</div>
            <div className="row" style={{ marginTop: 14, gap: 6 }}>
              <span className="chip"><CalendarClock /> by {fmtDate(pool.deliveryBy)}</span>
              <span className="chip">{pool.members} interested</span>
              {pool.languages.map((l) => <span key={l} className="chip">{LANG[l] ?? l}</span>)}
            </div>
            <button className="btn amber" style={{ marginTop: 18 }} onClick={() => setJoining(true)}><Ticket /> Take a seat · ₹10,000 refundable</button>
          </div>
        </section>

        <section className="glass pad" data-reveal>
          <div className="row between" style={{ marginBottom: 12 }}>
            <div>
              <div className="eyebrow">seat map</div>
              <div className="h3" style={{ marginTop: 4 }}>{pool.ready ? "Dealers are bidding for these seats" : `${Math.max(0, pool.minMembers - pool.committed)} more committed seats unlock dealer bidding`}</div>
            </div>
            <span className="chip warn">≈ {inr(pool.savingEstimate)} padding skipped / car</span>
          </div>
          <SeatMap committed={pool.committed} members={pool.members} minMembers={pool.minMembers} />
        </section>

        {best && (
          <div className="glass spot pad row between" data-reveal style={{ flexWrap: "nowrap" }}>
            <div style={{ minWidth: 0 }}>
              <div className="eyebrow">best true on-road · per car</div>
              <div className="big-save num cyan" style={{ margin: "8px 0 4px", textShadow: "0 0 30px rgba(125,249,255,.35)" }}>{lakh(best.trueOnRoad)}</div>
              <div className="small muted">{best.offer.dealerName} · fits {best.eligibleMembers} committed buyers</div>
            </div>
            <button className="btn" onClick={() => agent.openAgent({ ask: `Explain the dealer offers for the ${pool.city} ${pool.model} Toli. Any red flags?` })}><Sparkles /> Explain</button>
          </div>
        )}

        {ranked.length > 0 && (
          <DealerCalls poolId={pool.id} dealers={ranked.map((r) => r.offer.dealerName)} ready={pool.ready} onDone={reload} />
        )}

        <div className="row between" style={{ marginTop: 6 }}>
          <h2 className="h2" style={{ fontSize: 30 }}>Dealer <em>race</em></h2>
          <span className="tiny mono faint">RANKED BY CODE · DEADLINE → PRICE → STOCK → RATING</span>
        </div>
        <div className="race" data-stagger>
          {ranked.length === 0 && <div className="glass pad muted">No offers yet. Dealers are notified when the Toli unlocks.</div>}
          {ranked.map((r) => {
            const w = max === min ? 100 : 100 - ((r.trueOnRoad - min) / (max - min)) * 55;
            return (
              <div key={r.offer.id} className={`glass racer ${r.rank === 1 ? "win" : ""}`}>
                <div className="row between">
                  <div className="row" style={{ gap: 12 }}>
                    <span className="rank-badge">0{r.rank}</span>
                    <div>
                      <div style={{ fontWeight: 600 }}>{r.offer.dealerName}</div>
                      <div className="tiny muted row" style={{ gap: 6 }}><Star size={12} /> {r.offer.dealerRating ?? "–"} · {r.offer.variant}{r.offer.round > 1 && <span className="chip good" style={{ padding: "1px 7px" }}>revised after Toli call</span>}</div>
                    </div>
                  </div>
                  <div className="price-box">
                    <div className="price num">{inr(r.trueOnRoad)}</div>
                    <div className="tiny muted">true on-road / car</div>
                  </div>
                </div>
                <div className="track"><span style={{ width: `${w}%` }} /></div>
                <div className="row" style={{ gap: 6 }}>
                  <span className={`chip ${r.meetsDeadline ? "good" : "bad"}`}><CalendarClock /> {fmtDate(r.offer.deliveryBy)}</span>
                  {r.monthsOld != null && (
                    <span className={`chip ${r.monthsOld >= 6 ? "warn" : ""}`}>
                      {r.monthsOld >= 6 ? <AlertTriangle /> : null} stock {r.offer.manufacturingMonth}{r.monthsOld >= 6 ? ` · ${r.monthsOld} months old` : ""}
                    </span>
                  )}
                  {r.addOnsIncluded > 0 && <span className="chip bad"><PackageX /> {inr(r.addOnsIncluded)} add-ons bundled · excluded</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {joining && (
        <JoinSheet
          draft={{ brand: pool.brand, model: pool.model, variantHint: pool.variant, fuel: pool.fuel, transmission: pool.transmission, colours: [], city: pool.city, deliveryBy: pool.deliveryBy, ceilingOnRoad: null, needsFinance: false, hasTradeIn: false, language: "en" }}
          onClose={() => setJoining(false)}
          onDone={reload}
        />
      )}

      <aside className="aside stack">
        <div className="glass pad corner">
          <EyeOff size={22} className="cyan" />
          <h3 className="h3" style={{ margin: "10px 0 8px" }}>What dealers see</h3>
          <div className="kv"><span className="muted">Car</span><span>{pool.brand} {pool.model}</span></div>
          <div className="kv"><span className="muted">City</span><span>{pool.city}</span></div>
          <div className="kv"><span className="muted">Committed buyers</span><span>{pool.committed}</span></div>
          <div className="kv"><span className="muted">Deadline</span><span>{fmtDate(pool.deliveryBy)}</span></div>
          <div className="kv"><span className="muted">Names · budgets · limits</span><span className="amber">Hidden</span></div>
        </div>
        <div className="glass pad">
          <div className="eyebrow warm">why stock age matters</div>
          <p className="small muted" style={{ marginBottom: 0 }}>A car built months ago is worth less at resale, even if it's "new". Toli flags stock older than 6 months so you can ask for a fresher unit or a bigger discount.</p>
        </div>
      </aside>
    </div>
  );
}
