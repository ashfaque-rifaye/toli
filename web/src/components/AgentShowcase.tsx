import { useEffect, useState } from "react";
import { Mic, MessageCircle } from "lucide-react";
import { useAgent } from "../agent";
import { LANG } from "../api";

// Real exchanges; figures match Toli's reference data (indicative).
const DEMOS = [
  { lang: "ta", q: "சென்னையில் Punch EV-க்கு சரியான விலை என்ன?", step: "fair_price() · Chennai", a: "சென்னையில் சரியான ஆன்-ரோடு விலை ≈ ₹13.82 L. டீலர் சேர்க்கும் கூடுதல் ≈ ₹43,800." },
  { lang: "hi", q: "Delhi mein XUV 3XO ka best offer kya hai?", step: "get_offers() · 3 dealers ranked", a: "Dwarka Wheels सबसे आगे है — ₹17.25 L. लेकिन ₹9,800 की accessories हटवाइए।" },
  { lang: "bn", q: "কলকাতায় Creta-র ন্যায্য দাম কত?", step: "fair_price() · Kolkata", a: "কলকাতায় ন্যায্য অন-রোড দাম ≈ ₹19.91 L (আনুমানিক)।" },
  { lang: "kn", q: "ಬೆಂಗಳೂರಿನಲ್ಲಿ Nexon EV ಟೋಲಿ ಸೇರಬೇಕು", step: "draft_want() → find_tolis()", a: "7 ಜನ ಈಗಾಗಲೇ ಸೇರಿದ್ದಾರೆ. ₹10,000 Google Pay ಮೂಲಕ ಸೇರಿ." },
];

export default function AgentShowcase() {
  const agent = useAgent();
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState(0); // 0 question, 1 step, 2 answer
  useEffect(() => {
    const t = setTimeout(() => {
      if (phase < 2) setPhase(phase + 1);
      else {
        setPhase(0);
        setI((i + 1) % DEMOS.length);
      }
    }, phase === 2 ? 3200 : 1100);
    return () => clearTimeout(t);
  }, [i, phase]);
  const d = DEMOS[i];

  return (
    <div className="showcase">
      <div className="showcase-copy">
        <div className="eyebrow warm">// your buying agent</div>
        <h2 className="h2" style={{ marginTop: 12 }}>Just say it. <em>In your language.</em></h2>
        <p className="muted">Speak or type in any of 13 languages. Toli finds your group, prices the car for your city, ranks dealers and drafts everything. You only approve.</p>
        <div className="lang-ribbon" aria-hidden>
          <div className="lang-track">
            {[...Object.values(LANG), ...Object.values(LANG)].map((l, k) => <span key={k}>{l}</span>)}
          </div>
        </div>
        <div className="row" style={{ marginTop: 18 }}>
          <button className="btn amber" onClick={() => agent.openAgent({ voice: true })}><Mic /> Start talking</button>
          <button className="btn" onClick={() => agent.openAgent()}><MessageCircle /> Type instead</button>
        </div>
      </div>

      <div className="showcase-chat glass" aria-label="Example conversation">
        <div className="sc-head">
          <span className="mini-orb" />
          <div>
            <div className="h3" style={{ fontSize: 14 }}>Toli Agent</div>
            <div className="tiny mono cyan">● {LANG[d.lang]}</div>
          </div>
        </div>
        <div className="sc-body" key={i}>
          <div className="msg user">{d.q}</div>
          {phase >= 1 && <div className="step"><span className="dot" /> {d.step}</div>}
          {phase >= 2 ? <div className="msg bot">{d.a}</div> : phase === 1 ? <div className="msg bot thinking"><i /><i /><i /></div> : null}
        </div>
        <div className="sc-dots">{DEMOS.map((_, k) => <i key={k} className={k === i ? "on" : ""} />)}</div>
      </div>
    </div>
  );
}
