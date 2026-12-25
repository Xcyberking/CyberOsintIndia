import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { getEnabledSupabaseTool } from "@/lib/supabase/rest";
import { canUserAccessToolTier, getToolRequiredTier, TIER_LABEL } from "@/lib/plans";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const user = await verifyBearer(request);
    const { slug } = await request.json();
    if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{1,79}$/.test(slug)) {
      return NextResponse.json({ error: "Invalid tool." }, { status: 400 });
    }
    const tool = await getEnabledSupabaseTool(slug);
    if (!tool) return NextResponse.json({ error: "This tool is unavailable." }, { status: 404 });

    const profileSnap = await adminDb().collection("profiles").doc(user.uid).get();
    const profile = profileSnap.data();
    if (!profileSnap.exists || profile?.status !== "active") {
      return NextResponse.json({ error: "Account is not active." }, { status: 403 });
    }

    const config = tool.config && typeof tool.config === "object" ? (tool.config as Record<string, unknown>) : {};
    const requiredTier = getToolRequiredTier({ config, price_inr: tool.price_inr });

    if (!canUserAccessToolTier(profile.role, profile.plan_name, profile.plan_expires_at, requiredTier, profile.plan_tier)) {
      return NextResponse.json({
        error: `This tool requires a ${TIER_LABEL[requiredTier]} plan. Activate a ${TIER_LABEL[requiredTier]} plan to unlock it.`,
        required_tier: requiredTier
      }, { status: 403 });
    }

    return NextResponse.json({ ok: true, chargeId: "", price: 0, required_tier: requiredTier });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not verify tool access." }, { status: 400 });
  }
}
