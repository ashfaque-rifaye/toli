// The earlier Toli screens (desk, car x-ray, tolis, dealer). Loaded lazily with their own CSS so it never touches the Frame Glass app.
import { Route, Routes } from "react-router-dom";
import Shell from "../components/Shell";
import { AgentProvider } from "../agent";
import Home from "../pages/Home";
import Xray from "../pages/Xray";
import Ask from "../pages/Ask";
import Tolis from "../pages/Tolis";
import ToliDetail from "../pages/ToliDetail";
import Dealer from "../pages/Dealer";
import Desk from "../pages/Desk";
import "../styles.css";
import "../v4.css";
import "../v5.css";
import "../desk/desk.css";

export default function LegacyApp() {
  return (
    <AgentProvider>
      <Shell>
        <Routes>
          <Route path="/legacy" element={<Desk />} />
          <Route path="/cars" element={<Home />} />
          <Route path="/xray" element={<Xray />} />
          <Route path="/ask" element={<Ask />} />
          <Route path="/tolis" element={<Tolis />} />
          <Route path="/tolis/:id" element={<ToliDetail />} />
          <Route path="/dealer" element={<Dealer />} />
        </Routes>
      </Shell>
    </AgentProvider>
  );
}
