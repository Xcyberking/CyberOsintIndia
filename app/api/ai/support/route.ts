import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { supabaseRest } from "@/lib/supabase/rest";
import { callKiloAi, type ChatMessage } from "@/lib/ai/config";
import { ensureFestivalOffer, getAiSettings } from "@/lib/ai/auto-offer";
import { getActiveFestival, getIstDateString, getUpcomingFestivals } from "@/lib/ai/festivals";
import { getPaymentGatewayConfig } from "@/lib/payments/gateway";
import { getToolRequiredTier, inferTierFromPlanName, isPlanCurrentlyActive } from "@/lib/plans";

export const runtime = "nodejs";

async function optionalUser(request: Request): Promise<{ uid: string; email: string } | null> {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  try {
    const decoded = await adminAuth().verifyIdToken(token);
    return { uid: decoded.uid, email: String(decoded.email || "") };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const voiceMode = Boolean(body.voiceMode);
    const messages: ChatMessage[] = rawMessages
      .filter((m: unknown): m is { role: string; content: string } => Boolean(m && typeof m === "object" && "content" in m))
      .slice(-12)
      .map((m: { role: string; content: string }) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").trim().slice(0, 1000)
      }))
      .filter((m: ChatMessage) => m.content.length > 0);

    if (!messages.length) {
      return NextResponse.json({ error: "Message is required." }, { status: 400 });
    }

    const db = adminDb();
    const [aiSettings, authUser, gateway, plansSnap, offersSnap, toolsRes] = await Promise.all([
      getAiSettings(db),
      optionalUser(request),
      getPaymentGatewayConfig(db).catch(() => ({
        enabled: true, upi_id: "anandnothing@fam", payee_name: "CyberX OSINT", qr_expiry_minutes: 5, verify_api_url: ""
      })),
      db.collection("premium_plans").where("is_active", "==", true).get(),
      db.collection("offers").where("active", "==", true).get(),
      supabaseRest("/rest/v1/tools?select=slug,name,description,category,handler,input_label,config&enabled=eq.true")
        .catch(() => ({ data: [] as Record<string, unknown>[] }))
    ]);

    if (!aiSettings.enabled) {
      return NextResponse.json({ error: "AI support assistant is temporarily paused by the administrator." }, { status: 503 });
    }

    // Check festival auto-offer silently in background when talking to AI too.
    void ensureFestivalOffer(db).catch(() => {});

    const todayIst = getIstDateString();
    const activeFestival = getActiveFestival();
    const upcomingFestivals = getUpcomingFestivals(4);

    // Build public catalog summary
    const plansList = plansSnap.docs.map(doc => {
      const d = doc.data() || {};
      return `- ${d.name} (${inferTierFromPlanName(d.name, d.tier).toUpperCase()} tier): ₹${Number(d.price_inr || 0).toFixed(2)} for ${d.duration_days || 30} days — ${String(d.description || "").slice(0, 100)}`;
    });

    const offersList = offersSnap.docs.map(doc => {
      const d = doc.data() || {};
      return `- [ONE-TIME] ${d.title}: ₹${Number(d.price_inr || 0).toFixed(2)}${d.original_price_inr ? ` (MRP ₹${Number(d.original_price_inr).toFixed(2)})` : ""} · ${d.duration_days || 30} days · ${(d.tier || "pro").toUpperCase()} tier${d.discount_text ? ` (${d.discount_text})` : ""} — ${String(d.description || "").slice(0, 100)}`;
    });

    const rawTools = Array.isArray(toolsRes.data) ? (toolsRes.data as Record<string, unknown>[]) : [];
    const toolsList = rawTools.map(t => {
      const cfg = t.config && typeof t.config === "object" ? (t.config as Record<string, unknown>) : {};
      const tier = getToolRequiredTier({ config: cfg });
      return `- ${t.name} [${tier.toUpperCase()}] (${t.category || "Research"}): ${String(t.description || "").slice(0, 80)} | Input: ${t.input_label || "Enter query"}`;
    });

    // Load THIS user's private live data (never another user's!).
    let userContext = "USER STATUS: Guest (not logged in). Tell them kindly to login to check their personal usage, plan, or payment history.";
    if (authUser) {
      const [profileSnap, historySnap, paymentsSnap, ordersSnap, usedOffersSnap] = await Promise.all([
        db.collection("profiles").doc(authUser.uid).get(),
        db.collection("search_history").where("user_id", "==", authUser.uid).get(),
        db.collection("payment_records").where("user_id", "==", authUser.uid).get(),
        db.collection("payment_orders").where("user_id", "==", authUser.uid).get(),
        db.collection("used_offers").where("user_id", "==", authUser.uid).get()
      ]);

      const profile = profileSnap.data() || {};
      const isPaid = isPlanCurrentlyActive(profile.plan_name, profile.plan_expires_at);
      const historyRows = historySnap.docs
        .map(d => d.data())
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
      const todayHistory = historyRows.filter(h => getIstDateString(new Date(String(h.created_at || 0))) === todayIst);

      const paymentsRows = paymentsSnap.docs
        .map(d => d.data())
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
        .slice(0, 8);
      const ordersRows = ordersSnap.docs
        .map(d => d.data())
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
        .slice(0, 8);
      const claimedOfferIds = usedOffersSnap.docs.map(d => String(d.data()?.offer_id || "")).filter(Boolean);

      userContext = [
        `SIGNED-IN USER:`,
        `- Name: ${profile.display_name || profile.username || authUser.email.split("@")[0]}`,
        `- Email: ${authUser.email}`,
        `- Role: ${profile.role || "user"} | Status: ${profile.status || "active"}`,
        `- Active Plan: ${profile.plan_name || "Free"} (${isPaid ? "ACTIVE" : "FREE/EXPIRED"})${profile.plan_tier ? ` [Tier: ${String(profile.plan_tier).toUpperCase()}]` : ""}${profile.plan_expires_at ? ` · Expires: ${new Date(String(profile.plan_expires_at)).toLocaleString("en-IN")}` : ""}`,
        `- Total Searches Ever: ${historyRows.length} | Searches Today (${todayIst}): ${todayHistory.length}`,
        todayHistory.length
          ? `- Today's Queries:\n${todayHistory.slice(0, 8).map(h => `  * ${h.tool_slug}: "${h.input_summary}" (${new Date(String(h.created_at)).toLocaleTimeString("en-IN")})`).join("\n")}`
          : `- Today's Queries: None yet.`,
        paymentsRows.length
          ? `- Verified Payment Records:\n${paymentsRows.map(p => `  * ₹${Number(p.amount_inr || 0).toFixed(2)} | ${p.status} | ${p.user_note || p.payment_type} | UTR: ${p.provider_reference || "—"} | Txn: ${p.txn_id || "—"} | ${new Date(String(p.created_at)).toLocaleString("en-IN")}`).join("\n")}`
          : `- Verified Payment Records: None.`,
        ordersRows.length
          ? `- Recent QR Checkout Orders (incl. pending/expired):\n${ordersRows.map(o => `  * ₹${Number(o.amount_inr || 0).toFixed(2)} | ${o.plan_name} | Status: ${o.status} | ${new Date(String(o.created_at)).toLocaleString("en-IN")}`).join("\n")}`
          : `- Recent QR Checkout Orders: None.`,
        `- Already Claimed One-Time Offers: ${claimedOfferIds.length ? claimedOfferIds.join(", ") : "None"}`
      ].join("\n");
    }

    const systemPrompt = `You are **${aiSettings.assistant_name}**, the friendly, smart anime-girl AI support assistant for **CyberX OSINT** (an open-source public-data intelligence website).

PERSONALITY & LANGUAGE:
- Warm, caring, smart, cute yet professional. Reply in natural Hinglish if the user writes in Hindi/Hinglish, or English if they write in English.
- ${voiceMode ? "VOICE CALL MODE IS ACTIVE: Keep replies short, natural, conversational (2–4 concise sentences), NO markdown symbols, NO asterisks, NO bullet lists, NO URLs — speak clearly like a real friendly human on a phone call!" : "Keep replies concise, structured, helpful, and easy to scan."}
- Never hallucinate payment IDs, fake plans, or another user's data. Rely STRICTLY on the live snapshot below.
- If a payment is failed/expired/not found, explain clearly: (1) check exact amount paid, (2) verify QR didn't expire (${gateway.qr_expiry_minutes} min limit), (3) enter exact UTR or Transaction ID (no spaces), (4) each UTR can only be used once. If still stuck, suggest submitting a private ticket in the Human Support section below.
- Never share private upstream API endpoints or secrets.

LIVE PLATFORM SNAPSHOT (${todayIst} IST):
- Active Festival Today: ${activeFestival ? `${activeFestival.emoji} ${activeFestival.name} (${activeFestival.defaultDiscount}% OFF festival!)` : "None today"}
- Upcoming Festivals: ${upcomingFestivals.map(f => `${f.name} (${f.date})`).join(", ")}
- Payment Gateway: UPI Receiver \`${gateway.upi_id}\` | QR Expiry: ${gateway.qr_expiry_minutes} min | Status: ${gateway.enabled ? "Active" : "Disabled"} | Method: Select Plan/Offer in Store → Generate QR → Pay exact ₹ amount → Paste UTR/Txn ID → Auto-verified instantly (one-time use per UTR).
- User Sessions: Auto-logout after 24 hours (stays signed in otherwise until manual logout). Admin sessions: 7 hours.

ACTIVE PLANS:
${plansList.length ? plansList.join("\n") : "- No paid plans configured right now."}

ACTIVE ONE-TIME OFFERS (in Store):
${offersList.length ? offersList.join("\n") : "- No active offers right now."}

ENABLED RESEARCH TOOLS (${toolsList.length}):
${toolsList.length ? toolsList.join("\n") : "- No tools enabled right now."}

${userContext}`;

    const aiReply = await callKiloAi(
      [{ role: "system", content: systemPrompt }, ...messages],
      { model: aiSettings.model, temperature: 0.65, maxTokens: voiceMode ? 220 : 520, timeoutMs: 22000 }
    );

    return NextResponse.json({
      ok: true,
      reply: aiReply.content,
      model: aiReply.model,
      assistantName: aiSettings.assistant_name,
      festival: activeFestival
    });
  } catch (error) {
    return NextResponse.json({
      ok: false,
      error: error instanceof Error ? error.message : "AI assistant is busy right now. Please try again."
    }, { status: 500 });
  }
}
