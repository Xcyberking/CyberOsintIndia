import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { r2 } from "@/lib/firebase/wallet";
import {
  getPaymentGatewayConfig,
  hashPaymentRef,
  isValidPaymentRef,
  normalizePaymentRef,
  verifyWithFamPayApi
} from "@/lib/payments/gateway";
import { inferTierFromPlanName } from "@/lib/plans";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const decoded = await verifyBearer(request);
    const body = await request.json().catch(() => ({}));
    const orderId = String(body.orderId || "").trim();
    const reference = normalizePaymentRef(body.reference);

    if (!orderId) {
      return NextResponse.json({ ok: false, status: "failed", error: "Payment order ID is missing. Generate a new QR code." }, { status: 400 });
    }
    if (!isValidPaymentRef(reference)) {
      return NextResponse.json({ ok: false, status: "failed", error: "Enter a valid UTR or Transaction ID (minimum 3 characters)." }, { status: 400 });
    }

    const db = adminDb();
    const orderRef = db.collection("payment_orders").doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return NextResponse.json({ ok: false, status: "failed", error: "Payment session not found. Generate a new QR code." }, { status: 404 });
    }

    const order = orderSnap.data()!;
    if (order.user_id !== decoded.uid) {
      return NextResponse.json({ ok: false, status: "failed", error: "This payment session does not belong to your account." }, { status: 403 });
    }
    if (order.status === "approved") {
      return NextResponse.json({ ok: false, status: "already_used", error: "Already Used! This payment session has already been verified and activated." }, { status: 409 });
    }
    if (order.status !== "pending") {
      return NextResponse.json({ ok: false, status: "failed", error: "This QR code is no longer active. Generate a new QR code." }, { status: 410 });
    }

    const nowMs = Date.now();
    if (nowMs > Number(order.expires_at || 0)) {
      await orderRef.update({ status: "expired", updated_at: new Date(nowMs).toISOString() }).catch(() => {});
      return NextResponse.json({ ok: false, status: "failed", error: "QR code expired! Please generate a new QR code to complete payment." }, { status: 410 });
    }

    const offerId = order.offer_id ? String(order.offer_id) : "";
    const usedOfferRef = offerId ? db.collection("used_offers").doc(`${decoded.uid}_${offerId}`) : null;
    if (usedOfferRef) {
      const usedOfferSnap = await usedOfferRef.get();
      if (usedOfferSnap.exists) {
        return NextResponse.json({ ok: false, status: "already_used", error: "Already Used! You have already claimed this one-time offer." }, { status: 409 });
      }
    }

    const submittedHash = hashPaymentRef(reference);
    const existingPreCheck = await db.collection("used_payment_refs").doc(submittedHash).get();
    if (existingPreCheck.exists) {
      return NextResponse.json({ ok: false, status: "already_used", error: "Already Used! This UTR / Transaction ID has already been used for another activation." }, { status: 409 });
    }

    const gateway = await getPaymentGatewayConfig(db);
    if (!gateway.enabled) {
      return NextResponse.json({ ok: false, status: "failed", error: "Payment verification gateway is currently disabled." }, { status: 503 });
    }

    const verifyResult = await verifyWithFamPayApi(gateway.verify_api_url, reference);
    if (!verifyResult.found) {
      return NextResponse.json({ ok: false, status: "failed", error: verifyResult.reason }, { status: 404 });
    }

    const { match } = verifyResult;

    const uniqueRefs = Array.from(
      new Set([reference, match.utr, match.txn_id].map(v => v.trim().toUpperCase()).filter(Boolean))
    );
    const refEntries = uniqueRefs.map(value => ({
      value,
      ref: db.collection("used_payment_refs").doc(hashPaymentRef(value))
    }));

    const preRefSnaps = await Promise.all(refEntries.map(entry => entry.ref.get()));
    if (preRefSnaps.some(snap => snap.exists)) {
      return NextResponse.json({ ok: false, status: "already_used", error: "Already Used! This payment (UTR / Transaction ID) has already been used once." }, { status: 409 });
    }

    const expectedAmount = r2(Number(order.amount_inr || 0));
    const paidAmount = r2(match.money);
    if (Math.abs(paidAmount - expectedAmount) > 0.01) {
      return NextResponse.json({
        ok: false,
        status: "failed",
        error: `Amount mismatch! Paid ₹${paidAmount.toFixed(2)}, but required amount is ₹${expectedAmount.toFixed(2)}.`
      }, { status: 422 });
    }

    const profileRef = db.collection("profiles").doc(decoded.uid);
    const paymentRecordRef = db.collection("payment_records").doc(orderId);

    let activationSummary: {
      plan_name: string;
      plan_tier: string;
      plan_expires_at: string;
      wallet_balance: number;
      bonus_added: number;
      offer_id: string | null;
    } | null = null;

    await db.runTransaction(async tx => {
      const reads = [
        tx.get(orderRef),
        tx.get(profileRef),
        ...(usedOfferRef ? [tx.get(usedOfferRef)] : []),
        ...refEntries.map(entry => tx.get(entry.ref))
      ];
      const snaps = await Promise.all(reads);
      const freshOrderSnap = snaps[0];
      const profileSnap = snaps[1];
      const usedOfferSnap = usedOfferRef ? snaps[2] : null;
      const usedSnaps = snaps.slice(usedOfferRef ? 3 : 2);

      if (!freshOrderSnap.exists) throw new Error("Payment session not found.");
      const freshOrder = freshOrderSnap.data()!;
      if (freshOrder.status !== "pending") throw new Error("Already Used! This payment session has already been processed.");
      if (Date.now() > Number(freshOrder.expires_at || 0)) {
        tx.update(orderRef, { status: "expired", updated_at: new Date().toISOString() });
        throw new Error("QR code expired! Please generate a new QR code.");
      }
      if (!profileSnap.exists || profileSnap.data()?.status !== "active") {
        throw new Error("Your account is not active.");
      }
      if (usedOfferSnap && usedOfferSnap.exists) {
        throw new Error("Already Used! You have already claimed this one-time offer.");
      }
      if (usedSnaps.some(snap => snap.exists)) {
        throw new Error("Already Used! This UTR / Transaction ID has already been used once.");
      }

      const nowIso = new Date().toISOString();
      const profileData = profileSnap.data()!;
      const durationDays = Math.max(1, Math.round(Number(freshOrder.duration_days || 30)));
      const bonus = r2(Math.max(0, Number(freshOrder.credits || 0)));
      const planName = String(freshOrder.plan_name || "Plan");
      const planTier = inferTierFromPlanName(planName, freshOrder.plan_tier);

      const currentExpiryMs = profileData.plan_expires_at ? new Date(String(profileData.plan_expires_at)).getTime() : 0;
      const baseMs = profileData.plan_name === planName && currentExpiryMs > Date.now() ? currentExpiryMs : Date.now();
      const newExpiryIso = new Date(baseMs + durationDays * 86400000).toISOString();
      const nextWallet = r2(Number(profileData.wallet_balance || 0) + bonus);

      for (const entry of refEntries) {
        tx.create(entry.ref, {
          ref_value: entry.value,
          user_id: decoded.uid,
          order_id: orderId,
          plan_id: freshOrder.plan_id || null,
          offer_id: offerId || null,
          amount_inr: paidAmount,
          created_at: nowIso
        });
      }

      if (usedOfferRef) {
        tx.create(usedOfferRef, {
          user_id: decoded.uid,
          offer_id: offerId,
          order_id: orderId,
          plan_name: planName,
          amount_inr: paidAmount,
          claimed_at: nowIso
        });
      }

      tx.update(profileRef, {
        plan_name: planName,
        plan_tier: planTier,
        plan_expires_at: newExpiryIso,
        wallet_balance: nextWallet,
        updated_at: nowIso
      });

      if (bonus > 0) {
        const ledgerRef = db.collection("wallet_transactions").doc();
        tx.set(ledgerRef, {
          id: ledgerRef.id,
          user_id: decoded.uid,
          amount_inr: bonus,
          balance_after: nextWallet,
          transaction_type: "bonus",
          description: `Plan bonus: ${planName}`,
          payment_id: orderId,
          created_at: nowIso
        });
      }

      tx.update(orderRef, {
        status: "approved",
        verified_utr: match.utr || reference,
        verified_txn_id: match.txn_id || null,
        payer_name: match.name || null,
        paid_amount_inr: paidAmount,
        payment_date: [match.date, match.time].filter(Boolean).join(" "),
        matched_param: match.matchedParam,
        verified_at: nowIso,
        updated_at: nowIso
      });

      tx.set(paymentRecordRef, {
        id: orderId,
        user_id: decoded.uid,
        plan_id: freshOrder.plan_id || null,
        offer_id: offerId || null,
        provider: "fampay_auto",
        provider_reference: match.utr || reference,
        txn_id: match.txn_id || null,
        payer_name: match.name || null,
        amount_inr: paidAmount,
        status: "approved",
        payment_type: offerId ? "offer" : "plan",
        user_note: `${offerId ? "Offer" : "Plan"}: ${planName} (${durationDays} days)`,
        admin_note: "Auto-verified via FamPay API (?id=)",
        created_at: nowIso,
        reviewed_at: nowIso
      });

      activationSummary = {
        plan_name: planName,
        plan_tier: planTier,
        plan_expires_at: newExpiryIso,
        wallet_balance: nextWallet,
        bonus_added: bonus,
        offer_id: offerId || null
      };
    });

    return NextResponse.json({
      ok: true,
      status: "success",
      ...activationSummary!,
      utr: match.utr || reference,
      txn_id: match.txn_id || "",
      payer_name: match.name || "",
      amount_inr: paidAmount
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Payment verification failed.";
    const isAlready = /already used|already been used|already been processed|already claimed/i.test(message);
    const status = isAlready ? 409
      : /expired/i.test(message) ? 410
      : /Verify your email|Sign in|not active/i.test(message) ? 403
      : 400;
    return NextResponse.json({
      ok: false,
      status: isAlready ? "already_used" : "failed",
      error: message
    }, { status });
  }
}
