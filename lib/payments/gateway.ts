import "server-only";
import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";

export type PaymentGatewayConfig = {
  enabled: boolean;
  upi_id: string;
  payee_name: string;
  qr_expiry_minutes: number;
  verify_api_url: string;
};

export const DEFAULT_PAYMENT_GATEWAY: PaymentGatewayConfig = {
  enabled: true,
  upi_id: "anandnothing@fam",
  payee_name: "CyberX OSINT",
  qr_expiry_minutes: 5,
  verify_api_url: "https://famgetway.cyberkingapi.workers.dev/api/fampay"
};

export function hashPaymentRef(value: string): string {
  return createHash("sha256").update(value.trim().toUpperCase()).digest("hex");
}

export function normalizePaymentRef(value: unknown): string {
  return String(value || "").trim().replace(/\s+/g, "");
}

export function isValidPaymentRef(value: string): boolean {
  return /^[a-zA-Z0-9._\-/:]{3,100}$/.test(value);
}

export function isValidUpiId(value: string): boolean {
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/.test(value.trim());
}

export function safeVerifyApiBase(raw: string): string {
  const clean = raw.trim().replace(/\?.*$/, "").replace(/\/+$/, "");
  if (!/^https:\/\//i.test(clean)) {
    throw new Error("Verification API URL must start with https://");
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error("Enter a valid HTTPS verification API URL.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    (parsed.port && parsed.port !== "443") ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === "169.254.169.254"
  ) {
    throw new Error("Verification API URL cannot target private or local addresses.");
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}

export async function getPaymentGatewayConfig(db: Firestore): Promise<PaymentGatewayConfig> {
  const snap = await db.collection("admin_settings").doc("payment_gateway").get();
  const data = snap.data() || {};
  const expiryRaw = Number(data.qr_expiry_minutes);
  const qr_expiry_minutes = Number.isFinite(expiryRaw) && expiryRaw >= 1 && expiryRaw <= 60
    ? Math.round(expiryRaw)
    : DEFAULT_PAYMENT_GATEWAY.qr_expiry_minutes;
  const upiRaw = String(data.upi_id || "").trim();
  const apiRaw = String(data.verify_api_url || "").trim();
  return {
    enabled: data.enabled === undefined ? DEFAULT_PAYMENT_GATEWAY.enabled : Boolean(data.enabled),
    upi_id: isValidUpiId(upiRaw) ? upiRaw : DEFAULT_PAYMENT_GATEWAY.upi_id,
    payee_name: String(data.payee_name || DEFAULT_PAYMENT_GATEWAY.payee_name).trim().slice(0, 60) || DEFAULT_PAYMENT_GATEWAY.payee_name,
    qr_expiry_minutes,
    verify_api_url: apiRaw ? safeVerifyApiBase(apiRaw) : DEFAULT_PAYMENT_GATEWAY.verify_api_url
  };
}

export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amountInr: number;
  note: string;
  orderId: string;
}): string {
  const amount = (Math.round(params.amountInr * 100) / 100).toFixed(2);
  const query = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName,
    am: amount,
    cu: "INR",
    tn: params.note.slice(0, 50),
    tr: params.orderId.slice(0, 35)
  });
  return "upi://pay?" + query.toString();
}

export type VerifiedFamPayMatch = {
  money: number;
  name: string;
  txn_id: string;
  utr: string;
  date: string;
  time: string;
  payment: string;
  matchedParam: "id";
};

type FamPayResultItem = {
  date?: unknown;
  time?: unknown;
  money?: unknown;
  name?: unknown;
  txn_id?: unknown;
  utr?: unknown;
  payment?: unknown;
};

type FamPayResponse = {
  query?: unknown;
  found?: unknown;
  results?: unknown;
};

function parseMoney(value: unknown): number {
  const cleaned = String(value ?? "").replace(/[^0-9.]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

export async function verifyWithFamPayApi(
  baseUrl: string,
  reference: string
): Promise<{ found: true; match: VerifiedFamPayMatch } | { found: false; reason: string }> {
  const safeBase = safeVerifyApiBase(baseUrl);
  const cleanRef = normalizePaymentRef(reference);
  const normalizedTarget = cleanRef.toUpperCase();
  const url = `${safeBase}?id=${encodeURIComponent(cleanRef)}`;

  try {
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "User-Agent": "CyberX-OSINT-PaymentVerifier/1.0"
      },
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      return { found: false, reason: `Payment check failed (gateway HTTP ${response.status}). Please try again.` };
    }

    const data = (await response.json().catch(() => null)) as FamPayResponse | null;
    if (!data || typeof data !== "object") {
      return { found: false, reason: "Payment verification gateway returned an invalid response." };
    }

    if (data.found !== true || !Array.isArray(data.results) || data.results.length === 0) {
      return { found: false, reason: "Payment failed or not found! Check your UTR / Transaction ID and try again." };
    }

    const items = data.results as FamPayResultItem[];
    const matchingItems = items.filter(item => {
      if (!item || typeof item !== "object") return false;
      const utrVal = normalizePaymentRef(item.utr).toUpperCase();
      const txnVal = normalizePaymentRef(item.txn_id).toUpperCase();
      const queryVal = normalizePaymentRef(data.query).toUpperCase();
      return utrVal === normalizedTarget || txnVal === normalizedTarget || queryVal === normalizedTarget;
    });

    const candidates = matchingItems.length > 0 ? matchingItems : items;
    const successItem = candidates.find(item => String(item?.payment || "").trim().toLowerCase() === "success");

    if (!successItem) {
      const statusLabel = String(candidates[0]?.payment || "Failed").trim();
      return { found: false, reason: `Payment Failed! Status returned by gateway: ${statusLabel}.` };
    }

    const paid = parseMoney(successItem.money);
    if (!Number.isFinite(paid) || paid <= 0) {
      return { found: false, reason: "Payment amount returned by gateway is invalid." };
    }

    return {
      found: true,
      match: {
        money: paid,
        name: String(successItem.name || "").trim(),
        txn_id: normalizePaymentRef(successItem.txn_id),
        utr: normalizePaymentRef(successItem.utr),
        date: String(successItem.date || "").trim(),
        time: String(successItem.time || "").trim(),
        payment: String(successItem.payment || "Success").trim(),
        matchedParam: "id"
      }
    };
  } catch (err) {
    const isTimeout = err instanceof Error && /timeout|abort/i.test(err.name + " " + err.message);
    return {
      found: false,
      reason: isTimeout
        ? "Payment gateway timed out. Please wait a few seconds and try again."
        : (err instanceof Error ? err.message : "Could not reach payment verification gateway.")
    };
  }
}
