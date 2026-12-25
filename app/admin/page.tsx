"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/firebase/compat";
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, Bell, CheckCircle2,
  ChevronRight, CreditCard, Crown, Eye, EyeOff, FileClock, Gift, Globe2,
  IndianRupee, LayoutDashboard, Link2, LockKeyhole, LogOut, Megaphone, Menu,
  Pencil, Plus, RefreshCw, Save, Search, Send, Settings, Shield, ShieldCheck,
  Sparkles, Ticket, Trash2, TrendingUp, UserCircle, Users, Wrench, X, Zap
} from "lucide-react";
import {
  getToolRequiredTier, inferTierFromPlanName, isPlanCurrentlyActive,
  TIER_LABEL, TOOL_TIERS, type ToolTier
} from "@/lib/plans";
import "./admin.css";

type AuthUser = {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  getIdToken?: () => Promise<string>;
  getIdTokenResult?: () => Promise<{ claims: Record<string, unknown> }>;
};
type Row = Record<string, unknown>;
type NoticeType = "success" | "error" | "info";
type ConfirmState = {
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
};
type SectionKey =
  | "dashboard" | "analytics" | "users" | "tools" | "plans" | "offers"
  | "payments" | "support" | "announcements" | "logs" | "ai" | "profile" | "settings";
type Section = { key: SectionKey; label: string; table?: string; description: string; icon: typeof Shield };

const sections: Section[] = [
  { key: "dashboard", label: "Dashboard", description: "Live overview of revenue, users, plans, tools and offers", icon: LayoutDashboard },
  { key: "analytics", label: "Analytics", description: "Key platform growth and subscription metrics", icon: Activity },
  { key: "users", label: "Users & Plans", table: "profiles", description: "Manage accounts, roles, status, and active subscriptions", icon: Users },
  { key: "tools", label: "Tools & Access", table: "tools", description: "Create tools and set plan access tier (Free, Paid, Pro, Premium)", icon: Wrench },
  { key: "plans", label: "Plans & Pricing", table: "premium_plans", description: "Set plan names, tiers, prices (₹) and validity days", icon: Crown },
  { key: "offers", label: "Offers & Alerts", description: "Publish live offers that notify all users on the Home page", icon: Gift },
  { key: "payments", label: "Payments", table: "payment_records", description: "Auto-verified FamPay UPI payments and revenue summary", icon: CreditCard },
  { key: "support", label: "Support Center", table: "support_tickets", description: "Reply to and resolve user support tickets", icon: Ticket },
  { key: "announcements", label: "Announcements", table: "announcements", description: "Broadcast service notices to the user Notification Bell", icon: Megaphone },
  { key: "logs", label: "Activity Log", table: "admin_audit_logs", description: "Audit trail of administrator actions", icon: FileClock },
  { key: "profile", label: "My Profile", description: "Update your administrator identity, avatar and password", icon: UserCircle },
  { key: "ai", label: "AI Assistant", description: "Configure Aria (Kilo AI), auto festival 50%/60% offers & calendar", icon: Sparkles },
  { key: "settings", label: "Settings", table: "site_settings", description: "UPI auto-approval gateway, Telegram 2FA and site config", icon: Settings }
];

const tableByKey: Partial<Record<SectionKey, string>> = {
  users: "profiles",
  tools: "tools",
  plans: "premium_plans",
  payments: "payment_records",
  support: "support_tickets",
  announcements: "announcements",
  logs: "admin_audit_logs",
  settings: "site_settings"
};

const backend = createClient();

function valueText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function rawStr(value: unknown, fallback = ""): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}

function dateText(value: unknown): string {
  if (!value) return "—";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

const rupees = (value: unknown) => "₹" + (Math.round(Number(value || 0) * 100) / 100).toFixed(2);

function daysLeftText(expiresAt: unknown): string {
  if (!expiresAt) return "No expiry";
  const ms = new Date(String(expiresAt)).getTime();
  if (Number.isNaN(ms)) return "—";
  const diff = Math.ceil((ms - Date.now()) / 86400000);
  if (diff <= 0) return "Expired";
  return `${diff}d left`;
}

export default function AdminPage() {
  const [section, setSection] = useState<SectionKey>("dashboard");
  const [navOpen, setNavOpen] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [checking, setChecking] = useState(true);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);

  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<NoticeType>("info");
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [selectedUser, setSelectedUser] = useState<Row | null>(null);
  const [userDetail, setUserDetail] = useState<{ payments: Row[]; queries: Row[] }>({ payments: [], queries: [] });
  const [userDetailLoading, setUserDetailLoading] = useState(false);
  const [userExportBusy, setUserExportBusy] = useState(false);
  const [userFilter, setUserFilter] = useState<"all" | "active" | "paid" | "suspended" | "banned" | "admin">("all");

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState("");

  const [counts, setCounts] = useState<Record<string, number>>({});
  const [revenue, setRevenue] = useState({ total: 0, today: 0, approvedCount: 0, activeSubscribers: 0 });
  const [recentPayments, setRecentPayments] = useState<Row[]>([]);

  const [userEdits, setUserEdits] = useState<Record<string, { role: string; status: string }>>({});
  const [planEdits, setPlanEdits] = useState<Record<string, string>>({});
  const [adminPlans, setAdminPlans] = useState<{ id: string; name: string; price_inr: number; duration_days: number }[]>([]);
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});

  // Offers state
  const [offers, setOffers] = useState<Row[]>([]);
  const [offersLoading, setOffersLoading] = useState(false);
  const [offerForm, setOfferForm] = useState({
    id: "",
    title: "",
    description: "",
    badge: "ONE-TIME OFFER",
    discount_text: "",
    price_inr: "",
    original_price_inr: "",
    duration_days: "30",
    tier: "pro",
    cta_label: "Claim Offer",
    cta_target: "Store",
    plan_id: "",
    expires_at: "",
    active: true,
    send_notification: true
  });
  const [offerSaving, setOfferSaving] = useState(false);

  // Admin Profile state
  const [adminProfileDraft, setAdminProfileDraft] = useState({ display_name: "", username: "", bio: "" });
  const [adminAvatarUrl, setAdminAvatarUrl] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState({ current: "", next: "", confirm: "" });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [adminProfileSaving, setAdminProfileSaving] = useState(false);

  // Telegram 2FA state
  const otpStartRef = useRef(false);
  const [otpPending, setOtpPending] = useState(false);
  const [otpChallenge, setOtpChallenge] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [securityBotToken, setSecurityBotToken] = useState("");
  const [securityChatId, setSecurityChatId] = useState("");
  const [securityEnabled, setSecurityEnabled] = useState(false);
  const [securityBotConfigured, setSecurityBotConfigured] = useState(false);
  const [securitySaving, setSecuritySaving] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [securityMessage, setSecurityMessage] = useState("");
  const [securityMessageType, setSecurityMessageType] = useState<NoticeType>("info");
  const [adminSessionExpiresAt, setAdminSessionExpiresAt] = useState(0);

  // Payment Gateway state
  const [gatewayConfig, setGatewayConfig] = useState({
    enabled: true,
    upi_id: "anandnothing@fam",
    payee_name: "CyberX OSINT",
    qr_expiry_minutes: "5",
    verify_api_url: "https://famgetway.cyberkingapi.workers.dev/api/fampay"
  });
  const [gatewaySaving, setGatewaySaving] = useState(false);
  const [gatewayMessage, setGatewayMessage] = useState("");
  const [gatewayMessageType, setGatewayMessageType] = useState<NoticeType>("info");

  // AI Assistant & Festival Auto-Offers state
  const [aiConfig, setAiConfig] = useState({
    enabled: true,
    auto_festival_offers: true,
    default_discount_percent: 50,
    assistant_name: "Aria",
    model: "upstage/solar-mini-4-5-free"
  });
  const [aiActiveFestival, setAiActiveFestival] = useState<{ name: string; emoji: string; date: string; defaultDiscount: number } | null>(null);
  const [aiUpcomingFestivals, setAiUpcomingFestivals] = useState<Array<{ slug: string; name: string; emoji: string; date: string; defaultDiscount: number }>>([]);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiRunningOffer, setAiRunningOffer] = useState(false);
  const [aiMessage, setAiMessage] = useState("");
  const [aiMessageType, setAiMessageType] = useState<NoticeType>("info");

  const notify = useCallback((text: string, type: NoticeType = "info") => {
    setMessage(text);
    setMessageType(type);
  }, []);

  const switchSection = useCallback((next: SectionKey) => {
    setSection(next);
    setSearch("");
    setMessage("");
    setForm({});
    setEditingId("");
    setNavOpen(false);
    setUserFilter("all");
  }, []);

  const runConfirmed = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try { await confirmState.onConfirm(); }
    finally { setConfirmBusy(false); setConfirmState(null); }
  };

  const verify = useCallback(async () => {
    if (!backend) { setChecking(false); return; }
    setChecking(true);
    const { data: { user }, error: authError } = await backend.auth.getUser();
    if (authError) {
      setAuthUser(null); setIsAdmin(false); notify(authError.message, "error"); setChecking(false); return;
    }
    setAuthUser(user);
    if (user) {
      let profileQuery = await backend.from("profiles").select("id,email,role,status").eq("id", user.id).maybeSingle();
      if (!profileQuery.data && !profileQuery.error && user.email && user.email_confirmed_at) {
        profileQuery = await backend.from("profiles").select("id,email,role,status").ilike("email", user.email).maybeSingle();
      }
      const profile = profileQuery.data;
      if (profileQuery.error) {
        setIsAdmin(false);
        notify("Admin verification could not read your profile: " + profileQuery.error.message, "error");
      } else {
        const verifiedEmailMatch = Boolean(user.email_confirmed_at && user.email && profile?.email?.toLowerCase() === user.email.toLowerCase());
        const sameAuthUser = profile?.id === user.id;
        const tokenResult = await user.getIdTokenResult?.();
        const identityAllowed = (sameAuthUser || verifiedEmailMatch) && profile?.role === "admin" && profile?.status === "active" && tokenResult?.claims.admin === true;
        let allowed = identityAllowed;
        if (identityAllowed) {
          try {
            const token = await user.getIdToken?.();
            const response = await fetch("/api/admin/2fa", { headers: token ? { Authorization: "Bearer " + token } : {} });
            const security = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(security.error || "Could not verify admin security status.");
            setSecurityEnabled(Boolean(security.enabled));
            setSecurityBotConfigured(Boolean(security.botConfigured));
            setAdminSessionExpiresAt(security.verified ? Number(security.expiresAt) || 0 : 0);
            allowed = !security.botConfigured || Boolean(security.verified);
            if (security.botConfigured && !security.verified) {
              setIsAdmin(false);
              setOtpPending(true);
              if (!otpStartRef.current) {
                otpStartRef.current = true;
                const start = await fetch("/api/admin/2fa", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
                  body: JSON.stringify({ action: "start" })
                });
                const startBody = await start.json().catch(() => ({}));
                if (start.ok && startBody.required) {
                  setOtpChallenge(String(startBody.challengeId || ""));
                  notify("Telegram OTP has been sent. Verify the 6-digit code within 5 minutes.", "info");
                } else if (!start.ok) {
                  otpStartRef.current = false;
                  notify(startBody.error || "Could not send Telegram OTP.", "error");
                }
              } else {
                notify("Enter the Telegram OTP to unlock the Admin Console.", "info");
              }
            } else {
              otpStartRef.current = false;
              setOtpPending(false);
              setOtpChallenge("");
              setOtpCode("");
            }
          } catch (error) {
            allowed = false;
            notify(error instanceof Error ? error.message : "Admin security check failed.", "error");
          }
        }
        setIsAdmin(allowed);
        if (!identityAllowed) notify("Signed in as " + (user.email || "an account") + ", but this account does not have active admin access.", "error");
        else if (allowed) setMessage("");
      }
    } else {
      setIsAdmin(false);
      setAdminSessionExpiresAt(0);
    }
    setChecking(false);
  }, [notify]);

  useEffect(() => {
    void verify();
    if (!backend) return;
    const { data: { subscription } } = backend.auth.onAuthStateChange((_event: string, session: { user: AuthUser } | null) => {
      if (!session) { setAuthUser(null); setIsAdmin(false); setChecking(false); return; }
      window.setTimeout(() => { void verify(); }, 0);
    });
    return () => subscription.unsubscribe();
  }, [verify]);

  useEffect(() => {
    if (!isAdmin || !adminSessionExpiresAt) return;
    const remaining = Math.max(0, adminSessionExpiresAt - Date.now());
    const timer = window.setTimeout(() => { void logout(); }, remaining);
    return () => window.clearTimeout(timer);
  }, [isAdmin, adminSessionExpiresAt]);

  // 7-hour admin session expiry (stays signed in unless manually logged out or 7 hours pass).
  useEffect(() => {
    if (!isAdmin || !authUser?.id) return;
    const key = "cyberx-admin-login-at:" + authUser.id;
    const maxAge = 7 * 60 * 60 * 1000;
    let loginAt = Number(localStorage.getItem(key) || 0);
    if (!loginAt) {
      loginAt = Date.now();
      localStorage.setItem(key, String(loginAt));
    }
    const check = () => {
      const stored = Number(localStorage.getItem(key) || loginAt);
      if (Date.now() - stored >= maxAge) {
        localStorage.removeItem(key);
        void logout();
      }
    };
    check();
    const remaining = Math.max(0, maxAge - (Date.now() - loginAt));
    const timer = window.setTimeout(check, Math.min(remaining, 2147483000));
    const interval = window.setInterval(check, 60 * 1000);
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isAdmin, authUser?.id]);

  const active = sections.find(s => s.key === section)!;

  const loadRows = useCallback(async () => {
    if (!backend || !isAdmin) return;
    const table = tableByKey[section];
    if (!table) { setRows([]); return; }
    setLoading(true);
    const { data, error } = await backend
      .from(table)
      .select("*")
      .order(table === "site_settings" ? "updated_at" : "created_at", { ascending: false })
      .limit(100);
    if (error) notify(error.message, "error");
    else setRows((data || []) as Row[]);
    setLoading(false);
  }, [section, isAdmin, notify]);

  const loadOffers = useCallback(async () => {
    if (!isAdmin || !authUser?.getIdToken) return;
    setOffersLoading(true);
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/admin/offers", { headers: { Authorization: "Bearer " + token } });
      const body = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(body.offers)) setOffers(body.offers as Row[]);
    } catch {}
    setOffersLoading(false);
  }, [isAdmin, authUser]);

  const loadDashboardMetrics = useCallback(async () => {
    if (!backend || !isAdmin) return;
    const tables = ["profiles", "tools", "premium_plans", "payment_records", "support_tickets", "announcements"];
    const [countPairs, paymentsRes, profilesRes] = await Promise.all([
      Promise.all(tables.map(async table => {
        const { count } = await backend.from(table).select("*", { count: "exact", head: true });
        return [table, count || 0] as const;
      })),
      backend.from("payment_records").select("*").order("created_at", { ascending: false }).limit(200),
      backend.from("profiles").select("plan_name,plan_expires_at").limit(500)
    ]);
    setCounts(Object.fromEntries(countPairs));

    const payRows = (paymentsRes.data || []) as Row[];
    setRecentPayments(payRows.slice(0, 6));
    const todayPrefix = new Date().toISOString().slice(0, 10);
    let total = 0;
    let today = 0;
    let approvedCount = 0;
    for (const p of payRows) {
      if (p.status === "approved") {
        const amt = Number(p.amount_inr || 0);
        if (Number.isFinite(amt)) {
          total += amt;
          approvedCount += 1;
          if (String(p.created_at || "").startsWith(todayPrefix)) today += amt;
        }
      }
    }
    const activeSubscribers = ((profilesRes.data || []) as Row[]).filter(u => isPlanCurrentlyActive(u.plan_name, u.plan_expires_at)).length;
    setRevenue({ total, today, approvedCount, activeSubscribers });
  }, [isAdmin]);

  useEffect(() => { void loadRows(); }, [loadRows]);
  useEffect(() => { void loadDashboardMetrics(); }, [loadDashboardMetrics]);
  useEffect(() => { void loadOffers(); }, [loadOffers]);

  useEffect(() => {
    if (!backend || !isAdmin) return;
    void backend.from("premium_plans").select("id,name,price_inr,duration_days").order("price_inr").then(({ data }: { data: unknown[] | null }) => {
      setAdminPlans((data || []) as typeof adminPlans);
    });
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || !authUser?.getIdToken) return;
    let alive = true;
    void (async () => {
      try {
        const token = await authUser.getIdToken!();
        const res = await fetch("/api/admin/payment-settings", { headers: { Authorization: "Bearer " + token } });
        const body = await res.json().catch(() => ({}));
        if (!alive || !res.ok || !body.config) return;
        setGatewayConfig({
          enabled: body.config.enabled !== false,
          upi_id: String(body.config.upi_id || "anandnothing@fam"),
          payee_name: String(body.config.payee_name || "CyberX OSINT"),
          qr_expiry_minutes: String(body.config.qr_expiry_minutes ?? 5),
          verify_api_url: String(body.config.verify_api_url || "https://famgetway.cyberkingapi.workers.dev/api/fampay")
        });
      } catch {}
    })();
    return () => { alive = false; };
  }, [isAdmin, authUser]);

  useEffect(() => {
    if (!backend || !isAdmin || !authUser) return;
    let alive = true;
    void backend.from("profiles").select("display_name,username,bio,avatar_url").eq("id", authUser.id).maybeSingle().then(({ data, error }: { data: Record<string, unknown> | null; error: { message: string } | null }) => {
      if (!alive) return;
      if (error) { notify("Could not load admin profile: " + error.message, "error"); return; }
      setAdminProfileDraft({
        display_name: String(data?.display_name || ""),
        username: String(data?.username || ""),
        bio: String(data?.bio || "")
      });
      setAdminAvatarUrl(String(data?.avatar_url || ""));
    });
    return () => { alive = false; };
  }, [isAdmin, authUser?.id, notify]);

  async function login() {
    if (!backend) { notify("Firebase is not configured.", "error"); return; }
    if (!email.trim() || !password) { notify("Enter both email and password.", "error"); return; }
    setLoginBusy(true); setMessage("");
    try {
      const { error } = await backend.auth.signInWithPassword({ email: email.trim(), password });
      if (error) notify(error.message, "error");
      else { setOtpPending(false); setOtpChallenge(""); setOtpCode(""); await verify(); }
    } finally { setLoginBusy(false); }
  }

  async function oauthLogin(provider: "google" | "github") {
    if (!backend) { notify("Firebase is not configured.", "error"); return; }
    setLoginBusy(true); setMessage("");
    try {
      const { error } = await backend.auth.signInWithOAuth({
        provider,
        options: { redirectTo: window.location.origin + "/auth/callback?next=%2Fadmin", scopes: provider === "github" ? "read:user user:email" : "openid email profile" }
      });
      if (error) notify(error.message, "error");
    } finally { setLoginBusy(false); }
  }

  async function logout() {
    if (backend) {
      try {
        const { data: { user } } = await backend.auth.getUser();
        const token = await user?.getIdToken?.();
        await fetch("/api/admin/2fa", {
          method: "POST",
          headers: token ? { Authorization: "Bearer " + token, "Content-Type": "application/json" } : { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "logout" })
        });
      } catch {}
      await backend.auth.signOut();
    }
    otpStartRef.current = false;
    setOtpPending(false); setOtpChallenge(""); setOtpCode("");
    setAdminSessionExpiresAt(0); setAuthUser(null); setIsAdmin(false); setMessage("");
  }

  async function verifyTelegramOtp() {
    if (!backend || !authUser?.getIdToken || !otpChallenge || otpCode.length !== 6) return;
    setSecuritySaving(true); setMessage("");
    try {
      const token = await authUser.getIdToken();
      const response = await fetch("/api/admin/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "verify", challengeId: otpChallenge, otp: otpCode })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "OTP verification failed.");
      otpStartRef.current = false; setOtpPending(false); setOtpChallenge(""); setOtpCode("");
      notify("Telegram verified! Admin session active for 7 hours.", "success");
      await verify();
    } catch (error) {
      notify(error instanceof Error ? error.message : "OTP verification failed.", "error");
    } finally { setSecuritySaving(false); }
  }

  async function saveTelegramSecurity() {
    if (!backend || !authUser?.getIdToken) return;
    setSecuritySaving(true); setSecurityMessage("");
    try {
      const token = await authUser.getIdToken();
      const response = await fetch("/api/admin/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "settings", botToken: securityBotToken.trim(), chatId: securityChatId.trim(), enabled: true })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not save Telegram settings.");
      setSecurityBotToken(""); setSecurityChatId("");
      setSecurityBotConfigured(true); setSecurityEnabled(true);
      setSecurityMessageType("success");
      setSecurityMessage("Telegram connected! Verify the new login code to continue.");
      setIsAdmin(false); setAdminSessionExpiresAt(0); otpStartRef.current = false;
      await verify();
    } catch (error) {
      setSecurityMessageType("error");
      setSecurityMessage(error instanceof Error ? error.message : "Could not save settings.");
    } finally { setSecuritySaving(false); }
  }

  async function testTelegram() {
    if (!backend || !authUser?.getIdToken || testBusy) return;
    setTestBusy(true); setSecurityMessage("");
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/admin/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "test" })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Test message failed.");
      setSecurityMessageType("success"); setSecurityMessage("Test message sent to Telegram.");
    } catch (error) {
      setSecurityMessageType("error"); setSecurityMessage(error instanceof Error ? error.message : "Test failed.");
    } finally { setTestBusy(false); }
  }

  async function disconnectTelegram() {
    if (!backend || !authUser?.getIdToken) return;
    setSecuritySaving(true); setSecurityMessage("");
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/admin/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "disconnect" })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not disconnect Telegram.");
      setSecurityEnabled(false); setSecurityBotConfigured(false);
      setSecurityMessageType("info"); setSecurityMessage("Telegram bot disconnected.");
    } catch (error) {
      setSecurityMessageType("error"); setSecurityMessage(error instanceof Error ? error.message : "Failed.");
    } finally { setSecuritySaving(false); }
  }

  useEffect(() => {
    if (!isAdmin || !authUser?.getIdToken) return;
    let alive = true;
    void (async () => {
      try {
        const token = await authUser.getIdToken!();
        const res = await fetch("/api/admin/ai-settings", { headers: { Authorization: "Bearer " + token } });
        const body = await res.json().catch(() => ({}));
        if (!alive || !res.ok) return;
        if (body.settings) setAiConfig(body.settings);
        setAiActiveFestival(body.activeFestival || null);
        if (Array.isArray(body.upcomingFestivals)) setAiUpcomingFestivals(body.upcomingFestivals);
      } catch {}
    })();
    return () => { alive = false; };
  }, [isAdmin, authUser]);

  async function saveAiSettings() {
    if (!authUser?.getIdToken || aiSaving) return;
    setAiSaving(true); setAiMessage("");
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/admin/ai-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify(aiConfig)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save AI settings.");
      setAiMessageType("success");
      setAiMessage("AI assistant & auto-offer settings saved!");
    } catch (err) {
      setAiMessageType("error");
      setAiMessage(err instanceof Error ? err.message : "Failed.");
    } finally { setAiSaving(false); }
  }

  async function runFestivalOfferNow(discount: 50 | 60) {
    if (!authUser?.getIdToken || aiRunningOffer) return;
    setAiRunningOffer(true); setAiMessage("");
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/admin/ai-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "run_festival_now", discount })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not generate festival offer.");
      setAiMessageType("success");
      setAiMessage(`AI published ${discount}% OFF festival offer to Home, Store & all users' Notifications!`);
      await loadOffers();
      await loadDashboardMetrics();
    } catch (err) {
      setAiMessageType("error");
      setAiMessage(err instanceof Error ? err.message : "Failed.");
    } finally { setAiRunningOffer(false); }
  }

  async function saveGatewaySettings() {
    if (!authUser?.getIdToken || gatewaySaving) return;
    setGatewaySaving(true); setGatewayMessage("");
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/admin/payment-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          enabled: gatewayConfig.enabled,
          upi_id: gatewayConfig.upi_id.trim(),
          payee_name: gatewayConfig.payee_name.trim(),
          qr_expiry_minutes: Number(gatewayConfig.qr_expiry_minutes),
          verify_api_url: gatewayConfig.verify_api_url.trim()
        })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save gateway settings.");
      setGatewayConfig({
        enabled: body.config.enabled !== false,
        upi_id: String(body.config.upi_id),
        payee_name: String(body.config.payee_name),
        qr_expiry_minutes: String(body.config.qr_expiry_minutes),
        verify_api_url: String(body.config.verify_api_url)
      });
      setGatewayMessageType("success");
      setGatewayMessage("Gateway saved! QR codes use " + body.config.upi_id + " and expire in " + body.config.qr_expiry_minutes + " min.");
    } catch (error) {
      setGatewayMessageType("error");
      setGatewayMessage(error instanceof Error ? error.message : "Could not save settings.");
    } finally { setGatewaySaving(false); }
  }

  async function saveOffer() {
    if (!authUser?.getIdToken || offerSaving) return;
    if (!offerForm.title.trim() || !offerForm.description.trim()) {
      notify("Enter both offer title and description.", "error"); return;
    }
    setOfferSaving(true); setMessage("");
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/admin/offers", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify(offerForm)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save offer.");
      notify(
        offerForm.id ? "Offer updated successfully." :
        (offerForm.send_notification && offerForm.active ? "Offer published & notification sent to all users!" : "Offer saved successfully."),
        "success"
      );
      setOfferForm({
        id: "", title: "", description: "", badge: "ONE-TIME OFFER", discount_text: "",
        price_inr: "", original_price_inr: "", duration_days: "30", tier: "pro",
        cta_label: "Claim Offer", cta_target: "Store", plan_id: "", expires_at: "",
        active: true, send_notification: true
      });
      await loadOffers();
      await loadDashboardMetrics();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save offer.", "error");
    } finally { setOfferSaving(false); }
  }

  async function toggleOffer(id: string, active: boolean) {
    if (!authUser?.getIdToken) return;
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/admin/offers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ id, active })
      });
      if (!res.ok) throw new Error("Could not toggle offer.");
      notify(active ? "Offer is now live for all users." : "Offer paused.", "success");
      await loadOffers();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed.", "error");
    }
  }

  async function deleteOffer(id: string) {
    if (!authUser?.getIdToken) return;
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/admin/offers?id=" + encodeURIComponent(id), {
        method: "DELETE",
        headers: { Authorization: "Bearer " + token }
      });
      if (!res.ok) throw new Error("Could not delete offer.");
      notify("Offer deleted.", "success");
      await loadOffers();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed.", "error");
    }
  }

  async function saveRecord() {
    if (!backend || !active.table) return;
    const name = (form.name || "").trim();
    if (!name) { notify(section === "settings" ? "Enter a setting key." : "Enter a name or title.", "error"); return; }
    setSaving(true); setMessage("");
    let payload: Row = {};

    if (section === "tools") {
      const current = editingId ? rows.find(row => String(row.id) === editingId) : undefined;
      const apiUrl = (form.url || "").trim();
      const requiredTier = (["free", "paid", "pro", "premium"].includes(form.required_tier || "") ? form.required_tier : "free") as ToolTier;
      let handler = String(form.handler || current?.handler || "custom");
      const currentConfig = (current?.config && typeof current.config === "object" ? current.config : {}) as Record<string, unknown>;
      const config: Record<string, unknown> = {
        ...currentConfig,
        icon: (form.icon || "Wrench").trim() || "Wrench",
        required_tier: requiredTier
      };

      if (apiUrl) {
        const tokens = ["{VALUE}", "{value}", "{QUERY}", "{query}", "{}", "%7BVALUE%7D", "%7Bvalue%7D", "%7B%7D"];
        const matches = tokens.filter(token => apiUrl.includes(token));
        const tokenCount = matches.reduce((total, token) => total + apiUrl.split(token).length - 1, 0);
        if (!/^https:\/\//i.test(apiUrl) || matches.length !== 1 || tokenCount !== 1) {
          notify("API URL must use HTTPS and contain exactly one placeholder: {} or {VALUE}.", "error");
          setSaving(false); return;
        }
        try {
          const parsed = new URL(apiUrl.replace(matches[0], "cyberx_query_value"));
          if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error();
        } catch {
          notify("Enter a valid HTTPS API URL without embedded credentials.", "error");
          setSaving(false); return;
        }
        handler = "custom";
        config.api_url = apiUrl;
      } else if (handler === "custom") {
        notify("A custom API tool needs an HTTPS API URL with one {} placeholder (or select a built-in handler).", "error");
        setSaving(false); return;
      } else {
        delete config.api_url;
      }

      const slug = String(current?.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
      if (!slug) { notify("Tool name must contain English letters or numbers.", "error"); setSaving(false); return; }
      const duplicate = await backend.from("tools").select("id,slug").eq("slug", slug);
      if (duplicate.error) { notify(duplicate.error.message, "error"); setSaving(false); return; }
      if ((duplicate.data || []).some((row: Row) => String(row.id) !== String(current?.id || ""))) {
        notify("A tool with this slug already exists.", "error"); setSaving(false); return;
      }
      payload = {
        ...(current?.id ? { id: current.id } : {}),
        slug, name,
        description: (form.description || "").trim(),
        category: (form.category || "Research").trim() || "Research",
        handler,
        input_label: (form.input_label || "Enter query").trim() || "Enter query",
        credit_cost: 0,
        price_inr: 0,
        enabled: form.enabled === undefined ? !editingId : form.enabled === "true",
        config
      };
    } else if (section === "plans") {
      const price = Number(form.price ?? 0);
      const duration = Number(form.duration ?? 30);
      const tier = ["paid", "pro", "premium"].includes(form.tier || "") ? form.tier : inferTierFromPlanName(name);
      if (!Number.isFinite(price) || price <= 0 || price > 1000000) {
        notify("Plan price must be between ₹1 and ₹1,000,000.", "error"); setSaving(false); return;
      }
      if (!Number.isSafeInteger(duration) || duration < 1 || duration > 3650) {
        notify("Duration must be between 1 and 3650 days.", "error"); setSaving(false); return;
      }
      payload = {
        name, tier,
        description: (form.description || "").trim(),
        price_inr: Math.round(price * 100) / 100,
        credits: 0,
        duration_days: duration,
        is_featured: form.is_featured === "true",
        is_active: form.enabled === undefined ? true : form.enabled === "true"
      };
    } else if (section === "announcements") {
      const published = form.enabled === "true";
      payload = {
        title: name,
        body: (form.description || "").trim(),
        active: published,
        is_published: published,
        ...(editingId ? {} : { created_by: authUser?.id })
      };
    } else if (section === "settings") {
      let parsed: unknown;
      try { parsed = JSON.parse(form.value || "{}"); }
      catch { notify("Setting value must be valid JSON.", "error"); setSaving(false); return; }
      payload = { key: name, value: parsed, updated_by: authUser?.id, updated_at: new Date().toISOString() };
    } else {
      setSaving(false); return;
    }

    try {
      const { error } = await (
        section === "settings"
          ? backend.from(active.table).upsert(payload, { onConflict: "key" })
          : editingId
          ? backend.from(active.table).update(payload).eq("id", editingId)
          : backend.from(active.table).insert(payload)
      );
      if (error) notify("Save failed: " + error.message, "error");
      else {
        setForm({}); setEditingId("");
        notify("Saved successfully!", "success");
        await loadRows();
        await loadDashboardMetrics();
        if (section === "plans") {
          const refreshed = await backend.from("premium_plans").select("id,name,price_inr,duration_days").order("price_inr");
          if (refreshed.data) setAdminPlans(refreshed.data as typeof adminPlans);
        }
      }
    } catch (error) {
      notify("Save failed: " + (error instanceof Error ? error.message : "Unexpected error."), "error");
    } finally { setSaving(false); }
  }

  async function logAdminAction(action: string, targetUserId: string, details: string) {
    try {
      const token = await authUser?.getIdToken?.();
      if (!token) return;
      await fetch("/api/admin/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action, target_user_id: targetUserId, details })
      });
    } catch {}
  }

  async function saveUserAccess(row: Row) {
    if (!backend) return;
    const id = String(row.id || "");
    const edit = userEdits[id];
    const nextRole = edit?.role || String(row.role || "user");
    const nextStatus = edit?.status || String(row.status || "active");
    const { error } = await backend.rpc("admin_update_user", {
      target_user_id: id, new_role: nextRole, new_status: nextStatus, credit_delta: 0, credit_reason: "Admin role/status change"
    });
    if (error) notify(error.message, "error");
    else {
      notify("Updated access for " + valueText(row.email || id) + ".", "success");
      await logAdminAction("user_access_update", id, `Role: ${nextRole}, Status: ${nextStatus}`);
      await loadRows(); await loadDashboardMetrics();
    }
  }

  async function assignPlanToUser(userId: string) {
    if (!backend) return;
    const planId = planEdits[userId];
    if (!planId) { notify("Select a plan first.", "error"); return; }
    const { error } = await backend.rpc("admin_assign_plan", { p_target_user_id: userId, p_plan_id: planId, p_add_credits: false });
    if (error) notify(error.message, "error");
    else {
      notify("Plan activated for user!", "success");
      await logAdminAction("plan_assign", userId, "Assigned plan " + planId);
      setPlanEdits(v => ({ ...v, [userId]: "" }));
      await loadRows(); await loadDashboardMetrics();
    }
  }

  async function removeUserPlan(row: Row) {
    if (!backend) return;
    const id = String(row.id || "");
    const { error } = await backend.rpc("admin_remove_plan", { p_target_user_id: id });
    if (error) notify(error.message, "error");
    else {
      notify("Reset " + valueText(row.email || id) + " to Free plan.", "success");
      await logAdminAction("plan_remove", id, "Reset to Free plan");
      await loadRows(); await loadDashboardMetrics();
    }
  }

  async function openUserDetails(row: Row) {
    const id = String(row.id || "");
    if (!id) return;
    setSelectedUser(row); setUserDetailLoading(true); setUserDetail({ payments: [], queries: [] });
    try {
      const [payments, queries] = await Promise.all([
        backend!.from("payment_records").select("*").eq("user_id", id).order("created_at", { ascending: false }).limit(200),
        backend!.from("search_history").select("*").eq("user_id", id).order("created_at", { ascending: false }).limit(200)
      ]);
      setUserDetail({ payments: (payments.data || []) as Row[], queries: (queries.data || []) as Row[] });
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not load user history.", "error");
    } finally { setUserDetailLoading(false); }
  }

  async function exportUsers(format: "json" | "csv") {
    if (!backend || userExportBusy) return;
    setUserExportBusy(true);
    try {
      const { data, error } = await backend.from("profiles").select("*");
      if (error) throw new Error(error.message);
      const list = (data || []) as Row[];
      let content = "";
      let mime = "application/json";
      let ext = "json";
      if (format === "csv") {
        const headers = ["id", "email", "username", "display_name", "role", "status", "plan_name", "plan_expires_at", "created_at"];
        const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        content = [headers.join(","), ...list.map(r => headers.map(h => esc(r[h])).join(","))].join("\n");
        mime = "text/csv;charset=utf-8";
        ext = "csv";
      } else {
        content = JSON.stringify({ exported_at: new Date().toISOString(), total_users: list.length, users: list }, null, 2);
      }
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `cyberx-users-${new Date().toISOString().slice(0, 10)}.${ext}`;
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      notify(`Exported ${list.length} users as ${ext.toUpperCase()}.`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Export failed.", "error");
    } finally { setUserExportBusy(false); }
  }

  async function uploadAdminAvatar(file: File) {
    if (!backend || !authUser) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      notify("Use PNG, JPG or WebP under 5 MB.", "error"); return;
    }
    setAvatarUploading(true);
    try {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `admin/${authUser.id}/avatar-${Date.now()}.${ext}`;
      const up = await backend.storage.from("cyberx-site-media").upload(path, file, { upsert: true });
      if (up.error) throw new Error(up.error.message);
      const signed = await backend.storage.from("cyberx-site-media").createSignedUrl(path, 604800);
      if (signed.error || !signed.data?.signedUrl) throw new Error("Could not create photo URL.");
      const url = String(signed.data.signedUrl);
      const saved = await backend.from("profiles").update({ avatar_url: url, updated_at: new Date().toISOString() }).eq("id", authUser.id);
      if (saved.error) throw new Error(saved.error.message);
      setAdminAvatarUrl(url); notify("Profile photo updated.", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Upload failed.", "error");
    } finally { setAvatarUploading(false); }
  }

  async function saveAdminProfile() {
    if (!backend || !authUser) return;
    const display_name = adminProfileDraft.display_name.trim();
    if (!display_name) { notify("Enter your display name.", "error"); return; }
    setAdminProfileSaving(true);
    const { error } = await backend.from("profiles").update({
      display_name, username: adminProfileDraft.username.trim() || null, bio: adminProfileDraft.bio.trim(), updated_at: new Date().toISOString()
    }).eq("id", authUser.id);
    notify(error ? error.message : "Profile updated.", error ? "error" : "success");
    setAdminProfileSaving(false);
  }

  async function changeAdminPassword() {
    if (!backend) return;
    if (passwordDraft.next.length < 8) { notify("New password must be at least 8 characters.", "error"); return; }
    if (passwordDraft.next !== passwordDraft.confirm) { notify("Passwords do not match.", "error"); return; }
    setPasswordSaving(true);
    const res = await backend.auth.updatePassword({ currentPassword: passwordDraft.current, newPassword: passwordDraft.next });
    if (res.error) notify(res.error.message, "error");
    else { setPasswordDraft({ current: "", next: "", confirm: "" }); notify("Password updated.", "success"); }
    setPasswordSaving(false);
  }

  async function replyToTicket(id: string) {
    if (!backend) return;
    const reply = (ticketReplies[id] || "").trim();
    if (reply.length < 2) { notify("Write a reply first.", "error"); return; }
    const { error } = await backend.from("support_tickets").update({ admin_reply: reply.slice(0, 5000), status: "in_progress", updated_at: new Date().toISOString() }).eq("id", id);
    if (error) notify(error.message, "error");
    else { notify("Reply sent.", "success"); setTicketReplies(v => ({ ...v, [id]: "" })); await loadRows(); }
  }

  async function updateTicketStatus(id: string, status: string) {
    if (!backend) return;
    const { error } = await backend.from("support_tickets").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    notify(error ? error.message : "Ticket updated.", error ? "error" : "success");
    if (!error) await loadRows();
  }

  async function deleteRecord(table: string, id: string, label: string, keyField = "id") {
    if (!backend) return;
    const { error } = await backend.from(table).delete().eq(keyField, id);
    if (error) notify(error.message, "error");
    else {
      if (editingId === id) { setEditingId(""); setForm({}); }
      notify(`${label} deleted.`, "success");
      await loadRows(); await loadDashboardMetrics();
    }
  }

  function editTool(row: Row) {
    setEditingId(String(row.id));
    const cfg = (row.config && typeof row.config === "object" ? row.config : {}) as Record<string, string>;
    setForm({
      name: rawStr(row.name),
      description: rawStr(row.description),
      category: rawStr(row.category, "Research"),
      url: rawStr(cfg.api_url),
      icon: rawStr(cfg.icon, "Wrench"),
      handler: rawStr(row.handler, "custom"),
      required_tier: getToolRequiredTier({ config: cfg, price_inr: row.price_inr }),
      input_label: rawStr(row.input_label, "Enter query"),
      enabled: String(Boolean(row.enabled))
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editPlan(row: Row) {
    setEditingId(String(row.id));
    setForm({
      name: rawStr(row.name),
      tier: inferTierFromPlanName(row.name, row.tier) === "free" ? "paid" : inferTierFromPlanName(row.name, row.tier),
      description: rawStr(row.description),
      price: rawStr(row.price_inr, "0"),
      duration: rawStr(row.duration_days, "30"),
      is_featured: String(Boolean(row.is_featured)),
      enabled: String(row.is_active !== false)
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editAnnouncement(row: Row) {
    setEditingId(String(row.id));
    setForm({ name: rawStr(row.title), description: rawStr(row.body), enabled: String(Boolean(row.is_published ?? row.active)) });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editSetting(row: Row) {
    setEditingId(String(row.key));
    setForm({ name: rawStr(row.key), value: rawStr(row.value, "{}") });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(row => {
      if (section === "users") {
        if (userFilter === "admin" && row.role !== "admin") return false;
        if (userFilter === "paid" && !isPlanCurrentlyActive(row.plan_name, row.plan_expires_at)) return false;
        if (["active", "suspended", "banned"].includes(userFilter) && row.status !== userFilter) return false;
      }
      if (!q) return true;
      return Object.values(row).some(v => v !== null && v !== undefined && (typeof v === "object" ? JSON.stringify(v) : String(v)).toLowerCase().includes(q));
    });
  }, [rows, search, section, userFilter]);

  const addable = ["tools", "plans", "announcements", "settings"].includes(section);

  if (checking) return <div className="admin-loading"><span className="admin-spinner" />Checking admin access…</div>;

  if (!backend) {
    return (
      <div className="admin-auth">
        <div className="admin-auth-card">
          <div className="admin-logo"><Shield size={28} /></div>
          <h1>Cyber<span>X</span> OSINT</h1>
          <p>Configuration required</p>
          <div className="admin-warning">Add NEXT_PUBLIC_FIREBASE_* settings in your hosting environment.</div>
        </div>
      </div>
    );
  }

  if (!authUser || !isAdmin) {
    return (
      <div className="admin-auth">
        <div className="admin-auth-card">
          <div className="admin-logo"><Shield size={28} /></div>
          <h1>Cyber<span>X</span> OSINT</h1>
          <p>{authUser ? (otpPending ? "Two-step Telegram verification" : "This account does not have active admin access.") : "Administrator Console Sign In"}</p>

          {!authUser && (
            <form onSubmit={e => { e.preventDefault(); void login(); }}>
              <label>Email address</label>
              <input value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="admin@example.com" autoComplete="email" />
              <label>Password</label>
              <div className="admin-pw-wrap">
                <input value={password} onChange={e => setPassword(e.target.value)} type={showPassword ? "text" : "password"} placeholder="Your password" autoComplete="current-password" />
                <button type="button" className="admin-pw-toggle" onClick={() => setShowPassword(v => !v)}>
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <button type="submit" className="admin-primary" disabled={loginBusy}>
                {loginBusy ? <><span className="admin-spinner" /> Signing in…</> : <><LockKeyhole size={16} /> Sign In</>}
              </button>
              <div className="admin-oauth-divider"><span>OR CONTINUE WITH</span></div>
              <div className="admin-oauth-grid">
                <button type="button" disabled={loginBusy} onClick={() => void oauthLogin("google")}><Globe2 size={15} /> Google</button>
                <button type="button" disabled={loginBusy} onClick={() => void oauthLogin("github")}><Link2 size={15} /> GitHub</button>
              </div>
            </form>
          )}

          {otpPending && authUser && !isAdmin && (
            <form className="admin-otp-box" onSubmit={e => { e.preventDefault(); void verifyTelegramOtp(); }}>
              <b style={{ color: "#0f2447", fontSize: 13 }}>Telegram OTP Verification</b>
              <p className="admin-auth-note" style={{ textAlign: "left" }}>Enter the 6-digit code sent to your Admin Telegram chat.</p>
              <input value={otpCode} onChange={e => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="000000" maxLength={6} />
              <button type="submit" className="admin-primary" disabled={securitySaving || otpCode.length !== 6}>
                <ShieldCheck size={16} /> {securitySaving ? "Verifying…" : "Verify & Unlock"}
              </button>
            </form>
          )}

          {message && (
            <div className={"admin-message " + messageType} style={{ marginTop: 14, marginBottom: 0 }}>
              {messageType === "error" ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
              <span>{message}</span>
            </div>
          )}

          {authUser && !isAdmin && (
            <button type="button" className="admin-primary" style={{ marginTop: 14 }} onClick={() => void logout()}>
              <LogOut size={16} /> Sign out / switch account
            </button>
          )}
          <div className="admin-auth-note">Verified accounts with <code>role=admin</code> only.</div>
        </div>
      </div>
    );
  }

  const navGroups = [
    { title: "OVERVIEW", keys: ["dashboard", "analytics"] as SectionKey[] },
    { title: "MANAGEMENT", keys: ["users", "tools", "plans", "offers", "payments"] as SectionKey[] },
    { title: "OPERATIONS", keys: ["support", "announcements", "logs"] as SectionKey[] },
    { title: "SYSTEM", keys: ["ai", "profile", "settings"] as SectionKey[] }
  ];

  const renderRows = () => {
    if (loading) return <div className="admin-empty"><span className="admin-spinner" /> Loading…</div>;
    if (!filtered.length) return <div className="admin-empty">No records found.</div>;

    if (section === "logs") {
      return (
        <div className="admin-table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Admin</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>
              {filtered.map((row, i) => (
                <tr key={String(row.id || i)}>
                  <td>{dateText(row.created_at)}</td>
                  <td>{valueText(row.actor_email || row.actor_uid)}</td>
                  <td><span className="admin-tag">{valueText(row.action)}</span></td>
                  <td className="mono">{valueText(row.target_user_id)}</td>
                  <td>{valueText(row.details)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (section === "users") {
      return (
        <div className="admin-user-management">
          <div className="admin-user-toolbar">
            <div className="admin-chip-row">
              {(["all", "active", "paid", "suspended", "banned", "admin"] as const).map(f => (
                <button key={f} type="button" className={"admin-filter-chip " + (userFilter === f ? "active" : "")} onClick={() => setUserFilter(f)}>
                  {f === "all" ? "All" : f === "paid" ? "Paid Subscribers" : f[0].toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>
            <div className="admin-btn-row">
              <button className="admin-small" disabled={userExportBusy} onClick={() => void exportUsers("csv")}><ArrowDownToLine size={13} /> CSV</button>
              <button className="admin-primary" disabled={userExportBusy} onClick={() => void exportUsers("json")}><ArrowDownToLine size={14} /> JSON</button>
            </div>
          </div>
          <div className="admin-user-grid">
            {filtered.map(row => {
              const id = String(row.id);
              const edit = userEdits[id];
              const isPaid = isPlanCurrentlyActive(row.plan_name, row.plan_expires_at);
              const tier = isPaid ? inferTierFromPlanName(row.plan_name) : "free";
              return (
                <article className="admin-user-card" key={id}>
                  <div className="admin-user-card-top">
                    <div className="admin-user-avatar">
                      {row.avatar_url && String(row.avatar_url).startsWith("http")
                        ? <img src={String(row.avatar_url)} alt="" />
                        : String(row.display_name || row.username || row.email || "U").slice(0, 1).toUpperCase()}
                    </div>
                    <div className="admin-user-ident">
                      <strong>{valueText(row.display_name || row.username || "User")}</strong>
                      <small>{valueText(row.email)}</small>
                    </div>
                    <span className={row.status === "active" ? "admin-tag" : "admin-user-status"}>{valueText(row.status)}</span>
                  </div>
                  <div className="admin-user-stats">
                    <div>
                      <small>Plan</small>
                      <b>{valueText(row.plan_name || "Free")} <span className={"tier-pill " + tier} style={{ marginLeft: 0, marginTop: 2 }}>{TIER_LABEL[tier]}</span></b>
                    </div>
                    <div>
                      <small>Expiry</small>
                      <b>{isPaid ? daysLeftText(row.plan_expires_at) : "—"}</b>
                    </div>
                    <div>
                      <small>Role</small>
                      <b>{valueText(row.role)}</b>
                    </div>
                  </div>
                  <div className="admin-user-actions">
                    <select value={edit?.role || String(row.role || "user")} onChange={e => setUserEdits(v => ({ ...v, [id]: { role: e.target.value, status: v[id]?.status || String(row.status || "active") } }))}>
                      <option value="user">User</option>
                      <option value="admin">Admin</option>
                    </select>
                    <select value={edit?.status || String(row.status || "active")} onChange={e => setUserEdits(v => ({ ...v, [id]: { role: v[id]?.role || String(row.role || "user"), status: e.target.value } }))}>
                      <option value="active">Active</option>
                      <option value="suspended">Suspend</option>
                      <option value="banned">Ban</option>
                    </select>
                    <button className="admin-small" onClick={() => void saveUserAccess(row)}>Save</button>
                    <button className="admin-small" onClick={() => void openUserDetails(row)}>History</button>
                  </div>
                  <div className="admin-user-actions">
                    <select value={planEdits[id] || ""} onChange={e => setPlanEdits(v => ({ ...v, [id]: e.target.value }))}>
                      <option value="">Activate plan…</option>
                      {adminPlans.map(p => <option key={p.id} value={p.id}>{p.name} (₹{p.price_inr} · {p.duration_days}d)</option>)}
                    </select>
                    <button className="admin-small success" disabled={!planEdits[id]} onClick={() => void assignPlanToUser(id)}>Activate</button>
                    {isPaid && (
                      <button className="admin-small danger" onClick={() => setConfirmState({
                        title: "Reset user to Free plan?",
                        body: `Remove active plan "${valueText(row.plan_name)}" from ${valueText(row.email)}?`,
                        confirmLabel: "Reset Plan",
                        danger: true,
                        onConfirm: () => removeUserPlan(row)
                      })}>Reset Free</button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      );
    }

    if (section === "tools") {
      return (
        <div className="admin-records">
          {filtered.map(row => {
            const cfg = (row.config && typeof row.config === "object" ? row.config : {}) as Record<string, string>;
            const tier = getToolRequiredTier({ config: cfg, price_inr: row.price_inr });
            return (
              <div className="admin-record" key={String(row.id)}>
                <div className="admin-record-icon"><Wrench size={18} /></div>
                <div className="admin-record-main">
                  <strong>
                    {valueText(row.name)}
                    <span className={"tier-pill " + tier}>{TIER_LABEL[tier]}</span>
                  </strong>
                  <small>{valueText(row.description)} · Category: {valueText(row.category)}</small>
                  <small className="mono">{cfg.api_url || "Built-in: " + valueText(row.handler)}</small>
                </div>
                <label className="admin-switch" title="Toggle visibility">
                  <input type="checkbox" checked={Boolean(row.enabled)} onChange={async e => {
                    if (!backend) return;
                    const { error } = await backend.from("tools").update({ enabled: e.target.checked }).eq("id", String(row.id));
                    notify(error ? error.message : (e.target.checked ? "Tool visible." : "Tool hidden."), error ? "error" : "success");
                    if (!error) await loadRows();
                  }} />
                  <span />
                </label>
                <span className={row.enabled ? "admin-tag" : "admin-user-status"}>{row.enabled ? "Live" : "Hidden"}</span>
                <button className="admin-small" onClick={() => editTool(row)}><Pencil size={12} /> Edit</button>
                <button className="admin-small danger" onClick={() => setConfirmState({
                  title: "Delete tool?",
                  body: `Delete "${valueText(row.name)}" permanently?`,
                  confirmLabel: "Delete",
                  danger: true,
                  onConfirm: () => deleteRecord("tools", String(row.id), "Tool")
                })}><Trash2 size={12} /></button>
              </div>
            );
          })}
        </div>
      );
    }

    if (section === "plans") {
      return (
        <div className="admin-records">
          {filtered.map(row => {
            const tier = inferTierFromPlanName(row.name, row.tier);
            return (
              <div className="admin-record" key={String(row.id)}>
                <div className="admin-record-icon"><Crown size={18} /></div>
                <div className="admin-record-main">
                  <strong>
                    {valueText(row.name)} · {rupees(row.price_inr)}
                    <span className={"tier-pill " + tier}>{TIER_LABEL[tier]}</span>
                    {Boolean(row.is_featured) && <span className="tier-pill pro">POPULAR</span>}
                  </strong>
                  <small>{valueText(row.duration_days)} days validity · {valueText(row.description)}</small>
                </div>
                <label className="admin-switch">
                  <input type="checkbox" checked={row.is_active !== false} onChange={async e => {
                    if (!backend) return;
                    const { error } = await backend.from("premium_plans").update({ is_active: e.target.checked }).eq("id", String(row.id));
                    notify(error ? error.message : "Plan updated.", error ? "error" : "success");
                    if (!error) await loadRows();
                  }} />
                  <span />
                </label>
                <button className="admin-small" onClick={() => editPlan(row)}><Pencil size={12} /> Edit</button>
                <button className="admin-small danger" onClick={() => setConfirmState({
                  title: "Delete plan?",
                  body: `Delete plan "${valueText(row.name)}"?`,
                  confirmLabel: "Delete",
                  danger: true,
                  onConfirm: () => deleteRecord("premium_plans", String(row.id), "Plan")
                })}><Trash2 size={12} /></button>
              </div>
            );
          })}
        </div>
      );
    }

    if (section === "payments") {
      return (
        <div className="admin-records">
          {filtered.map(row => (
            <div className="admin-record" key={String(row.id)}>
              <div className="admin-record-icon"><CreditCard size={18} /></div>
              <div className="admin-record-main">
                <strong>{rupees(row.amount_inr)} · {valueText(row.user_note || row.plan_id)}</strong>
                <small>User: {String(row.user_id || "").slice(0, 14)}…{Boolean(row.payer_name) ? ` · Payer: ${valueText(row.payer_name)}` : ""} · {dateText(row.created_at)}</small>
                <small className="mono">UTR: {valueText(row.provider_reference)}{Boolean(row.txn_id) ? ` · Txn: ${valueText(row.txn_id)}` : ""}</small>
              </div>
              <span className={row.status === "approved" ? "admin-tag" : "admin-user-status"}>
                {row.provider === "fampay_auto" ? "Auto-Verified" : valueText(row.status)}
              </span>
            </div>
          ))}
        </div>
      );
    }

    if (section === "announcements") {
      return (
        <div className="admin-records">
          {filtered.map(row => {
            const pub = Boolean(row.is_published ?? row.active);
            return (
              <div className="admin-record" key={String(row.id)}>
                <div className="admin-record-icon"><Megaphone size={18} /></div>
                <div className="admin-record-main">
                  <strong>{valueText(row.title)}</strong>
                  <small>{valueText(row.body)} · {dateText(row.created_at)}</small>
                </div>
                <span className={pub ? "admin-tag" : "admin-user-status"}>{pub ? "Published" : "Draft"}</span>
                <button className="admin-small" onClick={async () => {
                  if (!backend) return;
                  const { error } = await backend.from("announcements").update({ is_published: !pub, active: !pub }).eq("id", String(row.id));
                  notify(error ? error.message : (!pub ? "Published." : "Unpublished."), error ? "error" : "success");
                  if (!error) await loadRows();
                }}>{pub ? "Unpublish" : "Publish"}</button>
                <button className="admin-small" onClick={() => editAnnouncement(row)}><Pencil size={12} /> Edit</button>
                <button className="admin-small danger" onClick={() => setConfirmState({
                  title: "Delete announcement?",
                  body: `Delete "${valueText(row.title)}"?`,
                  confirmLabel: "Delete",
                  danger: true,
                  onConfirm: () => deleteRecord("announcements", String(row.id), "Announcement")
                })}><Trash2 size={12} /></button>
              </div>
            );
          })}
        </div>
      );
    }

    if (section === "support") {
      return (
        <div className="admin-records">
          {filtered.map(row => (
            <div className="admin-record admin-support-record" key={String(row.id)}>
              <div className="admin-record-icon"><Ticket size={18} /></div>
              <div className="admin-record-main">
                <strong>{valueText(row.subject)}</strong>
                <small>User: <span className="mono">{String(row.user_id || "").slice(0, 14)}…</span> · {dateText(row.created_at)}</small>
                <p style={{ whiteSpace: "pre-wrap", fontSize: 13, lineHeight: 1.6, margin: "8px 0", color: "#334155" }}>{valueText(row.message)}</p>
                {Boolean(row.admin_reply) && (
                  <div className="admin-support-reply">
                    <b>Your reply</b>
                    <p style={{ whiteSpace: "pre-wrap", margin: "4px 0 0" }}>{valueText(row.admin_reply)}</p>
                  </div>
                )}
                <textarea value={ticketReplies[String(row.id)] ?? ""} onChange={e => setTicketReplies(v => ({ ...v, [String(row.id)]: e.target.value }))} placeholder="Write a reply…" rows={3} />
                <div className="admin-inline">
                  <button className="admin-small success" onClick={() => void replyToTicket(String(row.id))}><Send size={12} /> Send Reply</button>
                  <select value={valueText(row.status)} onChange={e => void updateTicketStatus(String(row.id), e.target.value)}>
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (section === "settings") {
      return (
        <div className="admin-records">
          {filtered.map(row => (
            <div className="admin-record" key={String(row.key)}>
              <div className="admin-record-icon"><Settings size={18} /></div>
              <div className="admin-record-main">
                <strong className="mono">{valueText(row.key)}</strong>
                <small className="mono">{valueText(row.value)}</small>
              </div>
              <button className="admin-small" onClick={() => editSetting(row)}><Pencil size={12} /> Edit</button>
              <button className="admin-small danger" onClick={() => setConfirmState({
                title: "Delete setting?",
                body: `Delete setting "${valueText(row.key)}"?`,
                confirmLabel: "Delete",
                danger: true,
                onConfirm: () => deleteRecord("site_settings", String(row.key), "Setting", "key")
              })}><Trash2 size={12} /></button>
            </div>
          ))}
        </div>
      );
    }

    return null;
  };

  return (
    <div className="admin-app">
      {navOpen && <button type="button" className="admin-nav-backdrop" aria-label="Close menu" onClick={() => setNavOpen(false)} />}
      <aside className={"admin-sidebar" + (navOpen ? " is-open" : "")}>
        <div className="admin-brand">
          <div className="admin-brand-mark"><Shield size={21} /></div>
          <div>
            <b>Cyber<span>X</span> OSINT</b>
            <small>ADMIN CONSOLE</small>
          </div>
          <button type="button" className="admin-drawer-close" onClick={() => setNavOpen(false)}><X size={18} /></button>
        </div>
        <div className="admin-nav-scroll">
          {navGroups.map(group => (
            <div className="admin-nav-group" key={group.title}>
              <div className="admin-nav-label">{group.title}</div>
              {group.keys.map(key => {
                const item = sections.find(s => s.key === key)!;
                const Icon = item.icon;
                const badge = key === "support" ? (counts.support_tickets || 0) : key === "offers" ? offers.filter(o => o.active !== false).length : 0;
                return (
                  <button key={key} type="button" className={section === key ? "active" : ""} onClick={() => switchSection(key)}>
                    <Icon size={17} />
                    <span>{item.label}</span>
                    {badge > 0 && <em className="admin-badge" style={{ background: key === "offers" ? "#0b63f6" : "#f43f5e" }}>{badge}</em>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="admin-sidebar-foot">
          <div className="admin-avatar">
            {adminAvatarUrl ? <img src={adminAvatarUrl} alt="Admin" /> : (adminProfileDraft.display_name || authUser.email || "CX").slice(0, 2).toUpperCase()}
          </div>
          <div>
            <b>{adminProfileDraft.display_name || authUser.email}</b>
            <small>Super Administrator</small>
          </div>
          <button type="button" title="Logout" onClick={() => void logout()}><LogOut size={16} /></button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <button type="button" className="admin-menu-toggle" onClick={() => setNavOpen(v => !v)}>{navOpen ? <X size={20} /> : <Menu size={20} />}</button>
          <div>
            <div className="admin-kicker">CYBERX OSINT / {section.toUpperCase()}</div>
            <h1>{active.label}</h1>
          </div>
          <div className="admin-top-actions">
            <span className="admin-online"><i /> Verified Admin</span>
            <a className="admin-userapp-link" href="/">Open App <ArrowRight size={13} /></a>
            <button type="button" title="Refresh" onClick={() => { void loadRows(); void loadDashboardMetrics(); void loadOffers(); }}><RefreshCw size={16} /></button>
            <button type="button" title="Support tickets" className="admin-bell" onClick={() => switchSection("support")}>
              <Bell size={16} />
              {(counts.support_tickets || 0) > 0 && <span className="admin-dot" />}
            </button>
            <button type="button" className="admin-top-avatar" title="My Profile" onClick={() => switchSection("profile")}>
              {adminAvatarUrl ? <img src={adminAvatarUrl} alt="" /> : (adminProfileDraft.display_name || authUser.email || "CX").slice(0, 2).toUpperCase()}
            </button>
          </div>
        </header>

        <div className="admin-subtitle">{active.description}</div>

        {message && (
          <div className={"admin-message " + messageType} role="status">
            {messageType === "error" ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{message}</span>
            <button type="button" onClick={() => setMessage("")}><X size={15} /></button>
          </div>
        )}

        {section === "dashboard" && (
          <>
            <section className="admin-welcome">
              <div>
                <span>EXECUTIVE DASHBOARD</span>
                <h2>Welcome back, {adminProfileDraft.display_name || "Admin"}</h2>
                <p>Manage users, plan-gated tools (Free / Paid / Pro / Premium), live broadcast offers, and FamPay UPI auto-approval payments from one clean console.</p>
              </div>
              <div className="admin-welcome-icon"><ShieldCheck size={38} /></div>
            </section>

            <div className="admin-stat-grid">
              <div className="admin-stat"><div><small>Total Revenue</small><b>{rupees(revenue.total)}</b></div><span><IndianRupee size={21} /></span></div>
              <div className="admin-stat"><div><small>Today Revenue</small><b>{rupees(revenue.today)}</b></div><span><TrendingUp size={21} /></span></div>
              <div className="admin-stat"><div><small>Active Subscribers</small><b>{revenue.activeSubscribers}</b></div><span><Crown size={21} /></span></div>
              <div className="admin-stat"><div><small>Total Users</small><b>{counts.profiles || 0}</b></div><span><Users size={21} /></span></div>
              <div className="admin-stat"><div><small>Active Tools</small><b>{counts.tools || 0}</b></div><span><Wrench size={21} /></span></div>
              <div className="admin-stat"><div><small>Live Offers</small><b>{offers.filter(o => o.active !== false).length}</b></div><span><Gift size={21} /></span></div>
            </div>

            <div className="admin-dashboard-grid">
              <div className="admin-panel">
                <h3><Zap size={18} /> Quick Actions</h3>
                <div className="admin-quick-grid">
                  <button type="button" onClick={() => switchSection("offers")}><Gift size={18} /><span>Publish Offer</span><ChevronRight size={15} /></button>
                  <button type="button" onClick={() => switchSection("tools")}><Wrench size={18} /><span>Add Tool & Tier</span><ChevronRight size={15} /></button>
                  <button type="button" onClick={() => switchSection("plans")}><Crown size={18} /><span>Plans & Pricing</span><ChevronRight size={15} /></button>
                  <button type="button" onClick={() => switchSection("users")}><Users size={18} /><span>Manage Users</span><ChevronRight size={15} /></button>
                  <button type="button" onClick={() => switchSection("payments")}><CreditCard size={18} /><span>View Payments</span><ChevronRight size={15} /></button>
                  <button type="button" onClick={() => switchSection("settings")}><Settings size={18} /><span>Gateway & 2FA</span><ChevronRight size={15} /></button>
                </div>
              </div>
              <div className="admin-panel">
                <h3><ShieldCheck size={18} /> System Health</h3>
                <div className="admin-sec-status">
                  <span className="admin-chip ok"><CheckCircle2 size={13} /> Admin Verified</span>
                  <span className={"admin-chip " + (gatewayConfig.enabled ? "ok" : "off")}>UPI Auto-Approval: {gatewayConfig.enabled ? "On" : "Off"}</span>
                  <span className={"admin-chip " + (securityBotConfigured ? "ok" : "off")}>Telegram 2FA: {securityBotConfigured ? "On" : "Off"}</span>
                </div>
                <ul className="admin-checks">
                  <li><CheckCircle2 /> UPI Receiver: <b>{gatewayConfig.upi_id}</b> ({gatewayConfig.qr_expiry_minutes}m expiry)</li>
                  <li><CheckCircle2 /> Anti-replay UTR lock active (one-time use)</li>
                  <li><CheckCircle2 /> Plan-tier tool gating enforced server-side</li>
                  <li><CheckCircle2 /> 7-hour admin session (users: 24-hour session)</li>
                </ul>
              </div>
            </div>

            <div className="admin-panel admin-data-panel">
              <div className="admin-panel-head">
                <div><h3><CreditCard size={18} /> Recent Auto-Verified Payments</h3><small>Latest verified transactions</small></div>
                <button className="admin-small" onClick={() => switchSection("payments")}>View all</button>
              </div>
              {recentPayments.length ? (
                <div className="admin-table-wrap">
                  <table>
                    <thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>UTR</th><th>Payer</th><th>Status</th></tr></thead>
                    <tbody>
                      {recentPayments.map((p, i) => (
                        <tr key={String(p.id || i)}>
                          <td>{dateText(p.created_at)}</td>
                          <td>{valueText(p.user_note || p.plan_id)}</td>
                          <td><strong>{rupees(p.amount_inr)}</strong></td>
                          <td className="mono">{valueText(p.provider_reference)}</td>
                          <td>{valueText(p.payer_name)}</td>
                          <td><span className={p.status === "approved" ? "admin-tag" : "admin-user-status"}>{valueText(p.status)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="admin-empty">No payments recorded yet.</div>}
            </div>
          </>
        )}

        {section === "analytics" && (
          <>
            <div className="admin-stat-grid">
              <div className="admin-stat"><div><small>Total Revenue</small><b>{rupees(revenue.total)}</b></div><span><IndianRupee size={21} /></span></div>
              <div className="admin-stat"><div><small>Approved Payments</small><b>{revenue.approvedCount}</b></div><span><CheckCircle2 size={21} /></span></div>
              <div className="admin-stat"><div><small>Active Subscribers</small><b>{revenue.activeSubscribers}</b></div><span><Crown size={21} /></span></div>
              <div className="admin-stat"><div><small>Registered Users</small><b>{counts.profiles || 0}</b></div><span><Users size={21} /></span></div>
              <div className="admin-stat"><div><small>Published Plans</small><b>{counts.premium_plans || 0}</b></div><span><Crown size={21} /></span></div>
              <div className="admin-stat"><div><small>Open Tickets</small><b>{counts.support_tickets || 0}</b></div><span><Ticket size={21} /></span></div>
            </div>
            <div className="admin-panel">
              <h3><TrendingUp size={18} /> Conversion Snapshot</h3>
              <div className="admin-info-grid">
                <div><small>Paid Conversion Rate</small><b>{counts.profiles ? ((revenue.activeSubscribers / counts.profiles) * 100).toFixed(1) + "%" : "0%"}</b></div>
                <div><small>Avg Revenue / Payment</small><b>{revenue.approvedCount ? rupees(revenue.total / revenue.approvedCount) : "₹0.00"}</b></div>
                <div><small>Active Offers</small><b>{offers.filter(o => o.active !== false).length}</b></div>
              </div>
            </div>
          </>
        )}

        {section === "offers" && (
          <section className="admin-panel admin-data-panel">
            <div className="admin-panel-head">
              <div><h3><Gift size={18} /> Broadcast Offers to All Users</h3><small>Active offers appear instantly on the Home page AND push to every user&apos;s Notification Bell.</small></div>
            </div>
            <div className="admin-add-form">
              <h4>{offerForm.id ? <><Pencil size={15} /> Edit Offer</> : <><Plus size={15} /> Create New Offer</>}</h4>
              <div className="admin-form-grid">
                <label>Offer Plan Title<input value={offerForm.title} onChange={e => setOfferForm(v => ({ ...v, title: e.target.value }))} placeholder="e.g. New Year Special Offer" maxLength={120} /></label>
                <label>Offer Price (INR ₹ — exact QR amount)<input type="number" min="1" step="0.01" value={offerForm.price_inr} onChange={e => setOfferForm(v => ({ ...v, price_inr: e.target.value }))} placeholder="e.g. 49" /></label>
                <label>Original Price (INR ₹, optional struck-through)<input type="number" min="0" step="0.01" value={offerForm.original_price_inr} onChange={e => setOfferForm(v => ({ ...v, original_price_inr: e.target.value }))} placeholder="e.g. 199" /></label>
                <label>Validity (Days)<input type="number" min="1" max="3650" step="1" value={offerForm.duration_days} onChange={e => setOfferForm(v => ({ ...v, duration_days: e.target.value }))} placeholder="30" /></label>
                <label>Unlocks Tool Tier
                  <select value={offerForm.tier} onChange={e => setOfferForm(v => ({ ...v, tier: e.target.value }))}>
                    <option value="paid">Paid (Free + Paid tools)</option>
                    <option value="pro">Pro (Free + Paid + Pro tools)</option>
                    <option value="premium">Premium (ALL tools unlocked)</option>
                  </select>
                </label>
                <label>Discount Badge Text<input value={offerForm.discount_text} onChange={e => setOfferForm(v => ({ ...v, discount_text: e.target.value }))} placeholder="e.g. 75% OFF" maxLength={40} /></label>
                <label>Badge Label<input value={offerForm.badge} onChange={e => setOfferForm(v => ({ ...v, badge: e.target.value }))} placeholder="ONE-TIME OFFER" maxLength={28} /></label>
                <label>Expiry Date (optional)<input type="date" value={offerForm.expires_at ? offerForm.expires_at.slice(0, 10) : ""} onChange={e => setOfferForm(v => ({ ...v, expires_at: e.target.value ? new Date(e.target.value + "T23:59:59Z").toISOString() : "" }))} /></label>
                <textarea value={offerForm.description} onChange={e => setOfferForm(v => ({ ...v, description: e.target.value }))} placeholder="Describe what this one-time offer plan unlocks…" maxLength={600} />
              </div>
              <div className="admin-form-foot">
                <div className="admin-btn-row">
                  <label><input type="checkbox" checked={offerForm.active} onChange={e => setOfferForm(v => ({ ...v, active: e.target.checked }))} /> Active now</label>
                  {!offerForm.id && (
                    <label><input type="checkbox" checked={offerForm.send_notification} onChange={e => setOfferForm(v => ({ ...v, send_notification: e.target.checked }))} /> Send notification to all users</label>
                  )}
                </div>
                <div className="admin-btn-row">
                  {offerForm.id && <button type="button" className="admin-small" onClick={() => setOfferForm({ id: "", title: "", description: "", badge: "ONE-TIME OFFER", discount_text: "", price_inr: "", original_price_inr: "", duration_days: "30", tier: "pro", cta_label: "Claim Offer", cta_target: "Store", plan_id: "", expires_at: "", active: true, send_notification: true })}>Cancel</button>}
                  <button type="button" className="admin-primary" disabled={offerSaving} onClick={() => void saveOffer()}>
                    <Send size={14} /> {offerSaving ? "Publishing…" : offerForm.id ? "Update Offer" : "Publish & Notify All"}
                  </button>
                </div>
              </div>
            </div>
            {offersLoading ? <div className="admin-empty"><span className="admin-spinner" /> Loading offers…</div> : offers.length ? (
              <div className="admin-records">
                {offers.map(o => (
                  <div className="admin-record" key={String(o.id)}>
                    <div className="admin-record-icon"><Gift size={18} /></div>
                    <div className="admin-record-main">
                      <strong>{valueText(o.title)} · {rupees(o.price_inr)} <span className={"tier-pill " + String(o.tier || "pro")}>{String(o.tier || "pro").toUpperCase()}</span> {Boolean(o.discount_text) && <span className="tier-pill premium">{valueText(o.discount_text)}</span>}</strong>
                      <small>{valueText(o.description)}</small>
                      <small>One-time per user · {valueText(o.duration_days || 30)} days{Boolean(o.original_price_inr) ? ` · MRP ${rupees(o.original_price_inr)}` : ""} · {o.expires_at ? "Expires " + dateText(o.expires_at) : "No expiry"}</small>
                    </div>
                    <label className="admin-switch">
                      <input type="checkbox" checked={o.active !== false} onChange={e => void toggleOffer(String(o.id), e.target.checked)} />
                      <span />
                    </label>
                    <span className={o.active !== false ? "admin-tag" : "admin-user-status"}>{o.active !== false ? "Live" : "Paused"}</span>
                    <button className="admin-small" onClick={() => setOfferForm({
                      id: String(o.id),
                      title: rawStr(o.title),
                      description: rawStr(o.description),
                      badge: rawStr(o.badge, "ONE-TIME OFFER"),
                      discount_text: rawStr(o.discount_text),
                      price_inr: rawStr(o.price_inr),
                      original_price_inr: rawStr(o.original_price_inr),
                      duration_days: rawStr(o.duration_days, "30"),
                      tier: rawStr(o.tier, "pro"),
                      cta_label: rawStr(o.cta_label, "Claim Offer"),
                      cta_target: "Store",
                      plan_id: rawStr(o.plan_id),
                      expires_at: rawStr(o.expires_at),
                      active: o.active !== false,
                      send_notification: false
                    })}><Pencil size={12} /> Edit</button>
                    <button className="admin-small danger" onClick={() => setConfirmState({
                      title: "Delete offer?",
                      body: `Remove "${valueText(o.title)}" from the Home page?`,
                      confirmLabel: "Delete",
                      danger: true,
                      onConfirm: () => deleteOffer(String(o.id))
                    })}><Trash2 size={12} /></button>
                  </div>
                ))}
              </div>
            ) : <div className="admin-empty">No offers yet. Publish your first offer above!</div>}
          </section>
        )}

        {section === "payments" && (
          <div className="admin-stat-grid">
            <div className="admin-stat"><div><small>Total Revenue</small><b>{rupees(revenue.total)}</b></div><span><IndianRupee size={21} /></span></div>
            <div className="admin-stat"><div><small>Today Revenue</small><b>{rupees(revenue.today)}</b></div><span><TrendingUp size={21} /></span></div>
            <div className="admin-stat"><div><small>Approved Payments</small><b>{revenue.approvedCount}</b></div><span><CheckCircle2 size={21} /></span></div>
          </div>
        )}

        {section === "profile" && (
          <div style={{ display: "grid", gap: 16, maxWidth: 780 }}>
            <section className="admin-panel">
              <div className="admin-panel-head" style={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0 }}>
                <div><h3><UserCircle size={18} /> My Administrator Profile</h3><small>Update your display name, avatar and bio.</small></div>
                <span className="admin-tag">Admin</span>
              </div>
              <div className="admin-profile-photo-row">
                <div className="admin-profile-photo">
                  {adminAvatarUrl ? <img src={adminAvatarUrl} alt="" /> : (adminProfileDraft.display_name || authUser.email || "A").slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <strong style={{ color: "#0f2447", fontSize: 13 }}>Profile photo</strong>
                  <small style={{ display: "block", color: "#6c81a0", fontSize: 11.5 }}>PNG, JPG or WebP · max 5 MB</small>
                  <label className="admin-small admin-file-label">
                    {avatarUploading ? "Uploading…" : "Upload photo"}
                    <input type="file" accept="image/png,image/jpeg,image/webp" disabled={avatarUploading} onChange={e => { const f = e.target.files?.[0]; if (f) void uploadAdminAvatar(f); e.currentTarget.value = ""; }} />
                  </label>
                </div>
              </div>
              <div className="admin-info-grid">
                <div><small>Login email</small><b>{authUser.email || "—"}</b></div>
                <div><small>Role</small><b>Administrator</b></div>
                <div><small>User ID</small><b className="mono">{authUser.id}</b></div>
              </div>
              <div className="admin-form-grid" style={{ marginTop: 16 }}>
                <label>Display name<input value={adminProfileDraft.display_name} onChange={e => setAdminProfileDraft(v => ({ ...v, display_name: e.target.value }))} /></label>
                <label>Username<input value={adminProfileDraft.username} onChange={e => setAdminProfileDraft(v => ({ ...v, username: e.target.value.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24) }))} /></label>
              </div>
              <label style={{ display: "block", marginTop: 12, fontSize: 11.5, fontWeight: 700, color: "#385175" }}>
                Bio
                <textarea className="admin-bio-textarea" value={adminProfileDraft.bio} onChange={e => setAdminProfileDraft(v => ({ ...v, bio: e.target.value }))} rows={3} />
              </label>
              <div className="admin-form-foot">
                <button className="admin-primary" disabled={adminProfileSaving} onClick={() => void saveAdminProfile()}><Save size={14} /> {adminProfileSaving ? "Saving…" : "Save Profile"}</button>
              </div>
            </section>
            <section className="admin-panel">
              <h3><LockKeyhole size={18} /> Change Password</h3>
              <div className="admin-form-grid">
                <label>Current password<input type="password" value={passwordDraft.current} onChange={e => setPasswordDraft(v => ({ ...v, current: e.target.value }))} /></label>
                <label>New password<input type="password" value={passwordDraft.next} onChange={e => setPasswordDraft(v => ({ ...v, next: e.target.value }))} /></label>
                <label>Confirm password<input type="password" value={passwordDraft.confirm} onChange={e => setPasswordDraft(v => ({ ...v, confirm: e.target.value }))} /></label>
              </div>
              <div className="admin-form-foot">
                <button className="admin-primary" disabled={passwordSaving || !passwordDraft.current || !passwordDraft.next} onClick={() => void changeAdminPassword()}>{passwordSaving ? "Updating…" : "Update Password"}</button>
              </div>
            </section>
          </div>
        )}

        {section === "ai" && (
          <>
            <section className="admin-panel">
              <div className="admin-panel-head" style={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0, marginBottom: 14 }}>
                <div>
                  <h3><Sparkles size={18} /> AI Support & Auto Festival Offer Engine</h3>
                  <small>Powered by Kilo AI Gateway ({aiConfig.model}). Supports live voice call + chat + automatic 50%/60% festival offers.</small>
                </div>
                <span className={aiConfig.enabled ? "admin-tag" : "admin-user-status"}>{aiConfig.enabled ? "Online" : "Paused"}</span>
              </div>
              <div className="admin-sec-status" style={{ marginBottom: 14 }}>
                <span className="admin-chip ok"><CheckCircle2 size={13} /> Model: {aiConfig.model}</span>
                <span className={"admin-chip " + (aiActiveFestival ? "ok" : "off")}>
                  {aiActiveFestival ? `${aiActiveFestival.emoji} Today: ${aiActiveFestival.name}` : "No festival today"}
                </span>
              </div>
              <div className="admin-form-grid">
                <label>Assistant Name<input value={aiConfig.assistant_name} onChange={e => setAiConfig(v => ({ ...v, assistant_name: e.target.value }))} placeholder="Aria" maxLength={32} /></label>
                <label>Default Festival Discount
                  <select value={aiConfig.default_discount_percent} onChange={e => setAiConfig(v => ({ ...v, default_discount_percent: Number(e.target.value) === 60 ? 60 : 50 }))}>
                    <option value={50}>50% OFF</option>
                    <option value={60}>60% OFF</option>
                  </select>
                </label>
                <label>AI Model<input value={aiConfig.model} onChange={e => setAiConfig(v => ({ ...v, model: e.target.value }))} placeholder="upstage/solar-mini-4-5-free" /></label>
              </div>
              <div className="admin-form-foot">
                <div className="admin-btn-row">
                  <label><input type="checkbox" checked={aiConfig.enabled} onChange={e => setAiConfig(v => ({ ...v, enabled: e.target.checked }))} /> Enable AI Support Chat & Call</label>
                  <label><input type="checkbox" checked={aiConfig.auto_festival_offers} onChange={e => setAiConfig(v => ({ ...v, auto_festival_offers: e.target.checked }))} /> Auto-publish festival offers</label>
                </div>
                <button type="button" className="admin-primary" disabled={aiSaving} onClick={() => void saveAiSettings()}>
                  <Save size={14} /> {aiSaving ? "Saving…" : "Save AI Settings"}
                </button>
              </div>
              {aiMessage && (
                <div className={"admin-message " + aiMessageType} style={{ marginTop: 12, marginBottom: 0 }}>
                  {aiMessageType === "error" ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
                  <span>{aiMessage}</span>
                </div>
              )}
            </section>

            <section className="admin-panel">
              <h3><Gift size={18} /> Instant AI Festival Offer Launcher</h3>
              <p className="admin-hint" style={{ marginTop: 0, marginBottom: 14 }}>
                AI automatically creates a one-time buyable offer on festival days. You can also launch a festival deal right now with one click:
              </p>
              <div className="admin-btn-row">
                <button type="button" className="admin-primary" disabled={aiRunningOffer} onClick={() => void runFestivalOfferNow(50)}>
                  <Sparkles size={14} /> {aiRunningOffer ? "Publishing…" : "Publish 50% OFF Offer Now"}
                </button>
                <button type="button" className="admin-primary" disabled={aiRunningOffer} onClick={() => void runFestivalOfferNow(60)}>
                  <Zap size={14} /> {aiRunningOffer ? "Publishing…" : "Publish 60% OFF Offer Now"}
                </button>
              </div>
            </section>

            <section className="admin-panel admin-data-panel">
              <div className="admin-panel-head">
                <div><h3>Upcoming Festival Calendar</h3><small>AI automatically publishes a one-time offer on these dates (IST)</small></div>
              </div>
              <div className="admin-table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Festival</th><th>Auto Discount</th></tr></thead>
                  <tbody>
                    {aiUpcomingFestivals.map(f => (
                      <tr key={f.slug + f.date}>
                        <td className="mono">{f.date}</td>
                        <td>{f.emoji} {f.name}</td>
                        <td><span className="tier-pill premium">{f.defaultDiscount}% OFF</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {section === "settings" && (
          <>
            <section className="admin-panel">
              <div className="admin-panel-head" style={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0, marginBottom: 14 }}>
                <div>
                  <h3><CreditCard size={18} /> UPI Auto-Approval Payment Gateway</h3>
                  <small>Generates dynamic QR codes for each plan and verifies UTR / Transaction IDs automatically with one-time anti-replay lock.</small>
                </div>
                <span className={gatewayConfig.enabled ? "admin-tag" : "admin-user-status"}>{gatewayConfig.enabled ? "Active" : "Disabled"}</span>
              </div>
              <div className="admin-form-grid">
                <label>UPI ID (QR Receiver)<input value={gatewayConfig.upi_id} onChange={e => setGatewayConfig(v => ({ ...v, upi_id: e.target.value }))} placeholder="anandnothing@fam" /></label>
                <label>Payee Name<input value={gatewayConfig.payee_name} onChange={e => setGatewayConfig(v => ({ ...v, payee_name: e.target.value }))} placeholder="CyberX OSINT" /></label>
                <label>QR Expiry (minutes, 1–60)<input type="number" min="1" max="60" value={gatewayConfig.qr_expiry_minutes} onChange={e => setGatewayConfig(v => ({ ...v, qr_expiry_minutes: e.target.value }))} /></label>
                <label>Verification API Base URL<input value={gatewayConfig.verify_api_url} onChange={e => setGatewayConfig(v => ({ ...v, verify_api_url: e.target.value }))} /></label>
              </div>
              <p className="admin-hint">Calls <code>{"?id=<UTR_or_TXN>"}</code> directly. Verified UTR and Transaction ID are permanently locked in Firestore so they can never be reused.</p>
              <div className="admin-form-foot">
                <label><input type="checkbox" checked={gatewayConfig.enabled} onChange={e => setGatewayConfig(v => ({ ...v, enabled: e.target.checked }))} /> Enable auto-activation gateway</label>
                <button type="button" className="admin-primary" disabled={gatewaySaving} onClick={() => void saveGatewaySettings()}><Save size={14} /> {gatewaySaving ? "Saving…" : "Save Gateway Settings"}</button>
              </div>
              {gatewayMessage && (
                <div className={"admin-message " + gatewayMessageType} style={{ marginTop: 12, marginBottom: 0 }}>
                  {gatewayMessageType === "error" ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
                  <span>{gatewayMessage}</span>
                </div>
              )}
            </section>

            <section className="admin-panel">
              <div className="admin-panel-head" style={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0, marginBottom: 14 }}>
                <div><h3><ShieldCheck size={18} /> Telegram Admin 2FA</h3><small>Protect the Admin Console with 6-digit Telegram OTP codes.</small></div>
                <span className={securityEnabled ? "admin-tag" : "admin-user-status"}>{securityEnabled ? "Enabled" : "Disabled"}</span>
              </div>
              {securityBotConfigured ? (
                <>
                  <div className="admin-telegram-connected">
                    <div className="admin-telegram-connected-icon"><CheckCircle2 size={20} /></div>
                    <div><strong>Telegram bot connected</strong><small>Credentials are encrypted server-side and hidden.</small></div>
                    <span className="admin-tag">Connected</span>
                  </div>
                  <div className="admin-form-foot admin-btn-row">
                    <button className="admin-small" disabled={testBusy} onClick={() => void testTelegram()}>{testBusy ? "Sending…" : "Send Test Message"}</button>
                    <button className="admin-small danger" disabled={securitySaving} onClick={() => setConfirmState({
                      title: "Disconnect Telegram?",
                      body: "Disable Telegram OTP protection for admin logins?",
                      confirmLabel: "Disconnect",
                      danger: true,
                      onConfirm: disconnectTelegram
                    })}>Disconnect</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="admin-form-grid">
                    <label>Bot Token<input type="password" value={securityBotToken} onChange={e => setSecurityBotToken(e.target.value)} placeholder="From @BotFather" /></label>
                    <label>Admin Chat ID<input value={securityChatId} onChange={e => setSecurityChatId(e.target.value)} placeholder="Numeric chat ID" /></label>
                  </div>
                  <div className="admin-form-foot">
                    <button className="admin-primary" disabled={securitySaving || !securityBotToken.trim() || !securityChatId.trim()} onClick={() => void saveTelegramSecurity()}><Save size={14} /> {securitySaving ? "Connecting…" : "Connect Bot"}</button>
                  </div>
                </>
              )}
              {securityMessage && (
                <div className={"admin-message " + securityMessageType} style={{ marginTop: 12, marginBottom: 0 }}>
                  {securityMessageType === "error" ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
                  <span>{securityMessage}</span>
                </div>
              )}
            </section>
          </>
        )}

        {active.table && (
          <section className="admin-panel admin-data-panel">
            <div className="admin-panel-head">
              <div>
                <h3>{active.label}</h3>
                <small>{filtered.length} of {rows.length} records shown</small>
              </div>
              <div className="admin-data-actions">
                <div className="admin-search">
                  <Search size={15} />
                  <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search…" />
                  {search && <button type="button" className="admin-search-clear" onClick={() => setSearch("")}><X size={13} /></button>}
                </div>
                <button type="button" onClick={() => void loadRows()} title="Refresh"><RefreshCw size={15} /></button>
              </div>
            </div>

            {addable && (
              <div className="admin-add-form">
                <h4>
                  {editingId ? <Pencil size={15} /> : <Plus size={15} />}
                  {editingId ? "Edit " : "Add "}
                  {section === "tools" ? "Tool" : section === "plans" ? "Plan" : section === "announcements" ? "Announcement" : "Setting"}
                </h4>
                <div className="admin-form-grid">
                  <label>{section === "settings" ? "Setting Key" : "Name / Title"}
                    <input placeholder={section === "settings" ? "e.g. site_banner" : "Enter name or title"} value={form.name || ""} onChange={e => setForm(v => ({ ...v, name: e.target.value }))} />
                  </label>

                  {section === "tools" && (
                    <>
                      <label>Plan Access Tier (Who can use this tool?)
                        <select value={form.required_tier || "free"} onChange={e => setForm(v => ({ ...v, required_tier: e.target.value }))}>
                          {TOOL_TIERS.map(t => (
                            <option key={t.key} value={t.key}>{t.label} — {t.description}</option>
                          ))}
                        </select>
                      </label>
                      <label>Tool Handler
                        <select value={form.handler || "custom"} onChange={e => setForm(v => ({ ...v, handler: e.target.value }))}>
                          <option value="custom">Custom HTTPS API</option>
                          <option value="ip">Built-in IP Lookup</option>
                          <option value="domain">Built-in Domain Lookup</option>
                          <option value="dns">Built-in DNS Lookup</option>
                          <option value="email">Built-in Email Validator</option>
                          <option value="url">Built-in URL Analyzer</option>
                          <option value="username">Built-in Username Links</option>
                          <option value="social">Built-in Social Links</option>
                          <option value="breach">Built-in Breach Self-Check</option>
                          <option value="image">Built-in Reverse Image Links</option>
                        </select>
                      </label>
                      <label>API URL (use {"{}"} for custom API)
                        <input placeholder="https://example.com/api?q={}" value={form.url || ""} onChange={e => setForm(v => ({ ...v, url: e.target.value }))} />
                      </label>
                      <label>Category
                        <input placeholder="Network, Validation, Identity…" value={form.category || ""} onChange={e => setForm(v => ({ ...v, category: e.target.value }))} />
                      </label>
                      <label>Icon Name
                        <input placeholder="Globe, Search, Wifi, Mail, Shield…" value={form.icon || "Wrench"} onChange={e => setForm(v => ({ ...v, icon: e.target.value }))} />
                      </label>
                      <label>Input Label
                        <input placeholder="Enter IP address / domain / query" value={form.input_label || "Enter query"} onChange={e => setForm(v => ({ ...v, input_label: e.target.value }))} />
                      </label>
                    </>
                  )}

                  {section === "plans" && (
                    <>
                      <label>Plan Tier
                        <select value={form.tier || "paid"} onChange={e => setForm(v => ({ ...v, tier: e.target.value }))}>
                          <option value="paid">Paid (unlocks Free + Paid tools)</option>
                          <option value="pro">Pro (unlocks Free + Paid + Pro tools)</option>
                          <option value="premium">Premium (unlocks ALL tools)</option>
                        </select>
                      </label>
                      <label>Price (INR ₹)
                        <input type="number" min="1" step="0.01" placeholder="e.g. 99" value={form.price || ""} onChange={e => setForm(v => ({ ...v, price: e.target.value }))} />
                      </label>
                      <label>Duration (Days)
                        <input type="number" min="1" max="3650" step="1" placeholder="e.g. 30" value={form.duration || "30"} onChange={e => setForm(v => ({ ...v, duration: e.target.value }))} />
                      </label>
                    </>
                  )}

                  {section === "settings" ? (
                    <textarea placeholder='{"key":"value"}' value={form.value || ""} onChange={e => setForm(v => ({ ...v, value: e.target.value }))} className="mono" />
                  ) : (
                    <textarea placeholder="Description / details" value={form.description || ""} onChange={e => setForm(v => ({ ...v, description: e.target.value }))} />
                  )}
                </div>
                <div className="admin-form-foot">
                  <div className="admin-btn-row">
                    {section !== "settings" && (
                      <label>
                        <input
                          type="checkbox"
                          checked={form.enabled === undefined ? (section === "tools" || section === "plans") : form.enabled === "true"}
                          onChange={e => setForm(v => ({ ...v, enabled: e.target.checked ? "true" : "false" }))}
                        />
                        {section === "announcements" ? "Publish now" : "Active / Visible"}
                      </label>
                    )}
                    {section === "plans" && (
                      <label>
                        <input type="checkbox" checked={form.is_featured === "true"} onChange={e => setForm(v => ({ ...v, is_featured: e.target.checked ? "true" : "false" }))} />
                        Highlight as Popular
                      </label>
                    )}
                  </div>
                  <div className="admin-btn-row">
                    {editingId && <button type="button" className="admin-small" onClick={() => { setEditingId(""); setForm({}); }}>Cancel</button>}
                    <button type="button" className="admin-primary" disabled={saving || !form.name?.trim()} onClick={() => void saveRecord()}>
                      <Save size={14} /> {saving ? "Saving…" : editingId ? "Update" : "Save"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {renderRows()}
          </section>
        )}

        {selectedUser && (
          <div className="admin-user-modal-backdrop" onClick={() => setSelectedUser(null)}>
            <section className="admin-user-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
              <div className="admin-user-modal-head">
                <div className="admin-user-modal-title">
                  {Boolean(selectedUser.avatar_url) && String(selectedUser.avatar_url).startsWith("http") && <img src={String(selectedUser.avatar_url)} alt="" />}
                  <div>
                    <h2>{valueText(selectedUser.display_name || selectedUser.username || "User")}</h2>
                    <small>{valueText(selectedUser.email)}</small>
                  </div>
                </div>
                <button className="admin-small" onClick={() => setSelectedUser(null)}><X size={14} /> Close</button>
              </div>
              <div className="admin-info-grid">
                <div><small>User ID</small><b className="mono">{valueText(selectedUser.id)}</b></div>
                <div><small>Active Plan</small><b>{valueText(selectedUser.plan_name || "Free")}</b></div>
                <div><small>Status</small><b>{valueText(selectedUser.status)}</b></div>
              </div>
              {userDetailLoading ? <div className="admin-empty"><span className="admin-spinner" /> Loading history…</div> : (
                <>
                  <h3>Payments ({userDetail.payments.length})</h3>
                  <div className="admin-table-wrap">
                    <table>
                      <thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>UTR</th><th>Status</th></tr></thead>
                      <tbody>{userDetail.payments.map((p, i) => <tr key={String(p.id || i)}><td>{dateText(p.created_at)}</td><td>{valueText(p.user_note || p.plan_id)}</td><td>{rupees(p.amount_inr)}</td><td className="mono">{valueText(p.provider_reference)}</td><td>{valueText(p.status)}</td></tr>)}</tbody>
                    </table>
                    {!userDetail.payments.length && <div className="admin-empty">No payments found.</div>}
                  </div>
                  <h3>Tool Usage ({userDetail.queries.length})</h3>
                  <div className="admin-table-wrap">
                    <table>
                      <thead><tr><th>Date</th><th>Tool</th><th>Query</th></tr></thead>
                      <tbody>{userDetail.queries.map((q, i) => <tr key={String(q.id || i)}><td>{dateText(q.created_at)}</td><td>{valueText(q.tool_slug)}</td><td>{valueText(q.input_summary)}</td></tr>)}</tbody>
                    </table>
                    {!userDetail.queries.length && <div className="admin-empty">No tool usage found.</div>}
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {confirmState && (
          <div className="admin-user-modal-backdrop" onClick={() => !confirmBusy && setConfirmState(null)}>
            <section className="admin-confirm-modal" onClick={e => e.stopPropagation()} role="alertdialog" aria-modal="true">
              <h3>{confirmState.title}</h3>
              <p>{confirmState.body}</p>
              <div className="admin-confirm-actions">
                <button type="button" className="admin-small" disabled={confirmBusy} onClick={() => setConfirmState(null)}>Cancel</button>
                <button type="button" className={"admin-small" + (confirmState.danger ? " danger" : "")} disabled={confirmBusy} onClick={() => void runConfirmed()}>
                  {confirmBusy ? "Working…" : confirmState.confirmLabel || "Confirm"}
                </button>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
