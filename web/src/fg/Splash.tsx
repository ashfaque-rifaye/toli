// Entry intro: the 3D "toli" logo (Blender render): small buyers pool in and draw the letters, the dot lands, then the tagline,
// then the whole layer fades away. Plays on every full page load; tap, click or any key skips it.
// The timeline follows the video itself (not wall time), so a slow start never cuts the logo short.
// If the video can't play (data saver, old browser) or motion is reduced, the final frame shows instead.
// Add ?nointro to the URL to skip it (tests, embeds).
import { useEffect, useRef, useState } from "react";

let played = false; // once per page load, not on in-app navigation
const TAG_AT = 4.6;  // seconds into the film when the dot has landed

export function Splash() {
  const [phase, setPhase] = useState<"off" | "on" | "tag" | "out">(() => {
    if (played || typeof window === "undefined") return "off";
    if (new URLSearchParams(window.location.search).has("nointro")) return "off";
    return "on";
  });
  const [still, setStill] = useState(false);
  const vid = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (phase === "off") return;
    played = true;
    const v = vid.current;
    const timers: number[] = [];
    let closing = false;
    const close = (hold: number) => {
      if (closing) return; closing = true;
      timers.push(window.setTimeout(() => setPhase("out"), hold));
      timers.push(window.setTimeout(() => setPhase("off"), hold + 600));
    };
    const fallback = () => { setStill(true); setPhase("tag"); close(1500); };
    const onTime = () => { if (v && v.currentTime >= TAG_AT) setPhase((p) => (p === "on" ? "tag" : p)); };
    const onEnd = () => { setPhase((p) => (p === "on" ? "tag" : p)); close(700); };
    const skip = () => { setPhase("out"); timers.push(window.setTimeout(() => setPhase("off"), 450)); };
    window.addEventListener("keydown", skip, { once: true });

    if (!v || window.matchMedia("(prefers-reduced-motion: reduce)").matches) fallback();
    else {
      v.addEventListener("timeupdate", onTime);
      v.addEventListener("ended", onEnd);
      // never stay on a blank stage: if playback hasn't started soon, show the still; hard stop after 9 s
      const wait = window.setTimeout(() => { if (v.paused || v.currentTime === 0) { v.pause(); fallback(); } }, 2500);
      v.addEventListener("playing", () => clearTimeout(wait), { once: true });
      timers.push(wait, window.setTimeout(() => close(0), 10000));
      v.play().catch(() => { clearTimeout(wait); fallback(); });
    }
    return () => {
      timers.forEach(clearTimeout); window.removeEventListener("keydown", skip);
      v?.removeEventListener("timeupdate", onTime); v?.removeEventListener("ended", onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase === "off") return null;
  return (
    <div className={`fgSplash ${phase}${still ? " still" : ""}`} role="presentation" onClick={() => { setPhase("out"); window.setTimeout(() => setPhase("off"), 450); }}>
      <video ref={vid} src="/intro/toli-intro.mp4" poster="/intro/toli-intro-first.jpg" muted playsInline preload="auto" aria-hidden="true" />
      <p className="fgSplashTag">Buy together. <i>Pay on proof.</i></p>
      <span className="fgSplashSkip">Tap to skip</span>
    </div>
  );
}
