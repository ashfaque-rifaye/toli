import { useMemo, useRef, useState } from "react";
import {
  Activity, BadgeCheck, Camera, Check, CircleAlert, Gauge, Landmark, Languages, Lock, PhoneCall, ShieldCheck,
  Store, Truck, Undo2, Unlock, Upload, Users, X,
} from "lucide-react";
import { art, big, TOOL_LABEL, unitRs, units, type Approval, type DeskState, type LogEntry, type Order, type Pool, type Seller } from "./api";

/* ---------- small atoms ---------- */

export function Avatar(props: { src?: string; name: string; size?: number }) {
  return <AvatarImg key={props.src ?? ""} {...props} />;
}

function AvatarImg({ src, name, size = 44 }: { src?: string; name: string; size?: number }) {
  const [bad, setBad] = useState(!src);
  const initials = name.split(" ").map((w) => w[0]).slice(0, 2).join("");
  return (
    <span className="d-avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {!bad && src ? <img src={src} alt="" loading="lazy" onError={() => setBad(true)} /> : initials}
    </span>
  );
}

/* ---------- journey stepper ---------- */

const STEPS = [
  { k: "pool", label: "Pooled" },
  { k: "calls", label: "Sellers called" },
  { k: "deal", label: "Deal" },
  { k: "approved", label: "Approved" },
  { k: "order", label: "Ordered" },
  { k: "blocked", label: "Money blocked" },
  { k: "proof", label: "Proof" },
  { k: "paid", label: "Paid" },
];

export function journeyIndex(pool?: Pool, order?: Order, approval?: Approval): number {
  if (!pool) return -1;
  if (order?.payment?.status === "released") return 7;
  if (order?.proof?.ok) return 6;
  if (order?.payment?.status === "blocked") return 5;
  if (order) return 4;
  if (approval?.status === "approved") return 3;
  if (pool.quotes.some((q) => q.outcome !== "opening")) return 2;
  if (pool.quotes.length) return 1;
  return 0;
}

export function Journey({ at, waiting }: { at: number; waiting?: string }) {
  return (
    <ol className="d-journey" aria-label="Order progress">
      {STEPS.map((s, i) => (
        <li key={s.k} className={i < at ? "done" : i === at ? "now" : ""}>
          <span className="dot">{i <= at ? <Check size={12} /> : i + 1}</span>
          <span className="lbl">{s.label}</span>
        </li>
      ))}
      {waiting && <li className="wait"><span className="pulse-dot" /> {waiting}</li>}
    </ol>
  );
}

/* ---------- pool ---------- */

export function PoolCard({ pool, buyer, art: goodArt }: { pool: Pool; buyer: string; art?: string }) {
  const mine = pool.buyers[buyer] ?? 0;
  const save = (pool.listPrice - pool.benchmarkPrice) * pool.qty;
  const pct = Math.round(pool.tierDiscount * 1000) / 10;
  return (
    <section className="d-card glass d-pool">
      <div className="d-pool-art">{goodArt && <img src={art(goodArt)} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}</div>
      <div className="d-pool-body">
        <div className="eyebrow">Buying together · {pool.area}</div>
        <h3 className="h2 d-title">{pool.goodName}</h3>
        <div className="d-stats">
          <div><b className="num">{pool.members}</b><span>buyers</span></div>
          <div><b className="num">{pool.qty.toLocaleString("en-IN")}</b><span>{units(pool.unit, pool.qty)} pooled</span></div>
          <div><b className="num">{mine.toLocaleString("en-IN")}</b><span>yours</span></div>
        </div>
        <div className="d-price">
          <div><span className="faint small">Alone</span><b className="num strike-soft">{unitRs(pool.listPrice)}</b></div>
          <div className="arrow">→</div>
          <div><span className="faint small">Big-buyer price</span><b className="num mint">{unitRs(pool.benchmarkPrice)}</b></div>
          <span className="chip good">−{pct}%</span>
        </div>
        <div className="d-save">Group saving at target: <b className="amber num">{big(save)}</b> <span className="faint">· yours {big((pool.listPrice - pool.benchmarkPrice) * mine)}</span></div>
      </div>
    </section>
  );
}

/* ---------- seller calls ---------- */

export function SellerCalls({ pool, sellers }: { pool: Pool; sellers: Seller[] }) {
  const [lang, setLang] = useState<"native" | "en">("native");
  const [open, setOpen] = useState<string | null>(null);
  if (!pool.quotes.length) return null;
  const best = Math.min(...pool.quotes.filter((q) => q.terms === "upi_reserve").map((q) => q.price));
  return (
    <section className="d-card glass">
      <div className="row between">
        <div>
          <div className="eyebrow warm">Toli called {pool.quotes.length} seller{pool.quotes.length > 1 ? "s" : ""}</div>
          <h3 className="h3" style={{ marginTop: 6 }}>Prices planned by code, spoken by Gemini</h3>
        </div>
        <button className="chip" onClick={() => setLang(lang === "en" ? "native" : "en")} aria-label="Toggle transcript language">
          <Languages /> {lang === "en" ? "English" : "Original"}
        </button>
      </div>
      <div className="d-calls">
        {pool.quotes.map((q) => {
          const s = sellers.find((x) => x.id === q.seller);
          const blocked = q.terms !== "upi_reserve";
          const isBest = !blocked && q.price === best;
          const opening = openingOf(q);
          return (
            <div key={q.seller} className={`d-call ${isBest ? "best" : ""} ${blocked ? "blocked" : ""}`}>
              <button className="d-call-head" onClick={() => setOpen(open === q.seller ? null : q.seller)} aria-expanded={open === q.seller}>
                <Avatar src={art(s?.art ?? "")} name={q.person} />
                <div className="d-call-who">
                  <b>{q.sellerName}</b>
                  <span className="faint tiny">{s?.area} · {s?.km} km · ★ {s?.rating} {s?.phoneOnly && <em className="d-tag">phone only</em>}</span>
                </div>
                <div className="d-call-price">
                  {opening !== q.price && <span className="faint tiny strike-soft">{unitRs(opening)}</span>}
                  <b className={`num ${isBest ? "mint" : ""}`}>{unitRs(q.price)}</b>
                  <span className={`chip ${q.outcome === "accepted" ? "good" : q.outcome === "countered" ? "warn" : ""}`}>{blocked ? "cash advance ✕" : q.outcome}</span>
                </div>
              </button>
              {open === q.seller && (
                <div className="transcript">
                  {q.transcript.map((l, i) => (
                    <div key={i} className={`tline ${l.who === "Toli" ? "toli" : "dealer"}`}>
                      <span className="who">{l.who}</span>
                      <span>{lang === "en" ? l.en : l.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="faint tiny" style={{ margin: "10px 2px 0" }}>Seller side is simulated (fictional traders). Tap a seller to read the call.</p>
    </section>
  );
}

function openingOf(q: { transcript: { who: string; en: string }[]; price: number }): number {
  const m = q.transcript.find((l) => l.who !== "Toli")?.en.match(/₹([\d,]+(?:\.\d+)?)/);
  return m ? Number(m[1].replace(/,/g, "")) : q.price;
}

/* ---------- approval ---------- */

export function ApprovalCard({ a, unit, onDecide }: { a: Approval; unit: string; onDecide: (yes: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const go = async (yes: boolean) => { setBusy(true); try { await onDecide(yes); } finally { setBusy(false); } };
  return (
    <section className={`d-card glass d-approval ${a.status}`}>
      <div className="row between">
        <div className="eyebrow warm"><ShieldCheck size={13} /> Needs {a.approver}'s yes</div>
        <span className={`chip ${a.status === "approved" ? "good" : a.status === "rejected" ? "bad" : "warn"}`}>{a.status}</span>
      </div>
      <h3 className="h3" style={{ margin: "8px 0 4px" }}>{a.sellerName} · {unitRs(a.price)}/{unit} · total {big(a.total)}</h3>
      <ul className="d-issues">{a.issues.map((i) => <li key={i}><CircleAlert size={14} /> {i}</li>)}</ul>
      {a.status === "pending" && (
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn amber" disabled={busy} onClick={() => go(true)}><Check /> Approve</button>
          <button className="btn" disabled={busy} onClick={() => go(false)}><X /> Reject</button>
          <span className="faint tiny">Only a person can approve. The agent can't.</span>
        </div>
      )}
    </section>
  );
}

/* ---------- order, payment and proof ---------- */

export function OrderCard({ o, kind, onTool, onProof }: {
  o: Order; kind: "produce" | "box" | "car";
  onTool: (n: string, a?: Record<string, unknown>) => Promise<unknown>;
  onProof: (photo: Blob, extra: { observed_qty?: number; vin?: string; odometer_km?: number }) => Promise<string>;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [qty, setQty] = useState(String(o.qty));
  const [vin, setVin] = useState("");
  const [odo, setOdo] = useState("");
  const pay = o.payment;
  const run = async (label: string, f: () => Promise<unknown>) => {
    setBusy(label); setNote(null);
    try { const r = await f(); if (typeof r === "string") setNote(r); } catch (e) { setNote((e as Error).message); } finally { setBusy(null); }
  };
  const extra = () => ({ observed_qty: Number(qty) || o.qty, vin: vin || undefined, odometer_km: odo ? Number(odo) : undefined });
  const sample = (good: boolean) =>
    kind === "car"
      ? { order_id: o.id, vin: good ? "MA3EWDE1S00123456" : "MA3EWDE1S0012", odometer_km: good ? 12 : 1840, notes: "Sample reading (demo)" }
      : { order_id: o.id, observed_qty: good ? o.qty : o.qty * 0.9, grade: good ? "A" : "B", notes: "Sample reading (demo)" };

  return (
    <section className="d-card glass d-order">
      <div className="row between">
        <div className="eyebrow"><Truck size={13} /> Order {o.id}</div>
        <span className={`chip ${o.status === "settled" ? "good" : o.status === "disputed" ? "bad" : "hud"}`}>{o.status.replace("_", " ")}</span>
      </div>
      <h3 className="h3" style={{ margin: "8px 0" }}>{o.qty.toLocaleString("en-IN")} {units(o.unit, o.qty)} · {o.sellerName} · {unitRs(o.price)}/{o.unit}</h3>
      <div className="d-money">
        <div><span className="faint small">List price</span><b className="num strike-soft">{big(o.listTotal)}</b></div>
        <div><span className="faint small">Group pays</span><b className="num">{big(o.total)}</b></div>
        <div className="hl"><span className="faint small">Group saves</span><b className="num amber">{big(o.saving)}</b></div>
      </div>

      <div className={`d-rail ${pay?.status ?? "none"}`}>
        {pay?.status === "released" ? <Unlock /> : <Lock />}
        <div>
          <b>{!pay ? "Payment not secured yet" : pay.status === "blocked" ? `${big(o.total)} blocked in ${o.members} buyers' own banks` : pay.status === "released" ? `Paid to ${o.sellerName} by UPI` : `Payment ${pay.status}`}</b>
          <div className="faint tiny">{pay ? `${pay.rail} · Toli never holds the money` : "UPI Reserve Pay (mock): money is blocked, not moved"}</div>
        </div>
        {!pay && <button className="btn sm amber" disabled={!!busy} onClick={() => run("pay", () => onTool("secure_payment", { order_id: o.id }))}>Block payment</button>}
      </div>

      {pay?.status === "blocked" && !o.proof?.ok && (
        <div className="d-proof">
          <div className="eyebrow"><Camera size={13} /> Vision Proof · show the delivery</div>
          <div className="d-proof-fields">
            {kind === "car" ? (
              <>
                <label>VIN (optional)<input className="input" value={vin} onChange={(e) => setVin(e.target.value)} placeholder="read from photo" /></label>
                <label>Odometer km (optional)<input className="input" inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value)} placeholder="read from photo" /></label>
              </>
            ) : (
              <label>Weighbridge / count ({o.unit})<input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
            )}
          </div>
          <div className="row">
            <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (f) run("photo", () => onProof(f, extra()));
            }} />
            <button className="btn primary" disabled={!!busy} onClick={() => file.current?.click()}><Upload /> {busy === "photo" ? "Gemini is checking…" : "Photo of delivery"}</button>
            <button className="btn sm" disabled={!!busy} onClick={() => run("s1", () => onTool("verify_delivery", sample(true)))}>Sample: good</button>
            <button className="btn sm" disabled={!!busy} onClick={() => run("s2", () => onTool("verify_delivery", sample(false)))}>Sample: bad</button>
          </div>
          <p className="faint tiny">Gemini describes the photo; code decides pass or fail. On a live call, use the camera button instead.</p>
        </div>
      )}

      {o.proof && (
        <div className={`d-checks ${o.proof.ok ? "ok" : "bad"}`}>
          {o.proof.checks.map((c) => (
            <div key={c.check} className="row"><span className={c.ok ? "mint" : "coral"}>{c.ok ? <BadgeCheck size={16} /> : <CircleAlert size={16} />}</span> {c.check} <span className="faint tiny">seen: {String(c.seen)}</span></div>
          ))}
          {o.proof.notes && <div className="faint tiny">{o.proof.notes}</div>}
          {!o.proof.ok && pay?.status === "blocked" && <div className="small coral">Money stays blocked. Retake the proof once the seller fixes it.</div>}
        </div>
      )}

      {pay?.status === "blocked" && o.proof?.ok && (
        <button className="btn amber block" style={{ marginTop: 12 }} disabled={!!busy} onClick={() => run("rel", () => onTool("release_payment", { order_id: o.id }))}>
          <Unlock /> Release {big(o.total)} to {o.sellerName}
        </button>
      )}
      {note && <p className="small" style={{ marginTop: 10 }}>{note}</p>}
    </section>
  );
}

export function CreditCard({ data }: { data: any }) {
  return (
    <section className="d-card glass">
      <div className="eyebrow"><Landmark size={13} /> {data.lender}</div>
      <div className="row between" style={{ marginTop: 8 }}>
        <h3 className="h3">{data.decision}{data.rate ? ` · ${data.rate}` : ""}</h3>
        <span className="chip hud">score {data.score}</span>
      </div>
      <p className="small muted" style={{ margin: "6px 0 0" }}>Limit {big(data.limit)} for {big(data.amount)} · basis: {data.basis}</p>
      <p className="faint tiny" style={{ margin: "4px 0 0" }}>{data.note}</p>
    </section>
  );
}

/* ---------- console ---------- */

export type Usage = { inAudio: number; inText: number; inImage: number; out: number; secs: number };
// Conservative upper-bound list rates (USD per 1M tokens) and ₹88/$. Labelled "est." in the UI.
const RATE = { inAudio: 3, inText: 0.5, inImage: 1, out: 12, inr: 88 };
export const costInr = (u: Usage) => ((u.inAudio * RATE.inAudio + u.inText * RATE.inText + u.inImage * RATE.inImage + u.out * RATE.out) / 1e6) * RATE.inr;

export function Console({ s, usage, onUndo, onReset }: { s: DeskState | null; usage: Usage; onUndo: () => void; onReset: () => void }) {
  const log = useMemo(() => [...(s?.log ?? [])].reverse().slice(0, 40), [s?.log]);
  const ms = log.filter((l) => l.actor !== "human");
  const avg = ms.length ? ms.reduce((a, b) => a + b.ms, 0) / ms.length : 0;
  const inr = costInr(usage);
  const perMin = usage.secs > 5 ? inr / (usage.secs / 60) : 0;
  return (
    <aside className="d-console glass" aria-label="Action log">
      <div className="row between">
        <div className="eyebrow"><Activity size={13} /> Action log</div>
        <div className="row" style={{ gap: 6 }}>
          <button className="chip" disabled={!s?.canUndo} onClick={onUndo} title="Undo the last reversible step"><Undo2 /> Undo</button>
          <button className="chip" onClick={onReset} title="Reset the demo">Reset</button>
        </div>
      </div>
      <div className="d-meters">
        <div><Gauge size={14} /><b className="num">{avg ? avg.toFixed(1) : "–"}</b><span>ms / tool (code)</span></div>
        <div><PhoneCall size={14} /><b className="num">{usage.secs ? `${Math.floor(usage.secs / 60)}:${String(usage.secs % 60).padStart(2, "0")}` : "–"}</b><span>live call</span></div>
        <div><b className="num">{inr ? `₹${inr.toFixed(2)}` : "–"}</b><span>Gemini cost (est.)</span></div>
        <div><b className="num">{perMin ? `₹${perMin.toFixed(2)}` : "–"}</b><span>per call minute</span></div>
      </div>
      <ol className="d-log">
        {log.length === 0 && <li className="empty faint small">Nothing yet. Speak to Toli or press <b>Run demo</b>. Every tool call lands here with its latency.</li>}
        {log.map((l) => <LogRow key={l.id} l={l} />)}
      </ol>
    </aside>
  );
}

function LogRow({ l }: { l: LogEntry }) {
  const actor = l.actor === "human" ? "person" : l.actor === "console" ? "demo" : l.actor;
  return (
    <li className={l.ok ? "" : "fail"}>
      <span className="t mono">{new Date(l.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
      <span className="what"><b>{TOOL_LABEL[l.tool] ?? l.tool}</b> <span className={`who ${actor}`}>{actor}</span><br /><span className="muted">{l.summary}</span></span>
      <span className="ms mono">{l.ms ? `${l.ms}ms` : ""}</span>
    </li>
  );
}

/* ---------- seller directory (before any call) ---------- */

export function SellerList({ sellers, good }: { sellers: Seller[]; good: string }) {
  const list = sellers.filter((s) => s.goods.includes(good));
  return (
    <section className="d-card glass">
      <div className="eyebrow warm"><Store size={13} /> Sellers Toli can call · {list.filter((s) => s.phoneOnly).length} have no app or website</div>
      <div className="d-sellers">
        {list.map((s) => (
          <div key={s.id} className="d-seller">
            <Avatar src={art(s.art)} name={s.person} size={52} />
            <b className="small">{s.name}</b>
            <span className="faint tiny">{s.area} · ★ {s.rating}</span>
            {s.phoneOnly && <em className="d-tag">phone only</em>}
          </div>
        ))}
      </div>
    </section>
  );
}

export function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="d-card glass d-empty">
      <Users size={22} className="cyan" />
      <h3 className="h3">{title}</h3>
      <div className="muted small">{children}</div>
    </section>
  );
}
