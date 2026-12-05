import { useEffect, useState } from "react";

/**
 * A real photo of the car (openly licensed, from Wikimedia Commons), never a drawn or generated one.
 * Credits come from /art/cars/credits.json and are shown on the image, as the licences require.
 */
export type Credit = { title: string; author: string; license: string; source: string; note: string };

const KEYS: [RegExp, string][] = [
  [/creta/i, "creta"], [/seltos/i, "seltos"], [/grand vitara/i, "grand-vitara"], [/xuv ?3xo/i, "xuv3xo"], [/brezza/i, "brezza"],
  [/punch/i, "punch-ev"], [/thar/i, "thar-roxx"], [/windsor/i, "windsor-ev"], [/\bcity\b/i, "city"], [/swift/i, "swift"],
  [/innova|hycross/i, "innova-hycross"], [/nexon/i, "nexon-ev"],
];
export const carKey = (model: string) => KEYS.find(([re]) => re.test(model))?.[1];
export const carSrc = (model: string) => { const k = carKey(model); return k ? `/art/cars/${k}.jpg` : ""; };

let creditsP: Promise<Record<string, Credit>> | null = null;
export function useCredit(model: string): Credit | undefined {
  const [c, setC] = useState<Credit>();
  useEffect(() => {
    const k = carKey(model);
    if (!k) return;
    creditsP ??= fetch("/art/cars/credits.json").then((r) => r.json()).catch(() => ({}));
    creditsP.then((all) => setC(all[k]));
  }, [model]);
  return c;
}

export function CreditLine({ c, className = "" }: { c?: Credit; className?: string }) {
  if (!c) return null;
  return (
    <a className={`photo-credit ${className}`} href={c.source} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={c.note || c.title}>
      Photo: {c.author} · {c.license}{c.note ? " · model twin" : ""}
    </a>
  );
}

export default function CarPhoto({ model, alt, className = "" }: { model: string; alt?: string; className?: string }) {
  const src = carSrc(model);
  const c = useCredit(model);
  const [bad, setBad] = useState(false);
  return (
    <div className={`car-photo ${className}`}>
      {src && !bad ? <img src={src} alt={alt ?? model} loading="lazy" onError={() => setBad(true)} /> : <div className="car-photo-none">{model}</div>}
      <CreditLine c={c} />
    </div>
  );
}
