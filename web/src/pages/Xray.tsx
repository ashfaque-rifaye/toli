import { useEffect, useState } from "react";
import { Camera, Copy, Check, FileText, AlertTriangle, Sparkles, MapPin, Upload, Info } from "lucide-react";
import { api, inr, lakh } from "../api";
import { useAgent } from "../agent";
import type { Catalog, FairPrice, XrayReport } from "../types";

const LABEL: Record<string, string> = { required: "Required", compare: "Compare", optional: "Optional", question: "Question it", refundable: "Refundable", discount: "Discount" };

function Receipt({ report, title, badge }: { report: XrayReport; title: string; badge: string }) {
  return (
    <div className="glass receipt">
      <div className="scanbeam" />
      <div className="row between" style={{ marginBottom: 6 }}>
        <span className="eyebrow">{title}</span>
        <span className="chip hud">{badge}</span>
      </div>
      <div className="h3" style={{ marginBottom: 8 }}>{[report.extraction.brand, report.extraction.model, report.extraction.variant].filter(Boolean).join(" ")}</div>
      {report.lines.map((l, i) => (
        <div key={i} className={`r-line v-${l.verdict}`} style={{ animationDelay: `${0.3 + i * 0.08}s` }} title={l.why}>
          <span className="bar" />
          <span>{l.label}<span className="tiny faint" style={{ display: "block" }}>{LABEL[l.verdict]}</span></span>
          <span className="amt">{inr(l.amount)}</span>
        </div>
      ))}
      <div className="row between" style={{ paddingTop: 12, borderTop: "1px solid rgba(255,255,255,.2)", fontWeight: 600 }}>
        <span>Quoted total</span>
        <span className="num">{inr(report.quotedTotal ?? report.sumOfLines)}</span>
      </div>
    </div>
  );
}

function Scripts({ report }: { report: XrayReport }) {
  const [copied, setCopied] = useState<number | null>(null);
  const scripts = report.lines.filter((l) => l.say);
  if (!scripts.length) return null;
  return (
    <div className="glass pad">
      <div className="row" style={{ marginBottom: 12 }}><Sparkles size={18} className="amber" /><h3 className="h3">Say this to the dealer</h3></div>
      <div className="stack" style={{ gap: 10 }}>
        {scripts.map((l, i) => (
          <div key={i} className="say-card">
            <div>
              <div className="tiny muted">{l.label} · {inr(l.amount)}</div>
              <q style={{ fontSize: 14 }}>{l.say}</q>
            </div>
            <button className="icon-btn" aria-label="Copy" onClick={() => { navigator.clipboard?.writeText(l.say ?? ""); setCopied(i); setTimeout(() => setCopied(null), 1200); }}>
              {copied === i ? <Check className="mint" /> : <Copy />}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Xray() {
  const agent = useAgent();
  const [mode, setMode] = useState<"estimate" | "upload">("estimate");
  const [cat, setCat] = useState<Catalog | null>(null);
  const [city, setCity] = useState("Pune");
  const [car, setCar] = useState("creta");
  const [fair, setFair] = useState<FairPrice | null>(null);
  const [report, setReport] = useState<XrayReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [scanKey, setScanKey] = useState(0);

  useEffect(() => {
    api.catalog().then(setCat).catch(() => {});
  }, []);
  useEffect(() => {
    if (mode !== "estimate") return;
    api.fairPrice(car, city).then((f) => { setFair(f); setScanKey((k) => k + 1); }).catch((e) => setError(e.message));
  }, [car, city, mode]);

  async function run(p: Promise<XrayReport>) {
    setBusy(true);
    setError(null);
    try {
      setReport(await p);
      setScanKey((k) => k + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const selected = cat?.cars.find((c) => c.key === car);

  return (
    <div className="page wrap">
      <div className="section-head">
        <div className="eyebrow" data-fade>// quote x-ray · fair price engine</div>
        <h1 className="h1" data-split style={{ fontSize: "clamp(38px,6vw,76px)" }}>
          See what you <em>don't</em> need to pay.
        </h1>
      </div>

      <div className="seg" data-fade role="tablist">
        <button role="tab" aria-selected={mode === "estimate"} className={mode === "estimate" ? "on" : ""} onClick={() => setMode("estimate")}><MapPin size={15} /> Estimate by city</button>
        <button role="tab" aria-selected={mode === "upload"} className={mode === "upload" ? "on" : ""} onClick={() => setMode("upload")}><Upload size={15} /> Upload a quote</button>
      </div>

      {mode === "estimate" ? (
        <div className="xray-layout" style={{ marginTop: 18 }}>
          <div className="stack">
            <div className="glass pad">
              <div className="eyebrow">city</div>
              <div className="row" style={{ gap: 6, marginTop: 10 }}>
                {(cat?.cities ?? ["Pune"]).map((c) => <button key={c} className={`chip ${c === city ? "hud" : ""}`} onClick={() => setCity(c)}>{c}</button>)}
              </div>
              <div className="eyebrow" style={{ marginTop: 18 }}>car</div>
              <div className="car-pick">
                {(cat?.cars ?? []).map((c) => (
                  <button key={c.key} className={`car-opt ${c.key === car ? "on" : ""}`} onClick={() => setCar(c.key)}>
                    <b>{c.brand.replace("Maruti Suzuki", "Maruti")} {c.model}</b>
                    <span className="tiny muted">{c.segment} · {c.fuel}</span>
                  </button>
                ))}
              </div>
            </div>

            {fair && (
              <div className="glass spot pad corner">
                <div className="eyebrow warm">fair on-road in {fair.city}</div>
                <div className="big-save num amber" style={{ margin: "8px 0 2px" }}>{lakh(fair.fairOnRoad)}</div>
                <div className="small muted">{selected ? `${selected.brand} ${selected.model} ${selected.variant}` : ""}</div>
                <div className="stat-grid" style={{ marginTop: 14 }}>
                  <div className="stat"><div className="tiny muted">Typical dealer quote</div><div className="num coral">{lakh(fair.typicalQuote)}</div></div>
                  <div className="stat"><div className="tiny muted">Padding to refuse</div><div className="num amber">{inr(fair.report.avoidable + fair.report.toQuestion)}</div></div>
                  <div className="stat"><div className="tiny muted">Road tax ({fair.state})</div><div className="num">{Math.round(fair.roadTaxRate * 1000) / 10}%</div></div>
                  <div className="stat"><div className="tiny muted">Refundable TCS</div><div className="num mint">{inr(fair.report.refundable)}</div></div>
                </div>
                <div className="tiny faint row" style={{ gap: 6, marginTop: 12, alignItems: "flex-start", flexWrap: "nowrap" }}><Info size={13} style={{ flex: "none", marginTop: 2 }} /> {fair.note}</div>
                <button className="btn" style={{ marginTop: 12 }} onClick={() => agent.openAgent({ ask: `Is ${lakh(fair.fairOnRoad)} a fair on-road price for a ${selected?.brand} ${selected?.model} in ${fair.city}? What should I refuse?` })}><Sparkles /> Ask the agent</button>
              </div>
            )}
          </div>
          {fair && (
            <div className="stack" key={scanKey}>
              <Receipt report={fair.report} title={`Typical ${fair.city} dealer quote`} badge="estimated" />
              <Scripts report={fair.report} />
            </div>
          )}
        </div>
      ) : (
        <div className="xray-layout" style={{ marginTop: 18 }}>
          <div className="stack">
            <label
              className={`glass spot dropzone ${drag ? "drag" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) run(api.xray(f)); }}
            >
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) run(api.xray(f)); e.target.value = ""; }} />
              <span className="scan-target"><Camera /></span>
              <div>
                <div className="h3">{busy ? "Gemini is reading your quote…" : "Snap or drop your dealer quote"}</div>
                <div className="small muted">Photo, screenshot or PDF · up to 6 MB · never shared with dealers</div>
              </div>
              <span className="btn primary" style={{ pointerEvents: "none" }}>{busy ? "Scanning…" : "Choose file"}</span>
            </label>
            <button className="btn" onClick={() => run(api.xraySample())} disabled={busy}><FileText /> Try a sample quote</button>
            {error && <p className="error small"><AlertTriangle size={14} /> {error}</p>}
            {report && (
              <div className="glass spot pad corner">
                <div className="eyebrow warm">You could save up to</div>
                <div className="big-save num amber" style={{ margin: "8px 0 4px" }}>{inr(report.avoidable + report.toQuestion)}</div>
                <p className="small muted" style={{ marginTop: 0 }}>{report.headline}</p>
                <div className="stat-grid">
                  <div className="stat"><div className="tiny muted">Optional add-ons</div><div className="num coral">{inr(report.avoidable)}</div></div>
                  <div className="stat"><div className="tiny muted">Question these</div><div className="num amber">{inr(report.toQuestion)}</div></div>
                  <div className="stat"><div className="tiny muted">Refundable (TCS)</div><div className="num mint">{inr(report.refundable)}</div></div>
                  <div className="stat"><div className="tiny muted">You must pay</div><div className="num">{inr(report.requiredTotal)}</div></div>
                </div>
                {report.arithmeticMismatch != null && (
                  <div className="chip warn" style={{ marginTop: 12, whiteSpace: "normal" }}>
                    <AlertTriangle /> Printed total is {inr(Math.abs(report.arithmeticMismatch))} {report.arithmeticMismatch > 0 ? "more" : "less"} than its own lines. Ask why.
                  </div>
                )}
              </div>
            )}
          </div>
          {report && (
            <div className="stack" key={scanKey}>
              <Receipt report={report} title={report.extraction.dealerName ?? "Dealer quote"} badge={report.source === "sample" ? "sample" : "gemini read"} />
              <Scripts report={report} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
