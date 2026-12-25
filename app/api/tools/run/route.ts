import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { getEnabledSupabaseTool } from "@/lib/supabase/rest";
import { canUserAccessToolTier, getToolRequiredTier, TIER_LABEL } from "@/lib/plans";

export const runtime = "nodejs";

const VALUE_TOKENS = ["{VALUE}", "{value}", "{QUERY}", "{query}", "{}", "%7BVALUE%7D", "%7Bvalue%7D", "%7B%7D"];

function getTemplateToken(template: string) {
  const matches = VALUE_TOKENS.filter(token => template.includes(token));
  const count = matches.reduce((total, token) => total + template.split(token).length - 1, 0);
  if (matches.length !== 1 || count !== 1) {
    throw new Error("API URL must contain exactly one value placeholder: {} or {VALUE} (also supports {QUERY}).");
  }
  return matches[0];
}

function safeTemplate(template: string) {
  const clean = template.trim();
  if (!/^https:\/\//i.test(clean)) throw new Error("API URL must use HTTPS.");
  const token = getTemplateToken(clean);
  const url = new URL(clean.replace(token, "cyberx_query_value"));
  const host = url.hostname.toLowerCase();
  if (
    url.username || url.password || (url.port && url.port !== "443") ||
    host === "localhost" || host.endsWith(".local") || host === "127.0.0.1" || host === "::1" ||
    host.startsWith("10.") || host.startsWith("192.168.") || /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === "169.254.169.254"
  ) {
    throw new Error("Private network endpoints are blocked.");
  }
  return { token, url };
}

function buildApiUrl(template: string, value: string) {
  const { token } = safeTemplate(template);
  return template.trim().replace(token, encodeURIComponent(value));
}

export async function POST(request: Request) {
  try {
    const decoded = await verifyBearer(request);
    const { slug, query } = await request.json();
    const search = String(query || "").trim();
    if (!slug || !search || search.length > 500) {
      return NextResponse.json({ error: "Enter a query between 1 and 500 characters." }, { status: 400 });
    }

    const db = adminDb();
    const profileSnap = await db.collection("profiles").doc(decoded.uid).get();
    const profile = profileSnap.data();
    if (!profileSnap.exists || profile?.status !== "active") {
      return NextResponse.json({ error: "Account is not active." }, { status: 403 });
    }

    const tool = await getEnabledSupabaseTool(String(slug));
    if (!tool) return NextResponse.json({ error: "Tool unavailable." }, { status: 404 });

    const config = tool.config && typeof tool.config === "object" ? (tool.config as Record<string, unknown>) : {};
    const requiredTier = getToolRequiredTier({ config, price_inr: tool.price_inr });

    if (!canUserAccessToolTier(profile.role, profile.plan_name, profile.plan_expires_at, requiredTier, profile.plan_tier)) {
      return NextResponse.json({
        error: `This tool requires a ${TIER_LABEL[requiredTier]} plan. Activate a ${TIER_LABEL[requiredTier]} plan to unlock it.`,
        required_tier: requiredTier
      }, { status: 403 });
    }

    const template = String(config.api_url || "");
    safeTemplate(template);

    const response = await fetch(buildApiUrl(template, search), {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { Accept: "application/json, text/plain;q=0.9, */*;q=0.1" }
    });
    const raw = await response.text();
    if (raw.length > 1000000) throw new Error("API response exceeds 1 MB.");
    if (!response.ok) throw new Error("Configured API returned HTTP " + response.status);
    let result: unknown;
    try { result = JSON.parse(raw); } catch { result = { response: raw }; }

    return NextResponse.json({
      ok: true,
      tool: tool.name,
      result,
      required_tier: requiredTier,
      charged: 0
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Tool request failed." }, { status: 400 });
  }
}
