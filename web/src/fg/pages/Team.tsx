// The agent team (I0): Toli's Google ADK agents, run live. Every step comes from the ADK run trace (/api/adk).
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { adk, desk, rs, type AdkAgent, type AdkRun, type AdkStep, type AdkTeam } from "../../desk/api";
import type { IconName } from "../icons";
import { useFg } from "../store";
import { AI_NAV, Chip, Field, Grid, Head, Ic, Screen, Stat } from "../ui";
import { readProfile, Sparkle } from "../kit";

const ICON: Record<string, IconName> = { orchestrator: "route", fusion_agent: "users", caller_agent: "phone", deal_agent: "scale", human_agent: "shield",
  credit_agent: "wallet", pay_agent: "lock", vision_agent: "camera" };
const title = (n?: string) => (n ? n === "orchestrator" ? "Orchestrator" : n.replace("_agent", "").replace(/^./, (c) => c.toUpperCase()) : "");
const STATUS: Record<string, [string, string]> = {
  queued: ["Starting", "wnb"], running: ["Agents working", "wnb"], waiting_person: ["Waiting for a person’s yes", "wnb"], waiting_resume: ["Ready to continue", "okb"],
  waiting_photo: ["Waiting for the delivery photo", "wnb"], done: ["Done", "okb"], stopped: ["Stopped", "bdb"], error: ["Error", "bdb"] };
const t = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" });

function AgentCard({ a, live, used }: { a: AdkAgent; live: boolean; used: number }) {
  return (
    <div className={live ? "gl" : "card"} style={{ borderRadius: 26, padding: 18, outline: live ? "3px solid var(--ac)" : undefined, transition: "outline .2s" }}>
      <div className="row sb" style={{ alignItems: "flex-start" }}>
        <span className="row" style={{ gap: 10 }}><span className={`rb${live ? " on" : ""}`} style={{ width: 40, height: 40 }}><Ic n={ICON[a.name] ?? "spark"} s={17} /></span><b style={{ fontSize: 16 }}>{a.title}</b></span>
        {a.via === "a2a" ? <Chip cls="okb">A2A</Chip> : a.via === "root" ? <Chip>Root</Chip> : <Chip>Local</Chip>}
      </div>
      <p className="mt" style={{ margin: "10px 0 8px", fontSize: 13, lineHeight: 1.45 }}>{a.role}</p>
      <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>{a.tools.map((x) => <span key={x} className="mono" style={{ fontSize: 10.5, padding: "3px 7px", borderRadius: 8, background: "var(--acs)" }}>{x}</span>)}</div>
      <p className="row sb mt" style={{ margin: "10px 0 0", fontSize: 11 }}>
        <span className="mono">{a.model}</span>
        {a.card ? <a className="ac" href={a.card} target="_blank" rel="noreferrer" style={{ fontWeight: 700 }}>Agent card</a> : <span>{used ? `${used} steps` : ""}</span>}
      </p>
    </div>
  );
}

function StepRow({ s, showModel }: { s: AdkStep; showModel: boolean }) {
  const base = { padding: "10px 0", borderTop: "1px solid var(--line)", fontSize: 13, gap: 12, alignItems: "flex-start" } as const;
  const time = <span className="mono mt" style={{ fontSize: 11, width: 74, flex: "none" }}>{t(s.at)}</span>;
  if (s.kind === "delegate") return (
    <div className="row" style={base}>{time}<span className="rb on" style={{ width: 30, height: 30, flex: "none" }}><Ic n="arrow" s={14} /></span>
      <span style={{ flex: 1 }}><b>{title(s.agent)} → {title(s.to)}</b> <Chip cls={s.via === "a2a" ? "okb" : ""}>{s.via === "a2a" ? "over A2A" : "AgentTool"}</Chip><br /><span className="mt mono" style={{ fontSize: 11.5 }}>{s.request}</span></span></div>);
  if (s.kind === "reply") return (
    <div className="row" style={base}>{time}<span className="rb" style={{ width: 30, height: 30, flex: "none" }}><Ic n="chat" s={14} /></span>
      <span style={{ flex: 1 }}><b>{title(s.agent)} replied</b>{s.via === "a2a" && <Chip cls="okb" style={{ marginLeft: 6 }}>A2A</Chip>}<br /><span className="mt">{s.text}</span></span>
      <span className="mono mt" style={{ fontSize: 11 }}>{s.ms != null ? `${s.ms} ms` : ""}</span></div>);
  if (s.kind === "tool") return (
    <div className="row" style={base}>{time}<span className="rb" style={{ width: 30, height: 30, flex: "none", background: s.ok ? "var(--okb)" : "var(--bdb)", color: s.ok ? "var(--ok)" : "var(--bd)" }}><Ic n={s.ok ? "check" : "alert"} s={13} w={2.6} /></span>
      <span style={{ flex: 1 }}><b>{title(s.agent)}</b> <span className="mono">{s.name}</span><br /><span className="mt">{s.summary}</span></span>
      <span className="mono mt" style={{ fontSize: 11 }}>{s.ms != null ? `${s.ms} ms` : ""}</span></div>);
  if (s.kind === "guard") return (
    <div className="row" style={base}>{time}<span className="rb" style={{ width: 30, height: 30, flex: "none", background: "var(--bdb)", color: "var(--bd)" }}><Ic n="shield" s={14} /></span>
      <span style={{ flex: 1 }}><b>ToliGuard stopped a step</b> <Chip cls="bdb">{s.name?.replace("_", " ")}</Chip><br /><span className="mt">{s.summary}</span></span></div>);
  if (s.kind === "resume") return (
    <div className="row" style={{ ...base, background: "var(--acs)", borderRadius: 14, padding: "10px 12px", marginTop: 6 }}>{time}<Ic n="play" s={15} /><span style={{ flex: 1 }}><b>Resumed.</b> <span className="mt">{s.summary}</span></span></div>);
  if (s.kind === "agent" && s.via?.startsWith("a2a") && s.phase === "start") return (
    <div className="row mt" style={{ ...base, fontSize: 12 }}>{time}<Ic n="globe" s={14} /><span>{s.via === "a2a-server" ? `${title(s.agent)}’s A2A server took the task` : `A2A client sent the task to ${title(s.agent)}`}</span></div>);
  if (s.kind === "model" && showModel) return (
    <div className="row mt" style={{ ...base, fontSize: 12 }}>{time}<Ic n="spark" s={14} />
      <span style={{ flex: 1 }}>{title(s.agent)} thought with <span className="mono">{s.source === "gemini" ? s.model || "Gemini" : "the code planner"}</span>
        {s.calls?.length ? <> → {s.calls.join(", ")}</> : s.text ? <> → “{s.text.slice(0, 120)}{s.text.length > 120 ? "…" : ""}”</> : null}
        {s.error && <span style={{ color: "var(--bd)" }}> (Gemini error, planner took the turn)</span>}</span>
      <span className="mono" style={{ fontSize: 11 }}>{s.ms != null ? `${s.ms} ms` : ""}{s.tokensIn ? ` · ${s.tokensIn}+${s.tokensOut} tok` : ""}</span></div>);
  return null;
}

export function Team() {
  const { state, refresh, say } = useFg();
  const [team, setTeam] = useState<AdkTeam | null>(null);
  const [run, setRun] = useState<AdkRun | null>(null);
  const [runs, setRuns] = useState<AdkRun[]>([]);
  const [good, setGood] = useState("onion");
  const [qty, setQty] = useState(150);
  const [busy, setBusy] = useState(false);
  const [showModel, setShowModel] = useState(false);

  useEffect(() => { adk.team().then(setTeam).catch(() => {}); adk.runs().then((r) => { setRuns(r); if (r[0]) adk.get(r[0].id).then(setRun).catch(() => {}); }).catch(() => {}); }, []);
  const live = run && (run.status === "running" || run.status === "queued");
  useEffect(() => {
    if (!run || !live) return;
    const i = setInterval(() => adk.get(run.id).then((r) => { setRun(r); if (r.status !== "running" && r.status !== "queued") { refresh(); adk.runs().then(setRuns).catch(() => {}); } }).catch(() => {}), 1200);
    return () => clearInterval(i);
  }, [run?.id, live]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (f: () => Promise<AdkRun>) => { setBusy(true); try { setRun(await f()); } catch (e) { say((e as Error).message); } finally { setBusy(false); } };
  const steps = run?.steps ?? [];
  const activeAgent = useMemo(() => {
    if (!live) return "";
    const open: string[] = [];
    for (const s of steps) if (s.kind === "agent") { if (s.phase === "start") open.push(s.agent!); else open.splice(open.lastIndexOf(s.agent!), 1); }
    return open[open.length - 1] ?? "orchestrator";
  }, [steps, live]);
  const used = (n: string) => steps.filter((s) => s.kind === "tool" && s.agent === n).length;
  const a2a = steps.filter((s) => s.kind === "delegate" && s.via === "a2a").length;
  const guards = steps.filter((s) => s.kind === "guard").length;
  const pending = state?.approvals.find((a) => a.status === "pending" && a.pool === run?.poolId);
  const st = STATUS[run?.status ?? ""] ?? [run?.status ?? "No run yet", ""];

  return (
    <Screen ghost="One Team, Seven Agents" photo="mkt3" gs={78} nav={AI_NAV} active="route"
      tab={<><Field icon="route" label="Built with" value="Google ADK" caret={false} /><Field icon="globe" label="Agent to agent" value="A2A: Credit, Vision" caret={false} /><Field icon="shield" label="Guard" value="ToliGuard plugin" caret={false} /></>}>
      <Grid cols="1.55fr 1fr">
        <div className="card">
          <Head t={<span className="row" style={{ gap: 8 }}><Sparkle s={17} />The agent team</span>} right={<span className="mt" style={{ fontSize: 13 }}>{team?.framework ?? "…"} · each agent has only its own tools</span>} />
          {team && (
            <>
              <div style={{ maxWidth: 420, margin: "0 auto" }}><AgentCard a={team.agents[0]} live={activeAgent === "orchestrator"} used={used("orchestrator")} /></div>
              <div aria-hidden="true" style={{ width: 2, height: 18, background: "var(--line)", margin: "0 auto" }} />
              <div className="grid4" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 12 }}>
                {team.agents.slice(1).map((a) => <AgentCard key={a.name} a={a} live={activeAgent === a.name} used={used(a.name)} />)}
              </div>
            </>
          )}
        </div>
        <div>
          <div className="card">
            <Head t={<span className="row" style={{ gap: 8 }}><Sparkle s={17} />Give the team a job</span>} />
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <label style={{ flex: 1, minWidth: 140 }}><span className="lbl">Good</span>
                <select value={good} onChange={(e) => setGood(e.target.value)} style={{ marginTop: 6, width: "100%" }}>
                  {(state?.goods ?? []).filter((g) => g.key !== "suv").map((g) => <option key={g.key} value={g.key}>{g.name}</option>)}
                </select></label>
              <label style={{ width: 120 }}><span className="lbl">Quantity</span><input type="number" min={1} value={qty} onChange={(e) => setQty(+e.target.value)} style={{ marginTop: 6 }} /></label>
            </div>
            <button className="btn" style={{ width: "100%", marginTop: 14 }} disabled={busy || !!live} onClick={() => act(() => adk.start(good, qty))}><Ic n="play" s={16} />Run the agent team</button>
            <p className="fgNote" style={{ marginTop: 10 }}>For {readProfile().business || "Annapoorna Mess"}. The team pools, calls, picks the deal and stops for a person when the rules say so.</p>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <Head t="This run" right={<Chip cls={st[1]}>{st[0]}</Chip>} />
            {!run && <p className="mt" style={{ margin: 0 }}>No run yet. Start one above.</p>}
            {run && <>
              <p style={{ margin: "0 0 12px", fontSize: 14 }}><b>{run.goal}</b></p>
              {run.text && <p className="gl" style={{ margin: 0, padding: "12px 14px", borderRadius: 18, fontSize: 14, lineHeight: 1.5 }}>{run.text}</p>}
              {run.error && <p style={{ color: "var(--bd)", fontSize: 13 }}>{run.error}</p>}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginTop: 14 }}>
                <Stat v={run.modelCalls} l={`Model turns · ${run.scriptedTurns} by planner`} />
                <Stat v={a2a} l="A2A hops" cls={a2a ? "ok" : ""} />
                <Stat v={guards} l="Guard stops" />
                <Stat v={`${((run.tokens.in + run.tokens.out) / 1000).toFixed(1)}k`} l="Tokens" />
                <Stat v={run.ms ? `${(run.ms / 1000).toFixed(1)} s` : "…"} l="Agent time" />
                <Stat v={run.resumes} l="Resumes" />
              </div>
              {run.status === "waiting_person" && pending && (
                <div className="card wnb" style={{ marginTop: 14, borderRadius: 20, padding: 16 }}>
                  <b>{pending.sellerName} · {rs(pending.total)}</b><p className="mt" style={{ margin: "4px 0 10px", fontSize: 13 }}>{pending.reason}</p>
                  <div className="row" style={{ gap: 8 }}>
                    <button className="btn" style={{ height: 44 }} disabled={busy} onClick={() => act(async () => { await desk.decide(pending.id, true, readProfile().name || "Senthil"); await refresh(); return adk.resume(run.id); })}>Approve as Senthil</button>
                    <button className="btn2" style={{ height: 44 }} disabled={busy} onClick={() => act(async () => { await desk.decide(pending.id, false, readProfile().name || "Senthil"); await refresh(); return adk.resume(run.id); })}>Reject</button>
                  </div>
                </div>
              )}
              {(run.status === "waiting_photo" || run.status === "waiting_resume") && (
                <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                  {run.status === "waiting_photo" && <Link className="btn2" to="/app/proof"><Ic n="camera" s={16} />Upload the delivery photo</Link>}
                  <button className="btn" disabled={busy} onClick={() => act(() => adk.resume(run.id))}><Ic n="play" s={15} />Continue the run</button>
                </div>
              )}
            </>}
          </div>
        </div>
      </Grid>

      <div className="card" style={{ marginTop: 16 }}>
        <Head t={<span className="row" style={{ gap: 8 }}><Sparkle s={17} />What the agents did</span>} right={<button className="chip" aria-pressed={showModel} onClick={() => setShowModel(!showModel)} style={showModel ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{showModel ? "Hide" : "Show"} model turns</button>} />
        {!steps.length && <p className="mt" style={{ margin: 0 }}>The trace appears here as the agents work: every hand-off, tool call, A2A hop and guard.</p>}
        <div className="fgScroll" style={{ maxHeight: 640 }}>{steps.map((s, i) => <StepRow key={i} s={s} showModel={showModel} />)}</div>
      </div>

      <Grid cols="1fr 1fr" style={{ marginTop: 16 }}>
        <div className="gl" style={{ borderRadius: 30, padding: 24 }}>
          <b>Where ADK does the work</b>
          {([["route", "Orchestrator and AgentTool", "The orchestrator plans and hands each step to one agent, then reads its reply. It never touches money tools."],
            ["globe", "A2A", "Credit and Vision run as Agent2Agent services with their own agent cards, so a partner bank can host Credit without changing the team."],
            ["shield", "ToliGuard plugin", "Sees every agent, model and tool step. It screens prompts, keeps each agent to its own tools, and refuses a release before the photo passes."],
            ["users", "Sessions and resume", "A run stops for a person or a photo and picks up from the pool’s status later, even after a restart (runs are kept in Firestore)."],
            ["spark", "Gemini, with a fallback", "Each turn goes to Gemini (free key first, Vertex on limits). If a turn fails, the code planner takes it so the desk never stalls."]] as [IconName, string, string][]).map(([n, a, b]) => (
            <p key={a} className="row" style={{ gap: 10, margin: "14px 0 0", fontSize: 14, alignItems: "flex-start" }}><span className="rb on" style={{ width: 34, height: 34, flex: "none" }}><Ic n={n} s={15} /></span><span><b>{a}</b><br /><span className="mt">{b}</span></span></p>
          ))}
        </div>
        <div className="card">
          <Head t="Earlier runs" />
          {!runs.length && <p className="mt" style={{ margin: 0 }}>None yet.</p>}
          {runs.map((r) => (
            <button key={r.id} onClick={() => adk.get(r.id).then(setRun)} className="row sb" style={{ width: "100%", background: "none", border: 0, borderTop: "1px solid var(--line)", padding: "11px 0", textAlign: "left", fontFamily: "inherit", color: "inherit", fontSize: 13 }}>
              <span><b>{r.goal}</b><br /><span className="mt mono" style={{ fontSize: 11 }}>{r.id} · {r.stepCount} steps · {r.modelCalls} model turns</span></span>
              <Chip cls={(STATUS[r.status] ?? ["", ""])[1]}>{(STATUS[r.status] ?? [r.status])[0]}</Chip>
            </button>
          ))}
        </div>
      </Grid>
    </Screen>
  );
}
