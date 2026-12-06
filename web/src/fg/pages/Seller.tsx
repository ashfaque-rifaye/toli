// Seller side (canvas S1–S4): Murugan at Koyambedu sees pooled requests, the call Toli made, dispatch and payouts.
// Murugan is phone-only in the story; this is the web view a wholesaler's family member or clerk would open. Fictional.
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { desk, rs, unitRs, units, type Order, type Pool } from "../../desk/api";
import { goodOf, sellerOf, useFg } from "../store";
import { useSellerProfile } from "./SellOnboard";
import { Bubble, Chip, Field, Grid, Head, Ic, ph, Screen, SELL_NAV, Stat } from "../ui";

// Which seller this screen acts as: Murugan (commission agent, onions) or Arjun (Hyundai dealer's sales agent, cars).
const SELLER = localStorage.getItem("toli-seller-as") || "murugan";
const SELLER_AS: Record<string, string> = { "Murugan · commission agent": "murugan", "Arjun · dealer’s sales agent": "speedauto", "Farhan · car broker": "citydrive" };
const actAs = (label: string) => { localStorage.setItem("toli-seller-as", SELLER_AS[label] ?? "murugan"); location.reload(); };
const kg = (n: number, unit = "kg") => `${Math.round(n).toLocaleString("en-IN")} ${units(unit, n)}`;
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

function useSeller() {
  const { state } = useFg();
  const me = sellerOf(state, SELLER);
  const pools: Pool[] = (state?.pools ?? []).filter((p) => me?.goods.includes(p.good));
  const orders: Order[] = (state?.orders ?? []).filter((o) => o.seller === SELLER);
  return { state, me, pools, orders };
}
const STATUS: Record<string, [string, string]> = {
  placed: ["Waiting for buyers’ money", "wnb"], paid_blocked: ["Money blocked · load the truck", "okb"], verified: ["Photo passed · payout soon", "okb"],
  disputed: ["Photo did not pass", "bdb"], settled: ["Paid", "okb"], cancelled: ["Cancelled", "bdb"],
};
const Who = ({ s }: { s: string }) => <Field icon="store" label="Seller" value={s} options={Object.keys(SELLER_AS)} onPick={actAs} />;

/** Cars: the dealer's sales agent or broker keeps the showroom's handover stock current. Buyers in the car pool see it live. */
function StockCard() {
  const { state, tool, say } = useFg();
  const rows = (state?.pools.find((p) => p.good === "suv")?.availability ?? []).filter((a) => a.seller === SELLER);
  const [colour, setColour] = useState(rows[0]?.colour ?? "Atlas White");
  const [n, setN] = useState(String(rows[0]?.units ?? 4));
  const [day, setDay] = useState(rows[0]?.readyBy ?? "");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { const r = await tool("update_availability", { seller_id: SELLER, colour, units: Number(n), ready_by: day }); say(r.ok ? "Stock updated. Buyers see it now." : r.summary); } finally { setBusy(false); }
  }
  return (
    <div className="card" data-mark="stock">
      <Head t="Showroom stock you can hand over" right={<Chip cls="okb">Buyers see this</Chip>} />
      {rows.map((a) => (
        <div key={a.colour} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 14, gap: 10 }}>
          <b style={{ flex: 1.2 }}>{a.colour}</b><b className="mono" style={{ flex: 0.5 }}>{a.units} cars</b><span className="mono mt" style={{ flex: 1, textAlign: "right" }}>ready {new Date(a.readyBy + "T12:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</span>
        </div>
      ))}
      <form className="row" style={{ gap: 8, marginTop: 14, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); save(); }}>
        <select value={colour} onChange={(e) => setColour(e.target.value)} aria-label="Colour" style={{ flex: 1.2 }}>{["Atlas White", "Abyss Black", "Titan Grey", "Fiery Red"].map((c) => <option key={c}>{c}</option>)}</select>
        <input type="number" min={0} max={200} value={n} onChange={(e) => setN(e.target.value)} aria-label="Cars" style={{ flex: 0.5 }} data-mark="units" />
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Ready from" style={{ flex: 1 }} data-mark="ready" />
        <button className="btn" disabled={busy || !day} data-mark="update">Update stock</button>
      </form>
      <p className="fgNote" style={{ margin: "10px 0 0" }}>Toli books every buyer in the pool the earliest date your stock allows. More cars ready sooner = a bigger pool and a fleet price for you.</p>
    </div>
  );
}
const Empty = ({ t, d }: { t: string; d: string }) => <div className="card" style={{ maxWidth: 560 }}><Head t={t} /><p className="mt" style={{ margin: 0 }}>{d}</p></div>;

// ================================================================ S1 seller home
export function SellerHome() {
  const { state, me, pools, orders } = useSeller();
  const paid = orders.filter((o) => o.status === "settled").reduce((s, o) => s + o.total, 0);
  const due = orders.filter((o) => o.payment?.status === "blocked").reduce((s, o) => s + o.total, 0);
  const [mine] = useSellerProfile();
  return (
    <Screen ghost={SELLER === "murugan" ? `Vanakkam, ${mine.name.split(" ")[0] || "Murugan"}` : `Namaste, ${me?.person ?? "Arjun"}`} photo={SELLER === "murugan" ? "farmer" : "cars/creta-hero.jpg"} gs={78} nav={SELL_NAV} active="home" who={SELLER === "murugan" ? "murugan" : "dealer"} home="/seller"
      tab={<><Who s={SELLER === "murugan" ? mine.business || mine.represents || me?.name || "Murugan Onion Traders" : me?.name ?? ""} /><Field icon="users" label="You are" value={me?.kind ?? "Seller"} /><Field icon="pin" label="Market" value={SELLER === "murugan" ? mine.area || me?.area || "Koyambedu" : me?.area ?? ""} /></>}>
      {!state ? <div className="card">Loading…</div> : (
        <Grid cols="1.3fr 1fr">
          <div className="card">
            <Head t="Pooled requests for you" right={<Link className="ac" to="/seller/request" style={{ fontWeight: 700, fontSize: 14 }}>Open</Link>} />
            {pools.length === 0 && <p className="mt">No pooled requests for your goods right now.</p>}
            {pools.map((p) => {
              const q = [...p.quotes].reverse().find((x) => x.seller === SELLER);
              return (
                <Link key={p.id} to="/seller/request" className="row" style={{ gap: 14, padding: 12, borderRadius: 24, background: "var(--in)", marginTop: 10 }}>
                  <img src={ph(p.good === "onion" ? "onion" : p.good === "suv" ? "cars/creta.jpg" : "veg")} alt="" style={{ width: 70, height: 70, borderRadius: 18, objectFit: "cover" }} />
                  <span style={{ flex: 1 }}>
                    <span className="row sb"><b>{p.goodName} · {kg(p.qty, p.unit)}</b><Chip cls={q ? (q.outcome === "accepted" ? "okb" : "wnb") : ""}>{q ? (q.outcome === "accepted" ? "Deal agreed" : `Quoted ${unitRs(q.price)}`) : "New"}</Chip></span>
                    <span className="mt" style={{ fontSize: 12 }}>{p.members} {p.good === "suv" ? "buyers" : "kitchens"} in {p.area} · {p.plan?.dateLabel}{p.plan?.window ? `, ${p.plan.window}` : ""}</span>
                  </span>
                </Link>
              );
            })}
          </div>
          <div>
            {me?.goods.includes("suv") && <div style={{ marginBottom: 16 }}><StockCard /></div>}
            <div className="card" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>
              <Stat v={rs(Math.round(due))} l="Blocked for you, waiting on proof" />
              <Stat v={rs(Math.round(paid))} l="Paid to you" cls="ok" />
            </div>
            <div className="gl" style={{ borderRadius: 30, padding: 24, marginTop: 16 }}>
              <b>How Toli works for you</b>
              {([["phone", "Toli calls you, says it is an AI, and asks your price."], ["lock", "Buyers’ money is blocked before you load the truck."], ["camera", "Your driver sends one photo at delivery."], ["wallet", "You are paid the same day the photo passes."]] as const).map(([n, t]) => (
                <p key={t} className="row" style={{ gap: 10, margin: "14px 0 0", fontSize: 14 }}><span className="rb on" style={{ width: 34, height: 34, flex: "none" }}><Ic n={n} s={15} /></span>{t}</p>
              ))}
            </div>
          </div>
        </Grid>
      )}
    </Screen>
  );
}

// ================================================================ S2 request and the call
export function SellerRequest() {
  const { state, me, pools } = useSeller();
  const p = pools.find((x) => x.quotes.some((q) => q.seller === SELLER)) ?? pools[0];
  const qs = p?.quotes.filter((q) => q.seller === SELLER) ?? [];
  const g = p ? goodOf(state, p.good) : undefined;
  return (
    <Screen ghost="One Call, Big Order" photo="market" gs={78} nav={SELL_NAV} active="basket" who="murugan" home="/seller"
      tab={p ? <><Field icon="basket" label="Goods" value={p.goodName} /><Field icon="users" label="Kitchens" value={String(p.members)} /><Field icon="truck" label="Deliver" value={`${p.plan?.dateLabel ?? p.neededBy}${p.plan?.window ? `, ${p.plan.window}` : ""}`} /></> : undefined}>
      {!state ? <div className="card">Loading…</div> : !p ? <Empty t="No request yet" d="When kitchens pool an order for your goods, it shows here." /> : (
        <Grid cols="1fr 1.2fr">
          <div className="card">
            <Head t="The request" />
            <Stat v={kg(p.qty, p.unit)} l={`${p.goodName} for ${p.members} kitchens in ${p.area}`} />
            <hr className="hr" style={{ margin: "18px 0" }} />
            <p className="row sb" style={{ margin: 0, fontSize: 14 }}><span className="mt">Single-shop price today</span><b>{g ? unitRs(g.listPrice) : "—"}</b></p>
            {g?.tiers && <div style={{ marginTop: 14 }}>
              <p className="lbl" style={{ margin: "0 0 8px" }}>VOLUME PRICE BANDS (INDICATIVE)</p>
              {g.tiers.map(([q, pr]) => <p key={q} className="row sb" style={{ margin: "6px 0", fontSize: 14, fontWeight: p.qty >= q ? 700 : 400 }}><span>{q ? `${kg(q, p.unit)} and up` : "Any amount"}</span><span>{unitRs(pr)}</span></p>)}
            </div>}
            <p className="row sb" style={{ margin: "14px 0 0", fontSize: 14 }}><span className="mt">Your terms on file</span><Chip cls={me?.terms === "upi_reserve" ? "okb" : "bdb"}>{me?.terms === "upi_reserve" ? "Pay on proof" : "Cash advance"}</Chip></p>
          </div>
          <div className="card">
            <Head t="Your call with Toli" right={qs.length ? <Chip cls={qs[qs.length - 1].outcome === "accepted" ? "okb" : "wnb"}>{qs[qs.length - 1].outcome === "accepted" ? `Agreed ${unitRs(qs[qs.length - 1].price)}` : `Last ${unitRs(qs[qs.length - 1].price)}`}</Chip> : undefined} />
            {!qs.length && <p className="mt" style={{ margin: 0 }}>Toli hasn’t called you about this pool yet. The buyer starts the calls from their app.</p>}
            <div className="fgScroll" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {qs.flatMap((q) => q.transcript).map((l, i) => <Bubble key={i} who={l.who.toLowerCase() === "toli" ? "Toli (AI)" : me?.person ?? "Murugan"} me={l.who.toLowerCase() !== "toli"} text={l.text} sub={l.en !== l.text ? l.en : undefined} />)}
            </div>
            <p className="fgNote" style={{ marginTop: 12 }}>Transcript from the Toli desk. Calls are recorded and kept 90 days to settle disputes.</p>
          </div>
        </Grid>
      )}
    </Screen>
  );
}

// ================================================================ S3 dispatch and delivery photo
export function Dispatch() {
  const { state, refresh, say } = useFg();
  const { orders } = useSeller();
  const o = orders.find((x) => x.status === "paid_blocked") ?? orders[orders.length - 1];
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  async function send(b: Blob) {
    if (!o) return;
    setBusy(true); setErr(null);
    try { const r = await desk.proof(o.id, b, { observed_qty: o.qty }); await refresh(); say(r.ok ? "Photo passed" : "Photo did not pass"); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const st = o ? STATUS[o.status] ?? [o.status, ""] : undefined;
  return (
    <Screen ghost="Load, Drive, Snap" photo="ftruck" gs={78} nav={SELL_NAV} active="truck" who="murugan" home="/seller"
      tab={o ? <><Field icon="basket" label="Order" value={`${o.goodName} · ${kg(o.qty, o.unit)}`} /><Field icon="users" label="Drops" value={`${o.members} kitchens`} /><Field icon="rupee" label="Value" value={rs(o.total)} /></> : undefined}>
      {!state ? <div className="card">Loading…</div> : !o ? <Empty t="Nothing to dispatch" d="Orders appear here after the buyers agree your price." /> : (
        <Grid cols="1fr 1fr">
          <div className="card">
            <Head t="This load" right={st && <Chip cls={st[1]}>{st[0]}</Chip>} />
            <p className="row sb" style={{ fontSize: 14 }}><span className="mt">Price agreed</span><b>{unitRs(o.price)} / {o.unit}</b></p>
            <p className="row sb" style={{ fontSize: 14 }}><span className="mt">Money blocked for you</span><b>{o.payment ? rs(o.total) : "Not yet"}</b></p>
            <p className="row sb" style={{ fontSize: 14 }}><span className="mt">Blocked at</span><b>{when(o.payment?.at) || "—"}</b></p>
            <hr className="hr" />
            <p className="lbl" style={{ margin: "14px 0 6px" }}>DROPS</p>
            <div className="fgScroll" style={{ maxHeight: 220 }}>
              {Object.entries(o.buyers).map(([b, q]) => {
                const n = state.buyers.find((x) => x.id === b)?.name ?? b;
                return <p key={b} className="row sb" style={{ margin: "7px 0", fontSize: 14 }}><span>{n}</span><b>{kg(q, o.unit)}</b></p>;
              })}
            </div>
          </div>
          <div className={`card${busy ? " scan" : ""}`}>
            <Head t="Delivery photo" right={o.proof && <Chip cls={o.proof.ok ? "okb" : "bdb"}>{o.proof.ok ? "Passed" : "Did not pass"}</Chip>} />
            <img src={ph("onion")} alt="Today’s load, photographed at dispatch" style={{ width: "100%", height: 240, objectFit: "cover", borderRadius: 22 }} />
            {o.proof?.checks.map((c) => <p key={c.check} className="row" style={{ gap: 8, margin: "9px 0 0", fontSize: 14 }}><Ic n={c.ok ? "check" : "alert"} s={15} c={c.ok ? "var(--ok)" : "var(--bd)"} w={2.4} />{c.check}<span className="mt" style={{ marginLeft: "auto" }}>{String(c.seen)}</span></p>)}
            {err && <p className="fgErr" style={{ marginTop: 12 }}>{err}</p>}
            <input ref={file} type="file" accept="image/*" capture="environment" className="fgSr" aria-label="Take or choose a photo" onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); }} />
            {o.status === "paid_blocked" && (
              <div className="row" style={{ gap: 10, marginTop: 16, flexWrap: "wrap" }}>
                <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={async () => send(await (await fetch(ph("onion"))).blob())}>Send today’s load photo</button>
                <button className="btn2" disabled={busy} onClick={() => file.current?.click()}><Ic n="camera" s={16} />Take a photo</button>
              </div>
            )}
            {o.status === "placed" && <p className="fgNote" style={{ marginTop: 12 }}>Wait for the buyers’ money to be blocked before loading.</p>}
          </div>
        </Grid>
      )}
    </Screen>
  );
}

// ================================================================ S4 payouts
export function Payouts() {
  const { state, orders } = useSeller();
  const paid = orders.filter((o) => o.status === "settled");
  return (
    <Screen ghost="Paid The Same Day" photo="mkt6" gs={78} nav={SELL_NAV} active="wallet" who="murugan" home="/seller"
      tab={<><Field icon="wallet" label="Paid to you" value={rs(paid.reduce((s, o) => s + o.total, 0))} /><Field icon="lock" label="Blocked, waiting" value={rs(orders.filter((o) => o.payment?.status === "blocked").reduce((s, o) => s + o.total, 0))} /><Field icon="file" label="Account" value="UPI" caret={false} /></>}>
      {!state ? <div className="card">Loading…</div> : (
        <div className="card">
          <Head t="Payouts" />
          {!orders.length && <p className="mt" style={{ margin: 0 }}>No orders yet.</p>}
          <div className="row fgTableHead lbl" style={{ padding: "0 0 8px" }}><span style={{ flex: 1.4 }}>ORDER</span><span style={{ flex: 1 }}>STATUS</span><span style={{ flex: 1 }}>PAID</span><span style={{ flex: 0.8, textAlign: "right" }}>AMOUNT</span></div>
          {orders.map((o) => {
            const st = STATUS[o.status] ?? [o.status, ""];
            return (
              <div key={o.id} className="row fgStack" style={{ padding: "14px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
                <span style={{ flex: 1.4 }}><b>{o.goodName} · {kg(o.qty, o.unit)}</b><br /><span className="mt" style={{ fontSize: 12 }}>{o.id} · {o.members} kitchens</span></span>
                <span style={{ flex: 1 }}><Chip cls={st[1]}>{st[0]}</Chip></span>
                <span style={{ flex: 1 }} className="mt">{when((o.payment as any)?.releasedAt) || "—"}</span>
                <b style={{ flex: 0.8, textAlign: "right" }}>{rs(o.total)}</b>
              </div>
            );
          })}
          <p className="fgNote" style={{ marginTop: 14 }}>Money is blocked in each buyer’s bank with UPI Reserve Pay and released the moment the delivery photo passes. Paid the same day.</p>
        </div>
      )}
    </Screen>
  );
}
