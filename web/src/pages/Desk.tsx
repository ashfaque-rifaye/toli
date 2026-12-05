import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Car, Droplets, Package, Pause, Play, ShieldCheck, Sparkles, Users } from "lucide-react";
import { art, big, desk, unitRs, units } from "../desk/api";
import { myPool, orderOf, PERSONAS, runAutopilot, useDesk } from "../desk/useDesk";
import {
  ApprovalCard, Avatar, Console, CreditCard, Empty, Journey, journeyIndex, OrderCard, PoolCard, SellerCalls, SellerList, type Usage,
} from "../desk/parts";
import VoiceDesk from "../desk/VoiceDesk";

const STATUS: Record<string, string> = {
  check_inventory: "Checking stock…",
  find_or_create_pool: "Joining the group…",
  search_sellers: "Finding sellers…",
  call_seller: "Calling sellers…",
  counter_offer: "Bargaining within code-set limits…",
  best_quote: "Ranking quotes…",
  place_order: "Placing the order…",
  request_approval: "Asking for approval…",
  waiting_approval: "Waiting for your Approve",
  credit_risk_check: "Asking the bank…",
  secure_payment: "Blocking payment in each bank…",
  waiting_proof: "Waiting for the delivery proof",
  release_payment: "Paying the seller…",
  done: "Done. Trade verified.",
};

export default function Desk() {
  const [params, setParams] = useSearchParams();
  const buyerId = PERSONAS[params.get("as") ?? ""] ? params.get("as")! : "annapoorna";
  const p = PERSONAS[buyerId];
  const { state: s, error, refresh, tool } = useDesk();
  const [auto, setAuto] = useState<string | null>(null);
  const [autoErr, setAutoErr] = useState<string | null>(null);
  const stop = useRef(false);
  const [usage, setUsage] = useState<Usage>({ inAudio: 0, inText: 0, inImage: 0, out: 0, secs: 0 });
  const onUsage = useCallback((u: Usage) => setUsage(u), []);

  const buyer = s?.buyers.find((b) => b.id === buyerId);
  const good = s?.goods.find((g) => g.key === p.good);
  const pool = myPool(s, buyerId, p.good);
  const order = orderOf(s, pool);
  const approval = s?.approvals.find((a) => a.id === pool?.approval);
  const at = journeyIndex(pool, order, approval);
  const [creditData, setCreditData] = useState<any>(null);

  useEffect(() => { stop.current = true; setAuto(null); setAutoErr(null); setCreditData(null); }, [buyerId]);

  async function autopilot() {
    if (auto && auto !== "done") { stop.current = true; setAuto(null); return; }
    stop.current = false; setAutoErr(null);
    try {
      await runAutopilot(p, async (n, a) => {
        const r = await tool(n, a);
        if (n === "credit_risk_check" && r.ok) setCreditData(r.result);
        return r;
      }, refresh, setAuto, () => stop.current);
    } catch (e) {
      const m = (e as Error).message;
      if (m !== "stopped") setAutoErr(m);
      setAuto(null);
    }
  }

  async function reset() {
    stop.current = true; setAuto(null); setCreditData(null);
    await desk.reset(); await refresh();
  }

  const waiting = auto === "waiting_approval" ? "Tap Approve below" : auto === "waiting_proof" ? "Show the delivery" : undefined;

  return (
    <main className="desk">
      {/* hero */}
      <header className="d-hero">
        <div className="d-hero-bg" style={{ backgroundImage: `url(/art/journey-${p.proofHint === "produce" ? "kirana" : "society"}.jpg)` }} />
        <div className="wrap d-hero-in">
          <div className="d-hero-copy">
            <span className="chip hud"><Sparkles /> Collective Commerce Intelligence</span>
            <h1 className="h1 d-h1">Speak once. <em>Buy together.</em> Pay only on proof.</h1>
            <p className="muted d-lede">Toli pools everyone who needs the same thing, phones the sellers who have no app, bargains within limits set by code, and keeps the money in your own bank until the goods are proven right.</p>
            <div className="d-kpis">
              {p.kpis.map(([v, l], i) => <div key={l}>{i === 0 ? <Users size={16} /> : <Sparkles size={16} />}<b className="num">{v}</b><span>{l}</span></div>)}
              <div><ShieldCheck size={16} /><b className="num">₹0</b><span>held by Toli, ever</span></div>
            </div>
          </div>
          <div className="d-personas" role="tablist" aria-label="Choose a journey">
            {Object.values(PERSONAS).map((x) => {
              const b = s?.buyers.find((y) => y.id === x.buyer);
              return (
                <button key={x.buyer} role="tab" aria-selected={x.buyer === buyerId} className={`d-persona glass ${x.buyer === buyerId ? "on" : ""}`} onClick={() => setParams({ as: x.buyer })}>
                  <Avatar src={art(b?.art ?? "")} name={b?.person ?? x.label} size={46} />
                  <span><b>{x.label}</b><span className="faint tiny">{b ? `${b.person} · ${b.name}` : x.tagline}</span><span className="tiny muted">{x.tagline}</span></span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="wrap d-grid">
        <div className="d-left">
          <VoiceDesk p={p} person={buyer?.person ?? "there"} onChange={refresh} onUsage={onUsage} />
          <div className="d-auto glass">
            <div>
              <div className="eyebrow">Demo autopilot</div>
              <div className="small muted">{auto ? STATUS[auto] ?? "Working…" : "Runs the same tools the voice agent uses. Stops for your approval and the delivery proof."}</div>
              {autoErr && <div className="small coral">{autoErr}</div>}
            </div>
            <button className={`btn ${auto && auto !== "done" ? "" : "primary"}`} onClick={autopilot} disabled={!s}>
              {auto && auto !== "done" ? <><Pause /> Stop</> : <><Play /> Run demo</>}
            </button>
          </div>
        </div>

        <div className="d-main">
          {error && <Empty title="Can't reach Toli's server">{error}</Empty>}
          <Journey at={at} waiting={waiting} />
          {pool ? (
            <>
              {order && <Outcome saving={order.saving} perBuyer={(order.price && pool.listPrice) ? (pool.listPrice - order.price) * (pool.buyers[buyerId] ?? 0) : 0} members={order.members} settled={order.status === "settled"} />}
              <PoolCard pool={pool} buyer={buyerId} art={good?.art} />
              <SellerCalls pool={pool} sellers={s?.sellers ?? []} />
              {!pool.quotes.length && <SellerList sellers={s?.sellers ?? []} good={p.good} />}
              {approval && <ApprovalCard a={approval} unit={pool.unit} onDecide={async (yes) => { await desk.decide(approval.id, yes, buyer?.person ?? "buyer"); await refresh(); }} />}
              {creditData && <CreditCard data={creditData} />}
              {order && (
                <OrderCard o={order} kind={p.proofHint} onTool={(n, a) => tool(n, a)} onProof={async (photo, extra) => {
                  const r = await desk.proof(order.id, photo, extra);
                  await refresh();
                  return `${r.source === "sample" ? "Sample reading" : "Gemini saw"}: ${r.reading.what}${r.reading.defects.length ? ` Defects: ${r.reading.defects.join(", ")}.` : ""} → ${r.summary}`;
                }} />
              )}
            </>
          ) : s ? (
            <>
              <Intro good={good?.name ?? p.good} kind={p.proofHint} list={good?.listPrice ?? 0} unit={good?.unit ?? ""} art={good?.art} openPool={s.pools.find((x) => x.good === p.good)} />
              <SellerList sellers={s.sellers} good={p.good} />
            </>
          ) : (
            <div className="d-skel glass" />
          )}
        </div>

        <Console s={s} usage={usage} onUndo={() => tool("undo_last")} onReset={reset} />
      </div>

      <footer className="wrap d-foot faint tiny">
        All people, businesses and prices are fictional or indicative. Seller calls are simulated on the seller's side. UPI Reserve Pay and the lender are mocks. Gemini cost is an estimate from list rates.
      </footer>
    </main>
  );
}

function Outcome({ saving, perBuyer, members, settled }: { saving: number; perBuyer: number; members: number; settled: boolean }) {
  return (
    <section className={`d-outcome ${settled ? "settled" : ""}`}>
      <div>
        <div className="eyebrow warm">{settled ? "Trade verified and paid" : "Deal locked"}</div>
        <div className="d-big num">{big(saving)}</div>
        <div className="muted small">saved by {members} buyers together{perBuyer > 0 ? ` · your share ${big(perBuyer)}` : ""}</div>
      </div>
    </section>
  );
}

function Intro({ good, kind, list, unit, art: a, openPool }: { good: string; kind: string; list: number; unit: string; art?: string; openPool?: { members: number; qty: number; benchmarkPrice: number } }) {
  const [bad, setBad] = useState(!a);
  const Icon = kind === "car" ? Car : kind === "box" ? Droplets : Package;
  return (
    <section className="d-card glass d-intro">
      {!bad && a ? <img className="d-intro-art" src={art(a)} alt="" onError={() => setBad(true)} /> : <div className="d-intro-art d-art-fallback"><Icon size={46} /></div>}
      <div>
        <div className="eyebrow">Today, alone</div>
        <h3 className="h2 d-title">{good} at <span className="coral">{unitRs(list)}</span>/{unit}</h3>
        {openPool && (
          <p className="muted">{openPool.members} nearby buyers are already pooling {openPool.qty.toLocaleString("en-IN")} {units(unit, openPool.qty)}. Join them and the big-buyer price of <b className="mint">{unitRs(openPool.benchmarkPrice)}</b> is within reach.</p>
        )}
        <p className="small faint">Say what you need, or press Run demo.</p>
      </div>
    </section>
  );
}
