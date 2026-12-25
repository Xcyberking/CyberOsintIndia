import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { callKiloAi, KILO_DEFAULT_MODEL } from "./config";
import { getActiveFestival, getIstDateString, type FestivalEntry } from "./festivals";
import { inferTierFromPlanName } from "@/lib/plans";

export type AiAssistantSettings = {
  enabled: boolean;
  auto_festival_offers: boolean;
  default_discount_percent: 50 | 60;
  model: string;
  assistant_name: string;
};

export const DEFAULT_AI_SETTINGS: AiAssistantSettings = {
  enabled: true,
  auto_festival_offers: true,
  default_discount_percent: 50,
  model: KILO_DEFAULT_MODEL,
  assistant_name: "Aria"
};

export async function getAiSettings(db: Firestore): Promise<AiAssistantSettings> {
  const snap = await db.collection("admin_settings").doc("ai_assistant").get();
  const d = snap.data() || {};
  const discount = Number(d.default_discount_percent) === 60 ? 60 : 50;
  return {
    enabled: d.enabled === undefined ? true : Boolean(d.enabled),
    auto_festival_offers: d.auto_festival_offers === undefined ? true : Boolean(d.auto_festival_offers),
    default_discount_percent: discount,
    model: String(d.model || KILO_DEFAULT_MODEL).trim() || KILO_DEFAULT_MODEL,
    assistant_name: String(d.assistant_name || "Aria").trim().slice(0, 32) || "Aria"
  };
}

// Automatically publishes a 50% or 60% one-time festival offer once per festival per year.
export async function ensureFestivalOffer(
  db: Firestore,
  options: { force?: boolean; discountOverride?: 50 | 60; customFestival?: FestivalEntry } = {}
): Promise<{ created: boolean; reason?: string; offerId?: string; offer?: Record<string, unknown> }> {
  const settings = await getAiSettings(db);
  if (!options.force && !settings.auto_festival_offers) {
    return { created: false, reason: "Auto festival offers disabled." };
  }

  const festival = options.customFestival || getActiveFestival();
  if (!festival) {
    return { created: false, reason: "No festival scheduled today (" + getIstDateString() + ")." };
  }

  const year = festival.date.slice(0, 4);
  const offerId = `auto-${festival.slug}-${year}`;
  const offerRef = db.collection("offers").doc(offerId);
  const existing = await offerRef.get();
  if (existing.exists && !options.force) {
    return { created: false, reason: "Offer already published for " + festival.name, offerId };
  }

  // Pick featured or highest-value active plan to discount.
  const plansSnap = await db.collection("premium_plans").where("is_active", "==", true).get();
  const activePlans = plansSnap.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(p => Number((p as { price_inr?: number }).price_inr || 0) > 0) as Array<{
      id: string;
      name?: string;
      price_inr?: number;
      duration_days?: number;
      tier?: string;
      is_featured?: boolean;
    }>;

  const basePlan = activePlans.find(p => p.is_featured) || activePlans[0];
  const originalPrice = Math.max(10, Math.round(Number(basePlan?.price_inr || 99) * 100) / 100);
  const discount = options.discountOverride || festival.defaultDiscount || settings.default_discount_percent;
  const offerPrice = Math.max(1, Math.round(originalPrice * (1 - discount / 100) * 100) / 100);
  const durationDays = Math.max(1, Math.round(Number(basePlan?.duration_days || 30)));
  const tier = basePlan ? inferTierFromPlanName(basePlan.name, basePlan.tier) : "pro";

  let aiTitle = `${festival.emoji} ${festival.name} — ${discount}% OFF`;
  let aiDesc = `${festival.tagline} Get ${durationDays} days of ${tier.toUpperCase()} access for just ₹${offerPrice.toFixed(2)} (MRP ₹${originalPrice.toFixed(2)}). One-time claim per user!`;

  try {
    const prompt = `Write a short exciting JSON object for a ${discount}% OFF one-time festival offer for "${festival.name}" on CyberX OSINT (${durationDays} days ${tier.toUpperCase()} plan, price ₹${offerPrice.toFixed(2)} instead of ₹${originalPrice.toFixed(2)}).
Return ONLY valid JSON: {"title":"max 48 chars","description":"max 140 chars in friendly Hinglish/English"}.`;
    const res = await callKiloAi([{ role: "user", content: prompt }], { model: settings.model, maxTokens: 160, temperature: 0.7, timeoutMs: 8000 });
    const cleaned = res.content.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as { title?: string; description?: string };
    if (parsed.title?.trim()) aiTitle = `${festival.emoji} ${parsed.title.trim().slice(0, 60)}`;
    if (parsed.description?.trim()) aiDesc = parsed.description.trim().slice(0, 220);
  } catch {
    // Keep clean deterministic fallback copy.
  }

  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
  const record = {
    id: offerId,
    title: aiTitle,
    description: aiDesc,
    badge: `${festival.name.toUpperCase().slice(0, 18)} OFFER`,
    discount_text: `${discount}% OFF`,
    cta_label: "Claim Offer",
    cta_target: "Store",
    price_inr: offerPrice,
    original_price_inr: originalPrice,
    duration_days: durationDays,
    tier: tier === "free" ? "pro" : tier,
    one_time: true,
    plan_id: basePlan?.id || null,
    plan_name: basePlan?.name || null,
    auto_generated: true,
    festival_slug: festival.slug,
    active: true,
    expires_at: expiresIso,
    created_by: "ai_assistant",
    created_at: nowIso,
    updated_at: nowIso
  };

  await offerRef.set(record, { merge: true });
  await db.collection("announcements").doc(`ann-${offerId}`).set({
    id: `ann-${offerId}`,
    title: aiTitle,
    body: `${discount}% OFF! ₹${offerPrice.toFixed(2)} (MRP ₹${originalPrice.toFixed(2)}) for ${durationDays} days. ${aiDesc} Claim now from Store!`,
    active: true,
    is_published: true,
    offer_id: offerId,
    created_by: "ai_assistant",
    created_at: nowIso
  }, { merge: true });

  await db.collection("admin_audit_logs").add({
    actor_uid: "ai_assistant",
    actor_email: "aria@cyberx-ai",
    action: "ai_festival_offer_published",
    target_user_id: null,
    details: `${festival.name} (${discount}% OFF) — ₹${offerPrice.toFixed(2)} / ${durationDays}d`,
    created_at: nowIso
  });

  return { created: true, offerId, offer: record };
}
