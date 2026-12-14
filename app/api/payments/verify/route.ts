import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";

export const runtime = "nodejs";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
const round2 = (value: number) => Math.round(value * 100) / 100;
type GatewayResult = { utr?: unknown; payment?: unknown; money?: unknown; txn_id?: unknown; name?: unknown; date?: unknown; time?: unknown };
type GatewayPayload = { found?: unknown; query?: unknown; results?: GatewayResult[] };

export async function POST(request: Request) {
  try {
    const user = await verifyBearer(request);
    const body = await request.json().catch(() => ({}));
    const paymentId = String(body.paymentId || "").trim();
    const utr = String(body.utr || "").trim();
    if (!paymentId || paymentId.length > 120 || !/^[a-zA-Z0-9-]{6,80}$/.test(utr)) {
      return json({ error: "Enter a valid payment order and UTR." }, 400);
    }

    const db = adminDb();
    const paymentRef = db.collection("payment_records").doc(paymentId);
    const paymentSnap = await paymentRef.get();
    if (!paymentSnap.exists || paymentSnap.data()?.user_id !== user.uid) {
      return json({ error: "Payment order not found." }, 404);
    }
    const payment = paymentSnap.data()!;
    if (payment.status === "approved" && payment.provider_reference === utr) {
      return json({ success: true, alreadyApproved: true, amount: payment.amount_inr });
    }
    if (payment.status !== "pending" || payment.payment_type !== "wallet") {
      return json({ error: "This payment order is not awaiting verification." }, 409);
    }

    const base = (process.env.FAMGETWAY_BASE_URL || "https://famgetway-nine.vercel.app").replace(/\/$/, "");
    const verifyUrl = new URL(base + "/api/fampay");
    verifyUrl.searchParams.set("utr", utr);
    const upstream = await fetch(verifyUrl.toString(), {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
      headers: { Accept: "application/json" }
    });
    const payload = await upstream.json().catch(() => null) as GatewayPayload | null;
    if (!upstream.ok || !payload || payload.found !== true || !Array.isArray(payload.results)) {
      return json({ error: "Payment not found by the verification service. No wallet credit was added." }, 422);
    }

    const match = payload.results.find(item =>
      String(item.utr || "").trim() === utr &&
      String(item.payment || "").trim().toLowerCase() === "success"
    );
    if (!match) {
      return json({ error: "No successful transaction matches this UTR." }, 422);
    }

    const received = round2(Number(match.money));
    const expected = round2(Number(payment.amount_inr));
    if (!Number.isFinite(received) || received !== expected) {
      return json({ error: "Payment amount does not match this order. No wallet credit was added.", expectedAmount: expected, receivedAmount: Number.isFinite(received) ? received : null }, 422);
    }

    const utrKey = createHash("sha256").update(utr).digest("hex");
    const utrRef = db.collection("verified_upi_utrs").doc(utrKey);
    const profileRef = db.collection("profiles").doc(user.uid);
    let balance = 0;
    let credited = false;

    await db.runTransaction(async tx => {
      const [currentPayment, profileSnap, usedUtr, promoSnap] = await Promise.all([
        tx.get(paymentRef), tx.get(profileRef), tx.get(utrRef),
        tx.get(db.collection("admin_settings").doc("wallet_deposit_bonus"))
      ]);
      if (!currentPayment.exists || currentPayment.data()?.user_id !== user.uid) throw new Error("Payment order not found.");
      const current = currentPayment.data()!;
      if (current.status === "approved" && current.provider_reference === utr) {
        balance = round2(Number(profileSnap.data()?.wallet_balance || 0));
        return;
      }
      if (current.status !== "pending") throw new Error("This payment order has already been processed.");
      if (usedUtr.exists) throw new Error("This UTR has already been used for another payment.");
      if (!profileSnap.exists || profileSnap.data()?.status !== "active") throw new Error("Account is not active.");

      const before = round2(Number(profileSnap.data()?.wallet_balance || 0));
      const promo = promoSnap.data() || {};
      const minimum = Number(promo.minimum_inr || 100);
      const percent = Number(promo.percent || 0);
      const bonus = promo.enabled === true && expected >= minimum ? round2(expected * percent / 100) : 0;
      balance = round2(before + expected + bonus);
      if (!Number.isFinite(balance) || balance < 0 || balance > 100000000) throw new Error("Wallet balance limit reached.");

      const now = new Date().toISOString();
      tx.update(profileRef, { wallet_balance: balance, updated_at: now });
      tx.create(utrRef, {
        utr,
        payment_id: paymentId,
        user_id: user.uid,
        txn_id: String(match.txn_id || ""),
        amount_inr: received,
        verified_at: now,
        provider: "famgetway"
      });
      tx.update(paymentRef, {
        provider: "famgetway",
        provider_reference: utr,
        provider_transaction_id: String(match.txn_id || ""),
        provider_payer_name: String(match.name || ""),
        status: "approved",
        bonus_inr: bonus,
        credited_total_inr: expected + bonus,
        admin_note: "Automatically verified by FamGetway.",
        reviewed_at: now,
        reviewed_by: "famgetway-auto"
      });
      const ledger = db.collection("wallet_transactions").doc();
      tx.create(ledger, {
        id: ledger.id,
        user_id: user.uid,
        amount_inr: expected,
        balance_after: round2(before + expected),
        transaction_type: "deposit",
        description: "UPI wallet deposit verified automatically",
        created_at: now,
        payment_id: paymentId
      });
      if (bonus > 0) {
        const bonusLedger = db.collection("wallet_transactions").doc();
        tx.create(bonusLedger, {
          id: bonusLedger.id,
          user_id: user.uid,
          amount_inr: bonus,
          balance_after: balance,
          transaction_type: "bonus",
          description: "Wallet deposit offer (" + percent + "%)",
          created_at: now,
          payment_id: paymentId
        });
      }
      credited = true;
    });

    return json({ success: true, credited, amount: received, bonus: round2(balance - Number(payment.amount_inr) - Number((await profileRef.get()).data()?.wallet_balance || 0) + Number((await profileRef.get()).data()?.wallet_balance || 0)), balance, utr, transactionId: String(match.txn_id || "") });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Payment verification failed.";
    return json({ error: message }, 400);
  }
}
