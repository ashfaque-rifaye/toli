import { useEffect, useRef, useState } from "react";

/**
 * Google Pay API for web, TEST environment: no real money moves. Returns Google's PaymentData
 * (a test token) to `onPaid`. Production: environment "PRODUCTION", a registered merchant ID,
 * and the real PSP gateway (e.g. Razorpay/Stripe) instead of "example".
 */
declare global {
  interface Window {
    google?: any;
  }
}

const BASE = { apiVersion: 2, apiVersionMinor: 0 };
const CARD = {
  type: "CARD",
  parameters: { allowedAuthMethods: ["PAN_ONLY", "CRYPTOGRAM_3DS"], allowedCardNetworks: ["VISA", "MASTERCARD", "AMEX", "DISCOVER", "JCB"] },
  tokenizationSpecification: { type: "PAYMENT_GATEWAY", parameters: { gateway: "example", gatewayMerchantId: "exampleGatewayMerchantId" } },
};

let loader: Promise<void> | null = null;
function loadPayJs() {
  if (window.google?.payments?.api) return Promise.resolve();
  loader ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://pay.google.com/gp/p/js/pay.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Google Pay could not load"));
    document.head.appendChild(s);
  });
  return loader;
}

export default function GooglePayButton({ amount, label, onPaid, onError }: { amount: number; label: string; onPaid: (data: unknown) => void; onError?: (msg: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading");
  const cb = useRef({ onPaid, onError });
  cb.current = { onPaid, onError };

  useEffect(() => {
    let cancelled = false;
    loadPayJs()
      .then(async () => {
        const client = new window.google.payments.api.PaymentsClient({ environment: "TEST" });
        const ready = await client.isReadyToPay({ ...BASE, allowedPaymentMethods: [{ type: CARD.type, parameters: CARD.parameters }] });
        if (cancelled) return;
        if (!ready.result) return setState("unavailable");
        const btn = client.createButton({
          buttonColor: "white",
          buttonType: "pay",
          buttonSizeMode: "fill",
          buttonRadius: 999,
          onClick: async () => {
            try {
              const data = await client.loadPaymentData({
                ...BASE,
                allowedPaymentMethods: [CARD],
                transactionInfo: { totalPriceStatus: "FINAL", totalPriceLabel: label, totalPrice: amount.toFixed(2), currencyCode: "INR", countryCode: "IN" },
                merchantInfo: { merchantName: "Toli (demo)" },
              });
              cb.current.onPaid(data);
            } catch (e: any) {
              if (e?.statusCode !== "CANCELED") cb.current.onError?.(e?.statusMessage || "Google Pay failed");
            }
          },
        });
        host.current?.replaceChildren(btn);
        setState("ready");
      })
      .catch(() => !cancelled && setState("unavailable"));
    return () => {
      cancelled = true;
    };
  }, [amount, label]);

  return (
    <div className="gpay">
      <div ref={host} className="gpay-host" style={{ display: state === "ready" ? "block" : "none" }} />
      {state === "loading" && <div className="skeleton" style={{ height: 48, borderRadius: 999 }} />}
      {state === "unavailable" && <div className="tiny muted">Google Pay isn't available in this browser. Try Chrome.</div>}
      <div className="tiny faint" style={{ marginTop: 6 }}>Google Pay TEST mode · no real money moves</div>
    </div>
  );
}
