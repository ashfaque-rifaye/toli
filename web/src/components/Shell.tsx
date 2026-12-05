import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { ScanLine, Users, PhoneCall, ShoppingBasket, Car } from "lucide-react";
import { BrandMark } from "./Brand";
import Agent from "./Agent";
import LiveCallScreen from "./LiveCallScreen";
import { useAgent } from "../agent";
import { api } from "../api";
import { animateView, initSmoothScroll, installPointerFX, scrollTop } from "../motion";

let fxInstalled = false;

export default function Shell({ children }: { children: ReactNode }) {
  const agent = useAgent();
  const loc = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const [online, setOnline] = useState(false);
  const isHome = loc.pathname === "/cars";
  const isDesk = loc.pathname === "/";

  useEffect(() => {
    if (!fxInstalled) {
      fxInstalled = true;
      initSmoothScroll();
      installPointerFX();
    }
    api.usage().then(() => setOnline(true)).catch(() => setOnline(false));
  }, []);

  useEffect(() => {
    scrollTop();
    const el = root.current;
    if (!el) return;
    // wait a frame so the new route has rendered its data-* targets
    let cleanup = () => {};
    const id = requestAnimationFrame(() => (cleanup = animateView(el)));
    return () => { cancelAnimationFrame(id); cleanup(); };
  }, [loc.pathname]);

  const nl = ({ isActive }: { isActive: boolean }) => `nl ${isActive ? "active" : ""}`;
  const tab = ({ isActive }: { isActive: boolean }) => `tab ${isActive ? "active" : ""}`;

  return (
    <>
      <div className="backdrop" style={{ ["--bd-blur" as string]: isHome ? "36px" : "26px" }}>
        <div className="aurora" />
        <div className="grid-hud" />
      </div>

      <nav className="topnav glass" aria-label="Primary">
        <NavLink to="/" className="brand"><BrandMark /> toli</NavLink>
        <NavLink to="/" end className={nl}>Buy together</NavLink>
        <NavLink to="/cars" className={nl}>Cars</NavLink>
        <NavLink to="/tolis" className={nl}>Car pools</NavLink>
        <NavLink to="/xray" className={nl}>Quote X-Ray</NavLink>
        <NavLink to="/dealer" className={nl}>Sellers</NavLink>
        {!isDesk && <button className="talk call" onClick={agent.openCall} aria-label="Call Toli live"><PhoneCall size={15} /> Call</button>}
        {!isDesk && (
          <button className="talk" onClick={() => agent.openAgent({ voice: true })}>
            <span className="mini-orb" /> Talk to Toli {online && <i className="live-dot" title="Agent online" />}
          </button>
        )}
      </nav>
      <span className="status chip hud">● {online ? "Agent online" : "Connecting…"}</span>

      <div className="mobile-top">
        <NavLink to="/" className="row" style={{ gap: 8, font: "600 18px var(--sans)", letterSpacing: "-.03em" }}><BrandMark /> toli</NavLink>
        <span className="chip hud">● {online ? "Agent online" : "…"}</span>
      </div>

      <div className="app" ref={root} key={loc.pathname}>
        {children}
      </div>

      <nav className="tabbar glass" aria-label="Primary">
        <NavLink to="/" end className={tab}><ShoppingBasket />Buy</NavLink>
        <NavLink to="/cars" className={tab}><Car />Cars</NavLink>
        <button className="tab-orb" onClick={() => (isDesk ? document.querySelector<HTMLButtonElement>(".d-voice .btn.amber")?.click() : agent.openAgent({ voice: true }))} aria-label="Talk to Toli"><span className="mini-orb" style={{ display: "block" }} /></button>
        <NavLink to="/tolis" className={tab}><Users />Pools</NavLink>
        <NavLink to="/xray" className={tab}><ScanLine />X-Ray</NavLink>
      </nav>

      <Agent mode="drawer" />
      {agent.calling && <LiveCallScreen />}
    </>
  );
}
