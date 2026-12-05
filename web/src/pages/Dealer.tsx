import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, CheckCircle2, EyeOff, FileUp, Wand2 } from "lucide-react";
import { api, fmtDate, inr, lakh } from "../api";
import type { Catalog, DealerPool, QuoteLine } from "../types";

/** Dealer Desk: dealers see only the dealer-safe view of a Toli and submit an itemised group offer. */
export default function Dealer() {
  const [pools, setPools] = useState<DealerPool[]>([]);
  const [cat, setCat] = useState<Catalog | null>(null);
  const [sel, setSel] = useState<DealerPool | null>(null);
  const [lines, setLines] = useState<QuoteLine[]>([]);
  const [discount, setDiscount] = useState("50000");
  const [form, setForm] = useState({ dealerName: "", deliveryBy: "2027-01-10", units: "6", stock: "2026-11" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api.dealerPools().then((p) => { setPools(p); setSel(p[0] ?? null); }).catch(() => {});
    api.catalog().then(setCat).catch(() => {});
  }, []);

  const carKey = useMemo(() => cat?.cars.find((c) => sel && c.model.toLowerCase() === sel.model.toLowerCase())?.key, [cat, sel]);

  async function fromTemplate() {
    if (!sel || !carKey) return;
    const f = await api.fairPrice(carKey, sel.city);
    setLines(f.report.lines.filter((l) => ["ex_showroom", "road_tax_rto", "registration", "insurance", "fastag"].includes(l.category)).map(({ label, category, amount }) => ({ label, category, amount })));
    setMsg("Loaded the standard on-road lines for this city. Adjust the group discount below.");
  }

  async function fromUpload(file: File) {
    setBusy(true);
    setMsg("Gemini is reading your quote…");
    try {
      const r = await api.xray(file);
      setLines(r.lines.filter((l) => l.verdict !== "refundable").map(({ label, category, amount }) => ({ label, category, amount })));
      setMsg(`Read ${r.lines.length} lines from your quote.`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const total = lines.reduce((a, l) => a + l.amount, 0) - (Number(discount) || 0);

  async function submit() {
    if (!sel || !lines.length || !form.dealerName.trim()) return setMsg("Add your dealership name and the quote lines first.");
    setBusy(true);
    try {
      await api.submitOffer({
        poolId: sel.id,
        dealerName: form.dealerName.trim(),
        dealerRating: null,
        variant: cat?.cars.find((c) => c.key === carKey)?.variant ?? sel.model,
        lines: [...lines, { label: "Group discount (Toli)", category: "discount", amount: -(Number(discount) || 0) }],
        deliveryBy: form.deliveryBy,
        unitsAvailable: Math.max(1, Number(form.units) || 1),
        manufacturingMonth: form.stock || null,
      });
      setDone(true);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page wrap">
      <div className="section-head">
        <div className="eyebrow" data-fade>// dealer desk</div>
        <h1 className="h1" data-split style={{ fontSize: "clamp(38px,6vw,76px)" }}>
          Committed buyers. <em>Zero lead cost.</em>
        </h1>
        <p className="muted" data-fade>Every buyer here has placed a refundable ₹10,000 commitment. Make one itemised group offer; Toli ranks offers by true on-road price, delivery and stock age.</p>
      </div>

      {done && sel ? (
        <div className="glass pad corner stack" style={{ justifyItems: "start" }}>
          <CheckCircle2 size={44} className="mint" />
          <h2 className="h2" style={{ fontSize: 30 }}>Offer submitted to the <em>{sel.city} {sel.model}</em> Toli</h2>
          <p className="muted">True on-road per car: <b className="num">{lakh(total)}</b>. Buyers see it ranked against other dealers.</p>
          <Link className="btn primary" to={`/tolis/${encodeURIComponent(sel.id)}`}>See the dealer race</Link>
        </div>
      ) : (
        <div className="dealer-layout">
          <div className="stack">
            <div className="eyebrow">open tolis</div>
            {pools.map((p) => (
              <button key={p.id} className={`glass dpool ${sel?.id === p.id ? "on" : ""}`} onClick={() => { setSel(p); setLines([]); setMsg(null); }}>
                <div>
                  <b>{p.brand} {p.model}</b>
                  <div className="tiny muted">{p.city} · {p.fuel} · {p.transmission} · by {fmtDate(p.deliveryBy)}</div>
                </div>
                <span className="chip hud">{p.committed} committed</span>
              </button>
            ))}
            <div className="tiny muted row" style={{ gap: 6 }}><EyeOff size={13} /> Buyer names, budgets and limits are never shown to dealers.</div>
          </div>

          {sel && (
            <div className="glass pad stack">
              <div className="row between">
                <div>
                  <div className="eyebrow warm">your offer</div>
                  <div className="h3" style={{ marginTop: 4 }}>{sel.brand} {sel.model} · {sel.city} · {sel.committed} buyers</div>
                </div>
                <Building2 className="cyan" />
              </div>
              <input className="input" placeholder="Dealership name" value={form.dealerName} onChange={(e) => setForm({ ...form, dealerName: e.target.value })} />
              <div className="row">
                <label className="btn"><FileUp /> {busy ? "Reading…" : "Upload your quote"}<input type="file" hidden accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) fromUpload(f); e.target.value = ""; }} /></label>
                <button className="btn" onClick={fromTemplate} disabled={!carKey}><Wand2 /> Use the city template</button>
              </div>
              {msg && <div className="small muted">{msg}</div>}
              {lines.length > 0 && (
                <div className="mini-rows">
                  {lines.map((l, i) => <div key={i} className="r"><span>{l.label}</span><span className="num">{inr(l.amount)}</span></div>)}
                </div>
              )}
              <div className="dealer-grid">
                <label><span className="tiny muted">Group discount ₹</span><input className="input" inputMode="numeric" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/\D/g, ""))} /></label>
                <label><span className="tiny muted">Delivery by</span><input className="input" type="date" value={form.deliveryBy} onChange={(e) => setForm({ ...form, deliveryBy: e.target.value })} /></label>
                <label><span className="tiny muted">Units available</span><input className="input" inputMode="numeric" value={form.units} onChange={(e) => setForm({ ...form, units: e.target.value.replace(/\D/g, "") })} /></label>
                <label><span className="tiny muted">Stock month</span><input className="input" type="month" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} /></label>
              </div>
              <div className="row between">
                <div><div className="tiny muted">True on-road per car</div><div className="num" style={{ font: "600 28px var(--sans)" }}>{lines.length ? lakh(total) : "—"}</div></div>
                <button className="btn amber" onClick={submit} disabled={busy}>Submit group offer</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
