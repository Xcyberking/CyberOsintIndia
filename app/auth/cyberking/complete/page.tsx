"use client";
import { useEffect, useRef, useState } from "react";
import { signInWithCustomToken } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";
export default function CyberKingCompletePage() {
  const started = useRef(false);
  const [message, setMessage] = useState("Completing secure sign-in…");
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        if (!firebaseAuth) throw new Error("Firebase is not configured for this website.");
        const response = await fetch("/api/auth/cyberking/session", { method: "POST", credentials: "same-origin", cache: "no-store" });
        const body = await response.json().catch(() => ({})) as { customToken?: string; error?: string };
        if (!response.ok || !body.customToken) throw new Error(body.error || "The secure sign-in handoff expired. Please try again.");
        await signInWithCustomToken(firebaseAuth, body.customToken);
        await firebaseAuth.currentUser?.getIdToken(true);
        window.location.replace("/");
      } catch (error) { setMessage(error instanceof Error ? error.message : "Cyber King sign-in failed."); }
    })();
  }, []);
  return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:24,background:"#f3f7fc"}}><section style={{width:"min(100%,420px)",padding:28,borderRadius:20,background:"#fff",border:"1px solid #dbe7f5",boxShadow:"0 16px 45px rgba(20,65,120,.08)",textAlign:"center"}}><div style={{width:48,height:48,margin:"0 auto 16px",borderRadius:15,display:"grid",placeItems:"center",background:"#e8f2ff",color:"#0866cc",fontSize:23}}>✦</div><h1 style={{margin:"0 0 10px",fontSize:22,color:"#10243e"}}>Cyber King Login</h1><p style={{margin:0,color:"#52657c",lineHeight:1.6}}>{message}</p>{message !== "Completing secure sign-in…" && <a href="/" style={{display:"inline-block",marginTop:18,color:"#0866cc",fontWeight:700}}>Return to Cyber OSINT India</a>}</section></main>;
}
