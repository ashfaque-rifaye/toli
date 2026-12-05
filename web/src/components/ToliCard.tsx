import { useNavigate } from "react-router-dom";
import { ArrowUpRight, CalendarClock, Fuel, Zap } from "lucide-react";
import { SeatStrip } from "./Seats";
import CarPhoto from "./CarPhoto";
import { fmtDate, inr, LANG } from "../api";
import type { Pool } from "../types";

function daysLeft(iso: string) {
  return Math.max(0, Math.round((new Date(iso + "T00:00:00").getTime() - Date.now()) / 86400000));
}

/** Toli card: real car photo, live seat strip, and the money that matters. */
export default function ToliCard({ p, wide = false }: { p: Pool; wide?: boolean }) {
  const nav = useNavigate();
  const need = Math.max(0, p.minMembers - p.committed);
  return (
    <article className={`tcard glass ${wide ? "wide" : ""}`} onClick={() => nav(`/tolis/${encodeURIComponent(p.id)}`)} tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && nav(`/tolis/${encodeURIComponent(p.id)}`)}>
      <div className="tcard-art">
        <CarPhoto model={`${p.brand} ${p.model}`} className="tcard-photo" />
        <div className="tcard-shade" />
        <div className="tcard-top">
          <span className={`chip ${p.ready ? "hud" : "warn"}`}>{p.ready ? "● dealers bidding" : `${need} more to unlock`}</span>
          <span className="chip">{p.city}</span>
        </div>
        <div className="tcard-title">
          <div className="eyebrow">{p.segment || "Toli"}</div>
          <h3>{p.brand} <em>{p.model}</em></h3>
          <div className="tiny muted">{p.variant}</div>
        </div>
        <span className="tcard-go"><ArrowUpRight /></span>
      </div>
      <div className="tcard-body">
        <div className="row between">
          <div>
            <div className="tiny muted">Seats filled</div>
            <div className="tcard-big num">{p.committed}<span className="muted">/{Math.max(p.members, p.minMembers + 2)}</span></div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="tiny muted">Padding you skip</div>
            <div className="tcard-big num amber">{inr(p.savingEstimate)}</div>
          </div>
        </div>
        <SeatStrip committed={p.committed} members={p.members} minMembers={p.minMembers} />
        <div className="row tiny muted" style={{ gap: 12 }}>
          <span className="row" style={{ gap: 4 }}><CalendarClock size={13} /> {daysLeft(p.deliveryBy)} days · by {fmtDate(p.deliveryBy)}</span>
          <span className="row" style={{ gap: 4 }}>{p.fuel === "electric" ? <Zap size={13} /> : <Fuel size={13} />} {p.fuel}</span>
          <span>{p.languages.slice(0, 3).map((l) => LANG[l] ?? l).join(" · ")}</span>
        </div>
      </div>
    </article>
  );
}
