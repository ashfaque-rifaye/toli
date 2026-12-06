// Guide: an opt-in tour of each page, and a gentle nudge when someone seems stuck.
// - A few seconds after a page opens (never instantly), a small card in the bottom corner asks "Want a quick tour?".
//   Yes starts a step-by-step spotlight on the page's main parts; "Not now" hides the offer for that page.
// - If nobody touches, types or scrolls for a while, Toli offers one line on what to do here, and the tour.
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { useFg } from "./store";

type Step = { sel: string; title: string; text: string };

const COMMON: Step[] = [
  { sel: "nav.nav", title: "Main menu", text: "Jump between the main screens from here. The highlighted button is where you are." },
  { sel: ".tab", title: "Filters for this screen", text: "Change what this screen shows: place, business, dates, search." },
  { sel: ".fgAuth, .fgAuthIcon", title: "Your sign-in", text: "See if you are signed in, and sign in or out at any time." },
  { sel: ".fgPills a[href='/app/need']", title: "Talk to Toli", text: "Say what you need in Tamil, English or both. Toli does the calling and bargaining." },
  { sel: ".fgBackBtn", title: "Back", text: "Go back to the previous step whenever you want." },
  { sel: ".fgChatFab", title: "Chat", text: "Ask Toli anything about this page by typing." },
];

const PAGES: Record<string, { hint: string; steps: Step[] }> = {
  "/": { hint: "Pick Buy to join a pool as a buyer, or Sell to get orders as a seller.", steps: [
    { sel: ".fgSidePill[href='/signin']", title: "Buy together", text: "Buyers start here: sign in and tell Toli what you need." },
    { sel: ".fgSidePill[href='/sell']", title: "Sell with Toli", text: "Sellers start here: get pooled bulk orders, paid on proof." },
    { sel: ".fgPoolCard", title: "Find your pool", text: "See how many people near you are buying the same thing." },
    { sel: ".fgHeroMark", title: "Meet the AI team", text: "Open the agent team that runs every order." },
  ] },
  "/app": { hint: "Tap Talk to Toli to say what you need, or open a pool near you.", steps: [
    { sel: ".fgContent .card", title: "Pools near you", text: "Open pools in your area. Tap one to see buyers, price and status." },
    { sel: ".fgContent a[href='/app/approve']", title: "Needs your yes", text: "When a deal is outside your rules, Toli waits for you here." },
  ] },
  "/app/need": { hint: "Tap the orb and speak, or type your order and press Send to Toli.", steps: [
    { sel: ".fgContent .orb, .fgContent button .orb", title: "Speak", text: "Tap and say it the way you would to a supplier." },
    { sel: ".fgContent textarea, .fgContent input", title: "Or type it", text: "For example: 200 kilo onion by Friday, under ₹31." },
  ] },
  "/app/match": { hint: "Tap a glowing bubble on the map to see what is pooling there, then open your pool.", steps: [
    { sel: ".fgHeat.me", title: "You are here", text: "Bubbles glow where people are pooling. Bigger and brighter means more buyers." },
    { sel: ".fgHeat:not(.me)", title: "Pools nearby", text: "Tap any bubble to see what is pooling there and join it." },
    { sel: "[data-mark='pool']", title: "Your pool", text: "The pool your order fits, with the price for the group." },
    { sel: "[data-mark='open']", title: "Next step", text: "Open the pool to let Toli call sellers." },
  ] },
  "/app/approve": { hint: "Read why Toli stopped, then approve or decline the deal.", steps: [] },
  "/ai/team": { hint: "Pick a good and quantity, then press Run the agent team to watch every step.", steps: [] },
  "/seller": { hint: "New requests from pooled buyers show here. Open one to quote.", steps: [] },
};
PAGES["/app/pools"] = PAGES["/app/match"];

const visible = (el: Element | null): el is HTMLElement => {
  if (!el) return false;
  const r = (el as HTMLElement).getBoundingClientRect(), cs = getComputedStyle(el as HTMLElement);
  return r.width > 4 && r.height > 4 && cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.1;
};
const find = (sel: string) => [...document.querySelectorAll(sel)].find(visible) as HTMLElement | undefined;
const SEEN = "toli.tour.";
const IDLE_MS = 25000;

export function Guide() {
  const { pathname } = useLocation();
  const { theme } = useFg();
  const page = PAGES[pathname];
  const [offer, setOffer] = useState(false);
  const [nudge, setNudge] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const skip = /^\/(signin|sell|start|legacy)/.test(pathname) && !pathname.startsWith("/seller");

  // offer the tour a few seconds after the page opens, once per page unless asked again
  useEffect(() => {
    setOffer(false); setNudge(false); setSteps(null);
    if (skip || new URLSearchParams(location.search).has("nointro")) return;
    let seen = false; try { seen = !!localStorage.getItem(SEEN + pathname); } catch { /* ignore */ }
    if (seen) return;
    const t = setTimeout(() => setOffer(true), 7000);
    return () => clearTimeout(t);
  }, [pathname, skip]);

  // stuck? after a quiet spell, Toli offers a hint (once per page per visit)
  useEffect(() => {
    if (skip) return;
    let t = setTimeout(() => setNudge(true), IDLE_MS), done = false;
    const reset = () => { if (done) return; clearTimeout(t); t = setTimeout(() => { done = true; setNudge(true); }, IDLE_MS); };
    const ev = ["pointerdown", "keydown", "scroll", "wheel", "touchstart"];
    ev.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => { clearTimeout(t); ev.forEach((e) => window.removeEventListener(e, reset)); };
  }, [pathname, skip]);

  const start = useCallback(() => {
    const all = [...(page?.steps ?? []), ...COMMON].filter((s) => find(s.sel));
    try { localStorage.setItem(SEEN + pathname, "1"); } catch { /* ignore */ }
    setOffer(false); setNudge(false);
    if (all.length) { setSteps(all); setI(0); }
  }, [page, pathname]);
  const later = () => { try { localStorage.setItem(SEEN + pathname, "later"); } catch { /* ignore */ } setOffer(false); };
  const end = () => { setSteps(null); setBox(null); };

  // keep the spotlight on the current step's element
  useLayoutEffect(() => {
    if (!steps) return;
    const el = find(steps[i].sel);
    if (!el) { if (i < steps.length - 1) setI(i + 1); else end(); return; }
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    const sync = () => setBox(el.getBoundingClientRect());
    const t = setTimeout(sync, 350); sync();
    window.addEventListener("resize", sync); window.addEventListener("scroll", sync, { passive: true });
    return () => { clearTimeout(t); window.removeEventListener("resize", sync); window.removeEventListener("scroll", sync); };
  }, [steps, i]);
  useEffect(() => {
    if (!steps) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") end(); if (e.key === "ArrowRight") setI((x) => Math.min(steps.length - 1, x + 1)); if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1)); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [steps]);

  if (skip) return null;
  const s = steps?.[i];
  const pad = 8;
  const tipBelow = box ? box.bottom + 220 < window.innerHeight : true;
  const tipLeft = box ? Math.min(Math.max(12, box.left), window.innerWidth - 352) : 0;
  return createPortal(
    <div className="fg fgGuide" data-theme={theme}>
      {offer && !steps && (
        <div className="fgGuideOffer" role="dialog" aria-label="Page tour">
          <img src="/art/brand/toli-t.png" alt="" />
          <div><b>New here?</b><span>Want Toli to show you around this page?</span>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button type="button" className="btn" onClick={start}>Yes, show me</button>
              <button type="button" className="fgGuideGhost" onClick={later}>Not now</button>
            </div>
          </div>
        </div>
      )}
      {nudge && !offer && !steps && (
        <div className="fgGuideOffer" role="status">
          <img src="/art/brand/toli-t.png" alt="" />
          <div><b>Need a hand?</b><span>{page?.hint ?? "Use the menu on the left to move between screens, or tap Talk to Toli to ask by voice."}</span>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button type="button" className="btn" onClick={start}>Show me around</button>
              <button type="button" className="fgGuideGhost" onClick={() => setNudge(false)}>I'm fine</button>
            </div>
          </div>
        </div>
      )}
      {s && box && (
        <>
          <div className="fgGuideSpot" style={{ left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2 }} aria-hidden="true" />
          <div className="fgGuideTip" role="dialog" aria-label={`Tour step ${i + 1} of ${steps!.length}`}
            style={{ left: tipLeft, top: tipBelow ? box.bottom + pad + 12 : undefined, bottom: tipBelow ? undefined : window.innerHeight - box.top + pad + 12 }}>
            <span className="fgGuideCount">{i + 1} / {steps!.length}</span>
            <b>{s.title}</b>
            <p>{s.text}</p>
            <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="fgGuideGhost" onClick={end}>Skip tour</button>
              {i > 0 && <button type="button" className="fgGuideGhost" onClick={() => setI(i - 1)}>Back</button>}
              <button type="button" className="btn" onClick={() => (i < steps!.length - 1 ? setI(i + 1) : end())}>{i < steps!.length - 1 ? "Next" : "Done"}</button>
            </div>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}

/** Let any button restart the tour for the current page. */
export function restartTour() { try { localStorage.removeItem(SEEN + location.pathname); } catch { /* ignore */ } location.reload(); }
