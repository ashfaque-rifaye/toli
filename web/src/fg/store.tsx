// App state for the Frame Glass screens: theme, toasts, and the live Toli Desk (pools, calls, approvals, orders).
// Every number on the journey screens comes from the desk engine on the server (deterministic, fictional, labelled indicative).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { desk, type Approval, type DeskState, type Order, type Pool, type Quote } from "../desk/api";

export type Theme = "light" | "dark";
export const ME = "annapoorna"; // the demo buyer: Senthil, Annapoorna Mess, Anna Nagar (fictional)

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
