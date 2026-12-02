import { createPublicKey, verify as verifySignature } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function required(name: string) { const value = process.env[name]?.trim(); if (!value) throw new Error(`Missing server environment variable: ${name}`); return value; }
function decodePart(value: string) { return JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Record<string, unknown>; }
function clearFlowCookies(response: NextResponse) {
  for (const name of ["ck_oidc_state", "ck_oidc_nonce", "ck_oidc_verifier"]) response.cookies.set(name, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}
async function trustedEndpoint(value: unknown, issuer: URL) {
  const endpoint = new URL(String(value || ""));
  if (endpoint.origin !== issuer.origin || endpoint.protocol !== issuer.protocol) throw new Error("OIDC discovery contains an unexpected endpoint.");
  return endpoint;
}
async function verifyIdToken(token: string, issuer: URL, clientId: string, nonce: string, jwksUri: URL) {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Cyber King returned an invalid ID token.");
  const header = decodePart(parts[0]), claims = decodePart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("Unsupported ID token signing algorithm.");
  const response = await fetch(jwksUri, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Could not load Cyber King signing keys.");
  const jwks = await response.json() as { keys?: Record<string, unknown>[] };
  const jwk = jwks.keys?.find(key => key.kid === header.kid && key.kty === "RSA" && key.use === "sig" && key.alg === "RS256");
  if (!jwk) throw new Error("The ID token signing key was not found in the issuer JWKS.");
  const publicKey = createPublicKey({ key: jwk as never, format: "jwk" });
  if (!verifySignature("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), publicKey, Buffer.from(parts[2], "base64url"))) throw new Error("Cyber King ID token signature is invalid.");
  const now = Math.floor(Date.now() / 1000), aud = claims.aud;
  if (claims.iss !== issuer.origin || !(aud === clientId || (Array.isArray(aud) && aud.includes(clientId))) || (Array.isArray(aud) && aud.length > 1 && claims.azp !== clientId)) throw new Error("ID token issuer, audience, or authorized party did not match.");
  if (typeof claims.exp !== "number" || claims.exp <= now || typeof claims.iat !== "number" || claims.iat > now + 60 || (typeof claims.nbf === "number" && claims.nbf > now + 60)) throw new Error("Cyber King ID token has expired or has an invalid issue time.");
  if (claims.nonce !== nonce) throw new Error("OIDC nonce validation failed.");
  if (typeof claims.sub !== "string" || !claims.sub || claims.email_verified !== true || typeof claims.email !== "string" || !claims.email.includes("@")) throw new Error("Cyber King did not return a verified email address.");
  return claims;
}
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code") || "";
  const returnedState = request.nextUrl.searchParams.get("state") || "";
  const state = request.cookies.get("ck_oidc_state")?.value || "";
  const nonce = request.cookies.get("ck_oidc_nonce")?.value || "";
  const verifier = request.cookies.get("ck_oidc_verifier")?.value || "";
  if (request.nextUrl.searchParams.has("error")) return clearFlowCookies(NextResponse.json({ error: "Cyber King authorization was cancelled or denied." }, { status: 400 }));
  if (!code || !state || returnedState !== state || !nonce || !verifier) return clearFlowCookies(NextResponse.json({ error: "Sign-in session expired or state validation failed. Please start again." }, { status: 400 }));
  try {
    const issuer = new URL(required("CYBERKING_OIDC_ISSUER_URL"));
    const clientId = required("CYBERKING_OIDC_CLIENT_ID"), clientSecret = required("CYBERKING_OIDC_CLIENT_SECRET"), redirectUri = required("CYBERKING_OIDC_REDIRECT_URI");
    const discoveryResponse = await fetch(new URL("/.well-known/openid-configuration", issuer), { cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!discoveryResponse.ok) throw new Error("Cyber King Login discovery endpoint is unavailable.");
    const discovery = await discoveryResponse.json() as Record<string, unknown>;
    if (discovery.issuer !== issuer.origin) throw new Error("OIDC issuer validation failed.");
    const tokenEndpoint = await trustedEndpoint(discovery.token_endpoint, issuer);
    const userinfoEndpoint = await trustedEndpoint(discovery.userinfo_endpoint, issuer);
    const jwksUri = await trustedEndpoint(discovery.jwks_uri, issuer);
    const body = new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, code_verifier: verifier });
    const tokenResponse = await fetch(tokenEndpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body, cache: "no-store", signal: AbortSignal.timeout(15000) });
    const tokens = await tokenResponse.json() as Record<string, unknown>;
    if (!tokenResponse.ok || typeof tokens.id_token !== "string" || typeof tokens.access_token !== "string") throw new Error("Cyber King token exchange failed. Check the registered client and callback URL.");
    const claims = await verifyIdToken(tokens.id_token, issuer, clientId, nonce, jwksUri);
    const userinfoResponse = await fetch(userinfoEndpoint, { headers: { Authorization: "Bearer " + tokens.access_token, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!userinfoResponse.ok) throw new Error("Could not verify the Cyber King account profile.");
    const userinfo = await userinfoResponse.json() as Record<string, unknown>;
    if (userinfo.sub !== claims.sub || userinfo.email !== claims.email || userinfo.email_verified !== true) throw new Error("Cyber King UserInfo did not match the signed ID token.");
    const auth = adminAuth(), email = String(claims.email).trim().toLowerCase();
    let firebaseUser;
    try {
      firebaseUser = await auth.getUserByEmail(email);
    } catch (error) {
      if ((error as { code?: string })?.code !== "auth/user-not-found") throw error;
      const name = typeof userinfo.name === "string" ? userinfo.name.slice(0, 100) : "";
      firebaseUser = await auth.createUser({ email, emailVerified: true, ...(name ? { displayName: name } : {}) });
    }
    if (firebaseUser.disabled) throw new Error("This Firebase account is disabled.");
    if (!firebaseUser.emailVerified) firebaseUser = await auth.updateUser(firebaseUser.uid, { emailVerified: true });
    const customToken = await auth.createCustomToken(firebaseUser.uid, { cyberKingLogin: true });
    const result = NextResponse.redirect(new URL("/auth/cyberking/complete", request.url));
    result.cookies.set("ck_firebase_handoff", customToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/auth/cyberking/session", maxAge: 60 });
    return clearFlowCookies(result);
  } catch (error) {
    return clearFlowCookies(NextResponse.json({ error: error instanceof Error ? error.message : "Cyber King sign-in failed." }, { status: 401 }));
  }
}
