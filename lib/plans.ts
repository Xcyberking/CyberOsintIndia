export type ToolTier = "free" | "paid" | "pro" | "premium";

export const TOOL_TIERS: { key: ToolTier; label: string; description: string; level: number }[] = [
  { key: "free", label: "Free", description: "Available to everyone (no paid plan needed)", level: 0 },
  { key: "paid", label: "Paid", description: "Requires any active Paid, Pro or Premium plan", level: 1 },
  { key: "pro", label: "Pro", description: "Requires an active Pro or Premium plan", level: 2 },
  { key: "premium", label: "Premium", description: "Requires an active Premium plan only", level: 3 }
];

export const TIER_LEVEL: Record<ToolTier, number> = {
  free: 0,
  paid: 1,
  pro: 2,
  premium: 3
};

export const TIER_LABEL: Record<ToolTier, string> = {
  free: "Free",
  paid: "Paid",
  pro: "Pro",
  premium: "Premium"
};

export function normalizeTier(value: unknown, fallback: ToolTier = "free"): ToolTier {
  const s = String(value || "").trim().toLowerCase();
  if (s === "free" || s === "paid" || s === "pro" || s === "premium") return s;
  return fallback;
}

export function inferTierFromPlanName(planName: unknown, explicitTier?: unknown): ToolTier {
  if (explicitTier) {
    const t = String(explicitTier).trim().toLowerCase();
    if (t === "free" || t === "paid" || t === "pro" || t === "premium") return t;
  }
  const name = String(planName || "").trim().toLowerCase();
  if (!name || name === "free" || name === "none") return "free";
  if (/premium|ultra|elite|vip|enterprise|max|lifetime|master/.test(name)) return "premium";
  if (/pro|plus|business|advance|growth|gold/.test(name)) return "pro";
  return "paid";
}

export function isPlanCurrentlyActive(planName: unknown, planExpiresAt: unknown): boolean {
  const name = String(planName || "").trim().toLowerCase();
  if (!name || name === "free" || name === "none") return false;
  if (!planExpiresAt) return true;
  const ms = new Date(String(planExpiresAt)).getTime();
  if (Number.isNaN(ms)) return false;
  return ms > Date.now();
}

export function getUserEffectiveTier(
  planName: unknown,
  planExpiresAt: unknown,
  role?: unknown,
  explicitPlanTier?: unknown
): ToolTier {
  if (String(role || "").toLowerCase() === "admin") return "premium";
  if (!isPlanCurrentlyActive(planName, planExpiresAt)) return "free";
  return inferTierFromPlanName(planName, explicitPlanTier);
}

export function getToolRequiredTier(tool: { config?: Record<string, unknown> | null; price_inr?: unknown } | null | undefined): ToolTier {
  const raw = tool?.config && typeof tool.config === "object" ? tool.config.required_tier : undefined;
  if (raw) return normalizeTier(raw, "free");
  return Number(tool?.price_inr || 0) > 0 ? "paid" : "free";
}

export function canUserAccessToolTier(
  userRole: unknown,
  planName: unknown,
  planExpiresAt: unknown,
  requiredTier: ToolTier,
  explicitPlanTier?: unknown
): boolean {
  if (requiredTier === "free") return true;
  if (String(userRole || "").toLowerCase() === "admin") return true;
  const userTier = getUserEffectiveTier(planName, planExpiresAt, userRole, explicitPlanTier);
  return TIER_LEVEL[userTier] >= TIER_LEVEL[requiredTier];
}
