import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";

export const runtime = "nodejs";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
const round2 = (value: number) => Math.round(value * 100) / 100;

export async function POST(request: Request) {
  try {
    const user = await verifyBearer(request);
    const body = await request.json().catch(() => ({}));
    const amount = round2(Number(body.amount));
    if (!Number.isFinite(amount) || amount < 10 || amount > 50000) {
      return json({ error: "Deposit amount must be between ₹10 and ₹50,000." }, 400);
    }

    const db = adminDb();
    const profile = await db.collection("profiles").doc(user.uid).get();
    if (!profile.exists || profile.data()?.status !== "active") {
      return json({ error: "Account is not active." }, 403);
    }

    const setting = await db.collection("site_settings").doc("payment_upi_id").get();
    const configured = setting.data()?.value;
    const upiVpa = String(configured || process.env.UPI_VPA || "anandnothing@fam").trim().replace(/^["']|["']$/g, "");
    if (!/^[a-zA-Z0-9._-]{2,100}@[a-zA-Z0-9.-]{2,64}$/.test(upiVpa)) {
      return json({ error: "Admin UPI ID is not configured correctly." }, 503);
    }

    const pending = await db.collection("payment_records")
      .where("user_id", "==", user.uid)
      .where("status", "==", "pending")
      .where("payment_type", "==", "wallet")
      .limit(1).get();
    if (!pending.empty) {
      return json({ error: "You already have a pending wallet payment. Verify it first or wait for review." }, 409);
    }

    const ref = db.collection("payment_records").doc();
    const now = new Date().toISOString();
    await ref.create({
      id: ref.id,
      user_id: user.uid,
      provider: "famgetway",
      provider_reference: null,
      provider_transaction_id: null,
      amount_inr: amount,
      status: "pending",
      payment_type: "wallet",
      order_id: ref.id,
      created_at: now
    });

    return json({ paymentId: ref.id, amount, upiVpa, status: "pending" });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not create payment." }, 400);
  }
}
