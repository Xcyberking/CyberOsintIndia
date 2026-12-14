import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  const base = (process.env.FAMGETWAY_BASE_URL || "https://famgetway-nine.vercel.app").replace(/\/$/, "");
  try {
    const response = await fetch(base + "/api/health", {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/json" }
    });
    const text = await response.text();
    let provider: unknown = text;
    try { provider = text ? JSON.parse(text) : null; } catch {}
    return NextResponse.json({ ok: response.ok, providerStatus: response.status, provider }, { status: response.ok ? 200 : 503 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Gateway health check failed." }, { status: 503 });
  }
}
