import { useCallback, useState } from "react";
import { CheckCircle2, Lock, ShieldCheck } from "lucide-react";
import GooglePayButton from "./GooglePay";
import { api, fmtDate, lakh } from "../api";
import type { WantDraft } from "../types";

/** Join a Toli: name + private limit, then a refundable ₹10,000 commitment via Google Pay (TEST). */
export default function JoinSheet({ draft, onClose, onDone }: { draft: WantDraft; onClose: () => void; onDone?: () => void }) {
  const [name, setName] = useState("");
  const [limit, setLimit] = useState(draft.ceilingOnRoad ? String(Math.round(draft.ceilingOnRoad / 100000 * 100) / 100) : "");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const paid = useCallback(
    async (data: unknown) => {
      try {
        const lakhs = parseFloat(limit);
        const res = await api.googlePay({ ...draft, ceilingOnRoad: Number.isFinite(lakhs) ? Math.round(lakhs * 100000) : draft.ceilingOnRoad ?? null }, name.trim() || "You", data);
        setDone(res.block.id);
        onDone?.();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [draft, limit, name, onDone],
  );

  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet glass" onClick={(e) => e.stopPropagation()}>
        {done ? (
          <div className="stack" style={{ justifyItems: "center", textAlign: "center" }}>
            <CheckCircle2 size={56} className="mint" />
            <h2 className="h2" style={{ fontSize: 30 }}>You're in the <em>{draft.city} {draft.model}</em> Toli</h2>
            <p className="small muted">₹10,000 commitment recorded via Google Pay (TEST · ref {done}). It's refundable if no deal beats your limit. We'll notify you when dealers bid.</p>
            <button className="btn primary block" onClick={onClose}>Done</button>
          </div>
        ) : (
          <div className="stack">
            <div className="eyebrow warm">join · {draft.city} {draft.model}</div>
            <div className="upi-amount num">₹10,000</div>
            <div className="small muted">Refundable commitment. Released if no deal beats your limit by {fmtDate(draft.deliveryBy)}; becomes your booking amount if you accept a deal.</div>
            <input className="input" placeholder="Your first name" value={name} onChange={(e) => setName(e.target.value)} />
            <label className="row" style={{ gap: 8 }}>
              <Lock size={16} className="amber" />
              <span className="small">My private on-road limit (lakh)</span>
              <input className="input" style={{ width: 110, padding: "10px 12px" }} inputMode="decimal" placeholder="e.g. 20" value={limit} onChange={(e) => setLimit(e.target.value)} />
            </label>
            <div className="tiny muted row" style={{ gap: 6 }}><ShieldCheck size={13} /> Dealers never see your name or limit{limit ? ` (${lakh(parseFloat(limit) * 100000 || 0)})` : ""}.</div>
            <GooglePayButton amount={10000} label="Toli commitment (refundable)" onPaid={paid} onError={setError} />
            {error && <div className="error small">{error}</div>}
            <button className="btn block" onClick={onClose}>Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}
