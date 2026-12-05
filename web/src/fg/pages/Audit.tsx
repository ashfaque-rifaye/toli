// Audit and analytics (O2): who opened Toli, when, on what device, what they did, and how the journey converts.
// Every number comes from /api/audit (Firestore audit_events + audit_visitors), recorded by fg/track.ts and the API middleware.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { audit, type AuditEvent, type AuditSummary, type Kv } from "../../desk/api";
import { useFg } from "../store";
import { AI_NAV, Chip, Field, Grid, Head, Ic, Screen, Stat } from "../ui";

const IST = "Asia/Kolkata";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit" });
const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`;
};
const dur = (sec: number | null | undefined) => (sec == null ? "—" : sec < 60 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} m ${Math.round(sec % 60)} s`);
const n = (x: number) => x.toLocaleString("en-IN");
const tag = (vid: string) => (vid ? "V-" + vid.slice(0, 5).toUpperCase() : "System");
const RANGES: [number, string][] = [[1, "Today"], [7, "7 days"], [14, "14 days"], [30, "30 days"]];
const KIND: Record<string, [string, string]> = { view: ["Opened", ""], leave: ["Left", ""], identify: ["Sign-in", "okb"], action: ["Action", "wnb"] };

// ---------------------------------------------------------------- charts (one series each: one hue, hover for values)
function Columns({ data, label, h = 150 }: { data: { x: string; v: number; tip: string }[]; label: string; h?: number }) {
  const [hi, setHi] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.v));
  const W = 100 / data.length;
  return (
    <figure style={{ margin: 0 }} aria-label={label}>
      <div style={{ position: "relative", height: h, borderBottom: "1px solid var(--line)" }} onMouseLeave={() => setHi(null)}>
        <span className="mt mono" style={{ position: "absolute", left: 0, top: -2, fontSize: 11 }}>{n(max)}</span>
        <span aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: 14, borderTop: "1px dashed var(--line)" }} />
        {data.map((d, i) => (
          <span key={d.x} onMouseEnter={() => setHi(i)} onFocus={() => setHi(i)} tabIndex={0} aria-label={d.tip}
            style={{ position: "absolute", bottom: 0, left: `${i * W}%`, width: `${W}%`, height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center", outline: "none" }}>
            <span style={{ width: "calc(100% - 2px)", maxWidth: 34, height: `${(d.v / max) * (h - 18)}px`, minHeight: d.v ? 3 : 0, borderRadius: "4px 4px 0 0",
              background: "var(--ac)", opacity: hi === null || hi === i ? 1 : 0.45, transition: "opacity .15s" }} />
          </span>
        ))}
        {hi !== null && (
          <span role="status" style={{ position: "absolute", bottom: h - 8, left: `${Math.min(80, Math.max(0, hi * W - 6))}%`, background: "var(--card)", border: "1px solid var(--line)",
            borderRadius: 12, padding: "6px 10px", fontSize: 12, whiteSpace: "nowrap", boxShadow: "0 6px 18px rgba(0,0,0,.12)", pointerEvents: "none", zIndex: 2 }}>{data[hi].tip}</span>
        )}
      </div>
      <figcaption className="row sb mt mono" style={{ fontSize: 11, marginTop: 6 }}>
        <span>{data[0]?.x}</span><span>{data[Math.floor(data.length / 2)]?.x}</span><span>{data[data.length - 1]?.x}</span>
      </figcaption>
    </figure>
  );
}

function Bars({ rows, unit = "", total }: { rows: { k: ReactNode; n: number; sub?: string }[]; unit?: string; total?: number }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  const sum = total ?? rows.reduce((s, r) => s + r.n, 0);
  if (!rows.length) return <p className="mt" style={{ margin: 0, fontSize: 14 }}>Nothing yet.</p>;
  return (
    <div>
      {rows.map((r, i) => (
        <div key={i} style={{ marginTop: i ? 10 : 0 }} title={`${n(r.n)}${unit}${sum ? ` · ${Math.round((100 * r.n) / sum)}%` : ""}`}>
          <p className="row sb" style={{ margin: "0 0 5px", fontSize: 13 }}><span>{r.k}{r.sub && <span className="mt"> · {r.sub}</span>}</span><b className="mono">{n(r.n)}{unit}{sum ? <span className="mt" style={{ fontWeight: 500 }}> · {Math.round((100 * r.n) / sum)}%</span> : null}</b></p>
          <span className="bar" style={{ display: "block", height: 7 }}><i style={{ width: `${(100 * r.n) / max}%` }} /></span>
        </div>
      ))}
    </div>
  );
}

const kv = (rows: Kv[]) => rows.map((r) => ({ k: r.k, n: r.n }));

// ---------------------------------------------------------------- trail
function Trail({ vid, setVid }: { vid: string; setVid: (v: string) => void }) {
  const [kind, setKind] = useState("");
  const [rows, setRows] = useState<AuditEvent[]>([]);
  const [more, setMore] = useState(true);
  useEffect(() => {
    let live = true;
    const f = () => audit.events({ kind, vid, limit: 60 }).then((r) => { if (live) { setRows(r); setMore(r.length === 60); } }).catch(() => {});
    f(); const t = setInterval(f, 8000); return () => { live = false; clearInterval(t); };
  }, [kind, vid]);
  const older = () => audit.events({ kind, vid, limit: 60, before: rows[rows.length - 1]?.at }).then((r) => { setRows((x) => [...x, ...r]); setMore(r.length === 60); });
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <Head t="Audit trail" right={<span className="mt" style={{ fontSize: 13 }}>newest first · India time</span>} />
      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {([["", "Everything"], ["view", "Screens opened"], ["action", "Actions"], ["identify", "Sign-ins"], ["leave", "Time on screen"]] as const).map(([k, l]) => (
          <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)} style={kind === k ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{l}</button>
        ))}
        {vid && <button className="chip okb" onClick={() => setVid("")}>Visitor {tag(vid)} <Ic n="x" s={12} /></button>}
      </div>
      <div className="row fgTableHead lbl" style={{ padding: "0 0 8px", gap: 12 }}><span style={{ width: 150 }}>WHEN</span><span style={{ width: 90 }}>WHO</span><span style={{ flex: 1 }}>WHAT</span><span style={{ width: 170 }}>DEVICE</span><span style={{ width: 90, textAlign: "right" }}>RESULT</span></div>
      <div className="fgScroll" style={{ maxHeight: 560 }}>
        {!rows.length && <p className="mt" style={{ margin: 0 }}>Nothing recorded for this filter yet.</p>}
        {rows.map((e) => {
          const k = KIND[e.kind] ?? [e.kind, ""];
          const who = e.business || e.role || e.phone;
          return (
            <div key={e.id} className="row fgStack" style={{ gap: 12, padding: "10px 0", borderTop: "1px solid var(--line)", fontSize: 13, alignItems: "center" }}>
              <span className="mono mt" style={{ width: 150, fontSize: 12 }}>{when(e.at)}</span>
              <span style={{ width: 90 }}>{e.vid ? <button className="chip" onClick={() => setVid(e.vid)} title="Show only this visitor">{tag(e.vid)}</button> : <Chip>System</Chip>}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="row" style={{ gap: 8, flexWrap: "wrap" }}><Chip cls={k[1]}>{k[0]}</Chip><b>{e.kind === "action" ? e.detail : e.path}</b></span>
                <span className="mt" style={{ fontSize: 12, display: "block", marginTop: 2 }}>
                  {e.kind === "action" ? `${e.method ?? "POST"} ${e.path}` : e.kind === "leave" ? `spent ${dur((e.ms ?? 0) / 1000)}` : e.kind === "identify" ? who : e.ref ? `from ${e.ref}` : ""}
                </span>
              </span>
              <span className="mt" style={{ width: 170, fontSize: 12 }}>{e.device} · {e.browser} · {e.os}{e.ip ? <><br />IP {e.ip}</> : null}</span>
              <span className="mono" style={{ width: 90, textAlign: "right", fontSize: 12 }}>
                {e.kind === "action" ? <><Chip cls={(e.status ?? 200) >= 400 ? "bdb" : "okb"}>{e.status ?? "—"}</Chip><br /><span className="mt">{e.ms ?? "—"} ms</span></> : ""}
              </span>
            </div>
          );
        })}
      </div>
      {more && rows.length > 0 && <button className="btn2" style={{ marginTop: 12 }} onClick={older}>Show older</button>}
    </div>
  );
}

// ---------------------------------------------------------------- screen
export function Audit() {
  const { state } = useFg();
  const [days, setDays] = useState(7);
  const [bots, setBots] = useState(false);
  const [s, setS] = useState<AuditSummary | null>(null);
  const [err, setErr] = useState("");
  const [vid, setVid] = useState("");
  useEffect(() => {
    let live = true;
    const f = () => audit.summary(days, bots).then((x) => { if (live) { setS(x); setErr(""); } }).catch((e) => live && setErr((e as Error).message));
    f(); const t = setInterval(f, 10000); return () => { live = false; clearInterval(t); };
  }, [days, bots]);

  const k = s?.kpi;
  const daily = useMemo(() => (s?.byDay ?? []).map((d) => {
    const dt = new Date(d.day + "T00:00:00");
    const x = dt.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    return { x, v: d.views, tip: `${x}: ${n(d.views)} screens, ${n(d.visitors)} visitors, ${n(d.actions)} actions` };
  }), [s]);
  const hourly = useMemo(() => (s?.byHour ?? []).map((v, h) => {
    const x = `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
    return { x, v, tip: `${x}–${(h + 1) % 12 || 12} ${h + 1 < 12 || h + 1 === 24 ? "am" : "pm"}: ${n(v)} screens` };
  }), [s]);
  const top = s?.funnel[0]?.sessions || 0;
  const log = state?.log ?? [];
  const byActor = ["agent", "human", "code"].map((a) => ({ k: a === "agent" ? "Gemini agent" : a === "human" ? "A person" : "Code checks", n: log.filter((e) => e.actor === a).length }));

  return (
    <Screen ghost="Who Came, What They Did" photo="mkt6" gs={78} nav={AI_NAV} active="eye"
      tab={<><Field icon="users" label="Visitors" value={k ? n(k.visitors) : "…"} caret={false} /><Field icon="eye" label="Screens opened" value={k ? n(k.views) : "…"} caret={false} />
        <Field icon="spark" label="Actions" value={k ? n(k.actions) : "…"} caret={false} /><Field icon="file" label="Data" value={s?.storage === "firestore" ? "Firestore · Mumbai" : "Local file"} caret={false} /></>}>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        {RANGES.map(([d, l]) => <button key={d} className="chip" aria-pressed={days === d} onClick={() => setDays(d)} style={days === d ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{l}</button>)}
        <button className="chip" aria-pressed={bots} onClick={() => setBots(!bots)} style={bots ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{bots ? "Including bots" : `Bots hidden${s?.botsHidden ? ` (${s.botsHidden})` : ""}`}</button>
        <a className="chip" href={`/api/audit/export.csv?days=${days}`} download><Ic n="file" s={13} />Export CSV</a>
        <span className="mt" style={{ fontSize: 12, marginLeft: "auto" }}>Refreshes every 10 s · times in India (IST)</span>
      </div>
      {err && <div className="card bdb" style={{ marginBottom: 16 }}>Couldn’t load the audit: {err}</div>}

      <div className="card" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 18 }}>
        <Stat v={k ? n(k.visitors) : "—"} l={`Visitors · ${k ? n(k.newVisitors) : 0} new`} />
        <Stat v={k ? n(k.returning) : "—"} l="Came back" />
        <Stat v={k ? n(k.sessions) : "—"} l="Visits (sessions)" />
        <Stat v={k ? n(k.views) : "—"} l={`Screens · ${k?.viewsPerSession ?? 0} per visit`} />
        <Stat v={k ? dur(k.medianSessionSec) : "—"} l="Typical visit length" />
        <Stat v={k ? `${k.bounceRate}%` : "—"} l="Left after one screen" />
        <Stat v={k ? n(k.signIns) : "—"} l="Signed in" cls="ok" />
        <Stat v={k ? n(k.actions) : "—"} l={`Actions · ${k?.actionErrors ?? 0} failed`} />
        <Stat v={k?.actionP50 != null ? `${Math.round(k.actionP50)} ms` : "—"} l={`Action time p50 · p95 ${k?.actionP95 != null ? Math.round(k.actionP95) + " ms" : "—"}`} />
      </div>

      <Grid cols="1.4fr 1fr" style={{ marginTop: 16 }}>
        <div className="card"><Head t="Screens opened per day" />{daily.length ? <Columns data={daily} label="Screens opened per day" /> : null}</div>
        <div className="card"><Head t="Busiest time of day" />{hourly.length ? <Columns data={hourly} label="Screens opened by hour, India time" /> : null}</div>
      </Grid>

      <Grid cols="1.2fr 1fr" style={{ marginTop: 16 }}>
        <div className="card">
          <Head t="Buyer journey" right={<span className="mt" style={{ fontSize: 13 }}>visits that reached each step</span>} />
          <Bars rows={(s?.funnel ?? []).map((f) => ({ k: f.step, n: f.sessions, sub: f.path }))} total={top || undefined} />
        </div>
        <div className="card"><Head t="Where people spend time" /><Bars rows={kv(s?.areas ?? [])} /></div>
      </Grid>

      <div className="card" style={{ marginTop: 16 }}>
        <Head t="Top screens" />
        <div className="row fgTableHead lbl" style={{ padding: "0 0 8px", gap: 12 }}><span style={{ flex: 2 }}>SCREEN</span><span style={{ flex: 1 }}>AREA</span><span style={{ flex: 1 }}>OPENED</span><span style={{ flex: 1 }}>VISITORS</span><span style={{ flex: 1 }}>TYPICAL TIME</span></div>
        {!s?.pages.length && <p className="mt" style={{ margin: 0 }}>No screens opened in this range.</p>}
        {(s?.pages ?? []).slice(0, 15).map((p) => (
          <div key={p.path} className="row fgStack" style={{ gap: 12, padding: "10px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
            <span className="mono" style={{ flex: 2 }}>{p.path}</span><span className="mt" style={{ flex: 1 }}>{p.area}</span>
            <b style={{ flex: 1 }}>{n(p.views)}</b><span style={{ flex: 1 }}>{n(p.visitors)}</span><span style={{ flex: 1 }}>{dur(p.medianSec)}</span>
          </div>
        ))}
      </div>

      <Grid cols="1fr 1fr 1fr" style={{ marginTop: 16 }}>
        <div className="card"><Head t="Devices" /><Bars rows={kv(s?.devices ?? [])} /></div>
        <div className="card"><Head t="Browsers" /><Bars rows={kv(s?.browsers ?? [])} /></div>
        <div className="card"><Head t="Systems" /><Bars rows={kv(s?.os ?? [])} /></div>
        <div className="card"><Head t="Came from" /><Bars rows={kv(s?.referrers ?? [])} /></div>
        <div className="card"><Head t="Languages" /><Bars rows={kv(s?.languages ?? [])} /></div>
        <div className="card"><Head t="Light or dark" /><Bars rows={kv(s?.themes ?? [])} /></div>
      </Grid>

      <Grid cols="1fr 1fr" style={{ marginTop: 16 }}>
        <div className="card"><Head t="What people did" /><Bars rows={kv(s?.actionsByType ?? [])} /></div>
        <div className="card"><Head t="Who did the desk work" right={<span className="mt" style={{ fontSize: 13 }}>all desk steps</span>} /><Bars rows={byActor} /></div>
      </Grid>

      <div className="card" style={{ marginTop: 16 }}>
        <Head t="Who visited" right={<span className="mt" style={{ fontSize: 13 }}>anonymous ids · phones and IPs masked</span>} />
        <div className="row fgTableHead lbl" style={{ padding: "0 0 8px", gap: 12 }}><span style={{ width: 90 }}>VISITOR</span><span style={{ flex: 1.4 }}>WHO</span><span style={{ flex: 1.3 }}>DEVICE</span><span style={{ flex: 1.2 }}>FIRST / LAST SEEN</span><span style={{ flex: 1 }}>VISITS · SCREENS · ACTIONS</span><span style={{ flex: 1 }}>LAST SCREEN</span></div>
        {!s?.visitors.length && <p className="mt" style={{ margin: 0 }}>No visitors in this range yet.</p>}
        <div className="fgScroll" style={{ maxHeight: 520 }}>
          {(s?.visitors ?? []).map((v) => (
            <div key={v.vid} className="row fgStack" style={{ gap: 12, padding: "11px 0", borderTop: "1px solid var(--line)", fontSize: 13, alignItems: "center" }}>
              <span style={{ width: 90 }}><button className="chip" aria-pressed={vid === v.vid} onClick={() => setVid(v.vid)} title="Show this visitor's trail" style={vid === v.vid ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{v.tag}</button></span>
              <span style={{ flex: 1.4 }}>
                <b>{v.business || v.role || "Not signed in"}</b>{v.returning || v.sessions > 1 ? <Chip cls="okb" style={{ marginLeft: 6 }}>returning</Chip> : null}
                <span className="mt" style={{ display: "block", fontSize: 12 }}>{[v.phone, v.business && v.role ? v.role : "", v.lang, v.tz].filter(Boolean).join(" · ") || "—"}</span>
              </span>
              <span className="mt" style={{ flex: 1.3 }}>{v.device} · {v.browser} · {v.os}{v.ip ? <><br />IP {v.ip}</> : null}</span>
              <span style={{ flex: 1.2, fontSize: 12 }}>{when(v.firstSeen)}<br /><span className="mt">last {ago(v.lastSeen)}</span></span>
              <span className="mono" style={{ flex: 1 }}>{v.sessions} · {v.views} · {v.actions}</span>
              <span className="mono mt" style={{ flex: 1, fontSize: 12 }}>{v.lastPath || "—"}</span>
            </div>
          ))}
        </div>
      </div>

      <Trail vid={vid} setVid={setVid} />
      <p className="fgNote" style={{ marginTop: 14 }}>Recorded by Toli itself and kept in Firestore (audit_events, audit_visitors); events are deleted after 90 days. This screen covers the last 30 days. Visitors are anonymous ids from their browser; phone numbers keep the last two digits and IP addresses the first two parts. Nothing is sent to any other analytics service.</p>
    </Screen>
  );
}
