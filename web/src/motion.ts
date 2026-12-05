// Motion layer (Aeonith's stack, extended): GSAP + ScrollTrigger reveals, split-text headlines,
// cursor spotlight on glass, magnetic buttons, Lenis smooth scroll. Respects reduced motion.
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger);
export const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(pointer: fine)").matches;
// Phones: no animated blur (expensive filter) and shorter, snappier reveals.
const B = (px: number) => (fine ? `blur(${px}px)` : "blur(0px)");
const D = (s: number) => (fine ? s : s * 0.55);
let lenis: Lenis | null = null;

export function initSmoothScroll() {
  if (reduce || !fine || lenis) return;
  lenis = new Lenis({ lerp: 0.1, smoothWheel: true });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((t) => lenis?.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
export const scrollTop = () => (lenis ? lenis.scrollTo(0, { immediate: true }) : window.scrollTo({ top: 0 }));
export const stopScroll = (stop: boolean) => (stop ? lenis?.stop() : lenis?.start());

function split(el: HTMLElement): HTMLElement[] {
  if (el.dataset.splitDone) return [...el.querySelectorAll<HTMLElement>(".sc")];
  el.dataset.splitDone = "1";
  const chars: HTMLElement[] = [];
  const walk = (node: Node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        (n.textContent ?? "").split(/(\s+)/).forEach((word) => {
          if (!word) return;
          if (/^\s+$/.test(word)) return frag.append(word);
          const w = document.createElement("span");
          w.className = "sw";
          [...word].forEach((ch) => {
            const c = document.createElement("span");
            c.className = "sc";
            c.textContent = ch;
            w.append(c);
            chars.push(c);
          });
          frag.append(w);
        });
        n.parentNode?.replaceChild(frag, n);
      } else if (n.nodeType === 1 && (n as Element).tagName !== "BR") walk(n);
    });
  };
  walk(el);
  return chars;
}

/** Animate a freshly rendered view. Returns a cleanup. */
export function animateView(root: HTMLElement): () => void {
  if (reduce) return () => {};
  const ctx = gsap.context(() => {
    root.querySelectorAll<HTMLElement>("[data-split]").forEach((el) => {
      const chars = split(el);
      gsap.fromTo(chars, { yPercent: 115, opacity: 0, rotateX: -70, filter: B(8) }, {
        yPercent: 0, opacity: 1, rotateX: 0, filter: "blur(0px)", duration: D(1.1), ease: "expo.out", stagger: fine ? 0.022 : 0.01, delay: Number(el.dataset.delay ?? 0.1),
      });
    });
    root.querySelectorAll<HTMLElement>("[data-fade]").forEach((el, i) =>
      gsap.fromTo(el, { y: 22, opacity: 0, filter: B(10) }, { y: 0, opacity: 1, filter: "blur(0px)", duration: D(1), ease: "power3.out", delay: 0.35 + i * 0.1 }));
    root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) =>
      gsap.fromTo(el, { y: fine ? 50 : 24, opacity: 0, scale: 0.97, filter: B(10) }, {
        y: 0, opacity: 1, scale: 1, filter: "blur(0px)", duration: D(1.1), ease: "power3.out", scrollTrigger: { trigger: el, start: "top 90%", once: true },
      }));
    root.querySelectorAll<HTMLElement>("[data-stagger]").forEach((wrap) =>
      gsap.fromTo(wrap.children, { y: 30, opacity: 0 }, {
        y: 0, opacity: 1, duration: D(0.8), ease: "power3.out", stagger: fine ? 0.08 : 0.04, scrollTrigger: { trigger: wrap, start: "top 90%", once: true },
      }));
    root.querySelectorAll<HTMLElement>("[data-parallax]").forEach((el) =>
      gsap.to(el, { yPercent: Number(el.dataset.parallax) || 12, scale: 1.08, ease: "none", scrollTrigger: { trigger: el, start: "top top", end: "bottom top", scrub: true } }));
    // HUD lines draw themselves
    root.querySelectorAll<SVGGeometryElement>(".hud .draw").forEach((p, i) => {
      const len = p.getTotalLength?.() ?? 600;
      p.style.setProperty("--len", String(len));
      gsap.to(p, { strokeDashoffset: 0, duration: 1.4, ease: "power2.inOut", delay: 0.9 + i * 0.12 });
    });
    root.querySelectorAll<SVGElement>(".hud .pop").forEach((el, i) =>
      gsap.fromTo(el, { opacity: 0, scale: 0.6, transformOrigin: "center" }, { opacity: 1, scale: 1, duration: 0.6, ease: "back.out(2)", delay: 1.4 + i * 0.15 }));
    // count-up numbers
    root.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
      const to = Number(el.dataset.count);
      const fmt = el.dataset.fmt === "inr" ? (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}` : (n: number) => String(Math.round(n));
      const o = { v: 0 };
      gsap.to(o, { v: to, duration: 1.6, ease: "power2.out", onUpdate: () => (el.textContent = fmt(o.v)), scrollTrigger: { trigger: el, start: "top 95%", once: true } });
    });
  }, root);
  // Never leave content invisible if frames are throttled.
  const safety = setTimeout(() => root.querySelectorAll<HTMLElement>(".sc,[data-fade],[data-reveal]").forEach((e) => { if (getComputedStyle(e).opacity === "0") gsap.set(e, { clearProps: "all" }); }), 3500);
  ScrollTrigger.refresh();
  return () => { clearTimeout(safety); ctx.revert(); };
}

/** Delegated pointer effects: cursor spotlight on glass and magnetic primary buttons. */
export function installPointerFX() {
  if (!fine || reduce) return;
  addEventListener("pointermove", (e) => {
    const card = (e.target as Element).closest?.<HTMLElement>(".glass");
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - r.left}px`);
      card.style.setProperty("--my", `${e.clientY - r.top}px`);
    }
    const b = (e.target as Element).closest?.<HTMLElement>(".btn.primary, .btn.amber, .magnet");
    document.querySelectorAll<HTMLElement>(".magnet-on").forEach((m) => {
      if (m !== b) { m.classList.remove("magnet-on"); gsap.to(m, { x: 0, y: 0, duration: 0.6, ease: "elastic.out(1, .4)" }); }
    });
    if (b) {
      b.classList.add("magnet-on");
      const r = b.getBoundingClientRect();
      gsap.to(b, { x: (e.clientX - r.left - r.width / 2) * 0.2, y: (e.clientY - r.top - r.height / 2) * 0.3, duration: 0.3, ease: "power2.out" });
    }
  }, { passive: true });
}
