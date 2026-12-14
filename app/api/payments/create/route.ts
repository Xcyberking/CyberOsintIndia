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
    if (!Number.isFinite(amount) || amount < 1 || amount > 50000) {
      return json({ error: "Deposit amount must be between ₹1 and ₹50,000." }, 400);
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
      .where("provider", "==", "famgetway")
      .where("status", "==", "pending")
      .where("payment_type", "==", "wallet")
      .limit(10).get();
    const nowMs = Date.now();
    for (const oldOrder of pending.docs) {
      const created = Date.parse(String(oldOrder.data().created_at || ""));
      if (Number.isFinite(created) && nowMs - created > 15 * 60 * 1000) {
        await oldOrder.ref.update({ status: "expired", admin_note: "Payment order expired after 15 minutes." });
      } else {
        return json({ error: "You already have an active payment order. Verify or cancel it first." }, 409);
      }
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
