// Toli Desk API client: collective buying of any goods.

export type Line = { who: string; lang: string; text: string; en: string };
export type Quote = { seller: string; sellerName: string; person: string; round: number; price: number; terms: string; total: number; outcome: "opening" | "accepted" | "countered"; transcript: Line[]; at: string };
export type Pool = {
  id: string; good: string; goodName: string; unit: string; area: string; neededBy: string; status: string;
  delivery?: Record<string, { to: string; window: string }>;
  orders?: PoolOrder[]; match?: string[]; plan?: DeliveryPlan; availability?: Stock[];
  members: number; qty: number; buyers: Record<string, number>; listPrice: number; benchmarkPrice: number; tierDiscount: number;
  quotes: Quote[]; award: string | null; approval: string | null; orderId: string | null;
};
export type PoolOrder = { who: string; area: string; qty: number; neededBy: string; window: string; km: number };
export type DeliveryPlan = { date: string; dateLabel: string; window: string; drops: number };
export type Stock = { seller: string; sellerName: string; kind: string; showroom: string; colour: string; units: number; readyBy: string };
export type Approval = { id: string; pool: string; seller: string; sellerName: string; price: number; total: number; terms: string; issues: string[]; reason: string; status: "pending" | "approved" | "rejected"; approver: string; at: string };
export type Check = { check: string; ok: boolean; seen: unknown };
export type Order = {
  id: string; pool: string; good: string; goodName: string; unit: string; seller: string; sellerName: string; price: number; qty: number; total: number; members: number;
  buyers: Record<string, number>; listTotal: number; saving: number; status: string;
  payment: null | { rail: string; status: string; shares: { buyer: string; amount: number; mandate: string }[]; othersBlocked: number; at: string };
  proof: null | { ok: boolean; checks: Check[]; notes: string; at: string };
  delivery?: DeliveryPlan & { to: Record<string, string>; windows: Record<string, string> };
};
export type LogEntry = { id: string; at: string; tool: string; args: Record<string, unknown>; summary: string; ms: number; ok: boolean; actor: string; by?: string };
export type Buyer = { id: string; name: string; person: string; kind: string; area: string; language: string; art: string };
export type Seller = { id: string; name: string; person: string; area: string; goods: string[]; languages: string[]; rating: number; phoneOnly: boolean; km: number; terms: string; art: string; kind?: string };
export type Good = { key: string; name: string; nameTa: string; unit: string; listPrice: number; art: string; tiers?: [number, number][] };
export type DeskState = {
  pools: Pool[]; orders: Order[]; approvals: Approval[]; stock: Record<string, Record<string, number>>; ledger: any[]; log: LogEntry[];
  canUndo: boolean; storage?: string; buyers: Buyer[]; sellers: Seller[]; goods: Good[]; indicative: boolean;
};
export type PhoneStatus = { providers: string[]; plivo: boolean; exotel: boolean; phones: string[]; liveModels: string[]; maxSeconds: number };
export type PhoneCall = {
  id: string; pool: string; seller: string; sellerName: string; person: string; to: string; provider?: string; status: string; ask: number; unit: string;
  createdAt: string; answeredAt?: string; endedAt?: string; model?: string; connectMs?: number; dialMs?: number; next?: string;
  transcript: { who: string; text: string; at: string }[]; turns: { at: string; ms: number; toolMs: number }[];
  fallbacks: { kind: string; at: string; detail: string }[]; events: { at: string; what: string }[];
  offers?: { price: number; ok: boolean; summary: string; ms: number }[];
  latency?: { turns: number; p50: number | null; p95: number | null; max: number | null };
  line?: { noiseFloor: number; peak: number; frames: number; speechFrames: number; filter: string };
};
export type Metrics = { calls: number; answered: number; voiceTurnMs: { n: number; p50: number | null; p95: number | null }; toolMs: { n: number; p50: number | null; p95: number | null }; fallbacks: Record<string, number>; storage: string };
export type ToolResult = { ok: boolean; summary: string; result: any };
export type DeskReply = { text: string; steps: { tool: string; args: any; summary: string; ok: boolean }[]; cards: any[]; proposal: any; source: string };
export type ProofResult = { ok: boolean; summary: string; source: string; reading: { what: string; grade: string; defects: string[]; vin?: string | null; odometer_km?: number | null; matches_order: boolean }; result: any };

export type Kv = { k: string; n: number };
export type AuditVisitor = { vid: string; tag: string; firstSeen: string; lastSeen: string; views: number; actions: number; sessions: number; returning: boolean;
  device: string; os: string; browser: string; ip: string; lastPath: string; phone: string; role: string; business: string; lang: string; tz: string };
export type AuditSummary = {
  storage: string; days: number; since: string; tz: string; botsHidden: number;
  kpi: { visitors: number; newVisitors: number; returning: number; sessions: number; views: number; viewsPerSession: number; medianSessionSec: number;
    bounceRate: number; actions: number; actionErrors: number; actionP50: number | null; actionP95: number | null; signIns: number };
  byDay: { day: string; views: number; visitors: number; actions: number }[]; byHour: number[];
  pages: { path: string; area: string; views: number; visitors: number; medianSec: number | null }[];
  areas: Kv[]; funnel: { step: string; path: string; sessions: number }[]; devices: Kv[]; browsers: Kv[]; os: Kv[]; languages: Kv[];
  referrers: Kv[]; themes: Kv[]; screens: Kv[]; actionsByType: Kv[]; visitors: AuditVisitor[];
};
export type AuditEvent = { id: string; at: string; kind: "view" | "leave" | "identify" | "action"; vid: string; sid: string; path: string; detail: string;
  device: string; os: string; browser: string; ip: string; bot: boolean; status?: number; ms?: number; method?: string; phone?: string; role?: string; business?: string; ref?: string };

export type AdkAgent = { name: string; title: string; role: string; tools: string[]; via: "root" | "local" | "a2a"; model: string; card?: string | null };
export type AdkTeam = { framework: string; agents: AdkAgent[]; plugin: string; running: boolean };
export type AdkStep = { at: string; kind: "agent" | "model" | "tool" | "delegate" | "reply" | "guard" | "resume"; agent?: string; to?: string; via?: string; phase?: string;
  name?: string; args?: Record<string, unknown>; ok?: boolean; ms?: number | null; summary?: string; request?: string; text?: string; source?: string; model?: string;
  tokensIn?: number; tokensOut?: number; calls?: string[]; error?: string | null };
export type AdkRun = { id: string; goal: string; buyerId: string; poolId: string; status: string; startedAt: string; endedAt?: string; steps: AdkStep[]; text: string;
  tokens: { in: number; out: number }; modelCalls: number; scriptedTurns: number; resumes: number; ms?: number; error?: string; stepCount?: number };

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail ?? `Request failed (${res.status})`);
  return body as T;
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const adk = {
  team: () => req<AdkTeam>("/api/adk/team"),
  start: (good: string, qty: number, buyer_id = "annapoorna") => req<AdkRun>("/api/adk/runs", post({ good, qty, buyer_id })),
  get: (id: string) => req<AdkRun>(`/api/adk/runs/${id}`),
  resume: (id: string) => req<AdkRun>(`/api/adk/runs/${id}/resume`, { method: "POST" }),
  runs: () => req<AdkRun[]>("/api/adk/runs"),
};

export const audit = {
  summary: (days: number, bots = false) => req<AuditSummary>(`/api/audit/summary?days=${days}&bots=${bots}`),
  events: (q: { kind?: string; vid?: string; before?: string; limit?: number; bots?: boolean }) =>
    req<AuditEvent[]>(`/api/audit/events?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]))}`),
};

export type AiMatch = { text: string; matches: { key: string; name: string; score: number }[]; model: string };
export type MarketCheck = { good: string; answer: string; sources: { title: string; url: string }[]; queries: string[]; model: string; grounded: boolean };
export type OnboardHeard = { name: string; role: string; business: string; area: string; looking: string; buys: string[]; volume: string;
  caps: { item: string; price: number; unit: string }[]; approve_above: number; langs: string[];
  deliver_to: string; deliver_when: string; priorities: string[] };
export type OnboardTurn = { reply: string; heard: OnboardHeard; done: boolean };
export type SellerHeard = { name: string; kind: string; business: string; represents: string; area: string; reach: string; sells: string[];
  capacity: string; min_order: string; prices: { item: string; price: number; unit: string }[]; commission: string; delivery: string; lead_time: string; langs: string[] };
export type SellerTurn = { reply: string; heard: SellerHeard; done: boolean };
export const ai = {
  sellerOnboard: (messages: { role: "toli" | "user"; text: string }[], profile: object) => req<SellerTurn>("/api/onboard/seller-turn", post({ messages, profile })),
  onboard: (messages: { role: "toli" | "user"; text: string }[], profile: object) => req<OnboardTurn>("/api/onboard/turn", post({ messages, profile })),
  match: (text: string) => req<AiMatch>("/api/ai/match", post({ text })),
  market: (good: string) => req<MarketCheck>(`/api/ai/market/${encodeURIComponent(good)}`),
};

export const desk = {
  state: () => req<DeskState>("/api/desk"),
  tool: (name: string, args: Record<string, unknown> = {}) => req<ToolResult>(`/api/desk/tools/${name}`, post({ args })),
  gpay: (order_id: string, paymentData: unknown) => req<{ ok: boolean; summary: string }>("/api/desk/pay/googlepay", post({ order_id, paymentData })),
  decide: (id: string, approve: boolean, by: string) => req<Approval>(`/api/desk/approvals/${encodeURIComponent(id)}`, post({ approve, by })),
  chat: (buyer: string, messages: { role: string; text: string }[], profile: object = {}) => req<DeskReply>("/api/desk/agent", post({ buyer, messages, profile })),
  reset: () => req<{ ok: boolean }>("/api/desk/reset", { method: "POST" }),
  phoneStatus: () => req<PhoneStatus>("/api/phone/status"),
  phoneCall: (pool_id: string, seller_id: string, phone = 0) => req<PhoneCall>("/api/phone/call", post({ pool_id, seller_id, phone })),
  phoneGet: (id: string) => req<PhoneCall>(`/api/phone/calls/${encodeURIComponent(id)}`),
  phoneRecent: () => req<PhoneCall[]>("/api/phone/calls"),
  metrics: () => req<Metrics>("/api/metrics"),
  proof: (orderId: string, photo: Blob, extra: { observed_qty?: number; vin?: string; odometer_km?: number } = {}) => {
    const fd = new FormData();
    fd.append("order_id", orderId);
    fd.append("photo", photo, "proof.jpg");
    if (extra.observed_qty) fd.append("observed_qty", String(extra.observed_qty));
    if (extra.vin) fd.append("vin", extra.vin);
    if (extra.odometer_km !== undefined && extra.odometer_km >= 0) fd.append("odometer_km", String(extra.odometer_km));
    return req<ProofResult>("/api/desk/proof", { method: "POST", body: fd });
  },
};

/** ₹ with Indian grouping; paise only for small unit prices. */
export const rs = (n: number, paise = false) =>
  `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: paise ? 2 : 0 })}`;
/** Unit price: paise below ₹100, whole rupees above. */
export const unitRs = (n: number) => rs(n, n < 100 && Math.round(n) !== n);
/** Big money: ₹16.54 L, ₹1.63 L, else ₹25,840. */
export const big = (n: number) => (Math.abs(n) >= 100000 ? `₹${(n / 100000).toFixed(2)} L` : rs(Math.round(n)));
export const art = (file: string) => (file ? `/art/${file}` : "");
/** "kg" stays; "unit" → "units", "car" → "cars" when n ≠ 1. */
export const units = (unit: string, n: number) => (unit === "kg" || n === 1 ? unit : `${unit}s`);

export const TOOL_LABEL: Record<string, string> = {
  check_inventory: "Checked stock",
  find_or_create_pool: "Joined the group",
  search_sellers: "Found sellers",
  call_seller: "Called seller",
  counter_offer: "Counter-offer",
  best_quote: "Ranked quotes",
  request_approval: "Asked for approval",
  decide_approval: "Person decided",
  place_order: "Placed order",
  secure_payment: "Blocked payment",
  verify_delivery: "Checked delivery",
  release_payment: "Released payment",
  credit_risk_check: "Credit check",
  undo_last: "Undo",
  set_delivery: "Set delivery",
  update_availability: "Updated stock",
};
