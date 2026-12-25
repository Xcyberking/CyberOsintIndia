"use client";

type Props = {
  state: "idle" | "listening" | "thinking" | "speaking";
  inCall?: boolean;
  size?: "lg" | "sm";
};

export default function AiGirlAvatar({ state, inCall = false, size = "lg" }: Props) {
  const isSpeaking = state === "speaking";
  const isListening = state === "listening";
  const isThinking = state === "thinking";

  if (size === "sm") {
    return (
      <div className={"aria-mini-avatar " + (isSpeaking ? "speaking" : "")}>
        <img src="/ai-assistant.jpg" alt="Aria AI Assistant" />
      </div>
    );
  }

  return (
    <div className={`aria-stage ${state} ${inCall ? "in-call" : ""}`}>
      <div className="aria-aura-ring ring-1" />
      <div className="aria-aura-ring ring-2" />

      <div className="aria-portrait-window">
        {/* Native 736x1308 ratio canvas keeps animated mouth locked to exact mouth pixels on every screen */}
        <div className={`aria-motion-canvas ${state}`}>
          <img src="/ai-assistant.jpg" alt="Aria — CyberX AI Girl Assistant" draggable={false} />

          {/* Speaking mouth lip-sync overlay locked onto her mouth position */}
          <div className={`aria-mouth-anchor ${isSpeaking ? "is-speaking" : ""}`} aria-hidden="true">
            <svg viewBox="0 0 60 36" className="aria-mouth-svg">
              <defs>
                <radialGradient id="ariaMouthGrad" cx="50%" cy="35%" r="65%">
                  <stop offset="0%" stopColor="#9b2c4b" />
                  <stop offset="60%" stopColor="#d15b79" />
                  <stop offset="100%" stopColor="#f39bb1" />
                </radialGradient>
              </defs>
              {/* Soft upper/lower lips & inner mouth opening */}
              <ellipse className="mouth-cavity" cx="30" cy="18" rx="18" ry="11" fill="url(#ariaMouthGrad)" />
              <path className="mouth-teeth" d="M16 14 Q30 11 44 14 Q30 17 16 14 Z" fill="#fff7f9" />
              <ellipse className="mouth-tongue" cx="30" cy="24" rx="9" ry="5" fill="#f79bb4" />
            </svg>
          </div>

          {/* Subtle blush/glow pulse when speaking or happy */}
          <div className={`aria-cheek-glow left ${isSpeaking || isListening ? "on" : ""}`} />
          <div className={`aria-cheek-glow right ${isSpeaking || isListening ? "on" : ""}`} />
        </div>
      </div>

      {/* Live voice equalizer bar */}
      <div className={`aria-eq ${isSpeaking || isListening || isThinking ? "active" : ""}`} aria-hidden="true">
        <span /><span /><span /><span /><span /><span /><span />
      </div>
    </div>
  );
}
