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
    const badge = String(body.badge || "ONE-TIME OFFER").trim().slice(0, 28) || "ONE-TIME OFFER";
    const discount_text = String(body.discount_text || "").trim().slice(0, 40);
    const cta_label = String(body.cta_label || "Claim Offer").trim().slice(0, 32) || "Claim Offer";
    const cta_target = "Store";
    const plan_id = String(body.plan_id || "").trim().slice(0, 120);
    const rawTier = String(body.tier || "pro").trim().toLowerCase();
    const tier = rawTier === "paid" || rawTier === "pro" || rawTier === "premium" ? rawTier : "pro";

    const priceInrRaw = Number(body.price_inr);
    const hasPrice = body.price_inr !== undefined && body.price_inr !== null && String(body.price_inr).trim() !== "";
    const price_inr = hasPrice && Number.isFinite(priceInrRaw) && priceInrRaw > 0
      ? Math.round(priceInrRaw * 100) / 100
      : 0;
    if (hasPrice && (price_inr <= 0 || price_inr > 1000000)) {
      return NextResponse.json({ error: "Offer price must be between ₹1 and ₹1,000,000." }, { status: 400 });
    }

    const origRaw = Number(body.original_price_inr);
    const original_price_inr = Number.isFinite(origRaw) && origRaw > 0 ? Math.round(origRaw * 100) / 100 : null;

    const durRaw = Number(body.duration_days);
    const duration_days = Number.isFinite(durRaw) && durRaw >= 1 && durRaw <= 3650 ? Math.round(durRaw) : 30;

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
    if (price_inr <= 0 && !plan_id) {
      return NextResponse.json({ error: "Enter an Offer Price (₹) so users can buy it directly with QR checkout." }, { status: 400 });
    }

    const db = adminDb();
    let plan_name = "";
    let finalPrice = price_inr;
    let finalDuration = duration_days;
    if (plan_id) {
      const planSnap = await db.collection("premium_plans").doc(plan_id).get();
      if (planSnap.exists) {
        const pd = planSnap.data()!;
        plan_name = String(pd.name || "");
        if (finalPrice <= 0) finalPrice = Math.round(Number(pd.price_inr || 0) * 100) / 100;
        if (!body.duration_days) finalDuration = Math.max(1, Math.round(Number(pd.duration_days || 30)));
      }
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
      price_inr: finalPrice,
      original_price_inr,
      duration_days: finalDuration,
      tier,
      one_time: true,
      plan_id: plan_id || null,
      plan_name: plan_name || null,
      active,
      expires_at,
      updated_at: now,
      created_by: decoded.uid,
      created_at: existing.exists ? String(existing.data()?.created_at || now) : now
    };
    await ref.set(record, { merge: true });

    if (active && sendNotification && !existing.exists) {
      const annRef = db.collection("announcements").doc();
      const bodyLine = [
        `₹${finalPrice.toFixed(2)} · ${finalDuration} days (${tier.toUpperCase()})`,
        discount_text ? `[${discount_text}]` : "",
        description,
        "One-time offer — Claim from Store!"
      ].filter(Boolean).join(" · ");
      await annRef.set({
        id: annRef.id,
        title: `🎁 ${title}`,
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
      details: `${title} · ₹${finalPrice.toFixed(2)} / ${finalDuration}d (${tier})${sendNotification && !existing.exists ? " · Broadcasted" : ""}`,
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
    await adminDb().collection("offers").doc(id).update({ active: Boolean(body.active), updated_at: new Date().toISOString() });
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
