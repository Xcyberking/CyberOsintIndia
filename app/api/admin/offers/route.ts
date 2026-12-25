import { NextResponse } from "next/server";
import { adminDb, requireAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const snap = await adminDb().collection("offers").limit(100).get();
    const offers = snap.docs
      .map(doc => ({ id: doc.id, ...doc.data() }))
      .sort((a, b) => String((b as { created_at?: string }).created_at || "").localeCompare(String((a as { created_at?: string }).created_at || "")));
    return NextResponse.json({ ok: true, offers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unauthorized." }, { status: 403 });
  }
}

export async function POST(request: Request) {
  try {
    const decoded = await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const title = String(body.title || "").trim().slice(0, 120);
    const description = String(body.description || "").trim().slice(0, 600);
    const badge = String(body.badge || "SPECIAL OFFER").trim().slice(0, 28) || "SPECIAL OFFER";
    const discount_text = String(body.discount_text || "").trim().slice(0, 40);
    const cta_label = String(body.cta_label || "Claim Offer").trim().slice(0, 32) || "Claim Offer";
    const cta_target = body.cta_target === "All Tools" || body.cta_target === "Home" ? String(body.cta_target) : "Store";
    const plan_id = String(body.plan_id || "").trim().slice(0, 120);
    const active = body.active !== false;
    const sendNotification = body.send_notification !== false;
    const expiresRaw = String(body.expires_at || "").trim();
    let expires_at: string | null = null;
    if (expiresRaw) {
      const parsed = new Date(expiresRaw);
      if (Number.isNaN(parsed.getTime())) {
        return NextResponse.json({ error: "Invalid expiry date." }, { status: 400 });
      }
      expires_at = parsed.toISOString();
    }

    if (!title) return NextResponse.json({ error: "Offer title is required." }, { status: 400 });
    if (!description) return NextResponse.json({ error: "Offer description is required." }, { status: 400 });

    const db = adminDb();
    let plan_name = "";
    if (plan_id) {
      const planSnap = await db.collection("premium_plans").doc(plan_id).get();
      if (planSnap.exists) plan_name = String(planSnap.data()?.name || "");
    }
    const now = new Date().toISOString();
    const id = String(body.id || "").trim() || db.collection("offers").doc().id;
    const ref = db.collection("offers").doc(id);
    const existing = await ref.get();

    const record = {
      id,
      title,
      description,
      badge,
      discount_text,
      cta_label,
      cta_target,
      plan_id: plan_id || null,
      plan_name: plan_name || null,
      active,
      expires_at,
      updated_at: now,
      created_by: decoded.uid,
      created_at: existing.exists ? String(existing.data()?.created_at || now) : now
    };
    await ref.set(record, { merge: true });

    // Broadcast to all users' Notifications bell automatically when publishing an offer.
    if (active && sendNotification && !existing.exists) {
      const annRef = db.collection("announcements").doc();
      const bodyLine = [discount_text ? `[${discount_text}]` : "", description, expires_at ? `Valid until ${new Date(expires_at).toLocaleDateString()}` : ""]
        .filter(Boolean)
        .join(" · ");
      await annRef.set({
        id: annRef.id,
        title: `🎉 ${title}`,
        body: bodyLine,
        active: true,
        is_published: true,
        offer_id: id,
        created_by: decoded.uid,
        created_at: now
      });
    }

    await db.collection("admin_audit_logs").add({
      actor_uid: decoded.uid,
      actor_email: String(decoded.email || ""),
      action: existing.exists ? "offer_update" : "offer_create",
      target_user_id: null,
      details: `${title}${discount_text ? " (" + discount_text + ")" : ""}${sendNotification && !existing.exists ? " · Broadcasted to all users" : ""}`,
      created_at: now
    });

    return NextResponse.json({ ok: true, offer: record });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save offer.";
    const status = /Administrator permission|required|Verify your email|Sign in|expired/.test(message) ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const id = String(body.id || "").trim();
    if (!id) return NextResponse.json({ error: "Offer ID is required." }, { status: 400 });
    const db = adminDb();
    await db.collection("offers").doc(id).update({ active: Boolean(body.active), updated_at: new Date().toISOString() });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not update offer." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const decoded = await requireAdmin(request);
    const url = new URL(request.url);
    const id = String(url.searchParams.get("id") || "").trim();
    if (!id) return NextResponse.json({ error: "Offer ID is required." }, { status: 400 });
    const db = adminDb();
    await db.collection("offers").doc(id).delete();
    await db.collection("admin_audit_logs").add({
      actor_uid: decoded.uid,
      actor_email: String(decoded.email || ""),
      action: "offer_delete",
      target_user_id: null,
      details: `Deleted offer ${id}`,
      created_at: new Date().toISOString()
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not delete offer." }, { status: 400 });
  }
}
