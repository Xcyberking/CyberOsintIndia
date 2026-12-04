import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 600 };
function required(name: string) { const value = process.env[name]?.trim(); if (!value) throw new Error(`Missing server environment variable: ${name}`); return value; }

export async function GET(_request: NextRequest) {
  try {
    const issuer = new URL(required("CYBERKING_OIDC_ISSUER_URL"));
    if (issuer.protocol !== "https:" && process.env.NODE_ENV === "production") throw new Error("Cyber King issuer must use HTTPS.");
    if (issuer.pathname !== "/" || issuer.search || issuer.hash || issuer.username || issuer.password) throw new Error("Issuer URL must be an origin without a path.");
    const clientId = required("CYBERKING_OIDC_CLIENT_ID");
    required("CYBERKING_OIDC_CLIENT_SECRET");
    const redirectUri = new URL(required("CYBERKING_OIDC_REDIRECT_URI"));
    if (redirectUri.protocol !== "https:" && process.env.NODE_ENV === "production") throw new Error("OIDC callback must use HTTPS.");
    if (!redirectUri.pathname.endsWith("/api/auth/cyberking/callback") || redirectUri.search || redirectUri.hash) throw new Error("OIDC redirect URI must be the Cyber King callback route.");
    const response = await fetch(new URL("/.well-known/openid-configuration", issuer), { cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("Cyber King Login discovery endpoint is unavailable.");
    const discovery = await response.json() as Record<string, unknown>;
    if (discovery.issuer !== issuer.origin) throw new Error("Cyber King issuer does not match its discovery document.");
    const authorizationEndpoint = new URL(String(discovery.authorization_endpoint || ""));
    if (authorizationEndpoint.origin !== issuer.origin) throw new Error("Invalid authorization endpoint in OIDC discovery.");
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const state = randomUUID(), nonce = randomUUID();
    const url = new URL(authorizationEndpoint);
    url.search = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirectUri.toString(), scope: "openid profile email", state, nonce, code_challenge: challenge, code_challenge_method: "S256" }).toString();
    const result = NextResponse.redirect(url);
    result.cookies.set("ck_oidc_state", state, cookieOptions);
    result.cookies.set("ck_oidc_nonce", nonce, cookieOptions);
    result.cookies.set("ck_oidc_verifier", verifier, cookieOptions);
    return result;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Cyber King Login is not configured." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
