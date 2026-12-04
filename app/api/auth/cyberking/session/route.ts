import { NextRequest, NextResponse } from "next/server";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const token = request.cookies.get("ck_firebase_handoff")?.value;
  const response = token ? NextResponse.json({ customToken: token }, { headers: { "Cache-Control": "no-store", "Pragma": "no-cache" } }) : NextResponse.json({ error: "Sign-in handoff expired. Please try again." }, { status: 401 });
  response.cookies.set("ck_firebase_handoff", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/auth/cyberking/session", maxAge: 0 });
  return response;
}
