import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export async function GET() {
  try {
    const snap = await adminDb().collection("announcements").where("active", "==", true).limit(30).get();
    const announcements = snap.docs
      .map(doc => {
        const d = doc.data() || {};
        return {
          id: doc.id,
          title: String(d.title || ""),
          body: String(d.body || ""),
          created_at: String(d.created_at || "")
        };
      })
      .filter(a => a.title)
      .sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
    return NextResponse.json({ ok: true, announcements }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Could not load announcements.", announcements: [] }, { status: 500 });
  }
}
