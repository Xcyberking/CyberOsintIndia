import "server-only";

export const KILO_API_URL = "https://api.kilo.ai/api/gateway/chat/completions";
export const KILO_DEFAULT_MODEL = "upstage/solar-mini-4-5-free";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export async function callKiloAi(
  messages: ChatMessage[],
  options: {
    model?: string;
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
  } = {}
): Promise<{ content: string; model: string }> {
  const model = options.model || process.env.KILO_AI_MODEL || KILO_DEFAULT_MODEL;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json"
  };
  if (process.env.KILO_AI_API_KEY) {
    headers.Authorization = "Bearer " + process.env.KILO_AI_API_KEY;
  }

  const response = await fetch(KILO_API_URL, {
    method: "POST",
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(options.timeoutMs ?? 20000),
    body: JSON.stringify({
      model,
      messages,
      temperature: options.temperature ?? 0.65,
      max_tokens: options.maxTokens ?? 550
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`AI gateway HTTP ${response.status}: ${errText.slice(0, 180)}`);
  }

  const data = (await response.json().catch(() => null)) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  } | null;

  const content = String(data?.choices?.[0]?.message?.content || "").trim();
  if (!content) throw new Error("AI gateway returned an empty reply.");
  return { content, model: String(data?.model || model) };
}
