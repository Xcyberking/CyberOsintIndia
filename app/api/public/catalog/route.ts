import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { supabaseRest } from "@/lib/supabase/rest";
import { getToolRequiredTier, inferTierFromPlanName } from "@/lib/plans";
import { ensureFestivalOffer } from "@/lib/ai/auto-offer";

export const runtime = "nodejs";

export async function GET() {
  try {
    const db = adminDb();
    // Auto-publish today's festival offer (50%/60% off) once per year if scheduled.
    await ensureFestivalOffer(db).catch(() => {});
    const [plansSnap, offersSnap, toolsRes] = await Promise.all([
      db.collection("premium_plans").where("is_active", "==", true).get(),
      db.collection("offers").where("active", "==", true).get(),
      supabaseRest("/rest/v1/tools?select=slug,name,description,category,enabled,handler,credit_cost,price_inr,input_label,result_note,created_at,config&enabled=eq.true&order=created_at.desc")
        .catch(() => ({ data: [] as Record<string, unknown>[] }))
    ]);

    const nowMs = Date.now();
    const plans = plansSnap.docs
      .map(doc => {
        const d = doc.data() || {};
        return {
          id: doc.id,
          name: String(d.name || "Plan"),
          description: String(d.description || ""),
          price_inr: Math.round(Number(d.price_inr || 0) * 100) / 100,
          credits: Math.max(0, Math.round(Number(d.credits || 0) * 100) / 100),
          duration_days: Math.max(1, Math.round(Number(d.duration_days || 30))),
          tier: inferTierFromPlanName(d.name, d.tier),
          is_featured: Boolean(d.is_featured)
        };
      })
      .sort((a, b) => a.price_inr - b.price_inr);

    const offers = offersSnap.docs
      .map(doc => {
        const d = doc.data() || {};
        return {
          id: doc.id,
          title: String(d.title || ""),
          description: String(d.description || ""),
          badge: String(d.badge || "ONE-TIME OFFER"),
          discount_text: String(d.discount_text || ""),
          cta_label: String(d.cta_label || "Claim Offer"),
          cta_target: "Store",
          price_inr: Math.max(0, Math.round(Number(d.price_inr || 0) * 100) / 100),
          original_price_inr: d.original_price_inr ? Math.round(Number(d.original_price_inr) * 100) / 100 : null,
          duration_days: Math.max(1, Math.round(Number(d.duration_days || 30))),
          tier: inferTierFromPlanName(d.title, d.tier || "pro"),
          one_time: true,
          plan_id: d.plan_id ? String(d.plan_id) : null,
          plan_name: d.plan_name ? String(d.plan_name) : null,
          expires_at: d.expires_at ? String(d.expires_at) : null,
          created_at: String(d.created_at || "")
        };
      })
      .filter(offer => {
        if (!offer.title) return false;
        if (!offer.expires_at) return true;
        const ms = new Date(offer.expires_at).getTime();
        return Number.isNaN(ms) || ms > nowMs;
      })
      .sort((a, b) => (b.created_at > a.created_at ? 1 : -1));

    const rawTools = Array.isArray(toolsRes.data) ? (toolsRes.data as Record<string, unknown>[]) : [];
    const tools = rawTools.map(item => {
      const cfg = item.config && typeof item.config === "object" ? (item.config as Record<string, unknown>) : {};
      const requiredTier = getToolRequiredTier({ config: cfg, price_inr: item.price_inr });
      return {
        slug: String(item.slug || ""),
        name: String(item.name || ""),
        description: String(item.description || ""),
        category: String(item.category || "Research"),
        enabled: item.enabled === true,
        handler: String(item.handler || "custom"),
        credit_cost: 0,
        price_inr: Number(item.price_inr || 0),
        input_label: String(item.input_label || "Enter query"),
        result_note: String(item.result_note || ""),
        created_at: String(item.created_at || ""),
        // Never expose upstream secret api_url to the browser.
        config: {
          icon: String(cfg.icon || "Wrench"),
          required_tier: requiredTier
        }
      };
    });

    return NextResponse.json({ ok: true, tools, plans, offers }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    return NextResponse.json({
      ok: false,
      error: error instanceof Error ? error.message : "Could not load catalog.",
      tools: [],
      plans: [],
      offers: []
    }, { status: 500 });
  }
}
