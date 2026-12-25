import { NextResponse } from "next/server";
import { adminDb, requireAdmin } from "@/lib/firebase/admin";
import { ensureFestivalOffer, getAiSettings } from "@/lib/ai/auto-offer";
import { getActiveFestival, getUpcomingFestivals } from "@/lib/ai/festivals";
import { KILO_DEFAULT_MODEL } from "@/lib/ai/config";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const db = adminDb();
    const settings = await getAiSettings(db);
    return NextResponse.json({
      ok: true,
      settings,
      activeFestival: getActiveFestival(),
      upcomingFestivals: getUpcomingFestivals(8)
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unauthorized." }, { status: 403 });
  }
}

export async function POST(request: Request) {
  try {
    const decoded = await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const db = adminDb();

    if (body.action === "run_festival_now") {
      const discount = Number(body.discount) === 60 ? 60 : 50;
      const active = getActiveFestival();
      const custom = active || {
        slug: "flash-festival",
        name: String(body.festival_name || "Special Flash Sale").trim().slice(0, 40) || "Special Flash Sale",
        emoji: "🎉",
        date: new Date().toISOString().slice(0, 10),
        defaultDiscount: discount as 50 | 60,
        tagline: `AI-powered ${discount}% OFF limited-time offer!`
      };
      const result = await ensureFestivalOffer(db, {
        force: true,
        discountOverride: discount as 50 | 60,
        customFestival: custom
      });
      return NextResponse.json({ ok: true, result });
    }

    const enabled = body.enabled !== false;
    const auto_festival_offers = body.auto_festival_offers !== false;
    const default_discount_percent = Number(body.default_discount_percent) === 60 ? 60 : 50;
    const assistant_name = String(body.assistant_name || "Aria").trim().slice(0, 32) || "Aria";
    const model = String(body.model || KILO_DEFAULT_MODEL).trim() || KILO_DEFAULT_MODEL;

    const saved = {
      enabled,
      auto_festival_offers,
      default_discount_percent,
      assistant_name,
      model,
      updated_by: decoded.uid,
      updated_at: new Date().toISOString()
    };
    await db.collection("admin_settings").doc("ai_assistant").set(saved, { merge: true });
    return NextResponse.json({ ok: true, settings: saved });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save AI settings." }, { status: 400 });
  }
}
