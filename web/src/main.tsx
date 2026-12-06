import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./fg/fg-core.css";
import "./fg/fg-app.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

// Photos still on their way in fade up when they land; ones already decoded show at once (never hidden).
const prep = (img: HTMLImageElement) => {
  if (img.dataset.fg) return;
  img.dataset.fg = "1";
  img.decoding = "async";
  if (!img.complete) img.addEventListener("load", () => img.classList.add("fgLd"), { once: true });
};
new MutationObserver((ms) => {
  for (const m of ms) m.addedNodes.forEach((n) => {
    if (n instanceof HTMLImageElement) prep(n);
    else if (n instanceof HTMLElement) n.querySelectorAll("img").forEach(prep);
  });
}).observe(document.documentElement, { childList: true, subtree: true });

// Pause looping and entrance animations while a block is off-screen; they run when it scrolls into view.
const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle("fgPause", !e.isIntersecting)), { rootMargin: "80px 0px" });
const watch = (el: Element) => { if (!(el as HTMLElement).dataset.fgio) { (el as HTMLElement).dataset.fgio = "1"; io.observe(el); } };
const SEL = ".fg section, .fg article, .fg .card";
new MutationObserver(() => document.querySelectorAll(SEL).forEach(watch)).observe(document.documentElement, { childList: true, subtree: true });
