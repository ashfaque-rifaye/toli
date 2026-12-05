// Smooth screen-to-screen flow: internal link clicks run inside a View Transition, so the old screen
// blurs out while the new one blurs in. Browsers without the API just navigate.
import { flushSync } from "react-dom";
import type { NavigateFunction } from "react-router-dom";

export function installFlow(navigate: NavigateFunction) {
  document.documentElement.classList.add("fgReady");
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || a.target || a.hasAttribute("download") || a.origin !== location.origin) return;
    const to = a.pathname + a.search + a.hash;
    if (to === location.pathname + location.search + location.hash) return;
    const start = (document as any).startViewTransition?.bind(document);
    if (!start || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    e.preventDefault();
    start(() => flushSync(() => navigate(to)));
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}

/** Programmatic navigation with the same transition (for buttons that call navigate). */
export function flowTo(navigate: NavigateFunction, to: string) {
  const start = (document as any).startViewTransition?.bind(document);
  if (!start) return navigate(to);
  start(() => flushSync(() => navigate(to)));
}

import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
/** useNavigate, but every move runs through the screen transition. */
export function useFlowNav() {
  const navigate = useNavigate();
  return useCallback((to: string | number, opts?: any) => {
    if (typeof to === "number") return navigate(to);
    const start = (document as any).startViewTransition?.bind(document);
    if (!start) return navigate(to, opts);
    start(() => flushSync(() => navigate(to, opts)));
  }, [navigate]);
}
