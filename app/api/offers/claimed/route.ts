import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const decoded = await verifyBearer(request);
    const snap = await adminDb().collection("used_offers").where("user_id", "==", decoded.uid).get();
    const claimed = snap.docs
      .map(doc => String(doc.data()?.offer_id || ""))
      .filter(Boolean);
    return NextResponse.json({ ok: true, claimed }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ ok: false, claimed: [], error: error instanceof Error ? error.message : "Unauthorized." }, { status: 403 });
  }
}
