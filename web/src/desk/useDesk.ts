import { useCallback, useEffect, useRef, useState } from "react";
import { desk, type DeskState, type Order, type Pool } from "./api";

/** Personas for the three demo journeys. Everything here is fictional. */
export type Persona = {
  buyer: string; good: string; qty: number; sellers: string[]; lang: string; label: string; tagline: string;
  prompts: string[]; proofHint: "produce" | "box" | "car";
  kpis: [string, string][]; // headline numbers for this journey (from the engine's deterministic run)
};

export const PERSONAS: Record<string, Persona> = {
  annapoorna: {
    buyer: "annapoorna", good: "onion", qty: 200, sellers: ["murugan", "selvi", "royal"], lang: "ta",
    label: "Restaurant restock", tagline: "Tanglish · 200 kg onions · 38 kitchens",
    prompts: ["Indha vaaram 200 kilo vengayam venum, cheap-a", "Stock evlo irukku?", "Undo pannu"], proofHint: "produce",
    kpis: [["38", "kitchens buying as one"], ["₹25,840", "saved in one week"], ["−13.7%", "onion price"]],
  },
  techpark: {
    buyer: "techpark", good: "suv", qty: 1, sellers: ["speedauto", "citydrive"], lang: "hi",
    label: "Office car pool", tagline: "Hinglish · 12 colleagues · one SUV each",
    prompts: ["Humein ek SUV chahiye, 12 log saath mein, best group price", "Loan mil jayega kya?", "Last step undo karo"], proofHint: "car",
    kpis: [["12", "colleagues, one order"], ["₹10.88 L", "saved together"], ["₹90,700", "off each car"]],
  },
  greenmeadows: {
    buyer: "greenmeadows", good: "purifier", qty: 1, sellers: ["aqua", "puremax"], lang: "ta",
    label: "Housing society", tagline: "Tamil · 30 homes · RO purifiers",
    prompts: ["Engal society-ku RO purifier venum", "Evlo save aagum?"], proofHint: "box",
    kpis: [["30", "homes, one order"], ["₹60,270", "saved together"], ["₹2,009", "off each purifier"]],
  },
};

export function myPool(s: DeskState | null, buyer: string, good: string): Pool | undefined {
  if (!s) return undefined;
  const mine = s.pools.filter((p) => p.buyers[buyer] !== undefined);
  return mine.find((p) => p.good === good) ?? mine[mine.length - 1];
}

export function orderOf(s: DeskState | null, pool?: Pool): Order | undefined {
  return pool?.orderId ? s?.orders.find((o) => o.id === pool.orderId) : undefined;
}

export function useDesk() {
  const [state, setState] = useState<DeskState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const s = await desk.state();
      if (alive.current) { setState(s); setError(null); }
      return s;
    } catch (e) {
      if (alive.current) setError((e as Error).message);
      return null;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh();
    const t = setInterval(refresh, 2500); // the live agent changes state server-side
    return () => { alive.current = false; clearInterval(t); };
  }, [refresh]);

  const tool = useCallback(async (name: string, args: Record<string, unknown> = {}) => {
    const r = await desk.tool(name, args);
    await refresh();
    return r;
  }, [refresh]);

  return { state, error, refresh, tool };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Autopilot: drives the same tools the voice agent uses, step by step, so the demo always works.
 * It stops for the two human moments: approving the deal and checking the delivery.
 */
export async function runAutopilot(
  p: Persona,
  tool: (n: string, a?: Record<string, unknown>) => Promise<{ ok: boolean; summary: string; result: any }>,
  refresh: () => Promise<DeskState | null>,
  onStatus: (s: string) => void,
  cancelled: () => boolean,
  pace = 900,
): Promise<void> {
  const step = async (n: string, a: Record<string, unknown> = {}) => {
    if (cancelled()) throw new Error("stopped");
    onStatus(n);
    const r = await tool(n, a);
    await sleep(pace);
    return r;
  };
  if (p.proofHint === "produce") await step("check_inventory", { buyer_id: p.buyer, good: p.good });
  const joined = await step("find_or_create_pool", { buyer_id: p.buyer, good: p.good, qty: p.qty });
  if (!joined.ok) throw new Error(joined.summary);
  const pool: string = joined.result.pool.id;
  await step("search_sellers", { good: p.good, qty: joined.result.pool.qty });
  for (const s of p.sellers) await step("call_seller", { pool_id: pool, seller_id: s });
  for (const s of p.sellers) await step("counter_offer", { pool_id: pool, seller_id: s });
  const best = await step("best_quote", { pool_id: pool });
  const seller: string = best.result.best.seller;
  let placed = await step("place_order", { pool_id: pool, seller_id: seller });
  if (!placed.ok && /approval/i.test(placed.summary)) {
    await step("request_approval", { pool_id: pool, seller_id: seller });
    onStatus("waiting_approval");
    for (;;) {
      if (cancelled()) throw new Error("stopped");
      const s = await refresh();
      const pl = s?.pools.find((x) => x.id === pool);
      const a = s?.approvals.find((x) => x.id === pl?.approval);
      if (a?.status === "approved") break;
      if (a?.status === "rejected") throw new Error("The deal was rejected. Nothing was ordered.");
      await sleep(800);
    }
    placed = await step("place_order", { pool_id: pool, seller_id: seller });
  }
  if (!placed.ok) throw new Error(placed.summary);
  const order: string = placed.result.order.id;
  if (p.buyer === "techpark") await step("credit_risk_check", { buyer_id: p.buyer, amount: placed.result.order.price });
  await step("secure_payment", { order_id: order });
  onStatus("waiting_proof");
  for (;;) {
    if (cancelled()) throw new Error("stopped");
    const s = await refresh();
    const o = s?.orders.find((x) => x.id === order);
    if (o?.proof?.ok) break;
    await sleep(800);
  }
  await step("release_payment", { order_id: order });
  onStatus("done");
}
