import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ScanLine, ArrowUpRight, PhoneCall } from "lucide-react";
import HeroHud from "../components/HeroHud";
import VoiceOrb from "../components/VoiceOrb";
import ToliRing from "../components/ToliRing";
import ToliCard from "../components/ToliCard";
import AgentShowcase from "../components/AgentShowcase";
import { useAgent } from "../agent";
import { api, inr, lakh } from "../api";
import type { Pool, RankedOffer, XrayReport } from "../types";

const CRETA = "pune|hyundai|creta|petrol|automatic";

export default function Home() {
  const agent = useAgent();
  const [pools, setPools] = useState<Pool[]>([]);
  const [sample, setSample] = useState<XrayReport | null>(null);
  const [ranked, setRanked] = useState<RankedOffer[]>([]);
  useEffect(() => {
    api.pools().then(setPools).catch(() => {});
    api.xraySample().then(setSample).catch(() => {});
    api.pool(CRETA).then((d) => setRanked(d.ranked)).catch(() => {});
  }, []);
  const found = sample ? sample.avoidable + sample.toQuestion : 57400;
  const creta = pools.find((p) => p.id === CRETA);
  const best = ranked[0];
  const committed = pools.reduce((a, p) => a + p.committed, 0);

  const ticker = [
    <>PUNE · CRETA TOLI <b>{creta?.committed ?? 6} COMMITTED</b></>,
    <>SAHYADRI MOTORS <i>NEW OFFER</i> {best ? lakh(best.trueOnRoad) : ""}</>,
    <>QUOTE X-RAY <b>{inr(found)}</b> PADDING FOUND</>,
    <>DEALER INVENTORY <i>43–45 DAYS</i> · FADA OCT 2026</>,
    <>NEXON EV TOLI <b>GATHERING</b></>,
    <>AGENT <b>ONLINE</b> · HINDI · ENGLISH · मराठी · தமிழ்</>,
  ];

  return (
    <>
      {/* ---------------- HERO ---------------- */}
      <section className="hero">
        <div className="hero-media">
          <div className="hero-parallax" data-parallax="10">
            <HeroHud saving={inr(found)} best={best ? lakh(best.trueOnRoad) : "₹19.75 L"} buyers={creta?.committed ?? 6} />
          </div>
          <div className="hero-shade" />
        </div>

        <div className="hero-copy">
          <div className="eyebrow" data-fade>// one city · one car · one better price</div>
          <h1 className="h1" data-split style={{ marginTop: 14 }}>
            Buy together.
            <br />
            <em>Never overpay.</em>
          </h1>
          <p className="lede" data-fade>
            Join people in your city buying the same car. Dealers compete for your group, Gemini X-rays every quote, and your agent handles the rest.
          </p>
          <div className="hero-cta" data-fade>
            <Link to="/xray" className="btn primary"><ScanLine /> X-ray my quote</Link>
            <button className="btn" onClick={agent.openCall}><PhoneCall /> Call Toli live</button>
          </div>
        </div>

        <button className="hero-orb" onClick={() => agent.openAgent({ voice: true })} aria-label="Talk to the Toli agent" data-fade>
          <VoiceOrb />
          <span>Talk to Toli<br /><b>13 languages</b></span>
        </button>
        <div className="scroll-cue">SCROLL ↓</div>

        <div className="hero-readouts">
          <span className="chip hud">● padding {inr(found)}</span>
          <span className="chip hud">best {best ? lakh(best.trueOnRoad) : "₹19.75 L"}</span>
        </div>

        <div className="hero-foot">
          <div className="ticker" aria-hidden>
            <div className="ticker-track">
              {[...ticker, ...ticker].map((t, i) => (
                <span key={i}>{t}</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- STATS ---------------- */}
      <section className="section wrap">
        <div className="stat-band" data-reveal>
          <div>
            <div className="eyebrow warm">Padding found</div>
            <div className="v num" data-count={found} data-fmt="inr">{inr(found)}</div>
            <div className="tiny muted">in one sample quote</div>
          </div>
          <div>
            <div className="eyebrow">Buyers committed</div>
            <div className="v num" data-count={committed}>{committed}</div>
            <div className="tiny muted">across live Tolis</div>
          </div>
          <div>
            <div className="eyebrow">Dealers racing</div>
            <div className="v num" data-count={ranked.length}>{ranked.length}</div>
            <div className="tiny muted">for the Pune Creta Toli</div>
          </div>
          <div>
            <div className="eyebrow">Unsold stock</div>
            <div className="v num">43–45<span className="small muted"> days</span></div>
            <div className="tiny muted">on dealer lots · FADA, Oct 2026</div>
          </div>
        </div>
      </section>

      {/* ---------------- CHAPTERS ---------------- */}
      <section className="section wrap">
        <div className="section-head">
          <div className="eyebrow">// how toli works</div>
          <h2 className="h2" data-reveal>Three moves. <em>One fair price.</em></h2>
        </div>
        <div className="chapters" data-stagger>
          <Link to="/xray" className="glass spot chapter">
            <div>
              <div className="idx">01 · X-RAY</div>
              <h3 className="h2" style={{ fontSize: 28, marginTop: 10 }}>See the padding</h3>
              <p className="small muted">Snap the dealer's quote. Gemini reads every line; Toli shows what's optional, questionable or refundable.</p>
            </div>
            <div className="mini-rows">
              <div className="r"><span>Accessories kit</span><span className="strike num">₹24,500</span></div>
              <div className="r"><span>Extended warranty</span><span className="strike num">₹14,900</span></div>
              <div className="r"><span>Handling charges</span><span className="amber num">₹9,500 · ask</span></div>
            </div>
          </Link>
          <Link to={`/tolis/${encodeURIComponent(CRETA)}`} className="glass spot chapter">
            <div>
              <div className="idx">02 · POOL</div>
              <h3 className="h2" style={{ fontSize: 28, marginTop: 10 }}>Join a Toli</h3>
              <p className="small muted">A refundable ₹10,000 UPI block makes your group real. Dealers only see funded buyers, never your limit.</p>
            </div>
            <div style={{ justifySelf: "center" }}>
              <ToliRing committed={creta?.committed ?? 6} members={creta?.members ?? 8} minMembers={creta?.minMembers ?? 5} size={150} />
            </div>
          </Link>
          <Link to={`/tolis/${encodeURIComponent(CRETA)}`} className="glass spot chapter">
            <div>
              <div className="idx">03 · COMPETE</div>
              <h3 className="h2" style={{ fontSize: 28, marginTop: 10 }}>Dealers race</h3>
              <p className="small muted">Itemised offers ranked by code on the true on-road price, delivery date and stock age.</p>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              {ranked.slice(0, 3).map((r) => (
                <div key={r.offer.id}>
                  <div className="row between small"><span className="mono">0{r.rank} · {r.offer.dealerName.split(" ")[0].toUpperCase()}</span><b className="num">{lakh(r.trueOnRoad)}</b></div>
                  <div className="progress" style={{ marginTop: 6 }}><span style={{ width: `${100 - (r.rank - 1) * 22}%`, background: r.rank === 1 ? "var(--cyan)" : undefined, boxShadow: r.rank === 1 ? "0 0 12px var(--cyan)" : "none" }} /></div>
                </div>
              ))}
            </div>
          </Link>
        </div>
      </section>

      {/* ---------------- LIVE TOLIS ---------------- */}
      <section className="section wrap">
        <div className="row between" style={{ marginBottom: 18 }}>
          <h2 className="h2" data-reveal>Live <em>near you</em></h2>
          <Link to="/tolis" className="chip">All Tolis <ArrowUpRight /></Link>
        </div>
        <div className="tgrid" data-stagger>
          {pools.slice(0, 6).map((p) => <ToliCard key={p.id} p={p} />)}
        </div>
      </section>

      {/* ---------------- AGENT ---------------- */}
      <section className="section wrap" style={{ paddingBottom: 140 }} data-reveal>
        <AgentShowcase />
      </section>
    </>
  );
}
