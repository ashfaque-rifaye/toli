import type { AgentReply, Catalog, DealerPool, FairPrice, Negotiation, Pool, QuoteLine, RankedOffer, WantDraft, XrayReport } from "./types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail ?? `Request failed (${res.status})`);
  return body as T;
}
const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  usage: () => req<{ mode: string }>("/api/usage"),
  agent: (messages: { role: "user" | "agent"; text: string }[]) => req<AgentReply>("/api/agent", json({ messages })),
  xraySample: () => req<XrayReport>("/api/xray/sample"),
  xray: (file: File) => {
    const fd = new FormData();
    fd.append("quote", file);
    return req<XrayReport>("/api/xray", { method: "POST", body: fd });
  },
  parseWant: (text: string) => req<{ draft: WantDraft; source: string }>("/api/wants/parse", json({ text })),
  saveWant: (draft: WantDraft, buyerName: string, commit: boolean) => req("/api/wants", json({ draft, buyerName, commit })),
  pools: () => req<Pool[]>("/api/pools"),
  catalog: () => req<Catalog>("/api/catalog"),
  fairPrice: (car: string, city: string) => req<FairPrice>(`/api/fairprice?car=${encodeURIComponent(car)}&city=${encodeURIComponent(city)}`),
  transcribe: (audio: Blob, hint: string, context = "") => {
    const fd = new FormData();
    fd.append("audio", audio, "voice." + (audio.type.includes("ogg") ? "ogg" : audio.type.includes("mp4") ? "m4a" : "webm"));
    fd.append("hint", hint);
    if (context) fd.append("context", context.slice(0, 300));
    return req<{ transcript: string; language: string }>("/api/voice/transcribe", { method: "POST", body: fd });
  },
  tts: async (text: string, language: string): Promise<Blob | null> => {
    const res = await fetch("/api/tts", json({ text, language }));
    return res.status === 200 ? res.blob() : null;
  },
  googlePay: (draft: WantDraft, buyerName: string, paymentData: unknown) =>
    req<{ ok: boolean; block: { id: string } }>("/api/payments/googlepay", json({ draft, buyerName, amount: 10000, paymentData })),
  dealerPools: () => req<DealerPool[]>("/api/dealer/pools"),
  submitOffer: (o: { poolId: string; dealerName: string; dealerRating: number | null; variant: string; lines: QuoteLine[]; deliveryBy: string; unitsAvailable: number; manufacturingMonth: string | null }) =>
    req("/api/offers", json(o)),
  negotiate: (id: string, language: string) => req<Negotiation>(`/api/pools/${encodeURIComponent(id)}/negotiate`, json({ language })),
  negotiation: (id: string) => req<Negotiation | null>(`/api/pools/${encodeURIComponent(id)}/negotiation`),
  pool: (id: string) => req<{ pool: Pool; ranked: RankedOffer[] }>(`/api/pools/${encodeURIComponent(id)}`),
};

/** Indian digit grouping: 2087400 → ₹20,87,400 */
export const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
/** Compact lakh format: 1974850 → ₹19.75 L */
export const lakh = (n: number) => `₹${(n / 100000).toFixed(2)} L`;
export const LANG: Record<string, string> = { en: "English", hi: "हिन्दी", bn: "বাংলা", te: "తెలుగు", mr: "मराठी", ta: "தமிழ்", ur: "اردو", gu: "ગુજરાતી", kn: "ಕನ್ನಡ", ml: "മലയാളം", or: "ଓଡ଼ିଆ", pa: "ਪੰਜਾਬੀ", as: "অসমীয়া" };
export const fmtDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
