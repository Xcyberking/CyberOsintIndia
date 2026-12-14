"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Clock3, CreditCard, ShieldCheck, XCircle } from "lucide-react";

const demoPlans = [
  { id: "starter", name: "Starter", price: 49, credits: 100, days: 7 },
  { id: "pro", name: "Pro", price: 149, credits: 500, days: 30 },
  { id: "business", name: "Business", price: 399, credits: 2000, days: 90 }
];

export default function PaymentDemoPage() {
  const [planId, setPlanId] = useState("pro");
  const [utr, setUtr] = useState("");
  const [status, setStatus] = useState<"idle" | "checking" | "success" | "failed">("idle");
  const [message, setMessage] = useState("");
  const plan = useMemo(() => demoPlans.find(item => item.id === planId) || demoPlans[1], [planId]);

  function verifyDemoUtr() {
    const value = utr.trim().toUpperCase();
    if (value.length < 6 || value.length > 80) {
      setStatus("failed");
      setMessage("Enter a demo UTR with 6–80 characters.");
      return;
    }
    setStatus("checking");
    setMessage("Checking the simulated gateway response…");
    window.setTimeout(() => {
      if (value === "DEMO-SUCCESS-123456") {
        setStatus("success");
        setMessage("Demo verification successful. This is a test result only; no payment was collected and no real plan was activated.");
      } else {
        setStatus("failed");
        setMessage("Demo gateway returned found:false. No plan or wallet balance was changed.");
      }
    }, 650);
  }

  return <main style={{minHeight:"100vh",background:"linear-gradient(145deg,#f4f8ff,#eaf2ff)",padding:"22px 14px",color:"#10234a"}}>
    <div style={{maxWidth:720,margin:"0 auto"}}>
      <Link href="/" style={{display:"inline-flex",alignItems:"center",gap:8,color:"#0757e9",fontWeight:700,textDecoration:"none",marginBottom:18}}><ArrowLeft size={18}/> Back to CyberX</Link>
      <header style={{background:"linear-gradient(120deg,#071f52,#0757e9)",borderRadius:22,padding:22,color:"#fff",boxShadow:"0 18px 42px #0757e933"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}><CreditCard size={22}/><span style={{fontWeight:800,letterSpacing:1}}>PAYMENT CHECKOUT</span></div>
        <h1 style={{fontSize:27,margin:"14px 0 6px"}}>Payment sandbox</h1>
        <p style={{margin:0,color:"#dceaff",lineHeight:1.6}}>Test the plan selection and UTR verification screens without collecting money.</p>
      </header>

      <section style={{background:"#fff",border:"1px solid #d8e7fb",borderRadius:18,padding:18,marginTop:16,boxShadow:"0 8px 24px #0757e910"}}>
        <h2 style={{fontSize:18,margin:"0 0 14px"}}>1. Select a sample plan</h2>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:10}}>
          {demoPlans.map(item=><button key={item.id} onClick={()=>{setPlanId(item.id);setStatus("idle");setMessage("");}} style={{textAlign:"left",padding:14,borderRadius:14,border:planId===item.id?"2px solid #0878ff":"1px solid #d7e4f5",background:planId===item.id?"#eff6ff":"#fff",color:"#10234a",cursor:"pointer"}}>
            <b>{item.name}</b><div style={{fontSize:22,fontWeight:800,margin:"8px 0",color:"#0757e9"}}>₹{item.price}</div><small>{item.credits} demo credits · {item.days} days</small>
          </button>)}
        </div>
        <div style={{display:"flex",justifyContent:"space-between",gap:12,borderTop:"1px solid #e5edf8",marginTop:16,paddingTop:14}}><span>Sample total</span><b>₹{plan.price}.00</b></div>
      </section>

      <section style={{background:"#fff",border:"1px solid #d8e7fb",borderRadius:18,padding:18,marginTop:14,boxShadow:"0 8px 24px #0757e910"}}>
        <h2 style={{fontSize:18,margin:"0 0 8px"}}>2. Sample QR preview</h2>
        <div style={{display:"grid",placeItems:"center",padding:18,background:"#f7faff",borderRadius:14}}>
          <div aria-label="Non-scannable demo QR illustration" style={{width:190,height:190,background:"#fff",border:"8px solid #fff",boxShadow:"0 0 0 1px #dce8f8",display:"grid",gridTemplateColumns:"repeat(15,1fr)",gap:2,padding:5}}>
            {Array.from({length:225},(_,i)=>{const x=i%15,y=Math.floor(i/15);const finder=(x<5&&y<5)||(x>9&&y<5)||(x<5&&y>9);const on=finder?((x%10===0)||(y%10===0)||(x%4===1&&y%4===1)):((x*7+y*11+x*y)%5<2);return <span key={i} style={{background:on?"#10234a":"#fff",borderRadius:1}}/>})}
          </div>
          <b style={{marginTop:12,color:"#0757e9"}}>DEMO QR · NOT SCANNABLE</b>
          <small style={{color:"#60738f",textAlign:"center",marginTop:5}}>No real UPI address or payment intent is embedded.</small>
        </div>
      </section>

      <section style={{background:"#fff",border:"1px solid #d8e7fb",borderRadius:18,padding:18,marginTop:14,boxShadow:"0 8px 24px #0757e910"}}>
        <h2 style={{fontSize:18,margin:"0 0 8px"}}>3. Enter a test UTR</h2>
        <label htmlFor="demo-utr" style={{display:"block",fontWeight:700,fontSize:13,margin:"14px 0 7px"}}>Demo UTR / transaction reference</label>
        <input id="demo-utr" value={utr} onChange={e=>{setUtr(e.target.value);setStatus("idle");setMessage("");}} placeholder="Enter demo UTR" maxLength={80} style={{width:"100%",padding:14,border:"1px solid #cbdcf2",borderRadius:12,fontSize:15,boxSizing:"border-box",color:"#10234a"}}/>
        <button onClick={verifyDemoUtr} disabled={status==="checking"} style={{width:"100%",padding:14,marginTop:12,border:0,borderRadius:12,background:"#0757e9",color:"#fff",fontWeight:800,fontSize:14,cursor:"pointer",opacity:status==="checking" ? 0.65 : 1}}>{status==="checking"?"Checking…":"Verify demo UTR"}</button>
        {message&&<div role="status" style={{display:"flex",alignItems:"flex-start",gap:9,marginTop:14,padding:13,borderRadius:12,background:status==="success"?"#ecfdf3":status==="failed"?"#fff1f2":"#eff6ff",color:status==="success"?"#166534":status==="failed"?"#b42318":"#0757e9",lineHeight:1.5}}>
          {status==="success"?<CheckCircle2 size={19}/>:status==="failed"?<XCircle size={19}/>:<Clock3 size={19}/>}<span>{message}</span>
        </div>}
        <div style={{marginTop:14,padding:12,borderRadius:12,background:"#f7faff",fontSize:13,lineHeight:1.6}}>
          <b>Test values</b><br/>Success: <code>DEMO-SUCCESS-123456</code><br/>Failure: any other value.
        </div>
      </section>

      <div style={{display:"flex",alignItems:"flex-start",gap:9,marginTop:16,padding:14,border:"1px solid #f3d28a",borderRadius:14,background:"#fff9e9",color:"#79520a",fontSize:13,lineHeight:1.6}}>
        <ShieldCheck size={18} style={{flex:"none",marginTop:1}}/><span><b>Sandbox only.</b> This page does not call FamGetway, create a real QR, collect a payment, write payment records, change wallet balances, or activate any real subscription. The success response is simulated locally.</span>
      </div>
    </div>
  </main>;
}
