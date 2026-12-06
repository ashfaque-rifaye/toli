// Toli app: Frame Glass journey screens (website, sign-in, buyer, seller, AI, ops) on the live Toli Desk.
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { installFlow } from "./fg/flow";
import { installTracking, trackView } from "./fg/track";
import { FgProvider, useSession, type Role } from "./fg/store";
import { Agents, Code, How, Landing, Onboard, Pricing, Sellers, SignIn } from "./fg/pages/Site";
import { ReviewOnboard, TalkOnboard } from "./fg/pages/TalkOnboard";
import { SellerGate, SellReview, SellTalk } from "./fg/pages/SellOnboard";
import { Approve, Calls, Home, Insights, LiveCall, Match, Need, Offers, Paid, Pay, PoolDetail, Problem, Proof, Track } from "./fg/pages/Buyer";
import { Dispatch, Payouts, SellerHome, SellerRequest } from "./fg/pages/Seller";
import { Agent, Ops, Pools, Prices, Rules } from "./fg/pages/AI";
import { Architecture } from "./fg/pages/Architecture";
import { Audit } from "./fg/pages/Audit";
import { Team } from "./fg/pages/Team";
import { Splash } from "./fg/Splash";
import { Guide } from "./fg/Guide";

const LegacyApp = lazy(() => import("./legacy/LegacyApp"));
const LEGACY = ["/legacy", "/cars", "/xray", "/ask", "/tolis", "/dealer"];

function ScrollTop() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => installFlow(navigate), [navigate]);
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }); }, [pathname]);
  return null;
}

/** Buyer pages need a buyer sign-in, seller pages a seller sign-in; signed-out visitors go to the right sign-in. */
function RequireSignIn({ role, children }: { role: Role; children: ReactNode }) {
  const sess = useSession();
  const { pathname } = useLocation();
  return sess[role] ? <>{children}</> : <Navigate to={role === "seller" ? "/sell" : "/signin"} replace state={{ next: pathname }} />;
}
const B = (el: ReactNode) => <RequireSignIn role="buyer">{el}</RequireSignIn>;
const S = (el: ReactNode) => <RequireSignIn role="seller">{el}</RequireSignIn>;

export default function App() {
  const { pathname } = useLocation();
  useEffect(() => { installTracking(); trackView(pathname); }, [pathname]);
  if (LEGACY.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return <Suspense fallback={null}><LegacyApp /></Suspense>;
  }
  return (
    <FgProvider>
      <Splash />
      <Guide />
      <ScrollTop />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/how" element={<How />} />
        <Route path="/sellers" element={<Sellers />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/agents" element={<Agents />} />
        <Route path="/signin" element={<SignIn />} />
        <Route path="/start/code" element={<Code />} />
        <Route path="/start/talk" element={B(<TalkOnboard />)} />
        <Route path="/start/review" element={B(<ReviewOnboard />)} />
        <Route path="/start/:step" element={<Onboard />} />
        <Route path="/sell" element={<SignIn />} />
        <Route path="/sell/code" element={<Code />} />
        <Route path="/sell/talk" element={S(<SellTalk />)} />
        <Route path="/sell/review" element={S(<SellReview />)} />
        <Route path="/app" element={B(<Home />)} />
        <Route path="/app/need" element={B(<Need />)} />
        <Route path="/app/match" element={B(<Match />)} />
        <Route path="/app/pools" element={B(<Match />)} />
        <Route path="/app/pool" element={B(<PoolDetail />)} />
        <Route path="/app/call" element={B(<LiveCall />)} />
        <Route path="/app/offers" element={B(<Offers />)} />
        <Route path="/app/approve" element={B(<Approve />)} />
        <Route path="/app/pay" element={B(<Pay />)} />
        <Route path="/app/track" element={B(<Track />)} />
        <Route path="/app/proof" element={B(<Proof />)} />
        <Route path="/app/paid" element={B(<Paid />)} />
        <Route path="/app/insights" element={B(<Insights />)} />
        <Route path="/app/calls" element={B(<Calls />)} />
        <Route path="/app/problem" element={B(<Problem />)} />
        <Route path="/seller" element={S(<SellerGate><SellerHome /></SellerGate>)} />
        <Route path="/seller/request" element={S(<SellerGate><SellerRequest /></SellerGate>)} />
        <Route path="/seller/dispatch" element={S(<SellerGate><Dispatch /></SellerGate>)} />
        <Route path="/seller/payouts" element={S(<SellerGate><Payouts /></SellerGate>)} />
        <Route path="/ai" element={<Team />} />
        <Route path="/ai/team" element={<Team />} />
        <Route path="/ai/agent" element={<Agent />} />
        <Route path="/ai/prices" element={<Prices />} />
        <Route path="/ai/pools" element={<Pools />} />
        <Route path="/ai/rules" element={<Rules />} />
        <Route path="/ops" element={<Ops />} />
        <Route path="/ops/audit" element={<Audit />} />
        <Route path="/architecture" element={<Architecture />} />
        <Route path="/ai/architecture" element={<Architecture />} />
        <Route path="*" element={<Landing />} />
      </Routes>
    </FgProvider>
  );
}
