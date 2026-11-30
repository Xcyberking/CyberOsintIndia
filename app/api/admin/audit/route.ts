import { NextResponse } from "next/server";
import { requireAdmin, adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const actor = await requireAdmin(request);
    const profile = await adminDb().collection("profiles").doc(actor.uid).get();
    if (!profile.exists || profile.data()?.role !== "admin" || profile.data()?.status !== "active") throw new Error("Active administrator profile required.");
    const body = await request.json().catch(() => ({}));
    const action = String(body.action || "").slice(0, 80);
    const targetUserId = String(body.target_user_id || "").slice(0, 160);
    const details = String(body.details || "").slice(0, 500);
    if (!action) return NextResponse.json({ error: "Action is required." }, { status: 400 });
    await adminDb().collection("admin_audit_logs").add({
      actor_uid: actor.uid,
      actor_email: String(actor.email || ""),
      action,
      target_user_id: targetUserId || null,
      details,
      created_at: new Date().toISOString()
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Audit write failed." }, { status: 403 });
  }
}
