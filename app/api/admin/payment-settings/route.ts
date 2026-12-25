import { NextResponse } from "next/server";
import { adminDb, requireAdmin } from "@/lib/firebase/admin";
import {
  getPaymentGatewayConfig,
  isValidUpiId,
  safeVerifyApiBase
} from "@/lib/payments/gateway";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const config = await getPaymentGatewayConfig(adminDb());
    return NextResponse.json({ ok: true, config });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unauthorized.";
    return NextResponse.json({ error: message }, { status: 403 });
  }
}

export async function POST(request: Request) {
  try {
    const decoded = await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const upi_id = String(body.upi_id || "").trim();
    const payee_name = String(body.payee_name || "CyberX OSINT").trim().slice(0, 60);
    const qr_expiry_minutes = Math.round(Number(body.qr_expiry_minutes));
    const enabled = body.enabled !== false;

    if (!isValidUpiId(upi_id)) {
      return NextResponse.json({ error: "Enter a valid UPI ID (example: anandnothing@fam)." }, { status: 400 });
    }
    if (!payee_name) {
      return NextResponse.json({ error: "Enter a payee name shown in the UPI app." }, { status: 400 });
    }
    if (!Number.isFinite(qr_expiry_minutes) || qr_expiry_minutes < 1 || qr_expiry_minutes > 60) {
      return NextResponse.json({ error: "QR expiry duration must be between 1 and 60 minutes." }, { status: 400 });
    }

    const verify_api_url = safeVerifyApiBase(String(body.verify_api_url || ""));
    const db = adminDb();
    const now = new Date().toISOString();
    const saved = {
      enabled,
      upi_id,
      payee_name,
      qr_expiry_minutes,
      verify_api_url,
      updated_by: decoded.uid,
      updated_at: now
    };
    await db.collection("admin_settings").doc("payment_gateway").set(saved, { merge: true });
    await db.collection("admin_audit_logs").add({
      actor_uid: decoded.uid,
      actor_email: String(decoded.email || ""),
      action: "payment_gateway_update",
      target_user_id: null,
      details: `UPI: ${upi_id}, Expiry: ${qr_expiry_minutes}m, Enabled: ${enabled}`,
      created_at: now
    });
    return NextResponse.json({ ok: true, config: saved });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save payment gateway settings.";
    const status = /Administrator permission|required|Verify your email|Sign in|expired/.test(message) ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
