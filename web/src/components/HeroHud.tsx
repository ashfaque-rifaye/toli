import { useEffect, useState } from "react";
import { CreditLine, useCredit } from "./CarPhoto";

/**
 * Hero photo + cockpit lock-on overlay in ONE svg, so the reticle stays glued to the car at every
 * screen size. Landscape crops from the left (car sits right of the headline); portrait centres it.
 */
const W = 1280;
const H = 721;
const CX = 670; // car centre in the real Creta photo (cars/creta-hero.jpg)
const CY = 400;

function useAspect() {
  const get = () => (typeof window === "undefined" ? 1.6 : innerWidth / innerHeight);
  const [a, setA] = useState(get);
  useEffect(() => {
    const on = () => setA(get());
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  return a;
}

export default function HeroHud({ saving, best, buyers }: { saving: string; best: string; buyers: number }) {
  const aspect = useAspect();
  const par = aspect < 1 ? "xMinYMid slice" : "xMaxYMid slice"; // keep the car's right side (callouts) in frame
  const br = (x: number, y: number, sx: number, sy: number) => `M${x} ${y + sy * 26} L${x} ${y} L${x + sx * 26} ${y}`;
  const box = { l: 95, r: 1245, t: 125, b: 668 };
  const credit = useCredit("creta-hero");
  const label = { fontFamily: "JetBrains Mono, monospace", fontSize: 12, letterSpacing: "0.14em" } as const;
  const value = { fontFamily: "Inter, sans-serif", fontSize: 30, fontWeight: 600, letterSpacing: "-1px" } as const;

  return (
    <>
    <svg className="hud hero-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio={par} role="img" aria-label="A real Hyundai Creta in a showroom, with Toli's live readouts">
      <defs>
        <linearGradient id="sweepG" x1="0" x2="1">
          <stop offset="0" stopColor="#7df9ff" stopOpacity="0" />
          <stop offset=".5" stopColor="#7df9ff" stopOpacity=".5" />
          <stop offset="1" stopColor="#7df9ff" stopOpacity="0" />
        </linearGradient>
        <clipPath id="boxClip"><rect x={box.l} y={box.t} width={box.r - box.l} height={box.b - box.t} /></clipPath>
      </defs>
      <image href="/art/cars/creta-hero.jpg" x="0" y="0" width={W} height={H} preserveAspectRatio="none" />

      <g opacity=".8">
        <ellipse className="ring spin" cx={CX} cy={CY + 200} rx="560" ry="70" fill="none" stroke="#7df9ff" strokeOpacity=".35" strokeDasharray="2 10" />
        <ellipse className="ring spin-rev" cx={CX} cy={CY + 200} rx="480" ry="54" fill="none" stroke="#ffd9a0" strokeOpacity=".5" strokeDasharray="60 14 6 14" />
      </g>

      <g stroke="#7df9ff" strokeWidth="2.4" fill="none">
        <path className="draw" d={br(box.l, box.t, 1, 1)} />
        <path className="draw" d={br(box.r, box.t, -1, 1)} />
        <path className="draw" d={br(box.l, box.b, 1, -1)} />
        <path className="draw" d={br(box.r, box.b, -1, -1)} />
      </g>
      <g clipPath="url(#boxClip)">
        <rect className="sweep" x={CX - 60} y={box.t} width="120" height={box.b - box.t} fill="url(#sweepG)" />
      </g>
      <text className="pop" x={box.l} y={box.b + 30} fill="#7df9ff" style={label}>TARGET LOCKED · PUNE TOLI · {String(buyers).padStart(2, "0")} BUYERS</text>
      <text className="pop blink" x={box.r} y={box.t - 12} textAnchor="end" fill="#ffd9a0" style={label}>● LIVE</text>

      {/* best price: up and to the right */}
      <g className="desk-only">
        <path className="draw" d={`M990 230 L1030 150 L1236 150`} stroke="#7df9ff" strokeWidth="1.5" fill="none" />
        <circle className="pop" cx={990} cy={230} r="5" fill="#7df9ff" />
        <text className="pop" x={1236} y={138} textAnchor="end" fill="#7df9ff" style={label}>BEST TRUE ON-ROAD</text>
        <text className="pop" x={1236} y={182} textAnchor="end" fill="#fff" style={value}>{best}</text>
      </g>

      {/* padding found: down and to the right */}
      <g className="desk-only">
        <path className="draw" d={`M1130 470 L1170 560 L1240 560`} stroke="#ffd9a0" strokeWidth="1.5" fill="none" />
        <circle className="pop" cx={1130} cy={470} r="5" fill="#ffd9a0" />
        <text className="pop" x={1240} y={548} textAnchor="end" fill="#ffd9a0" style={label}>PADDING DETECTED</text>
        <text className="pop" x={1240} y={594} textAnchor="end" fill="#fff" style={value}>{saving}</text>
      </g>
    </svg>
    <CreditLine c={credit} className="hero-credit" />
    </>
  );
}
