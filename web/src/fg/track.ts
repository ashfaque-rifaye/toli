// Visit tracking for the audit screen: an anonymous visitor id (kept in this browser), a session id (new after
// 30 minutes idle), a "view" when a screen opens and a "leave" with the time spent when it closes. Every /api call
// carries the ids so the server can tie actions to the visitor. Nothing goes anywhere but Toli's own server.
const VKEY = "toli-vid", SKEY = "toli-sid", TKEY = "toli-sid-at", IDLE = 30 * 60 * 1000;

const rid = () => (crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/-/g, "").slice(0, 20);
function store(s: Storage, k: string, v?: string) { try { if (v === undefined) return s.getItem(k); s.setItem(k, v); } catch { /* private mode */ } return v ?? null; }

export function visitorId() {
  return store(localStorage, VKEY) || (store(localStorage, VKEY, rid()) as string);
}
export function sessionId() {
  const last = Number(store(localStorage, TKEY) || 0);
  let sid = store(sessionStorage, SKEY);
  if (!sid || Date.now() - last > IDLE) sid = store(sessionStorage, SKEY, rid()) as string;
  store(localStorage, TKEY, String(Date.now()));
  return sid;
}

type Ev = { kind: "view" | "leave" | "identify"; path: string; ms?: number; ref?: string; phone?: string; role?: string; business?: string };
function send(e: Ev, beacon = false) {
  const body = JSON.stringify({
    ...e, vid: visitorId(), sid: sessionId(), lang: navigator.language, tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: `${screen.width}x${screen.height}`, theme: localStorage.getItem("toli-theme") || "light",
  });
  if (beacon && navigator.sendBeacon) { navigator.sendBeacon("/api/audit/event", new Blob([body], { type: "application/json" })); return; }
  fetch("/api/audit/event", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
}

let cur: { path: string; at: number } | null = null;
let firstView = true;

/** Call on every route change. */
export function trackView(path: string) {
  if (cur?.path === path) return;
  if (cur) send({ kind: "leave", path: cur.path, ms: Date.now() - cur.at });
  cur = { path, at: Date.now() };
  send({ kind: "view", path, ref: firstView ? document.referrer : "" });
  firstView = false;
}

/** The visitor told us who they are (demo sign-in and onboarding). The server masks the phone number. */
export const identify = (p: { phone?: string; role?: string; business?: string }) => send({ kind: "identify", path: location.pathname, ...p });

let installed = false;
/** Tag every same-origin /api request with the visitor and session, and send a "leave" when the tab is hidden. */
export function installTracking() {
  if (installed) return;
  installed = true;
  const orig = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("/api/") || url.startsWith(location.origin + "/api/")) {
      const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      h.set("x-toli-visitor", visitorId());
      h.set("x-toli-session", sessionId());
      return orig(input, { ...init, headers: h });
    }
    return orig(input, init);
  };
  window.addEventListener("pagehide", () => { if (cur && document.visibilityState !== "hidden") send({ kind: "leave", path: cur.path, ms: Date.now() - cur.at }, true); });
  document.addEventListener("visibilitychange", () => {
    if (!cur) return;
    if (document.visibilityState === "hidden") { send({ kind: "leave", path: cur.path, ms: Date.now() - cur.at }, true); cur = { ...cur, at: Date.now() }; }
    else cur = { ...cur, at: Date.now() };
  });
}
