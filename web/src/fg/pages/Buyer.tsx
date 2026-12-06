// Buyer journey (canvas B1–B14), wired to the Toli Desk engine. Every person, seller and price is fictional and indicative.
import { useFlowNav } from "../flow";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ai, desk, rs, type MarketCheck, unitRs, units, type PhoneCall, type PhoneStatus, type Pool, type Quote } from "../../desk/api";
import { listen, speak, sttSupported } from "../../voice";
import {
  approvalOf, currentPool, firstQuote, goodOf, latestQuotes, ME, myPools, orderOf, PERSON, sellerOf, sleep, stage, useFg,
} from "../store";
import GooglePayButton from "../../components/GooglePay";
import { AiTag, Orb, photoFor, readProfile, Sparkle, greeting, firstName, useProfile } from "../kit";
import { Avs, Bar, Bubble, Chip, Field, Grid, Head, Ic, ph, Screen, Stat, Steps, Wave } from "../ui";

const GOOD_PHOTO: Record<string, string> = { onion: "onion", tomato: "tomato6", oil: "spice", rice: "veg", purifier: "apartment", suv: "dealer" };
const SELLER_PHOTO = (id: string) => ({ murugan: "murugan", selvi: "selvi", royal: "royal" } as Record<string, string>)[id] ?? "vendor";
const CAP: Record<string, number> = { onion: 31, tomato: 26, oil: 2250, rice: 1400 }; // Senthil's rules (goods.py Policy)
const TERMS: Record<string, [string, string]> = { upi_reserve: ["Pay on proof", "okb"], cash_advance_50: ["50% cash first", "bdb"] };
const me = () => firstName(readProfile()) || PERSON;
const myBiz = () => readProfile().business || "Your business";
const today = () => new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const when = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "");
const kg = (n: number, unit = "kg") => `${Math.round(n).toLocaleString("en-IN")} ${units(unit, n)}`;

function Loading({ text = "Loading the desk…" }: { text?: string }) {
  const { error } = useFg();
  return <div className="card" role="status">{error ? <span className="fgErr">The Toli server isn’t answering: {error}</span> : <span className="mt">{text}</span>}</div>;
}

function NoPool() {
  return (
    <div className="card" style={{ maxWidth: 560 }}>
      <Head t="No pool yet" />
      <p className="mt" style={{ margin: "0 0 16px" }}>Tell Toli what you need and it will find kitchens nearby buying the same thing.</p>
      <Link className="btn" to="/app/need"><Sparkle s={16} />Talk to Toli</Link>
    </div>
  );
}

// ================================================================ B1 Home
export function Home() {
  const { state } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const st = stage(state, p);
  const a = approvalOf(state, p);
  const pools = (state?.pools ?? []).filter((x) => x.good !== "suv");
  const settled = (state?.orders ?? []).filter((o) => o.buyers[ME] !== undefined && (o.status === "settled" || o.payment?.status === "released"));
  const saved = settled.reduce((s, o) => s + ((goodOf(state, o.good)?.listPrice ?? o.price) - o.price) * (o.buyers[ME] ?? 0), 0);
  const [prof, setProf] = useProfile();
  const name = firstName(prof);
  const biz = prof.business || "Your business";
  const [day, setDay] = useState(today());
  const days = Array.from({ length: 5 }, (_, i) => new Date(Date.now() + i * 864e5).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }));
  const photo = prof.role === "Housing society" ? "apartment" : prof.role === "Kirana shop" ? "kirana" : "mkt3";
  return (
    <Screen ghost={name ? `${greeting()}, ${name}` : greeting()} photo={photo} gs={78} active="home"
      tab={<><Field icon="pin" label={prof.role === "Housing society" ? "Society" : "Business"} value={biz} options={[biz, "Add another business"]} onPick={(v) => v === "Add another business" ? nav("/start/business") : setProf({ business: v })} />
        <Field icon="cal" label="Delivery day" value={day} options={days} onPick={setDay} />
        <Field icon="search" label="Search" value="" input={{ placeholder: "Pools, sellers, items", onSubmit: (q) => nav(`/app/pools?q=${encodeURIComponent(q)}`) }} /></>}>
      <Grid cols="1.25fr 1fr 1fr">
        <div className="card">
          <Head t="Pools near you" right={<Link className="ac" to="/app/pools" style={{ fontWeight: 700, fontSize: 14 }}>See all</Link>} />
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {!state && <span className="mt">Loading…</span>}
            {pools.map((x) => {
              const mine = x.buyers[ME] !== undefined;
              const s = stage(state, x);
              const chip = !mine ? ["Open", ""] : s.step >= 7 ? ["Delivered", "okb"] : s.step >= 2 ? ["Bargaining", "wnb"] : ["You’re in", "okb"];
              return (
                <Link key={x.id} to={mine ? s.next : "/app/need"} className="row" style={{ gap: 14, padding: 12, borderRadius: 24, background: "var(--in)", outline: mine ? "2px solid var(--ac)" : undefined }}>
                  <img src={ph(GOOD_PHOTO[x.good] ?? "veg")} alt="" style={{ width: 74, height: 74, borderRadius: 18, objectFit: "cover" }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="row sb"><b style={{ fontSize: 15 }}>{x.goodName}</b><Chip cls={chip[1]}>{chip[0]}</Chip></span>
                    <span className="mt" style={{ fontSize: 12, display: "block", margin: "3px 0 8px" }}>{x.area} · {x.members} buyers · {kg(x.qty, x.unit)}</span>
                    <Bar pct={Math.min(100, (x.tierDiscount / 0.137) * 100)} />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
        <div>
          <div className="gl" style={{ borderRadius: 30, padding: 26, textAlign: "center" }}>
            <p className="lbl row" style={{ margin: 0, justifyContent: "center", gap: 6 }}><Sparkle s={13} />TALK TO TOLI</p>
            <Link to="/app/need" aria-label="Talk to Toli" style={{ display: "block", width: 112, margin: "18px auto" }}><Orb size={112} /></Link>
            <p style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>{prof.buys[0] ? `“I need ${prof.buys[0].toLowerCase()} by Friday”` : "“What do you need this week?”"}</p>
            <p className="mt" style={{ fontSize: 13, margin: "6px 0 0" }}>Tamil, English or both. Toli does the calling.</p>
          </div>
          <div className="card" style={{ marginTop: 16, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>
            <Stat v={saved > 0 ? rs(Math.round(saved)) : "—"} l={saved > 0 ? "Saved with Toli" : "Savings show after a delivery"} cls={saved > 0 ? "ok" : ""} />
            <Stat v={p && p.tierDiscount > 0.0005 ? `−${(p.tierDiscount * 100).toFixed(1)}%` : "—"} l="Pool price vs. alone" />
            <Stat v={myPools(state).length} l="Pools joined" />
            <Stat v="₹0" l="Advances paid" />
          </div>
        </div>
        <div>
          {a?.status === "pending" ? (
            <div className="card" style={{ background: "var(--ac)", color: "var(--aci)" }}>
              <span className="row" style={{ gap: 8, fontSize: 12, fontWeight: 800, letterSpacing: ".08em" }}><Ic n="alert" s={16} />NEEDS YOUR YES</span>
              <p style={{ fontSize: 20, fontWeight: 700, margin: "12px 0 6px", lineHeight: 1.25 }}>{a.sellerName} at {unitRs(a.price)}: outside your rules.</p>
              <p style={{ margin: "0 0 16px", fontSize: 13, opacity: 0.8 }}>{a.issues[0] ?? a.reason}</p>
              <button className="btn" onClick={() => nav("/app/approve")} style={{ background: "var(--aci)", color: "var(--ac)", width: "100%" }}>Review</button>
            </div>
          ) : (
            <div className="card" style={{ background: "var(--ac)", color: "var(--aci)" }}>
              <span className="row" style={{ gap: 8, fontSize: 12, fontWeight: 800, letterSpacing: ".08em" }}><Ic n="spark" s={16} />NEXT STEP</span>
              <p style={{ fontSize: 20, fontWeight: 700, margin: "12px 0 6px", lineHeight: 1.25 }}>{st.label}</p>
              <p style={{ margin: "0 0 16px", fontSize: 13, opacity: 0.8 }}>{p ? `${p.goodName} · ${p.members} buyers · ${kg(p.qty, p.unit)}` : "Say what you need, in your own words."}</p>
              <button className="btn" onClick={() => nav(st.next)} style={{ background: "var(--aci)", color: "var(--ac)", width: "100%" }}>Go</button>
            </div>
          )}
          <div className="card" style={{ marginTop: 16 }}>
            <Head t="Where it stands" />
            <Steps active={Math.min(st.step, 6)} />
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B2 New need by voice
const SAMPLE = "Anna, Friday-kulla 200 kilo vengayam venum, nalla periya size, kilo 30 rupees-ku mela venam.";
export function Need() {
  const { state, refresh } = useFg();
  const nav = useFlowNav();
  const [text, setText] = useState("");
  const [heard, setHeard] = useState("");
  const [rec, setRec] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<{ text: string; steps: { tool: string; summary: string; ok: boolean }[]; poolId?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const [mkt, setMkt] = useState<MarketCheck | null>(null);
  const [mktBusy, setMktBusy] = useState(false);
  const [mktErr, setMktErr] = useState("");

  const p = currentPool(state, reply?.poolId) ?? currentPool(state);
  const joined = reply?.steps.some((s) => s.tool === "find_or_create_pool" && s.ok);
  const mine = p?.buyers[ME];

  function mic() {
    if (rec) { stop.current?.(); setRec(false); return; }
    if (!sttSupported()) { setErr("This browser can’t listen. Type it, or try the example."); return; }
    setErr(null); setRec(true); setHeard("");
    stop.current = listen("ta-IN", (t, final) => { setHeard(t); if (final) setText(t); }, () => setRec(false));
  }

  async function send(said: string) {
    if (!said.trim()) return;
    setBusy(true); setErr(null); setText(said); setHeard(said);
    try {
      const r = await desk.chat(ME, [{ role: "user", text: said }], readProfile());
      // Show the pool this message actually joined, not whichever of the buyer's pools comes first.
      const joinedPool = [...r.cards].reverse().find((c) => c.kind === "desk_find_or_create_pool")?.data?.pool?.id as string | undefined;
      setReply({ text: r.text, steps: r.steps.map((s) => ({ tool: s.tool, summary: s.summary, ok: s.ok })), poolId: joinedPool });
      await refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const g = p ? goodOf(state, p.good) : undefined;
  // The buyer's own price limit from sign-up, matched by item name ("tomato" → Tomato (hybrid)).
  const myCap = p ? Object.entries(readProfile().caps).find(([item]) => p.goodName.toLowerCase().includes(item.split(" ").pop() ?? item))?.[1] : undefined;
  const rows: [Parameters<typeof Ic>[0]["n"], string, string][] = p && joined ? [
    ["basket", "Item", `${p.goodName}`], ["scale", "Your quantity", kg(mine ?? 0, p.unit)], ["eye", "Grade", "A · firm, no sprouting"],
    ["cal", "Deliver by", new Date(p.neededBy).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" }) + (p.delivery?.[ME]?.window || readProfile().deliverWhen ? `, ${p.delivery?.[ME]?.window || readProfile().deliverWhen}` : "")],
    ["rupee", "Highest price", myCap ? `${unitRs(myCap.price)} / ${myCap.unit} (your rule)` : CAP[p.good] ? `${unitRs(CAP[p.good])} / ${p.unit} (your rule)` : "Your rule"], ["pin", "Deliver to", p.delivery?.[ME]?.to || readProfile().deliverTo || (readProfile().business ? `${readProfile().business}${readProfile().area ? ", " + readProfile().area : ""}` : p.area)],
    ["shield", "Toli weighs", [...readProfile().priorities, "your price limit", "grade", "your time window", "verified deliveries", "no advance"].filter((x, i, a) => a.indexOf(x) === i).slice(0, 6).join(" · ")],
  ] : [];
  return (
    <Screen ghost="What Do You Need?" photo={photoFor(`${heard} ${text}`) ?? (p ? photoFor(p.goodName) : null) ?? "onion"} pos="center 55%" tab={<Steps active={0} />}>
      <Grid cols="1fr 1fr">
        <div className="gl" style={{ borderRadius: 30, padding: 28 }}>
          <span className="chip"><Sparkle s={12} /> {rec ? "Listening…" : heard ? "You said" : "Say it your way"}</span>
          <p style={{ fontSize: 24, fontWeight: 600, lineHeight: 1.35, margin: "16px 0", minHeight: 64 }} aria-live="polite">{heard ? `“${heard}”` : <span className="mt">Tap the orb and speak, in Tamil, English or both.</span>}</p>
          <div className="row" style={{ gap: 14, flexWrap: "wrap" }}>
            <button type="button" onClick={mic} aria-pressed={rec} aria-label={rec ? "Stop listening" : "Start listening"} className="fgOrbBtn">
              <Orb size={76} live={rec} />
            </button>
            <Wave n={18} live={rec || busy} />
          </div>
          <label style={{ marginTop: 20 }}>
            <span className="lbl">OR TYPE IT</span>
            <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. 200 kilo onion by Friday, under ₹31" style={{ marginTop: 8 }} />
          </label>
          <div className="row" style={{ gap: 10, marginTop: 12, flexWrap: "wrap" }}>
            <button className="btn" disabled={busy || !text.trim()} onClick={() => send(text)}>{busy ? "Toli is thinking…" : "Send to Toli"} <Ic n="arrow" s={17} /></button>
            <button className="btn2" disabled={busy} onClick={() => send(SAMPLE)}>Try an example</button>
          </div>
          {err && <p className="fgErr" style={{ marginTop: 14 }}>{err}</p>}
          <hr className="hr" style={{ margin: "20px 0" }} />
          <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
            <span className="rb on" style={{ width: 40, height: 40 }}><Sparkle s={18} /></span>
            <span style={{ fontSize: 14, lineHeight: 1.5 }}><b>Price check by Toli</b> <AiTag /><br />
              <span className="mt">{g ? `List price ${unitRs(g.listPrice)}/${g.unit}. Pools of ${kg(g.tiers?.[3]?.[0] ?? 5000, g.unit)} close near ${unitRs(g.tiers?.[3]?.[1] ?? g.listPrice)}.` : "Koyambedu onion today: about ₹34 a kilo for a single kitchen. Pools of 5 tonnes close near ₹29.35."}</span>
            </span>
          </div>
          <div className="fgMkt">
            {!mkt && <button className="btn2" disabled={mktBusy} onClick={async () => { setMktBusy(true); setMktErr(""); try { setMkt(await ai.market(p?.good ?? "onion")); } catch { setMktErr("Google Search is busy. Try again in a minute."); } finally { setMktBusy(false); } }}>
              <Sparkle s={15} />{mktBusy ? "Searching Google…" : "Check today’s market on Google"}</button>}
            {mktErr && <p className="fgErr" style={{ margin: "10px 0 0" }}>{mktErr}</p>}
            {mkt && <div className="fgMktBox fgFadeIn">
              <p className="lbl row" style={{ gap: 6, margin: 0 }}><Sparkle s={13} />{mkt.grounded ? "Grounded in Google Search" : "Indicative answer"}</p>
              <p style={{ margin: "8px 0 0", fontSize: 14, lineHeight: 1.55 }}>{mkt.answer}</p>
              {mkt.sources.length > 0 && <p className="row" style={{ gap: 6, flexWrap: "wrap", margin: "10px 0 0" }}>{mkt.sources.map((x, i) => <a key={i} className="chip" href={x.url} target="_blank" rel="noreferrer noopener">{x.title}</a>)}</p>}
            </div>}
          </div>
        </div>
        <div className="card">
          <Head t={<span className="row" style={{ gap: 8 }}><Sparkle s={18} />Toli understood</span>} right={joined ? <Chip cls="okb">Joined a pool</Chip> : <Chip>Waiting</Chip>} />
          {reply && <Bubble who="Toli" text={reply.text} />}
          {reply?.steps.length ? (
            <div style={{ margin: "12px 0", display: "flex", flexDirection: "column", gap: 6 }}>
              {reply.steps.map((s, i) => <span key={i} className="row" style={{ gap: 8, fontSize: 13 }}><Ic n={s.ok ? "check" : "x"} s={14} c={s.ok ? "var(--ok)" : "var(--bd)"} w={2.4} /><span className="mt">{s.summary}</span></span>)}
            </div>
          ) : null}
          {rows.map(([n, l, v]) => (
            <div key={l} className="row" style={{ padding: "12px 0", borderTop: "1px solid var(--line)" }}>
              <span className="rb" style={{ width: 40, height: 40, background: "var(--acs)" }}><Ic n={n} s={17} /></span>
              <span style={{ flex: 1 }}><span className="lbl">{l}</span><br /><b style={{ fontSize: 16 }}>{v}</b></span>
            </div>
          ))}
          {!reply && <p className="mt" style={{ margin: 0, fontSize: 14 }}>Toli turns what you say into a clean order: item, quantity, grade, day and your price limit. Then it finds a pool.</p>}
          <div className="row" style={{ gap: 10, marginTop: 18 }}>
            <button className="btn" style={{ flex: 1 }} disabled={!joined} onClick={() => nav("/app/match")}>Find a pool <Ic n="arrow" s={17} /></button>
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B3 Pool match
export function Match() {
  const { state } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const others = (state?.pools ?? []).filter((x) => x.id !== p?.id && x.good !== "suv");
  const dots: [number, number, number, string][] = [[210, 150, 9, "var(--ac2)"], [160, 110, 6, "var(--ac)"], [250, 95, 6, "var(--ac)"], [290, 170, 6, "var(--ac)"], [180, 210, 6, "var(--ac)"], [120, 170, 6, "var(--ac)"], [240, 230, 6, "var(--ac)"], [330, 120, 6, "var(--ac)"], [95, 90, 5, "var(--lb)"], [360, 220, 5, "var(--lb)"], [70, 230, 5, "var(--lb)"]];
  return (
    <Screen ghost="We Found Your Pool" photo="onionsacks" pos="center 50%" active="grid" tab={<Steps active={1} />}>
      <Grid cols="1fr 1fr">
        <div className="card" style={{ padding: 0, overflow: "hidden", position: "relative", height: 400 }}>
          <iframe title={`Map of ${p?.area ?? "Chennai"}`} className="fgMapFrame" loading="lazy" referrerPolicy="no-referrer-when-downgrade"
            src={`https://maps.google.com/maps?q=${encodeURIComponent((p?.area ?? "Anna Nagar") + ", Chennai")}&z=14&output=embed`} />
          <svg aria-hidden="true" viewBox="0 0 420 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
            <circle cx={210} cy={150} r={120} fill="rgba(35,26,83,.08)" stroke="var(--ac)" strokeDasharray="4 6" />
            <circle cx={210} cy={150} r={60} fill="none" stroke="var(--ac)" strokeOpacity={0.35} />
            {dots.map(([x, y, r, c], i) => <circle key={i} cx={x} cy={y} r={r} fill={c} opacity={0.9} />)}
          </svg>
          <span className="chip" style={{ position: "absolute", left: 16, top: 16, background: "var(--s)" }}><Ic n="pin" s={13} /> {p?.area ?? "Chennai West"}</span>
          <div className="gl" style={{ position: "absolute", left: 16, right: 16, bottom: 16, borderRadius: 22, padding: "14px 16px" }}>
            <div className="row sb"><span className="row"><Avs keys={["kitchen", "biryani1", "dosa", "society"]} size={34} /><b style={{ fontSize: 14 }}>{p ? `${p.members} buyers want ${p.goodName.toLowerCase()}` : "Finding buyers…"}</b></span><Chip cls="okb">Live</Chip></div>
          </div>
        </div>
        <div className="card">
          <Head t="Pools that fit you" right={<Chip><Sparkle s={12} /> Picked by Toli</Chip>} />
          {!p && <NoPool />}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {p && (
              <Link to="/app/pool" className="row" style={{ gap: 14, padding: 14, borderRadius: 24, background: "var(--acs)", outline: "2px solid var(--ac)" }}>
                <img src={ph(GOOD_PHOTO[p.good])} alt="" style={{ width: 64, height: 64, borderRadius: 18, objectFit: "cover" }} />
                <span style={{ flex: 1 }}><b>{p.goodName} · {p.area}</b><br /><span className="mt" style={{ fontSize: 12 }}>{p.members} buyers · {kg(p.qty, p.unit)} · by {new Date(p.neededBy).toLocaleDateString("en-IN", { weekday: "short", day: "numeric" })}</span></span>
                <span style={{ textAlign: "right" }}><b className="ac" style={{ fontSize: 20 }}>{unitRs(p.benchmarkPrice)}</b><br /><span className="lbl">pool price</span></span>
              </Link>
            )}
            {others.slice(0, 2).map((x) => (
              <div key={x.id} className="row" style={{ gap: 14, padding: 14, borderRadius: 24, background: "var(--in)" }}>
                <img src={ph(GOOD_PHOTO[x.good] ?? "veg")} alt="" style={{ width: 64, height: 64, borderRadius: 18, objectFit: "cover" }} />
                <span style={{ flex: 1 }}><b>{x.goodName} · {x.area}</b><br /><span className="mt" style={{ fontSize: 12 }}>{x.members} buyers · {kg(x.qty, x.unit)}</span></span>
                <span style={{ textAlign: "right" }}><b style={{ fontSize: 18 }}>{unitRs(x.benchmarkPrice)}</b><br /><span className="lbl">pool price</span></span>
              </div>
            ))}
          </div>
          {p && <>
            <p className="mt" style={{ fontSize: 13, lineHeight: 1.5, margin: "16px 0" }}>Why this pool: same item and grade, same delivery day, one truck route, and {kg(p.qty, p.unit)} unlocks the big-buyer price: {unitRs(p.benchmarkPrice)} instead of {unitRs(p.listPrice)} alone.</p>
            <button className="btn" style={{ width: "100%" }} onClick={() => nav("/app/pool")}>Open the {p.goodName.split(" ")[0].toLowerCase()} pool <Ic n="arrow" s={17} /></button>
          </>}
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B4 Pool detail
export function PoolDetail() {
  const { state } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  if (!state) return <Screen ghost="Your Pool" photo="onion"><Loading /></Screen>;
  if (!p) return <Screen ghost="Your Pool" photo="onion"><NoPool /></Screen>;
  const g = goodOf(state, p.good);
  const mine = p.buyers[ME] ?? 0;
  const tiers = g?.tiers ?? [];
  const cur = tiers.reduce((k, t, i) => (p.qty >= t[0] ? i : k), 0);
  const next = tiers[cur + 1];
  const sample: [string, string, string][] = [["biryani1", "Ponni Biryani Centre", "Triplicane"], ["dosa", "Udupi Tiffin House", "Kilpauk"], ["society", "Green Park Residents", "Anna Nagar W"], ["kirana", "Lakshmi Stores", "Shenoy Nagar"]];
  const st = stage(state, p);
  return (
    <Screen ghost={`${p.goodName.split(" (")[0]} Pool · ${p.area}`} photo={photoFor(p.goodName) ?? "onion"} pos="center 55%" gs={74} active="grid" tab={<Steps active={Math.max(1, Math.min(st.step, 6))} />}>
      <Grid cols="1.2fr 1fr">
        <div className="card">
          <Head t={`${p.members} buyers in this pool`} right={<span className="mt" style={{ fontSize: 13 }}>you and {p.members - 1} more</span>} />
          <div className="row" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
            <img src={ph("kitchen")} alt="" style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover" }} />
            <b style={{ flex: 1.4 }}>{myBiz()} (you)</b><span className="mt" style={{ flex: 1 }}>{readProfile().area || p.area}</span><b className="mono" style={{ flex: 0.6 }}>{kg(mine, p.unit)}</b><Chip cls="okb">In</Chip>
          </div>
          {sample.map(([k, n, a]) => (
            <div key={n} className="row" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
              <img src={ph(k)} alt="" style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover" }} />
              <b style={{ flex: 1.4 }}>{n}</b><span className="mt" style={{ flex: 1 }}>{a}</span><span className="mt" style={{ flex: 0.6 }}>nearby</span><Chip cls="okb">In</Chip>
            </div>
          ))}
          <div className="row" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
            <span className="rb" style={{ width: 36, height: 36, background: "var(--acs)" }}><Ic n="users" s={16} /></span>
            <b style={{ flex: 1.4 }}>+ {Math.max(0, p.members - 1)} other buyers</b><span className="mt" style={{ flex: 1 }}>{p.area}</span><b className="mono" style={{ flex: 0.6 }}>{kg(p.qty - mine, p.unit)}</b><span />
          </div>
          
        </div>
        <div>
          <div className="card">
            <p className="lbl" style={{ margin: 0 }}>POOL SIZE</p>
            <div className="row" style={{ alignItems: "baseline", gap: 8, margin: "6px 0 10px" }}><b style={{ fontSize: 44, letterSpacing: "-.03em" }}>{Math.round(p.qty).toLocaleString("en-IN")}</b><span className="mt">{units(p.unit, p.qty)}{next ? ` · ${kg(next[0] - p.qty, p.unit)} to the next price` : " · top price tier"}</span></div>
            <Bar pct={next ? (p.qty / next[0]) * 100 : 100} color={next ? undefined : "var(--ok)"} />
            <p className="lbl" style={{ margin: "20px 0 10px" }}>PRICE BY POOL SIZE</p>
            <div className="row" style={{ gap: 8 }}>
              {tiers.map(([q, pr], i) => (
                <div key={q} style={{ flex: 1, textAlign: "center", padding: "14px 6px", borderRadius: 20, background: i === cur ? "var(--ac)" : "var(--in)", color: i === cur ? "var(--aci)" : undefined }}>
                  <span className="lbl" style={i === cur ? { color: "inherit", opacity: 0.8 } : undefined}>{q ? kg(q, p.unit).replace(" kg", " kg+") : "alone"}</span><br /><b style={{ fontSize: 18 }}>{unitRs(pr)}</b>
                </div>
              ))}
            </div>
            <p className="mt" style={{ fontSize: 13, margin: "14px 0 0" }}>Toli asks every seller for {unitRs(p.benchmarkPrice)} a {p.unit}: what a big buyer pays at this size.</p>
          </div>
          <div className="gl" style={{ borderRadius: 30, padding: 20, marginTop: 16 }}>
            <div className="row sb fgStack" style={{ gap: 12 }}>
              <span className="row"><Avs keys={["murugan", "selvi", "royal"]} size={42} /><span><b style={{ fontSize: 12 }} className="lbl">3 SELLERS AT KOYAMBEDU</b><br /><b>{p.quotes.length ? `${latestQuotes(p).length} offers in` : "Ready to call"}</b></span></span>
              <button className="btn" style={{ minHeight: 44 }} onClick={() => nav(p.quotes.length ? "/app/offers" : "/app/call")}>{p.quotes.length ? "See offers" : "Start bargaining"} <Ic n="phone" s={16} /></button>
            </div>
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B5 Live bargaining call
type Shown = { seller: string; lines: { who: string; text: string; en: string }[] };

// ---------------------------------------------------------------- the real phone line (Plivo / Exotel into Gemini Live)
const CALL_STATE: Record<string, [string, string]> = {
  dialing: ["Dialling", "wnb"], ringing: ["Ringing", "wnb"], "in-call": ["On the call", "okb"], ended: ["Call ended", ""],
  "no-answer-next": ["No answer · next seller", "wnb"], "no-answer": ["No answer", "bdb"], busy: ["Busy", "bdb"], failed: ["Failed", "bdb"],
};
function PhonePanel({ pool }: { pool: Pool }) {
  const { refresh, say } = useFg();
  const [st, setSt] = useState<PhoneStatus | null>(null);
  const [call, setCall] = useState<PhoneCall | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [seller, setSeller] = useState("murugan");
  useEffect(() => { desk.phoneStatus().then(setSt).catch(() => setSt(null)); }, []);
  useEffect(() => {
    if (!call || ["ended", "failed", "no-answer", "busy"].includes(call.status)) return;
    const t = setInterval(async () => {
      try {
        const c = await desk.phoneGet(call.id);
        if (c.next && c.status === "no-answer-next") { say("No answer: Toli is ringing the next seller"); setCall(await desk.phoneGet(c.next)); }
        else setCall(c);
        if (c.offers?.length) refresh();
      } catch { /* keep polling */ }
    }, 1200);
    return () => clearInterval(t);
  }, [call?.id, call?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  async function ring() {
    setBusy(true); setErr(null);
    try { setCall(await desk.phoneCall(pool.id, seller)); say("Ringing the seller’s phone"); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const on = st && st.providers.length > 0;
  const cs = call ? CALL_STATE[call.status] ?? [call.status, ""] : null;
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <Head t="Real phone call" right={cs ? <Chip cls={cs[1]}>{cs[0]}</Chip> : <Chip cls={on ? "okb" : ""}>{on ? `${st!.providers[0]} ready` : "Line off"}</Chip>} />
      {!call && <>
        <p className="mt" style={{ margin: "0 0 12px", fontSize: 13, lineHeight: 1.5 }}>Toli rings a real phone through {on ? st!.providers.join(", then ") : "Plivo or Exotel"} and bargains on Gemini Live. Only allowlisted phones can be rung.</p>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }} role="radiogroup" aria-label="Seller to ring">
          {["murugan", "selvi", "royal"].map((id) => <button key={id} role="radio" aria-checked={seller === id} className="chip" onClick={() => setSeller(id)} style={seller === id ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{id[0].toUpperCase() + id.slice(1)}</button>)}
        </div>
        <button className="btn" style={{ width: "100%", marginTop: 14 }} disabled={busy || !on} onClick={ring}><Ic n="phone" s={16} />Ring the seller’s phone</button>
      </>}
      {call && <>
        <p style={{ margin: "0 0 10px", fontSize: 14 }}><b>{call.sellerName}</b> <span className="mt">· {call.to} · {call.provider ?? "…"}{call.model ? ` · ${call.model}` : ""}</span></p>
        <div className="fgScroll" style={{ maxHeight: 220, display: "flex", flexDirection: "column", gap: 8 }} aria-live="polite">
          {call.transcript.map((l, i) => <Bubble key={i} who={l.who} text={l.text} me={l.who !== "Toli"} />)}
          {!call.transcript.length && <span className="mt" style={{ fontSize: 13 }}>{call.status === "in-call" ? "Listening…" : "Waiting for the seller to pick up…"}</span>}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginTop: 14 }}>
          <Stat v={call.latency?.p50 != null ? `${Math.round(call.latency.p50)} ms` : "—"} l="Turn latency p50" />
          <Stat v={call.latency?.p95 != null ? `${Math.round(call.latency.p95)} ms` : "—"} l="p95" />
          <Stat v={call.offers?.length ? unitRs(call.offers[call.offers.length - 1].price) : "—"} l={`Heard (ask ${unitRs(call.ask)})`} />
        </div>
        {call.fallbacks.map((f, i) => <p key={i} className="row" style={{ gap: 8, margin: "10px 0 0", fontSize: 13 }}><Ic n="route" s={15} c="var(--wn)" /><span><b>Fallback:</b> {f.detail}</span></p>)}
        {call.line && <p className="fgNote" style={{ margin: "10px 0 0" }}>Line noise floor {Math.round(call.line.noiseFloor)}, speech in {call.line.speechFrames} of {call.line.frames} frames · {call.line.filter}</p>}
        {["ended", "failed", "no-answer", "busy"].includes(call.status) && <button className="btn2" style={{ width: "100%", marginTop: 12 }} onClick={() => setCall(null)}>Ring again</button>}
      </>}
      {err && <p className="fgErr" style={{ marginTop: 12 }}>{err}</p>}
      <p className="fgNote" style={{ margin: "10px 0 0" }}>Measured on the call and saved in Firestore (desk_calls). Latency: the seller stops talking → Toli’s first audio.</p>
    </div>
  );
}

export function LiveCall() {
  const { state, tool, say } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [done, setDone] = useState(false);
  const [shown, setShown] = useState<Shown[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const [secs, setSecs] = useState(0);
  const [ms, setMs] = useState<{ tool: string; ms: number }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const pausedRef = useRef(false);
  const feed = useRef<HTMLDivElement>(null);
  pausedRef.current = paused;

  useEffect(() => { if (!running) return; const t = setInterval(() => !pausedRef.current && setSecs((s) => s + 1), 1000); return () => clearInterval(t); }, [running]);
  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [shown]);
  useEffect(() => { if (p && p.quotes.length && !running && !shown.length) { setShown(latestQuotes(p).map((q) => ({ seller: q.seller, lines: q.transcript }))); setDone(true); } }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function wait(n: number) { for (let i = 0; i < n / 100; i++) { await sleep(100); while (pausedRef.current) await sleep(200); } }
  async function reveal(seller: string, lines: Shown["lines"]) {
    for (const l of lines) {
      setShown((cur) => {
        const i = cur.findIndex((s) => s.seller === seller);
        if (i < 0) return [...cur, { seller, lines: [l] }];
        const c = [...cur]; c[i] = { seller, lines: [...c[i].lines, l] }; return c;
      });
      await wait(l.who === "toli" ? 1500 : 1100);
    }
  }

  async function run() {
    if (!p) return;
    setRunning(true); setErr(null); setShown([]); setSecs(0);
    try {
      const found = await tool("search_sellers", { good: p.good, qty: p.qty });
      const sellers: string[] = (found.result?.sellers ?? []).filter((s: any) => s.canSupply).map((s: any) => s.id).slice(0, 3);
      for (const id of sellers) {
        setCur(id);
        const t0 = performance.now();
        const r = await tool("call_seller", { pool_id: p.id, seller_id: id });
        setMs((m) => [...m, { tool: "call_seller", ms: Math.round(performance.now() - t0) }]);
        if (!r.ok) { setErr(r.summary); continue; }
        await reveal(id, r.result.transcript);
        const t1 = performance.now();
        const c = await tool("counter_offer", { pool_id: p.id, seller_id: id });
        setMs((m) => [...m, { tool: "counter_offer", ms: Math.round(performance.now() - t1) }]);
        if (c.ok) await reveal(id, c.result.transcript);
      }
      setDone(true); setCur(null);
      say("All three sellers answered");
    } catch (e) { setErr((e as Error).message); } finally { setRunning(false); }
  }

  if (!state) return <Screen ghost="Toli Is Bargaining" photo="murugan"><Loading /></Screen>;
  if (!p) return <Screen ghost="Toli Is Bargaining" photo="murugan"><NoPool /></Screen>;
  const active = cur ?? shown[shown.length - 1]?.seller ?? "murugan";
  const s = sellerOf(state, active);
  const qs = latestQuotes(p);
  const advance = qs.find((q) => q.terms !== "upi_reserve");
  const serverMs = state.log.filter((l) => l.tool === "call_seller" || l.tool === "counter_offer").slice(-6);
  const avg = serverMs.length ? Math.round(serverMs.reduce((a, b) => a + b.ms, 0) / serverMs.length) : 0;
  const rtt = ms.length ? Math.round(ms.reduce((a, b) => a + b.ms, 0) / ms.length) : 0;
  return (
    <Screen ghost="Toli Is Bargaining" photo={SELLER_PHOTO(active)} pos="center 30%" gs={82} active="phone" tab={<Steps active={2} />}>
      <Grid cols="1.15fr 1fr">
        <div className="card">
          <div className="row sb">
            <span className="row">
              <img src={ph(SELLER_PHOTO(active))} alt="" style={{ width: 52, height: 52, borderRadius: "50%", objectFit: "cover" }} />
              <span>
                <b className={running ? "live" : ""} style={{ fontSize: 12 }}>{running ? <><i /> {paused ? "PAUSED" : "LIVE"} · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</> : done ? "CALLS DONE" : "READY"}</b><br />
                <b style={{ fontSize: 17 }}>{s?.name ?? "Koyambedu sellers"}</b>
              </span>
            </span>
            <Wave n={16} live={running && !paused} />
          </div>
          <div ref={feed} className="fgScroll" style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 18, maxHeight: 420 }} aria-live="polite">
            {!shown.length && !running && <p className="mt" style={{ margin: 0 }}>Toli will phone {p.goodName.toLowerCase()} wholesalers at Koyambedu, say it is an AI, ask for the pool price and bargain in Tanglish. These three are simulated so the flow is quick; ring a real phone from the panel on the right.</p>}
            {shown.map((sh) => (
              <div key={sh.seller} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <span className="lbl" style={{ marginTop: 6 }}>{sellerOf(state, sh.seller)?.name.toUpperCase()}</span>
                {sh.lines.map((l, i) => <Bubble key={i} who={l.who === "toli" ? "Toli" : sellerOf(state, sh.seller)?.person ?? "Seller"} text={l.text} sub={l.en} me={l.who !== "toli"} />)}
              </div>
            ))}
            {running && !paused && <span className="typing bub" aria-label="Toli is on the call"><i /><i /><i /></span>}
          </div>
          {err && <p className="fgErr" style={{ marginTop: 12 }}>{err}</p>}
          <div className="row" style={{ gap: 10, marginTop: 18 }}>
            {!running && !done && <button className="btn" style={{ flex: 1 }} onClick={run}><Ic n="phone" s={16} />Call the sellers</button>}
            {running && <>
              <button className="btn2" style={{ flex: 1 }} onClick={() => say("A person from the Toli desk will join the call")}><Ic n="phone" s={16} />Take over call</button>
              <button className="btn2" style={{ flex: 1 }} onClick={() => setPaused((x) => !x)} aria-pressed={paused}><Ic n={paused ? "play" : "pause"} s={16} />{paused ? "Resume Toli" : "Pause Toli"}</button>
            </>}
          </div>
          {done && <button className="btn" style={{ width: "100%", marginTop: 10 }} onClick={() => nav("/app/offers")}>See all offers <Ic n="arrow" s={17} /></button>}
        </div>
        <div>
          <PhonePanel pool={p} />
          <div className="card">
            <Head t="Call health" right={<Chip cls="okb">Clear</Chip>} />
            <div className="row" style={{ gap: 24, flexWrap: "wrap" }}>
              <Stat v={rtt ? `${rtt} ms` : "—"} l="Round trip, this screen" />
              <Stat v={avg ? `${avg} ms` : "—"} l="Server tool time" />
              <Stat v={`${qs.length}/3`} l="Sellers answered" />
            </div>
            {[["Phone line", "Plivo, then Exotel", "live"], ["Noise filter", "high-pass + noise gate", "on the line"], ["Gemini Live", "bargaining voice", "on the line"], ["Rules check", "your limits, in code", avg ? `${avg} ms` : "—"]].map(([a, b, c]) => (
              <div key={a} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 13 }}>
                <span style={{ flex: 1 }}><b>{a}</b> <span className="mt">· {b}</span></span><b className="mono" style={{ textAlign: "right" }}>{c}</b>
              </div>
            ))}
            <p className="fgNote" style={{ margin: "10px 0 0" }}>Only measured numbers are shown. Phone-call timings are in the panel above.</p>
          </div>
          {advance && (
            <div className="card wnb" style={{ marginTop: 16, padding: "18px 20px", fontSize: 14, lineHeight: 1.5, display: "flex", gap: 12 }}>
              <Ic n="alert" s={20} /><span><b>Rule hit:</b> {advance.sellerName} wants 50% cash first. Your rule is pay on proof only, so Toli won’t take that deal.</span>
            </div>
          )}
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B6 Compare offers
export function Offers() {
  const { state, tool } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const [best, setBest] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (p?.quotes.length) tool("best_quote", { pool_id: p.id }).then((r) => r.ok && setBest(r.result)); }, [p?.id, p?.quotes.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function choose(seller: string) {
    if (!p) return;
    setBusy(true); setErr(null);
    try {
      const r = await tool("place_order", { pool_id: p.id, seller_id: seller });
      if (r.ok) { nav("/app/pay"); return; }
      if (/approval/i.test(r.summary)) { await tool("request_approval", { pool_id: p.id, seller_id: seller }); nav("/app/approve"); return; }
      setErr(r.summary);
    } finally { setBusy(false); }
  }

  if (!state) return <Screen ghost="Offers" photo="mkt6"><Loading /></Screen>;
  if (!p) return <Screen ghost="Offers" photo="mkt6"><NoPool /></Screen>;
  const qs = latestQuotes(p);
  const top = best?.best as Quote | undefined;
  const runner = qs.find((q) => q.seller !== top?.seller && q.terms === "upi_reserve");
  return (
    <Screen ghost={qs.length ? `${["No", "One", "Two", "Three", "Four"][qs.length] ?? qs.length} Offers In` : "Offers"} photo="mkt6" active="phone" tab={<Steps active={2} />}>
      <Grid cols="1.7fr 1fr">
        <div className="card">
          <Head t="Offers after bargaining" right={<span className="mt" style={{ fontSize: 13 }}>{qs.length} calls · {kg(p.qty, p.unit)}</span>} />
          {!qs.length && <><p className="mt">No calls yet.</p><Link className="btn" to="/app/call">Call the sellers</Link></>}
          {qs.length > 0 && <div className="row lbl fgTableHead" style={{ padding: "0 0 10px", gap: 12 }}><span style={{ flex: 2 }}>SELLER</span><span style={{ flex: 0.8 }}>ASKED</span><span style={{ flex: 0.8 }}>AGREED</span><span style={{ flex: 0.8 }}>POOL TOTAL</span><span style={{ flex: 1 }}>TERMS</span></div>}
          {qs.map((q) => {
            const isTop = q.seller === top?.seller;
            const t = TERMS[q.terms] ?? [q.terms, "wnb"];
            return (
              <div key={q.seller} className="row fgStack" style={{ gap: 12, padding: "14px 12px", margin: "0 -12px", borderRadius: 20, ...(isTop ? { background: "var(--acs)" } : { borderTop: "1px solid var(--line)" }) }}>
                <span className="row" style={{ flex: 2 }}><img src={ph(SELLER_PHOTO(q.seller))} alt="" style={{ width: 44, height: 44, borderRadius: 14, objectFit: "cover" }} /><b style={{ fontSize: 14 }}>{q.sellerName}</b></span>
                <s className="mt mono" style={{ flex: 0.8 }}>{unitRs(firstQuote(p, q.seller)?.transcript ? (p.quotes.find((x) => x.seller === q.seller && x.round === 1)?.price ?? q.price) : q.price)}</s>
                <b className="mono" style={{ flex: 0.8, fontSize: 17 }}>{unitRs(q.price)}</b>
                <span className="mono" style={{ flex: 0.8, fontSize: 14 }}>{rs(Math.round(q.total))}</span>
                <span style={{ flex: 1 }}><Chip cls={t[1]}>{t[0]}</Chip></span>
              </div>
            );
          })}
          <p className="fgNote" style={{ margin: "12px 0 0" }}>“Asked” is each seller’s opening price; “agreed” is after Toli’s counter. Indicative prices.</p>
        </div>
        {top && (
          <div className="gl" style={{ borderRadius: 30, padding: 24 }}>
            <Chip><Ic n="spark" s={12} /> Toli suggests</Chip>
            <p style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.3, margin: "14px 0 8px" }}>{top.sellerName} at {unitRs(top.price)} a {p.unit}.</p>
            <p className="mt" style={{ fontSize: 14, lineHeight: 1.55, margin: 0 }}>
              Lowest price with pay-on-proof terms. Your share: {rs(Math.round(top.price * (p.buyers[ME] ?? 0)))} for {kg(p.buyers[ME] ?? 0, p.unit)}
              {runner ? `. ${runner.sellerName} at ${unitRs(runner.price)} would cost the pool ${rs(Math.round(runner.total - top.total))} more.` : "."}
            </p>
            {err && <p className="fgErr" style={{ marginTop: 12 }}>{err}</p>}
            <div className="row" style={{ gap: 10, marginTop: 18 }}>
              <button className="btn" style={{ flex: 1 }} disabled={busy || !!p.orderId} onClick={() => choose(top.seller)}>Go with {top.person}</button>
              {runner && <button className="btn2" disabled={busy || !!p.orderId} onClick={() => choose(runner.seller)}>{runner.person}</button>}
            </div>
            {p.orderId && <Link className="ac" to="/app/pay" style={{ display: "inline-block", marginTop: 12, fontWeight: 700 }}>Order placed: go to payment →</Link>}
          </div>
        )}
      </Grid>
    </Screen>
  );
}

// ================================================================ B7 Your approval
export function Approve() {
  const { state, tool, refresh, say } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const a = approvalOf(state, p);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!a) return;
    const end = new Date(a.at).getTime() + 15 * 60 * 1000;
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [a?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function decide(yes: boolean) {
    if (!a || !p) return;
    setBusy(true);
    try {
      await desk.decide(a.id, yes, me());
      if (yes) {
        const r = await tool("place_order", { pool_id: p.id, seller_id: a.seller });
        if (r.ok) { say("Order placed"); nav("/app/pay"); } else say(r.summary);
      } else { await refresh(); say("Declined. Nothing was ordered."); nav("/app/offers"); }
    } catch (e) { say((e as Error).message); } finally { setBusy(false); }
  }

  if (!state) return <Screen ghost="Your Call" photo="onionsacks"><Loading /></Screen>;
  if (!p || !a) return <Screen ghost={`Your Call, ${me()}`} photo="onionsacks" tab={<Steps active={3} />}><div className="card" style={{ maxWidth: 560 }}><Head t="Nothing waiting for you" /><p className="mt">When a deal is outside your rules, Toli stops and asks you here.</p><Link className="btn" to="/app">Home</Link></div></Screen>;
  const q = p.quotes.find((x) => x.seller === a.seller);
  const lastLine = q?.transcript.filter((l) => l.who !== "toli").slice(-1)[0];
  const share = Math.round(a.price * (p.buyers[ME] ?? 0));
  return (
    <Screen ghost={`Your Call, ${me()}`} photo="onionsacks" pos="center 50%" tab={<Steps active={3} />}>
      <Grid cols="1.5fr 1fr">
        <div>
          <div className="card" style={{ padding: 30 }}>
            <div className="row sb">
              <Chip cls={a.status === "pending" ? "wnb" : a.status === "approved" ? "okb" : "bdb"}><Ic n="alert" s={13} /> {a.status === "pending" ? "Needs your yes" : a.status === "approved" ? "You approved" : "You declined"}</Chip>
              {a.status === "pending" && <span className="row mono" style={{ gap: 6, fontWeight: 700 }}><Ic n="clock" s={16} />{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} left</span>}
            </div>
            <h2 className="h" style={{ fontSize: 34, lineHeight: 1.15, margin: "18px 0 10px" }}>{a.sellerName}: {unitRs(a.price)} a {p.unit}, {rs(Math.round(a.total))} for the pool.</h2>
            <p className="mt" style={{ fontSize: 15, lineHeight: 1.55, margin: 0 }}>Your share would be {rs(share)}. Toli stopped because: {a.issues.join("; ") || a.reason}.</p>
            {a.status === "pending" ? (
              <div className="row" style={{ gap: 12, marginTop: 24, flexWrap: "wrap" }}>
                <button className="btn" style={{ flex: 1.4 }} disabled={busy} onClick={() => decide(true)}>Approve this deal</button>
                <button className="btn2" style={{ flex: 0.7, borderColor: "var(--bd)", color: "var(--bd)" }} disabled={busy} onClick={() => decide(false)}>Decline</button>
              </div>
            ) : (
              <div className="row" style={{ gap: 12, marginTop: 24 }}>
                <Link className="btn" to={p.orderId ? "/app/pay" : "/app/offers"}>{p.orderId ? "Go to payment" : "Back to offers"} <Ic n="arrow" s={17} /></Link>
              </div>
            )}
            <p className="mt" style={{ fontSize: 12, margin: "14px 0 0" }}>Only a person can approve. Toli’s agent has no way to say yes for you.</p>
          </div>
          {lastLine && (
            <div className="gl" style={{ borderRadius: 30, padding: 22, marginTop: 16 }}>
              <div className="row">
                <button className="cb" aria-label="Play the clip" onClick={() => speak(lastLine.text, "ta-IN")}><Ic n="play" s={16} w={1.5} fill="currentColor" /></button>
                <span style={{ flex: 1 }}><b>Hear the moment</b><br /><span className="mt" style={{ fontSize: 13 }}>“{lastLine.text}”</span></span><Wave n={12} />
              </div>
            </div>
          )}
        </div>
        <div>
          <div className="card">
            <Chip><Ic n="spark" s={12} /> What Toli thinks</Chip>
            <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 16, fontSize: 14, lineHeight: 1.5 }}>
              {[["check", "ok", `${a.sellerName} agreed to pay-on-proof terms: money stays blocked in each buyer’s own bank until the photo check passes.`],
                ["alert", "wn", a.issues[0] ?? a.reason],
                ["shield", "ok", "If you decline, nothing is ordered and no money moves."]].map(([n, c, t], i) => (
                <div key={i} className="row" style={{ alignItems: "flex-start" }}><span className="rb" style={{ width: 34, height: 34, background: `var(--${c}b)`, color: `var(--${c})` }}><Ic n={n as any} s={15} /></span><span>{t}</span></div>
              ))}
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <b>How you were reached</b>
            <div style={{ marginTop: 12, fontSize: 13, display: "flex", flexDirection: "column", gap: 8 }}>
              {[["bell", "App alert", when(a.at)], ["chat", "WhatsApp message", "next step"], ["phone", "Toli calls you", "next step"]].map(([n, t, w]) => (
                <span key={t} className="row sb"><span className="row" style={{ gap: 8 }}><Ic n={n as any} s={15} />{t}</span><span className="mt mono">{w}</span></span>
              ))}
            </div>
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B8 Pay into safe hold
export function Pay() {
  const { state, tool, say, refresh } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const o = orderOf(state, p);
  const [busy, setBusy] = useState(false);
  const [rail, setRail] = useState("Google Pay");
  if (!state) return <Screen ghost="Pay Into Safe Hold" photo="veg"><Loading /></Screen>;
  if (!p || !o) return <Screen ghost="Pay Into Safe Hold" photo="veg" tab={<Steps active={4} />}><div className="card" style={{ maxWidth: 560 }}><Head t="No order yet" /><p className="mt">Pick an offer first.</p><Link className="btn" to="/app/offers">See offers</Link></div></Screen>;
  const mine = o.buyers[ME] ?? 0;
  const share = o.price * mine;
  const held = o.payment?.status === "blocked" || o.payment?.status === "released";
  async function block() {
    setBusy(true);
    try { const r = await tool("secure_payment", { order_id: o!.id }); say(r.ok ? "Blocked in every buyer’s own bank" : r.summary); } finally { setBusy(false); }
  }
  return (
    <Screen ghost="Pay Into Safe Hold" photo="veg" pos="center 45%" tab={<Steps active={4} />}>
      <Grid cols="1.2fr 1fr">
        <div className="card" style={{ padding: 30 }}>
          <p className="lbl" style={{ margin: 0 }}>YOUR SHARE</p>
          <b style={{ fontSize: 56, letterSpacing: "-.03em" }}>{rs(share, true)}</b>
          <p className="mt" style={{ margin: "4px 0 20px" }}>{kg(mine, o.unit)} × {unitRs(o.price)} · from {o.sellerName} · Toli fee ₹0 until you save</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }} role="radiogroup" aria-label="How to pay">
            {[["Google Pay", "Card or UPI"], ["UPI", "UPI Reserve Pay"], ["Credit", "₹50,000 limit"]].map(([t, d]) => (
              <button key={t} role="radio" aria-checked={rail === t} onClick={() => setRail(t)} className="card" style={{ background: "var(--in)", borderRadius: 20, padding: 16, textAlign: "center", border: 0, color: "inherit", outline: rail === t ? "2px solid var(--ac)" : undefined }}>
                <b>{t}</b><br /><span className="mt" style={{ fontSize: 12 }}>{d}</span>
              </button>
            ))}
          </div>
          {held ? (
            <button className="btn" style={{ width: "100%", marginTop: 20 }} onClick={() => nav("/app/track")}>Held. Track the delivery <Ic n="truck" s={16} /></button>
          ) : rail === "Google Pay" ? (
            <div style={{ marginTop: 20 }}>
              <GooglePayButton amount={Math.round(share)} label={`Your share · ${o.goodName}`}
                onPaid={async (data) => { setBusy(true); try { await desk.gpay(o.id, data); await refresh(); say("Held with Google Pay. Released only on proof."); } catch (e) { say((e as Error).message); } finally { setBusy(false); } }}
                onError={(m) => say(m)} />
            </div>
          ) : (
            <button className="btn" style={{ width: "100%", marginTop: 20 }} disabled={busy} onClick={block}>Block {rs(share, true)} with UPI Reserve Pay <Ic n="lock" s={16} /></button>
          )}
          <p className="row mt" style={{ gap: 8, fontSize: 12, margin: "14px 0 0" }}><Ic n="shield" s={15} />The money stays blocked in your own bank. It goes to {o.sellerName} only after the photo proof passes. Toli never holds it.</p>
        </div>
        <div className="card">
          <Head t="Pool money" right={<b className="mono">{rs(Math.round(o.total))}</b>} />
          <div style={{ marginBottom: 8 }}><Bar pct={held ? 100 : 0} /></div>
          <p className="mt" style={{ fontSize: 13, margin: "0 0 10px" }}>{held ? `All ${o.members} buyers blocked their share` : `${o.members} buyers will block their share`}</p>
          {(o.payment?.shares ?? [{ buyer: ME, amount: share, mandate: "" }]).map((s) => (
            <div key={s.buyer} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
              <span style={{ flex: 1 }}>{s.buyer === ME ? `${myBiz()} (you)` : s.buyer}</span><b className="mono">{rs(s.amount, true)}</b>
              <Chip cls={held ? "okb" : "wnb"} style={{ marginLeft: 12 }}>{held ? "Held" : "Paying"}</Chip>
            </div>
          ))}
          <div className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
            <span style={{ flex: 1 }}>+ {o.members - 1} more buyers</span><b className="mono">{rs(Math.round(o.payment?.othersBlocked ?? o.total - share))}</b>
            <Chip cls={held ? "okb" : "wnb"} style={{ marginLeft: 12 }}>{held ? "Held" : "Due"}</Chip>
          </div>
          {o.payment && <p className="fgNote mono" style={{ margin: "12px 0 0" }}>{o.payment.rail} · mandate {o.payment.shares[0]?.mandate}</p>}
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B9 Track
export function Track() {
  const { state } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const o = orderOf(state, p);
  if (!state) return <Screen ghost="On The Way" photo="truck1"><Loading /></Screen>;
  const q = o ? kg(o.qty, o.unit) : "the pool";
  const tl: [any, string, string, boolean][] = [["check", "Loaded at Koyambedu", `${q} weighed and photographed`, true], ["check", "Left the market", "TN 09 BX 4471 · driver Kumar", true],
    ["truck", "Drop 6 of 11", "Ponni Biryani Centre", true], ["pin", "Your kitchen", "about 50 minutes away", false], ["camera", "Photo check", "when it arrives", false]];
  return (
    <Screen ghost="On The Way" photo="truck1" pos="center 60%" tab={<Steps active={5} />}>
      <Grid cols="1.4fr 1fr">
        <div className="card" style={{ padding: 0, overflow: "hidden", position: "relative" }}>
          <img src={ph("truck2")} alt="The delivery tempo" style={{ width: "100%", height: 230, objectFit: "cover", display: "block" }} />
          <svg aria-hidden="true" viewBox="0 0 600 330" width="100%" height="330">
            <g stroke="var(--line)" strokeWidth={12} fill="none"><path d="M-10 80H620M-10 250H620M150 -10V340M430 -10V340" /></g>
            <path d="M60 290 C 160 280 140 160 260 160 S 420 120 520 60" fill="none" stroke="var(--ac)" strokeWidth={5} strokeDasharray="2 10" strokeLinecap="round" />
            <path className="draw" pathLength={1} d="M60 290 C 160 280 140 160 260 160" fill="none" stroke="var(--ac)" strokeWidth={5} strokeLinecap="round" />
            <circle cx={60} cy={290} r={8} fill="var(--ac)" /><circle cx={260} cy={160} r={12} fill="var(--ac2)" stroke="var(--card)" strokeWidth={4} /><circle cx={520} cy={60} r={9} fill="var(--card)" stroke="var(--ac)" strokeWidth={4} />
          </svg>
          <span className="chip" style={{ position: "absolute", right: 16, top: 246, background: "var(--s)" }}><Ic n="clock" s={13} /> about 50 min away</span>
        </div>
        <div>
          <div className="card">
            <Head t={o ? `${o.goodName.split(" (")[0]} pool on the way` : "Your delivery"} />
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {tl.map(([n, t, s, d], i) => (
                <div key={t} className="row" style={{ alignItems: "flex-start", gap: 14 }}>
                  <span style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <span className={`rb${d ? " on" : ""}`} style={{ width: 36, height: 36, background: d ? undefined : "var(--acs)" }}><Ic n={n} s={15} /></span>
                    {i < tl.length - 1 && <span style={{ width: 2, height: 26, background: "var(--line)" }} />}
                  </span>
                  <span style={{ paddingTop: 6 }}><b style={{ fontSize: 14 }}>{t}</b><br /><span className="mt" style={{ fontSize: 12 }}>{s}</span></span>
                </div>
              ))}
            </div>
          </div>
          <div className="gl" style={{ borderRadius: 30, padding: 18, marginTop: 16 }}>
            <div className="row"><img src={ph("porters")} alt="" style={{ width: 46, height: 46, borderRadius: "50%", objectFit: "cover", objectPosition: "30% 30%" }} /><span style={{ flex: 1 }}><b>Driver Kumar</b><br /><span className="mt" style={{ fontSize: 12 }}>Speaks Tamil · 4.8 rating</span></span></div>
          </div>
          <button className="btn" style={{ width: "100%", marginTop: 12 }} disabled={!o} onClick={() => nav("/app/proof")}>Delivered: check the photo <Ic n="arrow" s={17} /></button>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B10 Photo proof
export function Proof() {
  const { state, tool, refresh, say } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const o = orderOf(state, p);
  const [img, setImg] = useState<string>(ph("onion"));
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  async function check(blob: Blob) {
    if (!o) return;
    setBusy(true); setErr(null); setRes(null);
    try { const r = await desk.proof(o.id, blob, { observed_qty: o.qty }); setRes(r); await refresh(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function sample() { const b = await (await fetch(ph("onion"))).blob(); setImg(ph("onion")); check(b); }
  function pick(f?: File) { if (!f) return; setImg(URL.createObjectURL(f)); check(f); }
  async function release() {
    if (!o) return;
    setBusy(true);
    try { const r = await tool("release_payment", { order_id: o.id }); if (r.ok) { say("Paid to the seller"); nav("/app/paid"); } else setErr(r.summary); } finally { setBusy(false); }
  }

  if (!state) return <Screen ghost="Checked On Arrival" photo="onionsacks"><Loading /></Screen>;
  if (!o) return <Screen ghost="Checked On Arrival" photo="onionsacks" active="camera"><div className="card" style={{ maxWidth: 560 }}><Head t="No delivery to check yet" /><Link className="btn" to="/app">Home</Link></div></Screen>;
  const proof = o.proof;
  const reading = res?.reading;
  return (
    <Screen ghost="Checked On Arrival" photo="onionsacks" pos="center 50%" active="camera" tab={<Steps active={5} />}>
      <Grid cols="1.4fr 1fr">
        <div className={`card${busy ? " scan" : ""}`} style={{ padding: 0, overflow: "hidden", position: "relative", height: 560 }}>
          <img src={img} alt="Delivered goods being checked" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          <span className="chip" style={{ position: "absolute", left: 16, bottom: 16, background: "var(--s)" }}><Ic n="camera" s={13} /> {busy ? "Gemini is checking the photo…" : proof ? `Checked at ${when(proof.at)}` : "Photo from the driver, or take your own"}</span>
        </div>
        <div className="card">
          <Head t="Gemini checks the photo" right={proof ? <Chip cls={proof.ok ? "okb" : "bdb"}>{proof.ok ? "Passed" : "Did not pass"}</Chip> : undefined} />
          {!proof && !busy && <p className="mt" style={{ margin: "0 0 14px", fontSize: 14 }}>Gemini reads the photo: what it is, the grade and any defects. Code then compares that with the order. Money moves only if every check passes.</p>}
          {reading && <p style={{ margin: "0 0 10px", fontSize: 14 }}><b>Gemini saw:</b> {reading.what} · grade {reading.grade}{reading.defects?.length ? ` · ${reading.defects.join(", ")}` : ""}</p>}
          {proof?.checks.map((c) => (
            <div key={c.check} className="row" style={{ padding: "11px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
              <span className="rb" style={{ width: 32, height: 32, background: c.ok ? "var(--okb)" : "var(--bdb)", color: c.ok ? "var(--ok)" : "var(--bd)" }}><Ic n={c.ok ? "check" : "alert"} s={14} w={2.6} /></span>
              <b style={{ flex: 1.2 }}>{c.check}</b><span className="mt" style={{ flex: 0.8 }}>{String(c.seen)}</span>
            </div>
          ))}
          {err && <p className="fgErr" style={{ marginTop: 12 }}>{err}</p>}
          <input ref={file} type="file" accept="image/*" capture="environment" className="fgSr" onChange={(e) => pick(e.target.files?.[0])} aria-label="Take or choose a photo" />
          {o.status === "settled" ? (
            <Link className="btn" to="/app/paid" style={{ width: "100%", marginTop: 18 }}>See the receipt <Ic n="arrow" s={17} /></Link>
          ) : proof?.ok ? (
            <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={busy || o.payment?.status !== "blocked"} onClick={release}>Release payment to {o.sellerName.split(" ")[0]}</button>
          ) : (
            <div className="row" style={{ gap: 10, marginTop: 18, flexWrap: "wrap" }}>
              <button className="btn" style={{ flex: 1 }} disabled={busy || !o.payment} onClick={sample}>Check the driver’s photo</button>
              <button className="btn2" disabled={busy || !o.payment} onClick={() => file.current?.click()}><Ic n="camera" s={16} />Take a photo</button>
            </div>
          )}
          {!o.payment && <p className="fgNote" style={{ margin: "10px 0 0" }}>Block the payment first, so the seller knows the money is there.</p>}
          {proof && !proof.ok && <Link className="ac" to="/app/problem" style={{ display: "inline-block", marginTop: 12, fontWeight: 700 }}>Report a problem →</Link>}
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B11 Paid and receipt
export function Paid() {
  const { state, say } = useFg();
  const p = currentPool(state);
  const o = orderOf(state, p) ?? state?.orders.filter((x) => x.buyers[ME] !== undefined).slice(-1)[0];
  const [stars, setStars] = useState(5);
  if (!state) return <Screen ghost="Paid" photo="biryani2"><Loading /></Screen>;
  if (!o) return <Screen ghost="Paid" photo="biryani2"><div className="card" style={{ maxWidth: 560 }}><Head t="No paid orders yet" /><Link className="btn" to="/app">Home</Link></div></Screen>;
  const g = goodOf(state, o.good)!;
  const mine = o.buyers[ME] ?? 0;
  const paid = o.price * mine, alone = g.listPrice * mine, saved = alone - paid, fee = saved * 0.01, gst = fee * 0.18;
  const lines: [string, number, boolean?][] = [[`${kg(mine, o.unit)} ${o.goodName.toLowerCase()}, Grade A`, paid], [`Price if bought alone (${unitRs(g.listPrice)})`, alone], ["You saved", saved, true], ["Toli fee (1% of savings)", fee], ["GST on fee", gst]];
  const settled = o.status === "settled";
  return (
    <Screen ghost={settled ? `Paid. You Saved ${rs(Math.round(saved))}` : "Almost Done"} photo="biryani2" gs={80} tab={<Steps active={6} />}>
      <Grid cols="1.5fr 1fr">
        <div className="card" style={{ padding: 30 }}>
          <div className="row sb">
            <Chip cls={settled ? "okb" : "wnb"}><Ic n={settled ? "check" : "clock"} s={13} w={3} /> {settled ? `Paid to ${o.sellerName.split(" ")[0]} · ${when(o.payment?.["releasedAt" as keyof typeof o.payment] as any)}` : "Waiting for the photo check"}</Chip>
            <span className="mt mono" style={{ fontSize: 13 }}>{o.id.toUpperCase()}</span>
          </div>
          <div className="row" style={{ gap: 40, margin: "22px 0", flexWrap: "wrap" }}>
            <Stat v={rs(paid + fee + gst, true)} l="You pay in total" />
            <Stat v={rs(saved, true)} l="Saved on this order" cls="ok" />
            <Stat v={`${(((g.listPrice - o.price) / g.listPrice) * 100).toFixed(1)}%`} l="Below the single-buyer price" />
          </div>
          {lines.map(([a, b, hi]) => (
            <div key={a} className="row sb" style={{ padding: "12px 0", borderTop: "1px solid var(--line)", fontSize: 15, ...(hi ? { color: "var(--ok)", fontWeight: 700 } : {}) }}><span>{a}</span><b className="mono">{rs(b, true)}</b></div>
          ))}
          <p className="mt" style={{ fontSize: 13, margin: "12px 0 0" }}>The whole pool saved {rs(Math.round(o.saving))} on {kg(o.qty, o.unit)}.</p>
          <div className="row" style={{ gap: 10, marginTop: 20, flexWrap: "wrap" }}>
            <button className="btn2" onClick={() => say("The GST invoice will be emailed")}><Ic n="file" s={16} />GST invoice</button>
            <Link className="btn2" to="/app/need"><Ic n="plus" s={16} />Order again</Link>
          </div>
        </div>
        <div className="card" style={{ textAlign: "center" }}>
          <img src={ph(SELLER_PHOTO(o.seller))} alt="" style={{ width: 84, height: 84, borderRadius: "50%", objectFit: "cover" }} />
          <p style={{ fontWeight: 700, fontSize: 17, margin: "10px 0 2px" }}>Rate {o.sellerName.split(" ")[0]}</p>
          <p className="mt" style={{ margin: "0 0 14px", fontSize: 13 }}>Helps the next pool pick sellers</p>
          <div className="row" style={{ justifyContent: "center", gap: 8 }} role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((i) => (
              <button key={i} role="radio" aria-checked={stars === i} aria-label={`${i} stars`} onClick={() => setStars(i)} style={{ background: "none", border: 0, padding: 0 }}>
                <Ic n="star" s={30} c="var(--ac2)" fill={i <= stars ? "var(--ac2)" : "none"} />
              </button>
            ))}
          </div>
          <textarea aria-label="Comment" rows={3} defaultValue="On time. Good size, very few damaged." style={{ marginTop: 16 }} />
          <button className="btn" style={{ width: "100%", marginTop: 12 }} onClick={() => say("Thanks, rating saved")}>Send rating</button>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B12 Insights
export function Insights() {
  const [period, setPeriod] = useState("2026"), [items, setItems] = useState("All"), [cmp, setCmp] = useState("Similar buyers");
  const { state } = useFg();
  const vals = [18, 22, 15, 26, 30, 24, 33, 29, 35, 31, 38, 41];
  const orders = (state?.orders ?? []).filter((o) => o.buyers[ME] !== undefined);
  const saved = orders.reduce((s, o) => s + (goodOf(state, o.good)!.listPrice - o.price) * (o.buyers[ME] ?? 0), 0);
  const calls = (state?.pools ?? []).reduce((s, p) => s + p.quotes.length, 0);
  const tips: [string, string, string, string][] = [["tomato2", "Tomato may rise next week", "Rains near Krishnagiri. A Saturday pool would lock today’s price.", "/app/need"], ["onion", "Onion steady", "Good week to lock a two-week order.", "/app/need"], ["spice", "Buy chilli monthly", "Fewer, bigger orders get better rates.", "/app/need"]];
  return (
    <Screen ghost="Your Savings" photo="veg" pos="center 50%" active="chart" tab={<><Field icon="cal" label="Period" value={period} options={["This month", "Last 3 months", "2026"]} onPick={setPeriod} /><Field icon="basket" label="Items" value={items} options={["All", ...readProfile().buys]} onPick={setItems} /><Field icon="users" label="Compare" value={cmp} options={["Similar buyers", "My area", "No comparison"]} onPick={setCmp} /></>}>
      <Grid cols="1.5fr 1fr">
        <div>
          <div className="card">
            <Head t="Savings each month" right={<Chip>Last 12 months</Chip>} />
            <div className="row" style={{ alignItems: "flex-end", gap: 10, height: 240 }}>
              {vals.map((v, i) => (
                <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                  <div style={{ width: "100%", height: v * 5, borderRadius: "12px 12px 4px 4px", background: i === vals.length - 1 ? "var(--ac)" : "var(--acs)" }} />
                  <span className="lbl">{"JFMAMJJASOND"[i]}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="grid3" style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 16, marginTop: 16 }}>
            <div className="card"><Stat v={rs(Math.round(saved))} l="Saved with Toli (live)" cls="ok" /></div>
            <div className="card"><Stat v={calls} l="Seller calls Toli made" /></div>
            <div className="card"><Stat v="0" l="Bad deliveries paid for" /></div>
          </div>
        </div>
        <div className="card">
          <Chip><Ic n="spark" s={12} /> Toli suggests</Chip>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 14 }}>
            {tips.map(([k, t, d, to]) => (
              <div key={t} className="row" style={{ gap: 12, alignItems: "flex-start", padding: 12, borderRadius: 22, background: "var(--in)" }}>
                <img src={ph(k)} alt="" style={{ width: 58, height: 58, borderRadius: 16, objectFit: "cover" }} />
                <span style={{ flex: 1 }}><b style={{ fontSize: 14 }}>{t}</b><br /><span className="mt" style={{ fontSize: 12 }}>{d}</span><br /><Link className="ac" to={to} style={{ fontSize: 13, fontWeight: 700 }}>Start a pool →</Link></span>
              </div>
            ))}
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B13 Call history
export function Calls() {
  const [ofilter, setOfilter] = useState("All"), [callQ, setCallQ] = useState("");
  const { state } = useFg();
  const outcome = (q: Quote): [string, string] => q.terms !== "upi_reserve" ? ["No deal", "bdb"] : q.outcome === "accepted" ? ["Deal", "okb"] : ["Offer", "wnb"];
  const all = useMemo(() => (state?.pools ?? []).flatMap((p) => latestQuotes(p).map((q) => ({ p, q })))
    .filter(({ p, q }) => (ofilter === "All" || outcome(q)[0] === ofilter) && (!callQ || `${q.sellerName} ${p.goodName}`.toLowerCase().includes(callQ.toLowerCase()))), [state, ofilter, callQ]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState(0);
  const cur = all[sel] ?? all[0];
  return (
    <Screen ghost="Every Call, Kept" photo="mkt6" active="phone" tab={<><Field icon="search" label="Search" value="" input={{ placeholder: "Seller or item", onSubmit: setCallQ }} /><Field icon="filter" label="Outcome" value={ofilter} options={["All", "Deal", "Offer", "No deal"]} onPick={(v) => { setOfilter(v); setSel(0); }} /></>}>
      <Grid cols="1fr 1fr">
        <div className="card">
          <Head t="Calls Toli made" right={<span className="mt" style={{ fontSize: 13 }}>{all.length} calls</span>} />
          {!all.length && <p className="mt">No calls yet. <Link className="ac" to="/app/call">Start bargaining</Link></p>}
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {all.map(({ p, q }, i) => {
              const [s, c] = outcome(q);
              return (
                <button key={p.id + q.seller} onClick={() => setSel(i)} className="row" aria-pressed={i === sel} style={{ gap: 14, padding: "12px 14px", borderRadius: 22, border: 0, color: "inherit", textAlign: "left", background: i === sel ? "var(--acs)" : "transparent" }}>
                  <img src={ph(SELLER_PHOTO(q.seller))} alt="" style={{ width: 48, height: 48, borderRadius: "50%", objectFit: "cover" }} />
                  <span style={{ flex: 1 }}><b style={{ fontSize: 14 }}>{q.sellerName}</b><br /><span className="mt" style={{ fontSize: 12 }}>{p.goodName.split(" (")[0]} · {q.outcome === "accepted" ? "agreed" : "offered"} {unitRs(q.price)}</span></span>
                  <span className="mono mt" style={{ fontSize: 13 }}>{when(q.at)}</span><Chip cls={c}>{s}</Chip>
                </button>
              );
            })}
          </div>
        </div>
        {cur && (
          <div className="card">
            <div className="row sb"><b>{cur.q.person} · {new Date(cur.q.at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</b><Chip cls={outcome(cur.q)[1]}>{outcome(cur.q)[0]}</Chip></div>
            <div className="row" style={{ gap: 12, margin: "16px 0" }}>
              <button className="cb" aria-label="Play" onClick={() => speak(cur.q.transcript.map((l) => l.text).join(" "), "ta-IN")}><Ic n="play" s={16} w={1.5} fill="currentColor" /></button>
              <span style={{ flex: 1, height: 44, borderRadius: 14, background: "var(--in)", display: "flex", alignItems: "center", padding: "0 12px" }}><Wave n={26} /></span>
            </div>
            <div className="fgScroll" style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320 }}>
              {cur.q.transcript.map((l, i) => <Bubble key={i} who={l.who === "toli" ? "Toli" : cur.q.person} text={l.text} sub={l.en} me={l.who !== "toli"} />)}
            </div>
            <p className="lbl" style={{ margin: "18px 0 8px" }}>SUMMARY</p>
            <p className="mt" style={{ fontSize: 14, lineHeight: 1.55, margin: 0 }}>
              Opened at {unitRs(cur.p.quotes.find((x) => x.seller === cur.q.seller)?.price ?? cur.q.price)}. Toli asked for the pool price of {unitRs(cur.p.benchmarkPrice)}. {cur.q.outcome === "accepted" ? `Agreed ${unitRs(cur.q.price)}.` : `Last offer ${unitRs(cur.q.price)}.`} Terms: {(TERMS[cur.q.terms] ?? [cur.q.terms])[0].toLowerCase()}.
            </p>
          </div>
        )}
      </Grid>
    </Screen>
  );
}

// ================================================================ B14 Report a problem
export function Problem() {
  const { say } = useFg();
  const [kind, setKind] = useState("Refund the bad part");
  const [sent, setSent] = useState(false);
  const tl: [any, string, string][] = [["camera", "Your photo is checked", "Gemini compares it with the delivery photo"], ["lock", "Seller’s money paused", "The disputed part of the payout is held"], ["phone", "Toli calls the seller", "With the photos, in Tamil"], ["wallet", "Refund to you", "Usually within a day"]];
  return (
    <Screen ghost="Something Wrong?" photo="tomato6" pos="center 50%" active="camera" tab={<><Field icon="file" label="Case" value="new" caret={false} /><Field icon="clock" label="Opened" value="now" caret={false} /></>}>
      <Grid cols="1fr 1fr">
        <div className="card">
          <div className="row" style={{ gap: 14 }}>
            <img src={ph("tomato6")} alt="" style={{ width: 150, height: 120, borderRadius: 20, objectFit: "cover" }} />
            <span><Chip cls="bdb">Report a problem</Chip><p style={{ fontWeight: 700, fontSize: 18, margin: "10px 0 4px" }}>Tell Toli what went wrong</p><p className="mt" style={{ fontSize: 13, margin: 0 }}>Add a photo if you can.</p></span>
          </div>
          <label style={{ marginTop: 18 }}><span className="lbl">WHAT WENT WRONG</span><textarea rows={3} defaultValue="About a quarter of the crate is soft and split at the bottom." style={{ marginTop: 8 }} /></label>
          <div className="row" style={{ gap: 10, marginTop: 14, flexWrap: "wrap" }} role="radiogroup" aria-label="What you want">
            {["Refund the bad part", "Replace it", "Discount"].map((t) => <button key={t} role="radio" aria-checked={kind === t} className="chip" onClick={() => setKind(t)} style={kind === t ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{t}</button>)}
          </div>
          <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={sent} onClick={() => { setSent(true); say("Sent. Toli will call the seller."); }}>{sent ? "Sent to the seller" : "Send to seller"}</button>
        </div>
        <div>
          <div className="gl" style={{ borderRadius: 30, padding: 24 }}>
            <Chip><Ic n="spark" s={12} /> How Toli handles it</Chip>
            <p style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.35, margin: "14px 0" }}>The seller isn’t paid for anything the photos show was damaged. Toli proposes a fair refund from both photos.</p>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <Head t="What happens next" />
            {tl.map(([n, t, d]) => (
              <div key={t} className="row" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", fontSize: 14, alignItems: "flex-start" }}>
                <span className="rb" style={{ width: 34, height: 34, background: "var(--acs)" }}><Ic n={n} s={15} /></span><span><b>{t}</b><br /><span className="mt" style={{ fontSize: 12 }}>{d}</span></span>
              </div>
            ))}
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

export type { Pool };
