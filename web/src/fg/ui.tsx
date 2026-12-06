// Frame Glass building blocks for the Toli app. Each mirrors a helper in build-with-gemini/design/frame-glass/fg_core.py,
// so screens here match the canvas boards.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { P, type IconName } from "./icons";
import { signOut, useFg, useSession } from "./store";
import { Inbox, openInbox, Orb, Sparkle, useAlerts, useProfile } from "./kit";

// ---------------------------------------------------------------- photos (real, credited: public/art/fg/credits.json; AI-generated with Google Flow: public/art/flow/)
const F = "/art/fg/";
const G = "/art/flow/";
export const PH: Record<string, string> = {
  kitchen: "/art/buyer-kitchen.jpg", murugan: "/art/seller-murugan.jpg", selvi: "/art/seller-selvi.jpg", royal: "/art/seller-royal.jpg",
  onion: "/art/goods-onion.jpg", society: "/art/journey-society.jpg", kirana: "/art/journey-kirana.jpg", dealer: "/art/seller-cardealer.jpg",
  onionsacks: F + "onion-mandi.jpg", apartment: F + "apartment.jpg", banana: F + "banana.jpg", biryani1: F + "biryani-1.jpg", biryani2: F + "biryani-2.jpg",
  dosa: F + "chef-dosa.jpg", porters: F + "face-01.jpg", vendor: F + "face-11.jpg", coconut: F + "face-30.jpg", mango: F + "face-44.jpg",
  mkt3: F + "mkt-03.jpg", mkt4: F + "mkt-04.jpg", mkt6: F + "mkt-06.jpg", spice: F + "spice-1.jpg", tnagar: F + "tnagar.jpg",
  // AI-generated with Google Flow (6 Dec), Chennai scenes for the app's journeys; labelled as AI where shown
  market: G + "market.jpg", market2: G + "market-2.jpg", ftruck: G + "truck.jpg", neighbours: G + "neighbours.jpg", agent: G + "agent.jpg",
  farmer: G + "farmer.jpg", verify: G + "verify.jpg", trader: G + "trader.jpg", fsociety: G + "society.jpg", fkirana: G + "kirana.jpg", mess: G + "mess.jpg",
  tomato2: F + "tomato-02.jpg", tomato6: F + "tomato-06.jpg", truck1: F + "truck-1.jpg", truck2: F + "truck-2.jpg", veg: F + "veg-colour.jpg", vegshop: F + "veg-saidapet.jpg",
};
/** Short muted loops made with Google Flow; a screen whose photo has one plays it (the photo is its poster). */
export const VID: Record<string, string> = { market: G + "market.mp4", ftruck: G + "truck.mp4", farmer: G + "farmer.mp4", mess: G + "mess.mp4" };
const stillOnly = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const ph = (k: string) => PH[k] ?? (k.startsWith("/") ? k : `/art/${k}`);

// ---------------------------------------------------------------- atoms
export function Ic({ n, s = 18, c = "currentColor", w = 1.8, fill = "none" }: { n: IconName; s?: number; c?: string; w?: number; fill?: string }) {
  return (
    <svg aria-hidden="true" width={s} height={s} viewBox="0 0 24 24" fill={fill} stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
      <path d={P[n]} />
    </svg>
  );
}

/** The 3D "puffy" logo (Blender render): the whole wordmark, or the "t" alone where space is tight. */
export function Logo({ size = 38, word = true, fs = 22 }: { size?: number; word?: boolean; fs?: number }) {
  return (
    <span className="row" style={{ gap: 8 }}>
      {word
        ? <img className="logo3d" src="/art/brand/toli-word.png" alt="toli" style={{ height: Math.round(Math.max(size, fs * 1.55)), width: "auto", objectFit: "contain" }} />
        : <img className="logo3d" src="/art/brand/toli-t.png" alt="Toli logo" style={{ width: size, height: size, objectFit: "contain" }} />}
    </span>
  );
}

export const Chip = ({ children, cls = "", style }: { children: ReactNode; cls?: string; style?: CSSProperties }) => <span className={`chip ${cls}`} style={style}>{children}</span>;

export function Stat({ v, l, cls = "" }: { v: ReactNode; l: ReactNode; cls?: string }) {
  return (
    <div className="stat">
      <b className={cls} style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-.03em" }}>{v}</b>
      <div className="lbl" style={{ marginTop: 2 }}>{l}</div>
    </div>
  );
}

const WH = [10, 22, 30, 16, 26, 12, 20, 28, 14, 24, 18, 10, 26, 16];
export function Wave({ n = 14, live = true }: { n?: number; live?: boolean }) {
  return (
    <span className="wv" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <span key={i} style={{ height: WH[i % WH.length], animationDelay: `${(i * 0.08).toFixed(2)}s`, animationPlayState: live ? "running" : "paused" }} />)}
    </span>
  );
}

export function Bubble({ who, text, me = false, sub }: { who: string; text: ReactNode; me?: boolean; sub?: string }) {
  const st: CSSProperties = me
    ? { background: "var(--ac)", color: "var(--aci)", borderRadius: "20px 20px 6px 20px", alignSelf: "flex-end" }
    : { background: "var(--acs)", borderRadius: "20px 20px 20px 6px" };
  return (
    <p className="bub" style={{ margin: 0, padding: "12px 16px", fontSize: 14, lineHeight: 1.45, maxWidth: "88%", ...st }}>
      <b>{who}:</b> {text}
      {sub && <span style={{ display: "block", fontSize: 12, opacity: 0.75, marginTop: 4 }}>{sub}</span>}
    </p>
  );
}

export function Avs({ keys, size = 36 }: { keys: string[]; size?: number }) {
  return (
    <span className="row" style={{ gap: 0 }}>
      {keys.map((k, i) => (
        <img key={k + i} src={ph(k)} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", border: "3px solid var(--card)", marginLeft: i ? -10 : 0 }} />
      ))}
    </span>
  );
}

export function Head({ t, right }: { t: ReactNode; right?: ReactNode }) {
  return (
    <div className="row sb" style={{ marginBottom: 14 }}>
      <h2 className="h" style={{ fontSize: 20 }}>{t}</h2>
      {right}
    </div>
  );
}

/** A field in the notch tab. With options it opens a small glass menu; with `to` it is a link; with `onClick` a button.
 * A caret only shows when the field really does something. */
export function Field({ icon, label, value, caret = true, options, onPick, to, onClick, input }: {
  icon: IconName; label: ReactNode; value: ReactNode; caret?: boolean; options?: string[]; onPick?: (v: string) => void; to?: string; onClick?: () => void;
  input?: { placeholder: string; onSubmit: (v: string) => void };
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const head = <span className="lbl row" style={{ gap: 5 }}><Ic n={icon} s={12} />{label}</span>;
  const live = !!(options || to || onClick);
  const body = <span className="row" style={{ gap: 16, fontSize: 16, fontWeight: 600 }}>{value}{caret && live && <Ic n="down" s={15} />}</span>;
  if (input) return (
    <form className="fgField" onSubmit={(e) => { e.preventDefault(); if (q.trim()) input.onSubmit(q.trim()); }} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      {head}<input className="fgFieldInput" value={q} onChange={(e) => setQ(e.target.value)} placeholder={input.placeholder} aria-label={typeof label === "string" ? label : "Search"} />
    </form>
  );
  if (to) return <Link to={to} className="fgField" style={{ display: "flex", flexDirection: "column", gap: 3 }}>{head}{body}</Link>;
  if (!options) return onClick
    ? <button type="button" className="fgField" onClick={onClick} style={{ display: "flex", flexDirection: "column", gap: 3 }}>{head}{body}</button>
    : <span style={{ display: "flex", flexDirection: "column", gap: 3 }}>{head}{body}</span>;
  return (
    <span ref={box} className="fgField" style={{ position: "relative" }}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)} style={{ display: "flex", flexDirection: "column", gap: 3 }}>{head}{body}</button>
      <span className={`gl fgMenu${open ? " on" : ""}`} role="listbox">
        {options.map((o) => <button key={o} type="button" role="option" aria-selected={o === value} className={o === value ? "on" : ""} onClick={() => { onPick?.(o); setOpen(false); }}>{o}</button>)}
      </span>
    </span>
  );
}

export function Grid({ cols, children, gap = 16, style }: { cols: string; children: ReactNode; gap?: number; style?: CSSProperties }) {
  const n = cols.trim().split(/\s+/).length;
  return <div className={`grid${n}`} style={{ display: "grid", gridTemplateColumns: cols.replace(/(\d*\.?\d+fr)/g, "minmax(0,$1)"), gap, alignItems: "start", ...style }}>{children}</div>;
}

export function Bar({ pct, color }: { pct: number; color?: string }) {
  return <span className="bar" style={{ display: "block" }}><i style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} /></span>;
}

/** Journey progress, as on the canvas (fg_core.steps). */
export const FLOW = ["Need", "Pool", "Bargain", "Approve", "Pay", "Deliver", "Paid"];
export function Steps({ active, items = FLOW }: { active: number; items?: string[] }) {
  return (
    <span className="row fgSteps" style={{ gap: 6 }} aria-label={`Step ${active + 1} of ${items.length}: ${items[active]}`}>
      {items.map((s, i) => {
        const done = i < active, cur = i === active;
        return (
          <span key={s} className="row" style={{ gap: 6 }}>
            <span className="row" style={{ gap: 7, fontSize: 12, fontWeight: cur ? 800 : 600, color: done || cur ? undefined : "var(--lb)" }}>
              <span style={{ width: 26, height: 26, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 11, fontWeight: 800, background: done || cur ? "var(--ac)" : "var(--acs)", color: done || cur ? "var(--aci)" : "var(--lb)", boxShadow: cur ? "0 0 0 5px var(--acs)" : undefined }}>
                {done ? <Ic n="check" s={13} w={3} /> : i + 1}
              </span>
              {s}
            </span>
            {i < items.length - 1 && <span aria-hidden="true" style={{ width: 18, height: 2, borderRadius: 2, background: done ? "var(--ac)" : "var(--line)" }} />}
          </span>
        );
      })}
    </span>
  );
}

export function Corner({ left, top, bottom, right, at, s = 30 }: { left?: string; top?: string; bottom?: string; right?: string; at: string; s?: number }) {
  return <span aria-hidden="true" style={{ position: "absolute", left, top, bottom, right, width: s, height: s, zIndex: 4, background: `radial-gradient(circle at ${at},transparent ${s - 0.5}px,var(--s) ${s}px)` }} />;
}

export function Toast({ text }: { text: string | null }) {
  return text ? <div className="fgToast" role="status">{text}</div> : null;
}

// ---------------------------------------------------------------- navigation
export type NavItem = [IconName, string, string]; // icon, label, path
export const BUYER_NAV: NavItem[] = [["home", "Home", "/app"], ["grid", "Pools", "/app/pools"], ["phone", "Calls", "/app/calls"], ["camera", "Proof", "/app/proof"], ["chart", "Insights", "/app/insights"]];
export const AI_NAV: NavItem[] = [["route", "Agent team", "/ai/team"], ["grid", "Architecture", "/architecture"], ["spark", "Tool log", "/ai/agent"], ["chart", "Prices", "/ai/prices"], ["users", "Pools", "/ai/pools"], ["shield", "Rules", "/ai/rules"], ["phone", "Desk", "/ops"], ["eye", "Audit", "/ops/audit"]];
export const SELL_NAV: NavItem[] = [["home", "Home", "/seller"], ["basket", "Requests", "/seller/request"], ["truck", "Dispatch", "/seller/dispatch"], ["wallet", "Payouts", "/seller/payouts"], ["chat", "Buyer app", "/app"]];
const PHONE_NAV: NavItem[] = [["home", "Home", "/app"], ["grid", "Pools", "/app/pools"], ["mic", "Talk", "/app/need"], ["camera", "Proof", "/app/proof"], ["users", "Me", "/app/insights"]];

export function Nav({ items, active }: { items: NavItem[]; active: string }) {
  return (
    <nav aria-label="Main" className="nav gl" style={{ top: 110 }}>
      {items.map(([n, lab, to]) => (
        <Link key={to} className={`rb${n === active ? " on" : ""}`} to={to} aria-label={lab} title={lab} aria-current={n === active ? "page" : undefined}><Ic n={n} s={19} /></Link>
      ))}
    </nav>
  );
}

/** Where the rail may start so it never covers the nav: nav top 110 + 8px pad + 58px per button + 34px clear (the rail's notch). */
export const railTop = (n: number) => 58 * n + 152;
/** Height the rail's own buttons need (avatar, alerts, settings, two theme buttons, padding). */
export const RAIL_H = 440;

export function Rail({ who, n }: { who: string; n?: number }) {
  const { theme, setTheme } = useFg();
  const { unread } = useAlerts();
  const dark = theme === "dark";
  const loc = useLocation();
  const sess = useSession();
  const role = loc.pathname.startsWith("/seller") ? "seller" : "buyer";
  const signed = sess[role] || (role === "buyer" && sess.seller && !loc.pathname.startsWith("/app"));
  return (
    <div className="rail fgRail" style={n ? { top: `max(clamp(300px, calc(100vh - 400px), 520px), ${railTop(n)}px)` } : undefined}>
      {signed && <>
        <span className="fgMe" title={`Signed in as a ${sess.buyer && sess.seller ? "buyer and seller" : sess.seller ? "seller" : "buyer"}`}><img src={ph(who)} alt="Your profile (signed in)" style={{ width: 50, height: 50, borderRadius: "50%", objectFit: "cover" }} /><i aria-hidden="true" /></span>
        <button className="rb" type="button" aria-label={unread ? `Alerts, ${unread} new` : "Alerts"} style={{ background: "var(--card)", position: "relative" }} onClick={() => openInbox("alerts")}>
          <Ic n="bell" s={19} />{unread > 0 && <span style={{ position: "absolute", top: 10, right: 12, width: 9, height: 9, borderRadius: "50%", background: "var(--ac2)" }} />}
        </button>
        <span style={{ height: 14 }} />
        <Link className="rb" to="/start/rules" aria-label="Settings" style={{ background: "var(--card)" }}><Ic n="gear" s={19} /></Link>
        <button type="button" className="rb" aria-label="Sign out" title="Sign out" style={{ background: "var(--card)" }} onClick={signOut}><Ic n="logout" s={19} /></button>
      </>}
      <button type="button" className={`rb${dark ? " on" : ""}`} aria-label="Dark mode" aria-pressed={dark} style={dark ? undefined : { background: "var(--card)" }} onClick={() => setTheme("dark")}><Ic n="moon" s={19} /></button>
      <button type="button" className={`rb${dark ? "" : " on"}`} aria-label="Light mode" aria-pressed={!dark} style={dark ? { background: "var(--card)" } : undefined} onClick={() => setTheme("light")}><Ic n="sun" s={19} /></button>
    </div>
  );
}

// The dock: once the page scrolls, the frame's menu hands off to a fixed glass dock at the screen's edge, so it is always in reach.
// The rail's buttons (profile, alerts, settings, theme) fold into one avatar at the foot of the dock and open as a small glass sheet,
// so nothing in the dock and the rail ever overlap. The frame's own menu and rail fade out while docked.
export function Dock({ items, active, who }: { items: NavItem[]; active: string; who: string }) {
  const { theme, setTheme } = useFg();
  const { unread } = useAlerts();
  const [on, setOn] = useState(false), [open, setOpen] = useState(false), [x, setX] = useState(18);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = document.querySelector<HTMLElement>(".fgPage"); setHost(page);
    const sync = () => {
      const d = window.scrollY > 70; setOn(d); if (!d) setOpen(false);
      page?.toggleAttribute("data-docked", d);
      const f = document.querySelector(".fgPage .frame"); if (f) { const l = f.getBoundingClientRect().left; setX(l >= 80 ? Math.round((l - 62) / 2) : Math.max(12, l + 18)); } // in the page margin when there is room
    };
    sync(); window.addEventListener("scroll", sync, { passive: true }); window.addEventListener("resize", sync);
    return () => { window.removeEventListener("scroll", sync); window.removeEventListener("resize", sync); page?.removeAttribute("data-docked"); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const sess = useSession();
  const signed = sess.buyer || sess.seller;
  if (!host) return null;
  const dark = theme === "dark";
  return createPortal(
    <div ref={box} className={`fgDock${on ? " on" : ""}`} style={{ left: x }} aria-hidden={!on} inert={!on || undefined}>
      <nav aria-label="Main (docked)" className="nav gl fgDockBar">
        {items.map(([n, lab, to]) => (
          <Link key={to} className={`rb${n === active ? " on" : ""}`} to={to} aria-label={lab} title={lab} aria-current={n === active ? "page" : undefined}><Ic n={n} s={18} /></Link>
        ))}
        <span className="fgDockSep" aria-hidden="true" />
        <button type="button" className={`fgDockMe${open ? " open" : ""}`} aria-label="You, alerts and settings" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {signed ? <img src={ph(who)} alt="" /> : <span className="rb" style={{ width: "100%", height: "100%" }}><Ic n="user" s={18} /></span>}<i aria-hidden="true" />
        </button>
      </nav>
      <div className={`gl fgDockSheet${open ? " open" : ""}`} role="menu" aria-label="You">
        {signed && <>
          <button type="button" role="menuitem" onClick={() => { openInbox("alerts"); setOpen(false); }}><span className="rb"><Ic n="bell" s={17} /></span>Alerts{unread > 0 && <em>{unread}</em>}</button>
          <Link role="menuitem" to="/start/rules" onClick={() => setOpen(false)}><span className="rb"><Ic n="gear" s={17} /></span>Settings and rules</Link>
        </>}
        {signed
          ? <button type="button" role="menuitem" onClick={() => { signOut(); setOpen(false); }}><span className="rb"><Ic n="logout" s={17} /></span>Sign out ({sess.buyer && sess.seller ? "buyer and seller" : sess.seller ? "seller" : "buyer"})</button>
          : <Link role="menuitem" to="/signin" onClick={() => setOpen(false)}><span className="rb"><Ic n="user" s={17} /></span>Sign in</Link>}
        <div className="fgDockTheme" role="group" aria-label="Theme">
          <button type="button" className={dark ? "" : "on"} aria-pressed={!dark} onClick={() => setTheme("light")}><Ic n="sun" s={16} />Light</button>
          <button type="button" className={dark ? "on" : ""} aria-pressed={dark} onClick={() => setTheme("dark")}><Ic n="moon" s={16} />Dark</button>
        </div>
      </div>
    </div>,
    host,
  );
}


/** Clear sign-in state on every page: "Sign in" when signed out; "Signed in · name" with a Sign out button when signed in. */
export function AuthPill({ home = false }: { home?: boolean }) {
  const loc = useLocation();
  const sess = useSession();
  const [prof] = useProfile();
  const role = loc.pathname.startsWith("/seller") || loc.pathname.startsWith("/sell") ? "seller" : "buyer";
  const signed = sess[role] || (!loc.pathname.startsWith("/app") && !loc.pathname.startsWith("/seller") && (sess.buyer || sess.seller));
  const cls = `pill fgAuth${home ? " fgAuthHome" : ""}`;
  if (!signed) return <Link className={`${cls} fgAuthOut`} to={role === "seller" ? "/sell" : "/signin"}><Ic n="user" s={18} w={2.2} />Sign in</Link>;
  const who = (role === "buyer" && sess.buyer && firstNameOf(prof.name)) || (sess.seller && !sess.buyer ? "Seller" : "Buyer");
  return (
    <div className={`${cls} fgAuthIn`} role="group" aria-label="Your session">
      <span className="fgAuthDot" aria-hidden="true" />
      <span className="fgAuthWho">Signed in · <b>{who}</b></span>
      <button type="button" onClick={signOut}><Ic n="logout" s={16} w={2.2} />Sign out</button>
    </div>
  );
}
/** Homepage: an icon-only account button beside Sell. Signed out → the "Do you have an account?" step. Signed in → a green dot and a small menu. */
export function AuthIcon() {
  const sess = useSession();
  const [open, setOpen] = useState(false);
  const signed = sess.buyer || sess.seller;
  if (!signed) return <Link className="pill fgAuthIcon" to="/signin" aria-label="Sign in or register" title="Sign in or register"><Ic n="user" s={20} w={2.2} /></Link>;
  const as = sess.buyer && sess.seller ? "buyer and seller" : sess.seller ? "seller" : "buyer";
  return (
    <>
      <button type="button" className="pill fgAuthIcon on" aria-label={`Signed in as a ${as}`} title={`Signed in as a ${as}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Ic n="user" s={20} w={2.2} /><i className="fgAuthDot" aria-hidden="true" />
      </button>
      {open && (
        <div className="fgAuthMenu" role="menu">
          <span className="mt" style={{ fontSize: 13 }}>Signed in as a <b>{as}</b></span>
          {sess.buyer && <Link role="menuitem" to="/app" onClick={() => setOpen(false)}>Open buyer app</Link>}
          {sess.seller && <Link role="menuitem" to="/seller" onClick={() => setOpen(false)}>Open seller app</Link>}
          <button type="button" role="menuitem" onClick={() => { signOut(); setOpen(false); }}><Ic n="logout" s={16} w={2.2} />Sign out</button>
        </div>
      )}
    </>
  );
}
const firstNameOf = (n?: string) => (n || "").trim().split(/\s+/)[0] || "";

function SidePills(_: { home?: string }) {
  return (
    <>
    <div className="fgPills">
      <Link className="pill" to="/" style={{ position: "absolute", left: 24, top: 14, zIndex: 4, padding: "0 22px 0 12px" }} aria-label="Toli home"><Logo size={38} /></Link>
      <Link className="pill" to="/app/need" style={{ position: "absolute", right: 24, top: 14, zIndex: 4, gap: 10, padding: "0 10px 0 22px" }}>
        <span className="fgTalkLabel">Talk to Toli</span>
        <Orb size={42} />
      </Link>
    </div>
    <AuthPill />
    </>
  );
}

/** A clear Back button for screens deeper than the main menu (pool, call, offers, approve, pay...). */
export function BackBtn({ to }: { to?: string }) {
  const navigate = useNavigate();
  const loc = useLocation();
  const home = loc.pathname.startsWith("/seller") ? "/seller" : loc.pathname.startsWith("/ai") || loc.pathname.startsWith("/ops") ? "/ai/team" : "/app";
  return (
    <button type="button" className="fgBackBtn" onClick={() => (to ? navigate(to) : window.history.length > 1 ? navigate(-1) : navigate(home))} aria-label="Go back">
      <Ic n="left" s={18} w={2.4} />Back
    </button>
  );
}

// Where am I: page names for the breadcrumb trail (Home › Pools › Offers).
const CRUMB: Record<string, string> = {
  app: "Home", need: "Talk to Toli", match: "Your pool", pools: "Pools", pool: "Pool", call: "Toli's calls", calls: "Calls", offers: "Offers",
  approve: "Approve", pay: "Pay", track: "Track", proof: "Proof", paid: "Paid", insights: "Savings",
  seller: "Seller home", request: "Request", dispatch: "Dispatch", payouts: "Payouts",
  ai: "AI desk", team: "Agent team", agent: "Agent", prices: "Prices", rules: "Rules", ops: "Ops", audit: "Audit", architecture: "Architecture",
};
/** Back button plus a breadcrumb trail, on every inner page. */
export function Crumbs() {
  const { pathname } = useLocation();
  const parts = pathname.split("/").filter(Boolean);
  const trail = parts.map((p, i) => ({ to: "/" + parts.slice(0, i + 1).join("/"), label: CRUMB[p] ?? p.replace(/-/g, " ") }));
  const root = parts[0] === "seller" ? null : parts[0] === "app" ? null : { to: parts[0] === "ai" || parts[0] === "ops" ? "/ai/team" : "/app", label: parts[0] === "ai" || parts[0] === "ops" ? "AI desk" : "Home" };
  const all = root && !trail.some((t) => t.to === root.to) ? [root, ...trail] : trail;
  return (
    <nav className="fgCrumbs" aria-label="Breadcrumb">
      <BackBtn />
      <ol>
        {all.map((c, i) => (
          <li key={c.to}>{i < all.length - 1 ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}

export function BottomNav() {
  const loc = useLocation();
  const sess = useSession();
  return (
    <nav aria-label="Main" className="fgBottomNav">
      {PHONE_NAV.map(([n, lab, to]) =>
        n === "mic" ? (
          <Link key={to} to={to} className="fabOrb" aria-label="Talk to Toli"><Orb size={58} /></Link>
        ) : (
          n === "users" && !sess.buyer
            ? <Link key={to} to="/signin" className="fgSignIn"><Ic n="user" s={21} />Sign in</Link>
            : <Link key={to} to={to} className={loc.pathname === to ? "on" : ""}><Ic n={n} s={21} />{lab}</Link>
        ),
      )}
    </nav>
  );
}

/** The page: blurred greyscale backdrop and veil (fg_core.page). */
export function Page({ photo, children, className = "" }: { photo: string; children: ReactNode; className?: string }) {
  const { theme, toast } = useFg();
  return (
    <div className={`fg fgPage ${className}`} data-theme={theme}>
      <div className="bd" aria-hidden="true" style={{ backgroundImage: `url(${ph(photo)})`, filter: "var(--bdf)", opacity: "var(--bdo)" as any, position: "fixed" }} />
      <div aria-hidden="true" style={{ position: "fixed", inset: 0, background: "var(--veil)" }} />
      <div className="fgWrap">{children}</div>
      <Toast text={toast} />
    </div>
  );
}

const MARKET = new Set(["mkt3", "mkt4", "mkt6", "onion", "onionsacks", "veg", "vegshop", "tomato2", "tomato6", "spice", "banana", "biryani1", "biryani2", "market", "market2", "trader"]);
const ROLE_SCREENS: Record<string, string[]> = { "Housing society": ["fsociety", "apartment", "ftruck"], "Kirana shop": ["fkirana", "neighbours", "ftruck"], other: ["neighbours", "tnagar", "ftruck"] };
/** A standard app screen (fg_core.app): framed photo that melts into the surface, pills, notch tab, nav, rail, ghost title. */
export function Screen({ ghost, photo, pos = "center 40%", tab, nav = BUYER_NAV, active = "home", who = "kitchen", gs = 86, children, home }: {
  ghost: ReactNode; photo: string; pos?: string; tab?: ReactNode; nav?: NavItem[]; active?: string; who?: string; gs?: number; children: ReactNode; home?: string;
}) {
  // Buyer screens follow who is buying: a society or a shop does not see a vegetable market behind every screen.
  const [prof] = useProfile();
  const pool = ROLE_SCREENS[prof.role] ?? (prof.role && !(prof.role in ROLE_SCREENS) && prof.role !== "Restaurant or mess" ? ROLE_SCREENS.other : undefined);
  if (nav === BUYER_NAV && pool && MARKET.has(photo)) { photo = pool[[...String(ghost)].reduce((a, c) => a + c.charCodeAt(0), 0) % pool.length]; pos = "center 55%"; }
  const ai = nav === AI_NAV;
  const { pathname } = useLocation();
  const showBack = !["/app", "/seller"].includes(pathname); // every page but the two app homes gets Back and a breadcrumb
  return (
    <Page photo={photo}>
      <main className="frame fgFrame" style={{ ["--gs" as any]: `${gs}px`, ["--railMin" as any]: `${railTop(nav.length) + RAIL_H}px` }}>
        <img className="fgAura" src={ph(photo)} alt="" aria-hidden="true" decoding="async" />
        {VID[photo] && !stillOnly()
          ? <video className="ph" src={VID[photo]} poster={ph(photo)} muted autoPlay loop playsInline preload="metadata" aria-hidden="true" style={{ objectPosition: pos }} />
          : <img className="ph drift" src={ph(photo)} alt="" style={{ objectPosition: pos }} />}
        {ai && <span className="fgAiBadge" aria-hidden="true"><Sparkle s={14} />Built with Gemini and Google ADK</span>}
        <div className="fgMelt" aria-hidden="true" style={{ background: "linear-gradient(180deg,var(--m0) 0%,var(--m1) 30%,transparent 100%)" }} />
        <div className="fgFrost" aria-hidden="true" />
        <div className="fgTint" aria-hidden="true" />
        <SidePills home={home} />
        {tab && <div className="tab">{tab}</div>}
        <Nav items={nav} active={active} />
        <Rail who={who} n={nav.length} />
        <Dock items={nav} active={active} who={who} />
        <Inbox />
        <h1 className="ghost fgGhost">{ghost}</h1>
        <div className="pad fgContent">{showBack && <Crumbs />}{children}</div>
      </main>
      <BottomNav />
    </Page>
  );
}
