import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const user = await verifyBearer(request);
    const body = await request.json().catch(() => ({}));
    const paymentId = String(body.paymentId || "").trim();
    if (!paymentId || paymentId.length > 120) return NextResponse.json({ error: "Invalid payment order." }, { status: 400 });
    const ref = adminDb().collection("payment_records").doc(paymentId);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.user_id !== user.uid) return NextResponse.json({ error: "Payment order not found." }, { status: 404 });
    if (snap.data()?.provider !== "famgetway" || snap.data()?.status !== "pending") return NextResponse.json({ error: "This order cannot be cancelled." }, { status: 409 });
    await ref.update({ status: "cancelled", admin_note: "Cancelled by the user.", cancelled_at: new Date().toISOString() });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not cancel payment." }, { status: 400 });
  }
}
