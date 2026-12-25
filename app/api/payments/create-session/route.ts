import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { buildUpiUri, getPaymentGatewayConfig } from "@/lib/payments/gateway";
import { inferTierFromPlanName } from "@/lib/plans";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const decoded = await verifyBearer(request);
    const body = await request.json().catch(() => ({}));
    const planId = String(body.planId || "").trim();
    const offerId = String(body.offerId || "").trim();

    if (!planId && !offerId) {
      return NextResponse.json({ error: "Select a plan or offer first." }, { status: 400 });
    }

    const db = adminDb();
    const [profileSnap, gateway] = await Promise.all([
      db.collection("profiles").doc(decoded.uid).get(),
      getPaymentGatewayConfig(db)
    ]);

    if (!profileSnap.exists || profileSnap.data()?.status !== "active") {
      return NextResponse.json({ error: "Your account is not active." }, { status: 403 });
    }
    if (!gateway.enabled) {
      return NextResponse.json({ error: "Online UPI payment gateway is currently disabled by the administrator." }, { status: 503 });
    }

    let orderType: "plan" | "offer" = "plan";
    let itemTitle = "";
    let amountInr = 0;
    let credits = 0;
    let durationDays = 30;
    let planTier = "paid";
    let resolvedPlanId: string | null = null;
    let resolvedOfferId: string | null = null;

    if (offerId) {
      const [offerSnap, usedSnap] = await Promise.all([
        db.collection("offers").doc(offerId).get(),
        db.collection("used_offers").doc(`${decoded.uid}_${offerId}`).get()
      ]);
      if (!offerSnap.exists || offerSnap.data()?.active === false) {
        return NextResponse.json({ error: "This offer is no longer active." }, { status: 404 });
      }
      if (usedSnap.exists) {
        return NextResponse.json({ error: "You have already claimed this one-time offer." }, { status: 409 });
      }
      const offer = offerSnap.data()!;
      if (offer.expires_at) {
        const expMs = new Date(String(offer.expires_at)).getTime();
        if (!Number.isNaN(expMs) && expMs <= Date.now()) {
          return NextResponse.json({ error: "This offer has expired." }, { status: 410 });
        }
      }
      orderType = "offer";
      resolvedOfferId = offerId;
      resolvedPlanId = offer.plan_id ? String(offer.plan_id) : null;
      itemTitle = String(offer.title || "Special Offer");
      amountInr = Math.round(Number(offer.price_inr || 0) * 100) / 100;
      durationDays = Math.max(1, Math.round(Number(offer.duration_days || 30)));
      planTier = inferTierFromPlanName(itemTitle, offer.tier || "pro");
      if (amountInr <= 0 && resolvedPlanId) {
        const pSnap = await db.collection("premium_plans").doc(resolvedPlanId).get();
        if (pSnap.exists) {
          amountInr = Math.round(Number(pSnap.data()?.price_inr || 0) * 100) / 100;
          if (!offer.duration_days) durationDays = Math.max(1, Math.round(Number(pSnap.data()?.duration_days || 30)));
        }
      }
      if (!Number.isFinite(amountInr) || amountInr <= 0) {
        return NextResponse.json({ error: "This offer does not have a valid price configured." }, { status: 400 });
      }
    } else {
      const planSnap = await db.collection("premium_plans").doc(planId).get();
      if (!planSnap.exists || planSnap.data()?.is_active === false) {
        return NextResponse.json({ error: "Selected plan is unavailable." }, { status: 404 });
      }
      const plan = planSnap.data()!;
      resolvedPlanId = planId;
      itemTitle = String(plan.name || "Plan");
      amountInr = Math.round(Number(plan.price_inr || 0) * 100) / 100;
      credits = Math.max(0, Math.round(Number(plan.credits || 0) * 100) / 100);
      durationDays = Math.max(1, Math.round(Number(plan.duration_days || 30)));
      planTier = inferTierFromPlanName(itemTitle, plan.tier);
      if (!Number.isFinite(amountInr) || amountInr <= 0) {
        return NextResponse.json({ error: "This plan does not have a valid price configured." }, { status: 400 });
      }
    }

    const orderRef = db.collection("payment_orders").doc();
    const nowMs = Date.now();
    const expiresAt = nowMs + gateway.qr_expiry_minutes * 60 * 1000;
    const upiUri = buildUpiUri({
      upiId: gateway.upi_id,
      payeeName: gateway.payee_name,
      amountInr,
      note: orderType === "offer" ? `Offer: ${itemTitle}` : `${itemTitle} Plan`,
      orderId: orderRef.id
    });

    const qrDataUrl = await QRCode.toDataURL(upiUri, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#0b2552", light: "#ffffff" }
    });

    const oldPending = await db
      .collection("payment_orders")
      .where("user_id", "==", decoded.uid)
      .where("status", "==", "pending")
      .limit(10)
      .get();

    const batch = db.batch();
    for (const doc of oldPending.docs) {
      batch.update(doc.ref, { status: "expired", expired_reason: "replaced_by_new_qr", updated_at: new Date(nowMs).toISOString() });
    }
    batch.set(orderRef, {
      id: orderRef.id,
      order_type: orderType,
      user_id: decoded.uid,
      user_email: String(decoded.email || ""),
      plan_id: resolvedPlanId,
      offer_id: resolvedOfferId,
      plan_name: itemTitle,
      plan_tier: planTier,
      amount_inr: amountInr,
      credits,
      duration_days: durationDays,
      upi_id: gateway.upi_id,
      payee_name: gateway.payee_name,
      upi_uri: upiUri,
      status: "pending",
      created_at: new Date(nowMs).toISOString(),
      expires_at: expiresAt,
      expires_at_iso: new Date(expiresAt).toISOString()
    });
    await batch.commit();

    return NextResponse.json({
      ok: true,
      order: {
        id: orderRef.id,
        order_type: orderType,
        plan_id: resolvedPlanId,
        offer_id: resolvedOfferId,
        plan_name: itemTitle,
        plan_tier: planTier,
        amount_inr: amountInr,
        credits,
        duration_days: durationDays,
        upi_id: gateway.upi_id,
        payee_name: gateway.payee_name,
        upi_uri: upiUri,
        qr_data_url: qrDataUrl,
        expires_at: expiresAt,
        expiry_minutes: gateway.qr_expiry_minutes
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not generate payment QR.";
    const status = /Verify your email|Sign in/.test(message) ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
