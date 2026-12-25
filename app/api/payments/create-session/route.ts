import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { buildUpiUri, getPaymentGatewayConfig } from "@/lib/payments/gateway";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const decoded = await verifyBearer(request);
    const body = await request.json().catch(() => ({}));
    const planId = String(body.planId || "").trim();
    if (!planId) {
      return NextResponse.json({ error: "Select a plan first." }, { status: 400 });
    }

    const db = adminDb();
    const [profileSnap, planSnap, gateway] = await Promise.all([
      db.collection("profiles").doc(decoded.uid).get(),
      db.collection("premium_plans").doc(planId).get(),
      getPaymentGatewayConfig(db)
    ]);

    if (!profileSnap.exists || profileSnap.data()?.status !== "active") {
      return NextResponse.json({ error: "Your account is not active." }, { status: 403 });
    }
    if (!gateway.enabled) {
      return NextResponse.json({ error: "Online UPI payment gateway is currently disabled by the administrator." }, { status: 503 });
    }
    if (!planSnap.exists || planSnap.data()?.is_active === false) {
      return NextResponse.json({ error: "Selected plan is unavailable." }, { status: 404 });
    }

    const plan = planSnap.data()!;
    const amountInr = Math.round(Number(plan.price_inr || 0) * 100) / 100;
    const credits = Math.max(0, Math.round(Number(plan.credits || 0) * 100) / 100);
    const durationDays = Math.max(1, Math.round(Number(plan.duration_days || 30)));
    if (!Number.isFinite(amountInr) || amountInr <= 0) {
      return NextResponse.json({ error: "This plan does not have a valid price configured." }, { status: 400 });
    }

    const orderRef = db.collection("payment_orders").doc();
    const nowMs = Date.now();
    const expiresAt = nowMs + gateway.qr_expiry_minutes * 60 * 1000;
    const planName = String(plan.name || "Plan");
    const upiUri = buildUpiUri({
      upiId: gateway.upi_id,
      payeeName: gateway.payee_name,
      amountInr,
      note: `${planName} Plan`,
      orderId: orderRef.id
    });

    const qrDataUrl = await QRCode.toDataURL(upiUri, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#0b2552", light: "#ffffff" }
    });

    // Supersede any old pending orders for this user so only the latest QR is active.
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
      user_id: decoded.uid,
      user_email: String(decoded.email || ""),
      plan_id: planId,
      plan_name: planName,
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
        plan_id: planId,
        plan_name: planName,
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
