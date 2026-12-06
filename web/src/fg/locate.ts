// Where the person is using Toli: the phone's location, matched to the nearest market area from a small built-in table.
// Nothing is sent anywhere: the coordinates stay on the device and only the area name is kept (in the profile).
import { useEffect, useState } from "react";

const PLACES: [string, string, number, number][] = [
  ["Sowcarpet", "Chennai", 13.0937, 80.2786], ["George Town", "Chennai", 13.095, 80.287], ["Parrys", "Chennai", 13.0897, 80.2898],
  ["Anna Nagar", "Chennai", 13.085, 80.2101], ["T. Nagar", "Chennai", 13.0418, 80.2341], ["Velachery", "Chennai", 12.9815, 80.218],
  ["Guindy", "Chennai", 13.0067, 80.2206], ["Thoraipakkam, OMR", "Chennai", 12.9416, 80.2362], ["Adyar", "Chennai", 13.0012, 80.2565],
  ["Mylapore", "Chennai", 13.0368, 80.2676], ["Koyambedu", "Chennai", 13.0694, 80.1948], ["Triplicane", "Chennai", 13.0588, 80.2756],
  ["Egmore", "Chennai", 13.0732, 80.2609], ["Kilpauk", "Chennai", 13.0827, 80.2425], ["Tambaram", "Chennai", 12.9249, 80.1],
  ["Porur", "Chennai", 13.0382, 80.1565], ["Chromepet", "Chennai", 12.9516, 80.1462], ["Perambur", "Chennai", 13.121, 80.2329],
  ["Vadapalani", "Chennai", 13.05, 80.2121], ["Nungambakkam", "Chennai", 13.0569, 80.2425], ["Saidapet", "Chennai", 13.0213, 80.2231],
  ["Koramangala", "Bengaluru", 12.9352, 77.6245], ["KR Market", "Bengaluru", 12.9634, 77.5776], ["Dadar", "Mumbai", 19.0178, 72.8478],
  ["Vashi APMC", "Navi Mumbai", 19.0771, 72.9986], ["Chandni Chowk", "Delhi", 28.6506, 77.2303], ["Azadpur Mandi", "Delhi", 28.7076, 77.1755],
  ["Begum Bazaar", "Hyderabad", 17.378, 78.474], ["Ernakulam", "Kochi", 9.9816, 76.2999], ["Market Yard", "Pune", 18.4884, 73.8687],
  ["Burrabazar", "Kolkata", 22.5807, 88.3536],
];

export type Place = { area: string; city: string; km: number };

/** Nearest known market area to a point (haversine), or null if nothing is within 40 km. */
export function nearest(lat: number, lon: number): Place | null {
  const r = (d: number) => (d * Math.PI) / 180;
  let best: Place | null = null;
  for (const [area, city, la, lo] of PLACES) {
    const a = Math.sin(r(la - lat) / 2) ** 2 + Math.cos(r(lat)) * Math.cos(r(la)) * Math.sin(r(lo - lon) / 2) ** 2;
    const km = 12742 * Math.asin(Math.sqrt(a));
    if (!best || km < best.km) best = { area, city, km: Math.round(km * 10) / 10 };
  }
  return best && best.km < 40 ? best : null;
}

const KEY = "toli-place";
export const savedPlace = (): Place | null => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };

/** Ask the phone once; remember the area. Returns the place (or null) and whether we are still asking. */
export function locate(): Promise<Place | null> {
  return new Promise((res) => {
    if (!("geolocation" in navigator)) return res(null);
    navigator.geolocation.getCurrentPosition(
      (p) => { const n = nearest(p.coords.latitude, p.coords.longitude); if (n) { localStorage.setItem(KEY, JSON.stringify(n)); window.dispatchEvent(new Event("toli-place")); } res(n); },
      () => res(null), { enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60 * 1000 });
  });
}

export function usePlace(): [Place | null, boolean, () => void] {
  const [place, setPlace] = useState<Place | null>(savedPlace);
  const [busy, setBusy] = useState(false);
  const run = () => { setBusy(true); locate().then((p) => { if (p) setPlace(p); setBusy(false); }); };
  useEffect(() => {
    const on = () => setPlace(savedPlace());
    window.addEventListener("toli-place", on);
    if (!savedPlace()) run();
    return () => window.removeEventListener("toli-place", on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return [place, busy, run];
}

export const placeLabel = (p: Place | null) => (p ? `${p.area}, ${p.city}` : "");
