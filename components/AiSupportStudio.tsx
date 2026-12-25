"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Mic, MicOff, Phone, PhoneOff, RotateCcw, Send, Sparkles, Volume2, VolumeX
} from "lucide-react";
import { createClient } from "@/lib/firebase/compat";
import AiGirlAvatar from "./AiGirlAvatar";

type Msg = { id: string; role: "user" | "assistant"; content: string; ts: string };

const backend = createClient();

const QUICK_PROMPTS = [
  "Mera plan status aur expiry kya hai?",
  "Aaj maine kitna use kiya?",
  "Mera payment status check karo",
  "Abhi kaun se offers chal rahe hain?",
  "Tools kaise use kare?"
];

type SpeechRecognitionCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string }; isFinal?: boolean }> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/[*_#`~>]/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export default function AiSupportStudio() {
  const [messages, setMessages] = useState<Msg[]>([
    {
      id: "welcome",
      role: "assistant",
      content: "Hi! Main Aria hoon, tumhari CyberX AI assistant. Main tumhara plan, aaj ka usage, payment status, offers aur tools sab check karke help kar sakti hoon. Chat karo ya Voice Call start karo!",
      ts: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    }
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [avatarState, setAvatarState] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [inCall, setInCall] = useState(false);
  const [muted, setMuted] = useState(false);
  const [callSec, setCallSec] = useState(0);
  const [voiceNote, setVoiceNote] = useState("");
  const [interimText, setInterimText] = useState("");

  const chatEndRef = useRef<HTMLDivElement>(null);
  const recRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);
  const inCallRef = useRef(false);
  const mutedRef = useRef(false);
  const busyRef = useRef(false);
  const messagesRef = useRef<Msg[]>(messages);

  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { inCallRef.current = inCall; }, [inCall]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => { busyRef.current = busy; }, [busy]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy, interimText]);

  useEffect(() => {
    if (!inCall) { setCallSec(0); return; }
    const timer = window.setInterval(() => setCallSec(s => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [inCall]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setAvatarState(prev => (prev === "speaking" ? (inCallRef.current && !mutedRef.current ? "listening" : "idle") : prev));
  }, []);

  const stopListening = useCallback(() => {
    try { recRef.current?.abort(); } catch {}
    recRef.current = null;
    setInterimText("");
  }, []);

  const pickFemaleVoice = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    const preferred = [
      (v: SpeechSynthesisVoice) => /hi-IN/i.test(v.lang) && /female|neerja|heera|kalpana|swara|google/i.test(v.name),
      (v: SpeechSynthesisVoice) => /en-IN/i.test(v.lang) && /female|neerja|heera|aditi|raveena|google/i.test(v.name),
      (v: SpeechSynthesisVoice) => /en-/i.test(v.lang) && /female|samantha|victoria|karen|zira|aria|jenny|ava|nova|google uk english female/i.test(v.name),
      (v: SpeechSynthesisVoice) => /hi-IN|en-IN/i.test(v.lang)
    ];
    for (const matcher of preferred) {
      const hit = voices.find(matcher);
      if (hit) return hit;
    }
    return voices[0] || null;
  }, []);

  const startListening = useCallback((sendFn: (text: string, voiceMode: boolean) => void) => {
    if (typeof window === "undefined") return;
    const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceNote("Voice mic is browser me supported nahi hai—type karke chat karo, Aria bolkar reply karegi!");
      return;
    }
    stopListening();
    try {
      const rec = new Ctor();
      rec.lang = "hi-IN";
      rec.continuous = false;
      rec.interimResults = true;
      recRef.current = rec;
      setVoiceNote("");
      setAvatarState("listening");

      let finalTranscript = "";
      rec.onresult = (e) => {
        let interim = "";
        for (let i = 0; i < e.results.length; i++) {
          const item = e.results[i];
          const text = item[0]?.transcript || "";
          if (item.isFinal) finalTranscript += text + " ";
          else interim += text;
        }
        setInterimText((finalTranscript + interim).trim());
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          setVoiceNote("Microphone permission allow karo Voice Call ke liye.");
          setInCall(false);
          setAvatarState("idle");
        } else if (e.error !== "aborted" && e.error !== "no-speech") {
          setVoiceNote("Mic sun nahi paya, dobara bolo ya type karo.");
        }
      };
      rec.onend = () => {
        recRef.current = null;
        const spoken = finalTranscript.trim();
        setInterimText("");
        if (spoken && !busyRef.current) {
          sendFn(spoken, inCallRef.current);
        } else if (inCallRef.current && !mutedRef.current && !busyRef.current) {
          window.setTimeout(() => {
            if (inCallRef.current && !mutedRef.current && !busyRef.current) {
              startListening(sendFn);
            }
          }, 350);
        } else if (!busyRef.current) {
          setAvatarState("idle");
        }
      };
      rec.start();
    } catch {
      setVoiceNote("Mic start nahi hua. Chat box me type karke pooch sakte ho!");
      setAvatarState("idle");
    }
  }, [stopListening]);

  const speakText = useCallback((text: string, onDone?: () => void) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      onDone?.();
      return;
    }
    const clean = cleanForSpeech(text);
    if (!clean) { onDone?.(); return; }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    const voice = pickFemaleVoice();
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    } else {
      utter.lang = "en-IN";
    }
    utter.rate = 1.02;
    utter.pitch = 1.12;
    utter.onstart = () => setAvatarState("speaking");
    utter.onend = () => {
      setAvatarState(inCallRef.current && !mutedRef.current ? "listening" : "idle");
      onDone?.();
    };
    utter.onerror = () => {
      setAvatarState("idle");
      onDone?.();
    };
    setAvatarState("speaking");
    window.speechSynthesis.speak(utter);
  }, [pickFemaleVoice]);

  const sendMessage = useCallback(async (rawText: string, voiceMode = false) => {
    const text = rawText.trim();
    if (!text || busyRef.current) return;
    stopListening();
    stopSpeaking();

    const userMsg: Msg = {
      id: "u-" + Date.now(),
      role: "user",
      content: text,
      ts: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    };
    const nextHistory = [...messagesRef.current, userMsg];
    setMessages(nextHistory);
    setInput("");
    setBusy(true);
    setAvatarState("thinking");

    try {
      let token = "";
      if (backend) {
        const { data: { user } } = await backend.auth.getUser();
        if (user?.getIdToken) token = await user.getIdToken();
      }
      const res = await fetch("/api/ai/support", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {})
        },
        body: JSON.stringify({
          voiceMode,
          messages: nextHistory.slice(-10).map(m => ({ role: m.role, content: m.content }))
        })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) throw new Error(body.error || "Aria abhi busy hai, thodi der me try karo.");

      const replyText = String(body.reply || "");
      const aiMsg: Msg = {
        id: "a-" + Date.now(),
        role: "assistant",
        content: replyText,
        ts: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      };
      setMessages(prev => [...prev, aiMsg]);
      setBusy(false);

      if (autoSpeak || voiceMode || inCallRef.current) {
        speakText(replyText, () => {
          if (inCallRef.current && !mutedRef.current) {
            window.setTimeout(() => {
              if (inCallRef.current && !mutedRef.current && !busyRef.current) {
                startListening((spoken, vm) => { void sendMessage(spoken, vm); });
              }
            }, 300);
          }
        });
      } else {
        setAvatarState("idle");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error.";
      setMessages(prev => [...prev, {
        id: "e-" + Date.now(),
        role: "assistant",
        content: "Oops! " + msg,
        ts: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      }]);
      setBusy(false);
      setAvatarState("idle");
    }
  }, [autoSpeak, speakText, startListening, stopListening, stopSpeaking]);

  useEffect(() => {
    return () => {
      stopListening();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopListening]);

  const startCall = () => {
    setInCall(true);
    setMuted(false);
    setVoiceNote("");
    speakText("Hello! Call connect ho gayi hai. Bolo main tumhari kaise help karoon?", () => {
      if (inCallRef.current && !mutedRef.current) {
        startListening((spoken, vm) => { void sendMessage(spoken, vm); });
      }
    });
  };

  const endCall = () => {
    setInCall(false);
    setMuted(false);
    stopListening();
    stopSpeaking();
    setAvatarState("idle");
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (next) {
      stopListening();
      if (avatarState === "listening") setAvatarState("idle");
    } else if (inCall && !busy) {
      startListening((spoken, vm) => { void sendMessage(spoken, vm); });
    }
  };

  const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const stateLabel =
    avatarState === "speaking" ? "Speaking…" :
    avatarState === "listening" ? "Listening…" :
    avatarState === "thinking" ? "Thinking…" :
    inCall ? "On Call" : "Online";

  return (
    <section className="aria-studio">
      <div className="aria-left-pane">
        <div className="aria-header-chip">
          <Sparkles size={13} />
          <span>Aria · AI Support Assistant</span>
        </div>

        <AiGirlAvatar state={avatarState} inCall={inCall} />

        <div className={"aria-status-pill " + avatarState}>
          <i />
          <span>{stateLabel}</span>
          {inCall && <b>· {fmtTime(callSec)}</b>}
        </div>

        {interimText && <div className="aria-interim">&ldquo;{interimText}&rdquo;</div>}
        {voiceNote && <div className="aria-voice-note">{voiceNote}</div>}

        <div className="aria-call-controls">
          {!inCall ? (
            <button type="button" className="aria-call-btn start" onClick={startCall}>
              <Phone size={17} /> Start Voice Call
            </button>
          ) : (
            <>
              <button type="button" className={"aria-ctrl-btn " + (muted ? "muted" : "")} onClick={toggleMute} title={muted ? "Unmute" : "Mute"}>
                {muted ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
              <button type="button" className="aria-call-btn end" onClick={endCall}>
                <PhoneOff size={17} /> End Call
              </button>
            </>
          )}
          <button type="button" className="aria-ctrl-btn" onClick={() => { if (autoSpeak) stopSpeaking(); setAutoSpeak(v => !v); }} title={autoSpeak ? "Auto-voice ON" : "Auto-voice OFF"}>
            {autoSpeak ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
        </div>
      </div>

      <div className="aria-chat-pane">
        <div className="aria-chat-top">
          <div>
            <strong>Chat & Live Support</strong>
            <small>Knows your plan, today&apos;s usage, payments, offers & tools</small>
          </div>
          <button type="button" className="secondary-btn aria-reset-btn" onClick={() => {
            stopSpeaking();
            setMessages([{
              id: "reset-" + Date.now(),
              role: "assistant",
              content: "Fresh chat start! Batao kya check karun — plan, usage, payment ya offers?",
              ts: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            }]);
          }}>
            <RotateCcw size={13} /> New
          </button>
        </div>

        <div className="aria-messages">
          {messages.map(m => (
            <div className={"aria-msg-row " + m.role} key={m.id}>
              {m.role === "assistant" && <AiGirlAvatar state={avatarState} size="sm" />}
              <div className={"aria-bubble " + m.role}>
                <p>{m.content}</p>
                <div className="aria-bubble-foot">
                  <span>{m.ts}</span>
                  {m.role === "assistant" && (
                    <button type="button" onClick={() => speakText(m.content)} aria-label="Play voice">
                      <Volume2 size={13} /> Listen
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          {busy && (
            <div className="aria-msg-row assistant">
              <AiGirlAvatar state="thinking" size="sm" />
              <div className="aria-bubble assistant typing">
                <span /><span /><span />
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <div className="aria-quick-row">
          {QUICK_PROMPTS.map(q => (
            <button key={q} type="button" className="aria-quick-chip" disabled={busy} onClick={() => void sendMessage(q, false)}>
              {q}
            </button>
          ))}
        </div>

        <form className="aria-input-bar" onSubmit={e => { e.preventDefault(); void sendMessage(input, false); }}>
          <button
            type="button"
            className={"aria-mic-btn " + (avatarState === "listening" ? "listening" : "")}
            title="Speak a message"
            onClick={() => {
              if (avatarState === "listening") { stopListening(); setAvatarState("idle"); }
              else startListening((spoken) => { void sendMessage(spoken, false); });
            }}
          >
            <Mic size={17} />
          </button>
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Poocho apna plan, usage, payment, offers ya tools…"
            disabled={busy}
          />
          <button type="submit" className="primary-btn aria-send-btn" disabled={busy || !input.trim()}>
            <Send size={16} />
          </button>
        </form>
      </div>
    </section>
  );
}
