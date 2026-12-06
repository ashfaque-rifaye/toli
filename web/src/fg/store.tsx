// App state for the Frame Glass screens: theme, toasts, and the live Toli Desk (pools, calls, approvals, orders).
// Every number on the journey screens comes from the desk engine on the server (deterministic, fictional, labelled indicative).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { desk, type Approval, type DeskState, type Order, type Pool, type Quote } from "../desk/api";

export type Theme = "light" | "dark";
// The demo buyer account the desk books orders under: Annapoorna Mess (kitchen) by default, or the Guindy office car pool
// (?as=techpark). All fictional. The person's own name, business and languages come from their profile.
const AS = typeof location !== "undefined" ? new URLSearchParams(location.search).get("as") : null;
if (AS) localStorage.setItem("toli-buyer", AS);
export const ME = (typeof localStorage !== "undefined" && localStorage.getItem("toli-buyer")) || "annapoorna";

type Ctx = {
  theme: Theme; setTheme: (t: Theme) => void;
  toast: string | null; say: (t: string) => void;
  state: DeskState | null; error: string | null;
  refresh: () => Promise<DeskState | null>;
  tool: (name: string, args?: Record<string, unknown>) => Promise<{ ok: boolean; summary: string; result: any }>;
};
const C = createContext<Ctx | null>(null);

export function FgProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeS] = useState<Theme>(() => {
    const q = new URLSearchParams(location.search).get("theme"); // ?theme=dark opens a shared link in that theme
    return (q === "dark" || q === "light" ? q : (localStorage.getItem("toli-theme") as Theme)) || "light";
  });
  const [toast, setToast] = useState<string | null>(null);
  const [state, setState] = useState<DeskState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tm = useRef<number>(0);

  const setTheme = useCallback((t: Theme) => { setThemeS(t); localStorage.setItem("toli-theme", t); }, []);
  const say = useCallback((t: string) => { setToast(t); clearTimeout(tm.current); tm.current = window.setTimeout(() => setToast(null), 2600); }, []);

  const refresh = useCallback(async () => {
    try { const s = await desk.state(); setState(s); setError(null); return s; }
    catch (e) { setError((e as Error).message); return null; }
  }, []);
  useEffect(() => { refresh(); const t = setInterval(refresh, 2500); return () => clearInterval(t); }, [refresh]);
  useEffect(() => { document.documentElement.style.background = theme === "dark" ? "#0C0B13" : "#D9D4CD"; }, [theme]);

  const tool = useCallback(async (name: string, args: Record<string, unknown> = {}) => {
    const r = await desk.tool(name, args);
    await refresh();
    return r;
  }, [refresh]);

  const v = useMemo(() => ({ theme, setTheme, toast, say, state, error, refresh, tool }), [theme, setTheme, toast, say, state, error, refresh, tool]);
  return <C.Provider value={v}>{children}</C.Provider>;
}

export function useFg() {
  const c = useContext(C);
  if (!c) throw new Error("useFg outside FgProvider");
  return c;
}

// ---------------------------------------------------------------- selectors
export const myPools = (s: DeskState | null) => (s ? s.pools.filter((p) => p.buyers[ME] !== undefined) : []);
/** The pool the journey is about: the most recent one Senthil is in (onion by default). */
export function currentPool(s: DeskState | null, id?: string): Pool | undefined {
  if (!s) return undefined;
  if (id) return s.pools.find((p) => p.id === id);
  const mine = myPools(s);
  return mine.find((p) => !p.orderId || s.orders.find((o) => o.id === p.orderId)?.status !== "released") ?? mine[mine.length - 1];
}
export const orderOf = (s: DeskState | null, p?: Pool): Order | undefined => (p?.orderId ? s?.orders.find((o) => o.id === p.orderId) : undefined);
export const approvalOf = (s: DeskState | null, p?: Pool): Approval | undefined => (p?.approval ? s?.approvals.find((a) => a.id === p.approval) : undefined);
export const sellerOf = (s: DeskState | null, id: string) => s?.sellers.find((x) => x.id === id);
export const goodOf = (s: DeskState | null, key: string) => s?.goods.find((g) => g.key === key);
export const buyerOf = (s: DeskState | null, id = ME) => s?.buyers.find((b) => b.id === id);

/** Latest quote per seller (calls then counters). */
export function latestQuotes(p?: Pool): Quote[] {
  if (!p) return [];
  const by = new Map<string, Quote>();
  for (const q of p.quotes) by.set(q.seller, q);
  return [...by.values()].sort((a, b) => a.price - b.price);
}
export const firstQuote = (p: Pool | undefined, seller: string) => p?.quotes.find((q) => q.seller === seller);

/** Where the journey stands, so Home and the steps know what's next. */
export function stage(s: DeskState | null, p?: Pool): { step: number; next: string; label: string } {
  if (!p) return { step: 0, next: "/app/need", label: "Tell Toli what you need" };
  const o = orderOf(s, p), a = approvalOf(s, p);
  if (o?.status === "settled") return { step: 7, next: `/app/paid`, label: "Paid" };
  if (o?.proof?.ok) return { step: 6, next: `/app/paid`, label: "Release payment" };
  if (o?.payment) return { step: 5, next: `/app/track`, label: "Track delivery" };
  if (o) return { step: 4, next: `/app/pay`, label: "Pay into safe hold" };
  if (a && a.status === "pending") return { step: 3, next: `/app/approve`, label: "Needs your yes" };
  if (p.quotes.length) return { step: 2, next: `/app/offers`, label: "Compare offers" };
  return { step: 1, next: `/app/pool`, label: "Start bargaining" };
}

export const PERSON = "Senthil";
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- session (demo sign-in: any six-digit code)
// A person signs in as a buyer, a seller, or both. Buyer pages need a buyer session, seller pages a seller one.
export type Role = "buyer" | "seller";
export type Session = { buyer: boolean; seller: boolean };
const SESSION = "toli.session";
export function readSession(): Session {
  try { const v = JSON.parse(localStorage.getItem(SESSION) || "{}"); return { buyer: !!v.buyer, seller: !!v.seller }; } catch { return { buyer: false, seller: false }; }
}
function writeSession(v: Session) {
  try { v.buyer || v.seller ? localStorage.setItem(SESSION, JSON.stringify(v)) : localStorage.removeItem(SESSION); } catch { /* private mode */ }
  window.dispatchEvent(new Event("toli-session"));
}
export const signIn = (role: Role) => writeSession({ ...readSession(), [role]: true });
export const signOut = () => writeSession({ buyer: false, seller: false });
export function useSession(): Session {
  const [v, setV] = useState(readSession);
  useEffect(() => { const f = () => setV(readSession()); window.addEventListener("toli-session", f); window.addEventListener("storage", f); return () => { window.removeEventListener("toli-session", f); window.removeEventListener("storage", f); }; }, []);
  return v;
}

// ---------------------------------------------------------------- accounts (demo: kept on this device, keyed by mobile number)
// Registering makes an account for a number as a buyer or a seller; signing in with that number later recognises who it is.
export type Account = { buyer?: boolean; seller?: boolean; name?: string };
const ACCOUNTS = "toli.accounts";
/** Demo numbers that already have accounts, so a returning user can be shown. */
export const DEMO_ACCOUNTS: Record<string, Account> = {
  "9840012345": { buyer: true, name: "Senthil" },
  "9841054321": { seller: true, name: "Murugan" },
};
export const tenDigits = (p?: string) => (p || "").replace(/\D/g, "").slice(-10);
const readAccounts = (): Record<string, Account> => { try { return JSON.parse(localStorage.getItem(ACCOUNTS) || "{}"); } catch { return {}; } };
export function findAccount(phone?: string): Account | null {
  const k = tenDigits(phone); if (k.length !== 10) return null;
  const a = { ...DEMO_ACCOUNTS[k], ...readAccounts()[k] };
  return a.buyer || a.seller ? a : null;
}
export function registerAccount(phone: string | undefined, role: Role) {
  const k = tenDigits(phone); if (k.length !== 10) return;
  const all = readAccounts(); all[k] = { ...all[k], [role]: true };
  try { localStorage.setItem(ACCOUNTS, JSON.stringify(all)); } catch { /* private mode */ }
}
/** Sign in to every role the account has. */
export const signInAccount = (a: Account) => writeSession({ buyer: !!a.buyer || readSession().buyer, seller: !!a.seller || readSession().seller });
export const homeOf = (role: Role) => (role === "seller" ? "/seller" : "/app");
