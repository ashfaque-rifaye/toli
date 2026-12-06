// Architecture (I5): every part of Toli on one screen, layer by layer, with what is switched on right now.
// The list and the live checks come from /api/architecture (app/architecture.py), so the screen never drifts from the code.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { IconName } from "../icons";
import { AI_NAV, Chip, Field, Head, Ic, Screen } from "../ui";

type Comp = { id: string; layer: string; name: string; what: string; where: string; status: "live" | "built" | "mocked" | "planned"; google: boolean; check?: { ok: boolean; note: string } | null };
type Arch = { layers: { id: string; title: string; role: string }[]; components: Comp[]; flow: { from: string; to: string; label: string }[]; count: Record<string, number>; google: number };

const LAYER_ICON: Record<string, IconName> = { people: "users", voice: "phone", ai: "spark", agents: "route", trust: "shield", cloud: "globe", ops: "eye" };
const STATUS: Record<Comp["status"], [string, string]> = { live: ["Live", "okb"], built: ["Built", "okb"], mocked: ["Mocked", "wnb"], planned: ["Planned", ""] };

export function Architecture() {
  const [a, setA] = useState<Arch | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState("orchestrator");
  useEffect(() => { fetch("/api/architecture").then((r) => r.json()).then(setA).catch(() => setErr("Couldn't load the architecture. Try again.")); }, []);
  const byId = useMemo(() => Object.fromEntries((a?.components ?? []).map((c) => [c.id, c])), [a]);
  const c = byId[sel];
  const n = a?.components.length ?? 0;
  return (
    <Screen ghost="Every Part, In One View" photo="/art/hero/street-timelapse.jpg" video="/art/hero/street-timelapse.webm" pos="center 40%" gs={78} nav={AI_NAV} active="grid"
      tab={<><Field icon="grid" label="Parts" value={a ? String(n) : "…"} caret={false} /><Field icon="globe" label="Google products" value={a ? String(a.google) : "…"} caret={false} /><Field icon="check" label="Live or built" value={a ? String((a.count.live ?? 0) + (a.count.built ?? 0)) : "…"} caret={false} /><Field icon="clock" label="Mocked · planned" value={a ? `${a.count.mocked ?? 0} · ${a.count.planned ?? 0}` : "…"} caret={false} /></>}>
      {err && <p className="card" role="alert">{err}</p>}
      {a && (
        <div className="fgArch">
          <section className="card fgArchMap" aria-label="Architecture by layer">
            <Head t="The whole system, layer by layer" right={<span className="mt" style={{ fontSize: 13 }}>Select a part for details</span>} />
            {a.layers.map((l) => (
              <div key={l.id} className="fgArchRow">
                <div className="fgArchLayer"><span className="rb on" style={{ width: 38, height: 38, flex: "none" }}><Ic n={LAYER_ICON[l.id] ?? "grid"} s={16} /></span>
                  <span><b>{l.title}</b><br /><span className="mt" style={{ fontSize: 12 }}>{l.role}</span></span></div>
                <div className="fgArchParts">
                  {a.components.filter((x) => x.layer === l.id).map((x) => (
                    <button key={x.id} className={`fgPart ${x.status}${sel === x.id ? " on" : ""}`} onClick={() => setSel(x.id)} aria-pressed={sel === x.id}>
                      <i className={`dot ${x.check ? (x.check.ok ? "ok" : "off") : x.status}`} aria-hidden="true" />{x.name}{x.google && <span className="g" title="Google product">G</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="fgNote" style={{ margin: "14px 0 0" }}>Green: switched on in this copy. Grey: built but not switched on here. Amber: mocked. Outline: planned. G marks a Google product. Sky video: <a className="ac" href="https://commons.wikimedia.org/wiki/File:Timelapse_movie_at_Shakherbazar_kolkata_by_Sumita_Roy_Dutta_20170625.webm" target="_blank" rel="noreferrer">Sumita Roy Dutta, CC BY-SA 3.0</a>.</p>
          </section>
          <aside className="fgArchSide">
            {c && (
              <div className="gl" style={{ borderRadius: 30, padding: 24 }}>
                <p className="lbl" style={{ margin: 0 }}>{a.layers.find((l) => l.id === c.layer)?.title}</p>
                <h2 className="h" style={{ fontSize: 24, margin: "8px 0 10px" }}>{c.name}</h2>
                <p className="row" style={{ gap: 8, margin: 0, flexWrap: "wrap" }}><Chip cls={STATUS[c.status][1]}>{STATUS[c.status][0]}</Chip>{c.google && <Chip>Google</Chip>}</p>
                <p style={{ fontSize: 15, lineHeight: 1.55, margin: "14px 0" }}>{c.what}</p>
                {c.where && <p className="mono mt" style={{ fontSize: 12, margin: 0 }}><Ic n="file" s={12} /> {c.where}</p>}
                {c.check && <p className="row" style={{ gap: 8, margin: "14px 0 0", fontSize: 13 }}><i className={`dot ${c.check.ok ? "ok" : "off"}`} />{c.check.note}</p>}
              </div>
            )}
            <div className="card" style={{ marginTop: 16 }}>
              <Head t="How one order flows" />
              <ol className="fgFlow">
                {a.flow.map((f, i) => (
                  <li key={i}><button onClick={() => setSel(f.from)}>{byId[f.from]?.name}</button><span className="mt"> {f.label} </span><Ic n="arrow" s={12} /> <button onClick={() => setSel(f.to)}>{byId[f.to]?.name}</button></li>
                ))}
              </ol>
              <p className="row" style={{ gap: 14, margin: "12px 0 0", fontSize: 13, flexWrap: "wrap" }}><Link className="ac" to="/ai/team" style={{ fontWeight: 700 }}>Run the agent team</Link><Link className="ac" to="/ops/audit" style={{ fontWeight: 700 }}>See the audit trail</Link></p>
            </div>
          </aside>
        </div>
      )}
    </Screen>
  );
}
