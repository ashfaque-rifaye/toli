export type Verdict = "required" | "compare" | "optional" | "question" | "refundable" | "discount";
export type QuoteLine = { label: string; category: string; amount: number };
export type XrayLine = QuoteLine & { verdict: Verdict; why: string; say?: string | null };
export type XrayReport = {
  source: "gemini" | "sample";
  extraction: { dealerName?: string | null; brand?: string | null; model?: string | null; variant?: string | null; city?: string | null };
  lines: XrayLine[];
  sumOfLines: number;
  quotedTotal: number | null;
  arithmeticMismatch: number | null;
  avoidable: number;
  toQuestion: number;
  refundable: number;
  requiredTotal: number;
  headline: string;
};
export type WantDraft = {
  brand: string;
  model: string;
  variantHint?: string | null;
  fuel: string;
  transmission: string;
  colours: string[];
  city: string;
  deliveryBy: string;
  ceilingOnRoad?: number | null;
  needsFinance: boolean;
  hasTradeIn: boolean;
  language: string;
};
export type Pool = {
  id: string; city: string; brand: string; model: string; fuel: string; transmission: string;
  members: number; committed: number; deliveryBy: string; ready: boolean; minMembers: number; languages: string[];
  art: string; segment: string; variant: string; savingEstimate: number;
};
export type Offer = {
  id: string; poolId: string; dealerName: string; dealerRating: number | null; variant: string; lines: QuoteLine[];
  deliveryBy: string; unitsAvailable: number; manufacturingMonth: string | null; submittedAt: string; round: number; note?: string | null;
};
export type RankedOffer = {
  offer: Offer; trueOnRoad: number; addOnsIncluded: number; meetsDeadline: boolean; monthsOld: number | null; eligibleMembers: number; rank: number;
};
export type Usage = { mode: "vertex" | "mock"; project: string; location: string; callsToday: number; dailyCap: number; models: Record<string, string> };
export type AgentStep = { tool: string; args: Record<string, unknown>; summary: string };
export type AgentCard = { kind: "pools" | "offers" | "xray" | "want" | "negotiation"; data: any };
export type CallAsk = { kind: "drop_addons" | "beat_leader" | "old_stock" | "deadline" | "sweeten"; ask: string; amount: number; granted: boolean; granted_amount: number };
export type DealerCall = { dealer: string; offerId: string; before: number; after: number; saving: number; asks: CallAsk[]; deliveryBefore: string; deliveryAfter: string; outcome: "improved" | "final" | "no_change"; transcript: { speaker: "toli" | "dealer"; text: string }[]; seconds: number };
export type Negotiation = { id: string; poolId: string; car: string; city: string; language: string; calls: DealerCall[]; bestBefore: number; bestAfter: number; leaderBefore: string; leaderAfter: string; groupSaving: number; committed: number; validUntil: string; createdAt: string; scriptSource: string; note: string };
export type AgentReply = { text: string; steps: AgentStep[]; cards: AgentCard[]; proposal?: { action: string; draft: WantDraft } | null; source: string };
export type CatalogCar = { key: string; brand: string; model: string; variant: string; fuel: string; segment: string; exShowroom: number; art: string };
export type Catalog = { cars: CatalogCar[]; cities: string[]; languages: Record<string, string> };
export type FairPrice = { car: CatalogCar; city: string; state: string; roadTaxRate: number; fairOnRoad: number; typicalQuote: number; report: XrayReport; indicative: boolean; note: string };
export type DealerPool = { id: string; city: string; brand: string; model: string; fuel: string; transmission: string; members: number; committed: number; deliveryBy: string };
