// How the AI works (canvas I1–I4) and the ops desk (O1). Everything shown is the live desk log and state, nothing staged.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { desk, rs, TOOL_LABEL, unitRs, units, type Good, type Metrics } from "../../desk/api";
import { goodOf, ME, useFg } from "../store";
import { AI_NAV, Bar, Chip, Field, Grid, Head, Ic, Screen, Stat } from "../ui";
import { readProfile, Sparkle } from "../kit";

const t = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" });
const kg = (n: number, unit = "kg") => `${Math.round(n).toLocaleString("en-IN")} ${units(unit, n)}`;
const ACTOR: Record<string, [string, string]> = { agent: ["Gemini agent", ""], human: ["Person", "okb"], code: ["Code check", "wnb"] };

function Log({ limit = 40, compact = false }: { limit?: number; compact?: boolean }) {
  const { state } = useFg();
  const log = [...(state?.log ?? [])].reverse().slice(0, limit);
  if (!log.length) return <p className="mt" style={{ margin: 0 }}>No steps yet. Start a journey from the buyer app and every tool call shows up here.</p>;
  return (
    <div className="fgScroll" style={{ maxHeight: compact ? 420 : 620 }}>
      {log.map((e) => {
        const a = ACTOR[e.actor] ?? [e.actor, ""];
        return (
          <div key={e.id} className="row" style={{ gap: 12, padding: "11px 0", borderTop: "1px solid var(--line)", fontSize: 14, alignItems: "flex-start" }}>
            <span className="rb" style={{ width: 32, height: 32, flex: "none", background: e.ok ? "var(--okb)" : "var(--bdb)", color: e.ok ? "var(--ok)" : "var(--bd)" }}><Ic n={e.ok ? "check" : "alert"} s={14} w={2.6} /></span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="row" style={{ gap: 8, flexWrap: "wrap" }}><b>{TOOL_LABEL[e.tool] ?? e.tool}</b><Chip cls={a[1]}>{e.by ? `${e.by.replace("_agent", "").replace(/^./, (c) => c.toUpperCase())} agent · ADK` : a[0]}</Chip>{!compact && <span className="mono mt" style={{ fontSize: 11 }}>{e.tool}</span>}</span>
              <span className="mt" style={{ fontSize: 13, display: "block", marginTop: 3 }}>{e.summary}</span>
            </span>
            <span className="mono mt" style={{ fontSize: 11, textAlign: "right", flex: "none" }}>{t(e.at)}<br />{Math.round(e.ms)} ms</span>
          </div>
        );
      })}
    </div>
  );
}

// ================================================================ I1 the agent at work
export function Agent() {
  const { state } = useFg();
  const [m, setM] = useState<Metrics | null>(null);
  useEffect(() => { const f = () => desk.metrics().then(setM).catch(() => {}); f(); const t = setInterval(f, 5000); return () => clearInterval(t); }, []);
  const log = state?.log ?? [];
  const tools = new Set(log.map((e) => e.tool)).size;
  const human = log.filter((e) => e.actor === "human").length;
  const ms = log.length ? Math.round(log.reduce((s, e) => s + e.ms, 0) / log.length) : 0;
  return (
    <Screen ghost="Every Step, In The Open" photo="mkt3" gs={78} nav={AI_NAV} active="spark"
      tab={<><Field icon="spark" label="Model" value="Gemini (AI Studio)" caret={false} /><Field icon="shield" label="Money moves" value="Only by code + a person" caret={false} /><Field icon="file" label="State" value={state?.storage === "firestore" ? "Firestore" : "Local file"} caret={false} /></>}>
      <Grid cols="1.5fr 1fr">
        <div className="card"><Head t={<span className="row" style={{ gap: 8 }}><Sparkle s={17} />Live tool log</span>} right={<span className="mt" style={{ fontSize: 13 }}>updates every few seconds</span>} /><Log /></div>
        <div>
          <div className="card" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>
            <Stat v={log.length} l="Steps taken" /><Stat v={tools} l="Different tools" />
            <Stat v={human} l="Decisions by a person" cls="ok" /><Stat v={`${ms} ms`} l="Average step time (measured)" />
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <Head t="Phone calls, measured" right={<span className="mt" style={{ fontSize: 13 }}>{m?.storage === "firestore" ? "from Firestore" : ""}</span>} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14 }}>
              <Stat v={m ? `${m.answered}/${m.calls}` : "—"} l="Calls answered" />
              <Stat v={m?.voiceTurnMs.p50 != null ? `${Math.round(m.voiceTurnMs.p50)} ms` : "—"} l="Voice turn p50" />
              <Stat v={m?.voiceTurnMs.p95 != null ? `${Math.round(m.voiceTurnMs.p95)} ms` : "—"} l="p95" />
            </div>
            <p className="mt" style={{ margin: "12px 0 0", fontSize: 13 }}>Fallbacks used: {m && Object.keys(m.fallbacks).length ? Object.entries(m.fallbacks).map(([k, v]) => `${k.replace("_", " ")} ×${v}`).join(", ") : "none yet"}</p>
          </div>
          <div className="gl" style={{ borderRadius: 30, padding: 24, marginTop: 16 }}>
            <b>Who does what</b>
            {([["spark", "Gemini", "Understands the order, talks to sellers, reads the delivery photo."], ["shield", "Code", "Checks price caps, terms and photo results. Gemini cannot move money."], ["users", "A person", "Says yes to big orders and anything outside the rules."]] as const).map(([n, a, b]) => (
              <p key={a} className="row" style={{ gap: 10, margin: "14px 0 0", fontSize: 14, alignItems: "flex-start" }}><span className="rb on" style={{ width: 34, height: 34, flex: "none" }}><Ic n={n} s={15} /></span><span><b>{a}</b><br /><span className="mt">{b}</span></span></p>
            ))}
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ I2 prices: how pooling moves the price
function Tiers({ g, qty }: { g: Good; qty: number }) {
  const tiers = g.tiers ?? [[0, g.listPrice]];
  const top = tiers[0][1], low = tiers[tiers.length - 1][1];
  return (
    <div>
      {tiers.map(([q, p], i) => {
        const on = qty >= q && (i === tiers.length - 1 || qty < tiers[i + 1][0]);
        return (
          <div key={q} style={{ marginTop: 12 }}>
            <p className="row sb" style={{ margin: "0 0 6px", fontSize: 14, fontWeight: on ? 800 : 500 }}><span>{q ? `${kg(q, g.unit)}+` : "One buyer"}{on && " · this pool"}</span><span>{unitRs(p)}</span></p>
            <Bar pct={30 + (70 * (top - p)) / Math.max(1e-9, top - low)} color={on ? "var(--ac2)" : undefined} />
          </div>
        );
      })}
    </div>
  );
}
export function Prices() {
  const { state } = useFg();
  const pools = (state?.pools ?? []).slice(0, 4);
  return (
    <Screen ghost="Bigger Order, Better Price" photo="onionsacks" gs={78} nav={AI_NAV} active="chart"
      tab={<><Field icon="chart" label="Source" value="Desk price bands" caret={false} /><Field icon="alert" label="Prices" value="Indicative" caret={false} /></>}>
      {!state ? <div className="card">Loading…</div> : (
        <Grid cols="1fr 1fr">
          {pools.map((p) => {
            const g = goodOf(state, p.good);
            const best = [...p.quotes].sort((a, b) => a.price - b.price)[0];
            return (
              <div key={p.id} className="card">
                <Head t={p.goodName} right={<Chip>{kg(p.qty, p.unit)} pooled</Chip>} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14 }}>
                  <Stat v={unitRs(p.listPrice)} l="Alone" /><Stat v={unitRs(p.benchmarkPrice)} l="Pool band" /><Stat v={best ? unitRs(best.price) : "—"} l="Best quote" cls={best ? "ok" : ""} />
                </div>
                {g && <Tiers g={g} qty={p.qty} />}
              </div>
            );
          })}
        </Grid>
      )}
      <p className="fgNote" style={{ marginTop: 14 }}>Price bands are indicative. Live mandi prices from Agmarknet are the next source.</p>
    </Screen>
  );
}

// ================================================================ I3 pools
export function Pools() {
  const { state } = useFg();
  return (
    <Screen ghost="Pools Across Chennai" photo="tnagar" gs={78} nav={AI_NAV} active="users"
      tab={<><Field icon="users" label="Open pools" value={String(state?.pools.length ?? "…")} caret={false} /><Field icon="pin" label="City" value="Chennai" caret={false} /></>}>
      <div className="card">
        <Head t="Every pool on the desk" />
        <div className="row fgTableHead lbl" style={{ padding: "0 0 8px" }}><span style={{ flex: 1.5 }}>POOL</span><span style={{ flex: 1 }}>BUYERS</span><span style={{ flex: 1 }}>DISCOUNT</span><span style={{ flex: 1 }}>STATUS</span></div>
        {(state?.pools ?? []).map((p) => (
          <div key={p.id} className="row fgStack" style={{ padding: "14px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
            <span style={{ flex: 1.5 }}><b>{p.goodName}</b><br /><span className="mt" style={{ fontSize: 12 }}>{p.area} · by {p.neededBy}{p.buyers[ME] !== undefined ? " · you’re in" : ""}</span></span>
            <span style={{ flex: 1 }}>{p.members} · {kg(p.qty, p.unit)}</span>
            <span style={{ flex: 1 }}><Bar pct={Math.min(100, (p.tierDiscount / 0.137) * 100)} /><span className="mt" style={{ fontSize: 12 }}>−{(p.tierDiscount * 100).toFixed(1)}%</span></span>
            <span style={{ flex: 1 }}><Chip cls={p.status === "ordered" ? "okb" : p.status === "negotiating" ? "wnb" : ""}>{p.status}</Chip></span>
          </div>
        ))}
      </div>
    </Screen>
  );
}

// ================================================================ I4 rules and approvals
export function Rules() {
  const { state } = useFg();
  const ap = state?.approvals ?? [];
  return (
    <Screen ghost="Rules Before Money" photo="kitchen" gs={78} nav={AI_NAV} active="shield"
      tab={<><Field icon="shield" label="Buyer" value={readProfile().business || "Annapoorna Mess"} caret={false} /><Field icon="users" label="Approver" value={readProfile().name || "Senthil"} caret={false} /></>}>
      <Grid cols="1fr 1.2fr">
        <div className="card">
          <Head t="Buyer rules" right={<Link className="ac" to="/start/rules" style={{ fontWeight: 700, fontSize: 14 }}>Edit</Link>} />
          {([["Onion price cap", "₹31 / kg"], ["Tomato price cap", "₹26 / kg"], ["Advance to any seller", "Never"], ["Ask a person above", "₹1,00,000"], ["Payment", "Blocked, released on photo proof"]] as const).map(([a, b]) => (
            <p key={a} className="row sb" style={{ margin: 0, padding: "12px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}><span className="mt">{a}</span><b>{b}</b></p>
          ))}
          <p className="fgNote" style={{ marginTop: 12 }}>These are checked in code (desk/goods.py Policy), not by the model.</p>
        </div>
        <div className="card">
          <Head t="Approvals" />
          {!ap.length && <p className="mt" style={{ margin: 0 }}>Nothing has needed a person yet.</p>}
          {ap.map((a) => (
            <div key={a.id} style={{ padding: "12px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
              <p className="row sb" style={{ margin: 0 }}><b>{a.sellerName} · {rs(a.total)}</b><Chip cls={a.status === "approved" ? "okb" : a.status === "rejected" ? "bdb" : "wnb"}>{a.status}</Chip></p>
              <p className="mt" style={{ margin: "4px 0 0", fontSize: 13 }}>{a.reason}</p>
            </div>
          ))}
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ O1 ops desk
export function Ops() {
  const { state, refresh, tool, say } = useFg();
  const [busy, setBusy] = useState(false);
  const pending = (state?.approvals ?? []).filter((a) => a.status === "pending");
  const run = async (f: () => Promise<unknown>, msg: string) => { setBusy(true); try { await f(); await refresh(); say(msg); } catch (e) { say((e as Error).message); } finally { setBusy(false); } };
  const orders = state?.orders ?? [];
  const gmv = orders.filter((o) => o.status !== "cancelled").reduce((s, o) => s + o.total, 0);
  return (
    <Screen ghost="Toli Ops Desk" photo="mkt4" gs={78} nav={AI_NAV} active="phone"
      tab={<><Field icon="file" label="Orders" value={String(orders.length)} caret={false} /><Field icon="rupee" label="Pooled value" value={rs(Math.round(gmv))} caret={false} /><Field icon="alert" label="Waiting on a person" value={String(pending.length)} caret={false} /><Field icon="file" label="Data" value={state?.storage === "firestore" ? "Firestore · Mumbai" : "Local file"} caret={false} /></>}>
      <Grid cols="1.4fr 1fr">
        <div className="card"><Head t={<span className="row" style={{ gap: 8 }}><Sparkle s={17} />Everything the desk did</span>} /><Log limit={80} compact /></div>
        <div>
          <div className="card">
            <Head t="Waiting on a person" />
            {!pending.length && <p className="mt" style={{ margin: 0 }}>Nothing waiting.</p>}
            {pending.map((a) => (
              <div key={a.id} style={{ padding: "10px 0", borderTop: "1px solid var(--line)" }}>
                <p style={{ margin: 0, fontSize: 14 }}><b>{a.sellerName} · {rs(a.total)}</b><br /><span className="mt">{a.reason}</span></p>
                <div className="row" style={{ gap: 8, marginTop: 10 }}>
                  <button className="btn" style={{ height: 44 }} disabled={busy} onClick={() => run(() => desk.decide(a.id, true, "ops"), "Approved")}>Approve</button>
                  <button className="btn2" style={{ height: 44 }} disabled={busy} onClick={() => run(() => desk.decide(a.id, false, "ops"), "Rejected")}>Reject</button>
                </div>
              </div>
            ))}
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <Head t="Desk controls" />
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <button className="btn2" disabled={busy || !state?.canUndo} onClick={() => run(() => tool("undo_last"), "Undone")}><Ic n="left" s={16} />Undo last step</button>
              <button className="btn2" disabled={busy} onClick={() => { if (confirm("Reset the desk to its starting state?")) run(() => desk.reset(), "Desk reset"); }}>Reset desk</button>
            </div>
            <p className="fgNote" style={{ marginTop: 12 }}>The earlier desk view is still at <Link className="ac" to="/legacy">/legacy</Link>.</p>
          </div>
        </div>
      </Grid>
    </Screen>
  );
}
