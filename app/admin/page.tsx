"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/firebase/compat";
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, Ban, Bell, CheckCircle2,
  ChevronRight, Coins, CreditCard, Crown, Database, Eye, EyeOff, FileClock,
  Globe2, LayoutDashboard, Link2, LockKeyhole, LogOut, Megaphone, Menu, Pencil,
  Plus, RefreshCw, Save, Search, Send, Settings, Shield, ShieldCheck, Ticket,
  Trash2, UserCircle, Users, Wallet, Wrench, X, Zap
} from "lucide-react";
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
  | "dashboard" | "profile" | "users" | "banned" | "tools" | "plans"
  | "payments" | "credits" | "wallet" | "redeem" | "referrals"
  | "settings" | "announcements" | "backup" | "logs" | "support" | "analytics" | "about";
type Section = { key: SectionKey; label: string; table?: string; description: string; icon: typeof Shield };

const sections: Section[] = [
  { key: "dashboard", label: "Dashboard", description: "Overview of your OSINT workspace and key metrics", icon: LayoutDashboard },
  { key: "analytics", label: "Site Analytics", description: "Live record counts from your configured databases", icon: Activity },
  { key: "profile", label: "My Profile", description: "Update your administrator identity, avatar and password", icon: UserCircle },
  { key: "users", label: "User Management", table: "profiles", description: "Manage accounts, roles, status, plans and wallet balances", icon: Users },
  { key: "banned", label: "Banned Users", table: "profiles", description: "Review suspended and banned accounts", icon: Ban },
  { key: "tools", label: "Tools Management", table: "tools", description: "Create, edit, toggle visibility, and price every research tool", icon: Wrench },
  { key: "plans", label: "Premium Plans", table: "premium_plans", description: "Configure plan names, prices, wallet bonus and duration", icon: Crown },
  { key: "payments", label: "Payments", table: "payment_records", description: "Read-only legacy payment history (manual approval disabled)", icon: CreditCard },
  { key: "credits", label: "Wallet Balances", table: "profiles", description: "Inspect user wallets (₹) and run audited adjustments", icon: Coins },
  { key: "wallet", label: "Wallet Ledger", table: "wallet_transactions", description: "Every deposit, tool charge, refund and admin adjustment", icon: FileClock },
  { key: "redeem", label: "Redeem Codes", table: "redeem_codes", description: "Create wallet-credit codes and control redemption limits", icon: Ticket },
  { key: "referrals", label: "Referral System", table: "referral_claims", description: "Configure signup/referral bonuses and review claims", icon: Users },
  { key: "settings", label: "Site Settings", table: "site_settings", description: "Telegram 2FA security and public JSON site settings", icon: Settings },
  { key: "announcements", label: "Announcements", table: "announcements", description: "Publish service notices and updates to all users", icon: Megaphone },
  { key: "backup", label: "Backup & Restore", description: "Database backup guidance and recovery checklist", icon: Database },
  { key: "support", label: "Support Center", table: "support_tickets", description: "Respond to and resolve user support requests", icon: Ticket },
  { key: "logs", label: "Admin Activity Log", table: "admin_audit_logs", description: "Audit trail of administrator actions", icon: FileClock },
  { key: "about", label: "About CyberX OSINT", description: "Project scope and safety boundaries", icon: ShieldCheck }
];

const tableByKey: Partial<Record<SectionKey, string>> = {
  users: "profiles",
  banned: "profiles",
  tools: "tools",
  plans: "premium_plans",
  payments: "payment_records",
  credits: "profiles",
  wallet: "wallet_transactions",
  redeem: "redeem_codes",
  referrals: "referral_claims",
  settings: "site_settings",
  announcements: "announcements",
  logs: "admin_audit_logs",
  support: "support_tickets"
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
  const [userDetail, setUserDetail] = useState<{ payments: Row[]; wallet: Row[]; queries: Row[] }>({ payments: [], wallet: [], queries: [] });
  const [userDetailLoading, setUserDetailLoading] = useState(false);
  const [userExportBusy, setUserExportBusy] = useState(false);
  const [userFilter, setUserFilter] = useState<"all" | "active" | "suspended" | "banned" | "admin">("all");

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});

  const [userEdits, setUserEdits] = useState<Record<string, { role: string; status: string; delta: string; reason: string }>>({});
  const [editingId, setEditingId] = useState("");

  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});
  const [bulkCreditDelta, setBulkCreditDelta] = useState("5");
  const [bulkCreditReason, setBulkCreditReason] = useState("Administrator bulk wallet grant");
  const [bulkCreditBusy, setBulkCreditBusy] = useState(false);
  const [planEdits, setPlanEdits] = useState<Record<string, string>>({});
  const [adminPlans, setAdminPlans] = useState<{ id: string; name: string; credits: number; duration_days: number }[]>([]);

  const [referralRewardForm, setReferralRewardForm] = useState({ signup: "3", referred: "7", referrer: "3" });
  const [referralSettingsSaving, setReferralSettingsSaving] = useState(false);

  const [adminProfileDraft, setAdminProfileDraft] = useState({ display_name: "", username: "", bio: "" });
  const [adminAvatarUrl, setAdminAvatarUrl] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState({ current: "", next: "", confirm: "" });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [adminProfileSaving, setAdminProfileSaving] = useState(false);

  const [redeemDraft, setRedeemDraft] = useState({ code: "", credits: "25", maxUses: "10" });
  const [redeemSaving, setRedeemSaving] = useState(false);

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
    try {
      await confirmState.onConfirm();
    } finally {
      setConfirmBusy(false);
      setConfirmState(null);
    }
  };

  const verify = useCallback(async () => {
    if (!backend) { setChecking(false); return; }
    setChecking(true);
    const { data: { user }, error: authError } = await backend.auth.getUser();
    if (authError) {
      setAuthUser(null);
      setIsAdmin(false);
      notify(authError.message, "error");
      setChecking(false);
      return;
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
        if (!identityAllowed) {
          notify("Signed in as " + (user.email || "an account") + ", but this account does not have active admin access.", "error");
        } else if (allowed) {
          setMessage("");
        }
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
      if (!session) {
        setAuthUser(null);
        setIsAdmin(false);
        setChecking(false);
        return;
      }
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

  // 1-hour inactivity and closed-tab expiry.
  useEffect(() => {
    if (!isAdmin || !authUser?.id) return;
    const key = "cyberx-admin-last-active:" + authUser.id;
    const maxAge = 60 * 60 * 1000;
    let timer = 0;
    const clear = () => { if (timer) window.clearTimeout(timer); };
    const expire = () => { localStorage.removeItem(key); void logout(); };
    const arm = () => {
      clear();
      const last = Number(localStorage.getItem(key) || 0);
      const remaining = maxAge - (Date.now() - last);
      if (!last || remaining <= 0) { expire(); return; }
      timer = window.setTimeout(expire, remaining);
    };
    const touch = () => {
      localStorage.setItem(key, String(Date.now()));
      arm();
    };
    const onPageHide = () => { localStorage.setItem(key, String(Date.now())); clear(); };
    const onVisibility = () => { if (document.visibilityState === "visible") arm(); };
    const previous = Number(localStorage.getItem(key) || 0);
    if (previous && Date.now() - previous >= maxAge) { expire(); return; }
    touch();
    const events = ["pointerdown", "keydown", "touchstart", "click", "scroll"];
    events.forEach(event => window.addEventListener(event, touch, { passive: true }));
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clear();
      events.forEach(event => window.removeEventListener(event, touch));
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isAdmin, authUser?.id]);

  const active = sections.find(s => s.key === section)!;

  const loadRows = useCallback(async () => {
    if (!backend || !isAdmin) return;
    const table = tableByKey[section];
    if (!table) { setRows([]); return; }
    setLoading(true);
    let request = backend.from(table).select("*").order(table === "site_settings" ? "updated_at" : "created_at", { ascending: false }).limit(100);
    if (section === "banned") request = request.in("status", ["banned", "suspended"]);
    const { data, error } = await request;
    if (error) notify(error.message, "error");
    else setRows((data || []) as Row[]);
    setLoading(false);
  }, [section, isAdmin, notify]);

  useEffect(() => { void loadRows(); }, [loadRows]);

  const loadCounts = useCallback(async () => {
    if (!backend || !isAdmin) return;
    const tables = ["profiles", "tools", "premium_plans", "payment_records", "support_tickets", "referral_claims"];
    const results = await Promise.all(tables.map(async table => {
      const { count } = await backend.from(table).select("*", { count: "exact", head: true });
      return [table, count || 0] as const;
    }));
    setCounts(Object.fromEntries(results));
  }, [isAdmin]);

  useEffect(() => { void loadCounts(); }, [loadCounts]);

  const legacyMigrationStarted = useRef(false);
  useEffect(() => {
    if (!isAdmin || !authUser?.getIdToken || legacyMigrationStarted.current) return;
    legacyMigrationStarted.current = true;
    let alive = true;
    void (async () => {
      try {
        const token = await authUser.getIdToken!();
        const response = await fetch("/api/supabase/migrate-firestore-tools", { method: "POST", headers: { Authorization: "Bearer " + token } });
        const result = await response.json().catch(() => ({}));
        if (!alive) return;
        if (!response.ok) throw new Error(result.error || "Could not import existing tools.");
        if (Number(result.migrated) > 0) {
          notify(String(result.migrated) + " previous tool(s) imported into Supabase.", "success");
          await loadRows();
          await loadCounts();
        }
      } catch (error) {
        if (alive) notify("Legacy tool import: " + (error instanceof Error ? error.message : "Could not complete migration."), "error");
      }
    })();
    return () => { alive = false; };
  }, [isAdmin, authUser, loadRows, loadCounts, notify]);

  useEffect(() => {
    if (!backend || !isAdmin) return;
    void backend.from("premium_plans").select("id,name,credits,duration_days").order("name").then(({ data }: { data: unknown[] | null }) => {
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

  async function saveGatewaySettings() {
    if (!authUser?.getIdToken || gatewaySaving) return;
    setGatewaySaving(true);
    setGatewayMessage("");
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
      if (!res.ok) throw new Error(body.error || "Could not save payment gateway settings.");
      setGatewayConfig({
        enabled: body.config.enabled !== false,
        upi_id: String(body.config.upi_id),
        payee_name: String(body.config.payee_name),
        qr_expiry_minutes: String(body.config.qr_expiry_minutes),
        verify_api_url: String(body.config.verify_api_url)
      });
      setGatewayMessageType("success");
      setGatewayMessage("Payment gateway saved! Dynamic QR codes will use " + body.config.upi_id + " and expire in " + body.config.qr_expiry_minutes + " min.");
    } catch (error) {
      setGatewayMessageType("error");
      setGatewayMessage(error instanceof Error ? error.message : "Could not save gateway settings.");
    } finally {
      setGatewaySaving(false);
    }
  }

  useEffect(() => {
    if (!backend || !isAdmin) return;
    let alive = true;
    void backend.from("site_settings").select("key,value").in("key", ["default_signup_credits", "referral_new_user_credits", "referral_reward"]).then(({ data, error }: { data: Array<{ key: string; value: unknown }> | null; error: { message: string } | null }) => {
      if (!alive) return;
      if (error) { notify("Could not load referral rewards: " + error.message, "error"); return; }
      const map = Object.fromEntries((data || []).map((row: { key: string; value: unknown }) => [row.key, row.value])) as Record<string, unknown>;
      const read = (key: string, fallback: number) => {
        const raw = map[key] as { credits?: unknown } | undefined;
        const n = Number(raw?.credits ?? fallback);
        return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
      };
      setReferralRewardForm({
        signup: String(read("default_signup_credits", 3)),
        referred: String(read("referral_new_user_credits", 7)),
        referrer: String(read("referral_reward", 3))
      });
    });
    return () => { alive = false; };
  }, [isAdmin, notify]);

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
    if (!backend) { notify("Firebase is not configured. Add NEXT_PUBLIC_FIREBASE_* values.", "error"); return; }
    if (!email.trim() || !password) { notify("Enter both email and password.", "error"); return; }
    setLoginBusy(true);
    setMessage("");
    try {
      const { error } = await backend.auth.signInWithPassword({ email: email.trim(), password });
      if (error) notify(error.message, "error");
      else {
        setOtpPending(false);
        setOtpChallenge("");
        setOtpCode("");
        await verify();
      }
    } finally {
      setLoginBusy(false);
    }
  }

  async function oauthLogin(provider: "google" | "github") {
    if (!backend) { notify("Firebase is not configured.", "error"); return; }
    setLoginBusy(true);
    setMessage("");
    try {
      const redirectTo = window.location.origin + "/auth/callback?next=%2Fadmin";
      const { error } = await backend.auth.signInWithOAuth({
        provider,
        options: { redirectTo, scopes: provider === "github" ? "read:user user:email" : "openid email profile" }
      });
      if (error) notify(error.message, "error");
    } finally {
      setLoginBusy(false);
    }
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
    setOtpPending(false);
    setOtpChallenge("");
    setOtpCode("");
    setAdminSessionExpiresAt(0);
    setAuthUser(null);
    setIsAdmin(false);
    setMessage("");
  }

  async function verifyTelegramOtp() {
    if (!backend || !authUser?.getIdToken || !otpChallenge || otpCode.length !== 6) return;
    setSecuritySaving(true);
    setMessage("");
    try {
      const token = await authUser.getIdToken();
      const response = await fetch("/api/admin/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "verify", challengeId: otpChallenge, otp: otpCode })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "OTP verification failed.");
      otpStartRef.current = false;
      setOtpPending(false);
      setOtpChallenge("");
      setOtpCode("");
      notify("Telegram verification successful. Session active for 1 hour.", "success");
      await verify();
    } catch (error) {
      notify(error instanceof Error ? error.message : "OTP verification failed.", "error");
    } finally {
      setSecuritySaving(false);
    }
  }

  async function saveTelegramSecurity() {
    if (!backend || !authUser?.getIdToken) return;
    setSecuritySaving(true);
    setSecurityMessage("");
    try {
      const token = await authUser.getIdToken();
      const response = await fetch("/api/admin/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "settings", botToken: securityBotToken.trim(), chatId: securityChatId.trim(), enabled: securityEnabled })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not save Telegram security settings.");
      setSecurityBotToken("");
      setSecurityChatId("");
      setSecurityBotConfigured(Boolean(body.botConfigured && body.chatConfigured));
      setSecurityEnabled(true);
      setSecurityMessageType("success");
      setSecurityMessage("Telegram connected! Verify the new login code sent to your chat to continue.");
      setIsAdmin(false);
      setAdminSessionExpiresAt(0);
      otpStartRef.current = false;
      await verify();
    } catch (error) {
      setSecurityMessageType("error");
      setSecurityMessage(error instanceof Error ? error.message : "Could not save settings.");
    } finally {
      setSecuritySaving(false);
    }
  }

  async function testTelegram() {
    if (!backend || !authUser?.getIdToken || testBusy) return;
    setTestBusy(true);
    setSecurityMessage("");
    try {
      const token = await authUser.getIdToken();
      const response = await fetch("/api/admin/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "test" })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Telegram test message failed.");
      setSecurityMessageType("success");
      setSecurityMessage("Test message sent to your Admin Telegram chat.");
    } catch (error) {
      setSecurityMessageType("error");
      setSecurityMessage(error instanceof Error ? error.message : "Telegram test message failed.");
    } finally {
      setTestBusy(false);
    }
  }

  async function disconnectTelegram() {
    if (!backend || !authUser?.getIdToken) return;
    setSecuritySaving(true);
    setSecurityMessage("");
    try {
      const token = await authUser.getIdToken();
      const response = await fetch("/api/admin/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "disconnect" })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not disconnect Telegram.");
      setSecurityEnabled(false);
      setSecurityBotConfigured(false);
      setSecurityBotToken("");
      setSecurityChatId("");
      setSecurityMessageType("info");
      setSecurityMessage("Telegram bot and Admin chat ID disconnected.");
    } catch (error) {
      setSecurityMessageType("error");
      setSecurityMessage(error instanceof Error ? error.message : "Could not disconnect Telegram.");
    } finally {
      setSecuritySaving(false);
    }
  }

  async function uploadAdminAvatar(file: File) {
    if (!backend || !authUser) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      notify("Profile photo must be PNG, JPG or WebP and no larger than 5 MB.", "error");
      return;
    }
    setAvatarUploading(true);
    setMessage("");
    try {
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = "admin/" + authUser.id + "/avatar-" + Date.now() + "." + extension;
      const uploaded = await backend.storage.from("cyberx-site-media").upload(path, file, { upsert: true });
      if (uploaded.error) throw new Error(uploaded.error.message || "Could not upload profile photo.");
      const signed = await backend.storage.from("cyberx-site-media").createSignedUrl(path, 604800);
      if (signed.error || !signed.data?.signedUrl) throw new Error(signed.error?.message || "Could not create profile photo URL.");
      const url = String(signed.data.signedUrl);
      const saved = await backend.from("profiles").update({ avatar_url: url, updated_at: new Date().toISOString() }).eq("id", authUser.id);
      if (saved.error) throw new Error(saved.error.message);
      setAdminAvatarUrl(url);
      notify("Administrator profile photo updated.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Profile photo upload failed.", "error");
    } finally {
      setAvatarUploading(false);
    }
  }

  async function changeAdminPassword() {
    if (!backend) return;
    if (passwordDraft.next.length < 8) { notify("New password must be at least 8 characters.", "error"); return; }
    if (passwordDraft.next !== passwordDraft.confirm) { notify("New password and confirmation do not match.", "error"); return; }
    setPasswordSaving(true);
    setMessage("");
    const result = await backend.auth.updatePassword({ currentPassword: passwordDraft.current, newPassword: passwordDraft.next });
    if (result.error) notify(result.error.message || "Could not update password.", "error");
    else {
      setPasswordDraft({ current: "", next: "", confirm: "" });
      notify("Admin password updated successfully.", "success");
    }
    setPasswordSaving(false);
  }

  async function saveAdminProfile() {
    if (!backend || !authUser) return;
    const display_name = adminProfileDraft.display_name.trim();
    const uname = adminProfileDraft.username.trim();
    if (!display_name) { notify("Enter your display name.", "error"); return; }
    if (uname && !/^[a-zA-Z0-9_]{3,24}$/.test(uname)) { notify("Username must be 3–24 letters, numbers or underscores.", "error"); return; }
    setAdminProfileSaving(true);
    const { error } = await backend.from("profiles").update({ display_name, username: uname || null, bio: adminProfileDraft.bio.trim(), updated_at: new Date().toISOString() }).eq("id", authUser.id);
    if (error) notify(error.message, "error");
    else notify("Administrator profile updated.", "success");
    setAdminProfileSaving(false);
  }

  async function saveReferralSettings() {
    if (!backend || !authUser) return;
    const signup = Number(referralRewardForm.signup);
    const referred = Number(referralRewardForm.referred);
    const referrer = Number(referralRewardForm.referrer);
    if (![signup, referred, referrer].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647)) {
      notify("Referral rewards must be whole numbers from 0 to 2,147,483,647.", "error");
      return;
    }
    setReferralSettingsSaving(true);
    const updated_at = new Date().toISOString();
    const values = [
      { key: "default_signup_credits", value: { credits: signup }, updated_by: authUser.id, updated_at },
      { key: "referral_new_user_credits", value: { credits: referred }, updated_by: authUser.id, updated_at },
      { key: "referral_reward", value: { credits: referrer }, updated_by: authUser.id, updated_at }
    ];
    const { error } = await backend.from("site_settings").upsert(values, { onConflict: "key" });
    if (error) notify(error.message, "error");
    else notify("Signup and referral rewards saved.", "success");
    setReferralSettingsSaving(false);
  }

  async function createRedeemCode() {
    if (!backend) return;
    const code = redeemDraft.code.trim().toUpperCase();
    const credits = Number(redeemDraft.credits);
    const maxUses = Number(redeemDraft.maxUses);
    if (!/^[A-Z0-9-]{4,32}$/.test(code)) { notify("Code must be 4–32 characters using A–Z, 0–9 or hyphens.", "error"); return; }
    if (!Number.isSafeInteger(credits) || credits < 1 || credits > 1000000) { notify("Amount must be a whole number of rupees from 1 to 1,000,000.", "error"); return; }
    if (!Number.isSafeInteger(maxUses) || maxUses < 1 || maxUses > 100000) { notify("Maximum users must be a whole number from 1 to 100,000.", "error"); return; }
    setRedeemSaving(true);
    setMessage("");
    const { error } = await backend.rpc("admin_create_redeem_code", { p_code: code, p_credits: credits, p_max_uses: maxUses });
    if (error) notify(error.message, "error");
    else {
      notify("Redeem code " + code + " created successfully.", "success");
      setRedeemDraft({ code: "", credits: "25", maxUses: "10" });
      await loadRows();
    }
    setRedeemSaving(false);
  }

  async function deactivateRedeemCode(code: string) {
    if (!backend) return;
    const { error } = await backend.rpc("admin_deactivate_redeem_code", { p_code: code });
    if (error) notify(error.message, "error");
    else { notify("Redeem code " + code + " deactivated.", "success"); await loadRows(); }
  }

  async function saveRecord() {
    if (!backend || !active.table) return;
    const name = (form.name || "").trim();
    if (!name) { notify(section === "settings" ? "Enter a setting key." : "Enter a name or title.", "error"); return; }
    setSaving(true);
    setMessage("");
    let payload: Row = {};

    if (section === "tools") {
      const current = editingId ? rows.find(row => String(row.id) === editingId) : undefined;
      const apiUrl = (form.url || "").trim();
      const queryPrice = Number(form.price_inr ?? 0);
      if (!Number.isFinite(queryPrice) || queryPrice < 0 || queryPrice > 100000 || Math.abs(Math.round(queryPrice * 100) - queryPrice * 100) > 0.000001) {
        notify("Query price must be between ₹0 and ₹100,000 with up to 2 decimal places.", "error");
        setSaving(false);
        return;
      }
      let handler = String(form.handler || current?.handler || "custom");
      const currentConfig = (current?.config && typeof current.config === "object" ? current.config : {}) as Record<string, unknown>;
      const config: Record<string, unknown> = { ...currentConfig, icon: (form.icon || "Wrench").trim() || "Wrench" };

      if (apiUrl) {
        const tokens = ["{VALUE}", "{value}", "{QUERY}", "{query}", "{}", "%7BVALUE%7D", "%7Bvalue%7D", "%7B%7D"];
        const matches = tokens.filter(token => apiUrl.includes(token));
        const tokenCount = matches.reduce((total, token) => total + apiUrl.split(token).length - 1, 0);
        if (!/^https:\/\//i.test(apiUrl) || matches.length !== 1 || tokenCount !== 1) {
          notify("API URL must use HTTPS and contain exactly one placeholder: {} or {VALUE} (or {QUERY}).", "error");
          setSaving(false);
          return;
        }
        try {
          const parsed = new URL(apiUrl.replace(matches[0], "cyberx_query_value"));
          if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error();
        } catch {
          notify("Enter a valid HTTPS API URL without embedded credentials.", "error");
          setSaving(false);
          return;
        }
        handler = "custom";
        config.api_url = apiUrl;
      } else if (handler === "custom") {
        notify("A custom API tool requires an HTTPS API URL with one {} or {VALUE} placeholder (or select a built-in handler).", "error");
        setSaving(false);
        return;
      } else {
        delete config.api_url;
      }

      const slug = String(current?.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
      if (!slug) {
        notify("Tool name must contain at least one English letter or number.", "error");
        setSaving(false);
        return;
      }
      const duplicate = await backend.from("tools").select("id,slug").eq("slug", slug);
      if (duplicate.error) {
        notify("Could not validate tool name: " + duplicate.error.message, "error");
        setSaving(false);
        return;
      }
      if ((duplicate.data || []).some((row: Row) => String(row.id) !== String(current?.id || ""))) {
        notify("A tool with this slug already exists. Choose a different name.", "error");
        setSaving(false);
        return;
      }
      payload = {
        ...(current?.id ? { id: current.id } : {}),
        slug,
        name,
        description: (form.description || "").trim(),
        category: (form.category || "Research").trim() || "Research",
        handler,
        input_label: (form.input_label || "Enter query").trim() || "Enter query",
        credit_cost: 0,
        price_inr: queryPrice,
        enabled: form.enabled === undefined ? !editingId : form.enabled === "true",
        config
      };
    } else if (section === "plans") {
      const price = Number(form.price ?? 0);
      const credits = Number(form.credits ?? 0);
      const duration = Number(form.duration ?? 30);
      if (!Number.isFinite(price) || price < 0 || price > 1000000) {
        notify("Plan price must be between ₹0 and ₹1,000,000.", "error"); setSaving(false); return;
      }
      if (!Number.isFinite(credits) || credits < 0 || credits > 1000000) {
        notify("Wallet bonus must be between ₹0 and ₹1,000,000.", "error"); setSaving(false); return;
      }
      if (!Number.isSafeInteger(duration) || duration < 1 || duration > 3650) {
        notify("Duration must be a whole number of days (1–3650).", "error"); setSaving(false); return;
      }
      payload = {
        name,
        description: (form.description || "").trim(),
        price_inr: price,
        credits,
        duration_days: duration,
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
      setSaving(false);
      return;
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
        setForm({});
        setEditingId("");
        notify(
          section === "tools" ? "Tool saved successfully." :
          section === "plans" ? "Plan saved successfully." :
          section === "announcements" ? "Announcement saved successfully." :
          "Setting saved successfully.",
          "success"
        );
        await loadRows();
        await loadCounts();
        if (section === "plans") {
          const refreshed = await backend.from("premium_plans").select("id,name,credits,duration_days").order("name");
          if (refreshed.data) setAdminPlans(refreshed.data as typeof adminPlans);
        }
      }
    } catch (error) {
      notify("Save failed: " + (error instanceof Error ? error.message : "Unexpected error."), "error");
    } finally {
      setSaving(false);
    }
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
      target_user_id: id,
      new_role: nextRole,
      new_status: nextStatus,
      credit_delta: 0,
      credit_reason: "Admin role/status change"
    });
    if (error) notify(error.message, "error");
    else {
      notify("Updated role/status for " + valueText(row.email || id) + ".", "success");
      await logAdminAction("user_access_update", id, `Role: ${nextRole}, Status: ${nextStatus}`);
      setUserEdits(v => {
        const cur = v[id];
        if (!cur) return v;
        return { ...v, [id]: { ...cur, role: nextRole, status: nextStatus } };
      });
      await loadRows();
      await loadCounts();
    }
  }

  async function adjustUserWallet(row: Row) {
    if (!backend) return;
    const id = String(row.id || "");
    const edit = userEdits[id];
    const delta = Math.round(Number(edit?.delta || 0) * 100) / 100;
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100000) {
      notify("Enter a non-zero wallet adjustment between -₹100,000 and ₹100,000.", "error");
      return;
    }
    const { error } = await backend.rpc("admin_update_user", {
      target_user_id: id,
      new_role: null,
      new_status: null,
      credit_delta: delta,
      credit_reason: edit?.reason || "Admin wallet adjustment"
    });
    if (error) notify(error.message, "error");
    else {
      notify("Wallet adjusted by " + (delta > 0 ? "+" : "") + rupees(delta) + " for " + valueText(row.email || id) + ".", "success");
      await logAdminAction("wallet_adjust", id, "Adjusted wallet by " + rupees(delta));
      setUserEdits(v => {
        const cur = v[id];
        if (!cur) return v;
        return { ...v, [id]: { ...cur, delta: "" } };
      });
      await loadRows();
      await loadCounts();
    }
  }

  async function clearUserWallet(row: Row) {
    if (!backend) return;
    const id = String(row.id || "");
    const current = Math.round(Number(row.wallet_balance || 0) * 100) / 100;
    if (!id || !Number.isFinite(current) || current < 0) { notify("Could not read this user's wallet balance.", "error"); return; }
    if (current === 0) { notify("This user's wallet is already ₹0.00.", "info"); return; }
    const identity = String(row.email || row.username || id);
    const { error } = await backend.rpc("admin_update_user", {
      target_user_id: id,
      new_role: null,
      new_status: null,
      credit_delta: -current,
      credit_reason: "Administrator cleared wallet balance"
    });
    if (error) notify(error.message, "error");
    else {
      notify("Wallet cleared for " + identity + ".", "success");
      await logAdminAction("wallet_clear", id, "Cleared " + rupees(current));
      await loadRows();
      await loadCounts();
    }
  }

  async function assignPlanToUser(userId: string) {
    if (!backend) return;
    const planId = planEdits[userId];
    if (!planId) { notify("Select a plan first.", "error"); return; }
    const { error } = await backend.rpc("admin_assign_plan", { p_target_user_id: userId, p_plan_id: planId, p_add_credits: true });
    if (error) notify(error.message, "error");
    else {
      notify("Plan assigned and its wallet bonus added.", "success");
      await logAdminAction("plan_assign", userId, "Assigned plan " + planId);
      setPlanEdits(v => ({ ...v, [userId]: "" }));
      await loadRows();
    }
  }

  async function openUserDetails(row: Row) {
    const id = String(row.id || "");
    if (!id) return;
    setSelectedUser(row);
    setUserDetailLoading(true);
    setUserDetail({ payments: [], wallet: [], queries: [] });
    try {
      const avatarPath = String(row.avatar_url || "");
      if (avatarPath && !avatarPath.startsWith("http")) {
        const avatar = await backend!.storage.from("cyberx-avatars").createSignedUrl(avatarPath, 3600);
        if (avatar.data?.signedUrl) setSelectedUser({ ...row, avatar_url: avatar.data.signedUrl });
      }
      const [payments, wallet, queries] = await Promise.all([
        backend!.from("payment_records").select("*").eq("user_id", id).order("created_at", { ascending: false }).limit(250),
        backend!.from("wallet_transactions").select("*").eq("user_id", id).order("created_at", { ascending: false }).limit(500),
        backend!.from("search_history").select("*").eq("user_id", id).order("created_at", { ascending: false }).limit(500)
      ]);
      const error = payments.error || wallet.error || queries.error;
      if (error) throw new Error(error.message);
      setUserDetail({
        payments: (payments.data || []) as Row[],
        wallet: (wallet.data || []) as Row[],
        queries: (queries.data || []) as Row[]
      });
    } catch (error) {
      notify("Could not load complete user history: " + (error instanceof Error ? error.message : "Unknown error."), "error");
    } finally {
      setUserDetailLoading(false);
    }
  }

  async function exportAllUsersJson() {
    if (!backend || !isAdmin || userExportBusy) return;
    setUserExportBusy(true);
    notify("Preparing complete user JSON export…", "info");
    try {
      const [profiles, payments, wallet, queries] = await Promise.all([
        backend.from("profiles").select("*"),
        backend.from("payment_records").select("*"),
        backend.from("wallet_transactions").select("*"),
        backend.from("search_history").select("*")
      ]);
      const failed = [profiles, payments, wallet, queries].find(result => result.error);
      if (failed?.error) throw new Error(failed.error.message);
      const paymentRows = (payments.data || []) as Row[];
      const walletRows = (wallet.data || []) as Row[];
      const queryRows = (queries.data || []) as Row[];
      const output = {
        exported_at: new Date().toISOString(),
        source: "CyberX OSINT Admin User Export",
        total_users: (profiles.data || []).length,
        users: ((profiles.data || []) as Row[]).map(profile => {
          const id = String(profile.id || "");
          return {
            ...profile,
            payments: paymentRows.filter(x => String(x.user_id) === id),
            wallet_transactions: walletRows.filter(x => String(x.user_id) === id),
            query_history: queryRows.filter(x => String(x.user_id) === id)
          };
        })
      };
      const blob = new Blob([JSON.stringify(output, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "cyberx-users-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      notify("JSON export ready: " + output.total_users + " users exported.", "success");
    } catch (error) {
      notify("JSON export failed: " + (error instanceof Error ? error.message : "Unknown error."), "error");
    } finally {
      setUserExportBusy(false);
    }
  }

  async function updateStatus(id: string, status: string) {
    if (!backend) return;
    const { error } = await backend.from("support_tickets").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) notify(error.message, "error");
    else { notify("Ticket status updated.", "success"); await loadRows(); }
  }

  async function replyToTicket(id: string) {
    if (!backend) return;
    const reply = (ticketReplies[id] || "").trim();
    if (reply.length < 2) { notify("Write a reply before sending.", "error"); return; }
    const { error } = await backend.from("support_tickets").update({ admin_reply: reply.slice(0, 5000), status: "in_progress", updated_at: new Date().toISOString() }).eq("id", id);
    if (error) notify(error.message, "error");
    else {
      notify("Reply sent to the user.", "success");
      setTicketReplies(v => ({ ...v, [id]: "" }));
      await loadRows();
    }
  }

  async function bulkGrantCredits(delta: number) {
    if (!backend) return;
    setBulkCreditBusy(true);
    const { data, error } = await backend.rpc("admin_bulk_grant_credits", {
      p_credit_delta: delta,
      p_reason: bulkCreditReason.trim() || "Administrator bulk wallet grant",
      p_target_user_id: null
    });
    if (error) notify(error.message, "error");
    else {
      notify("Wallets updated for " + String(data ?? 0) + " users.", "success");
      await logAdminAction("wallet_bulk_adjust", "", "Bulk wallet adjustment " + rupees(delta) + " · " + (bulkCreditReason.trim() || "Administrator bulk wallet grant"));
      await loadCounts();
      if (section === "users" || section === "credits" || section === "wallet") await loadRows();
    }
    setBulkCreditBusy(false);
  }

  async function publishAnnouncement(id: string, published: boolean) {
    if (!backend) return;
    const { error } = await backend.from("announcements").update({ is_published: published, active: published }).eq("id", id);
    if (error) notify(error.message, "error");
    else { notify(published ? "Announcement published." : "Announcement unpublished.", "success"); await loadRows(); }
  }

  function editTool(row: Row) {
    setEditingId(String(row.id));
    const config = (row.config && typeof row.config === "object" ? row.config : {}) as Record<string, string>;
    setForm({
      name: rawStr(row.name),
      description: rawStr(row.description),
      category: rawStr(row.category, "Research"),
      url: rawStr(config.api_url),
      icon: rawStr(config.icon, "Wrench"),
      handler: rawStr(row.handler, "custom"),
      price_inr: rawStr(row.price_inr, "0"),
      input_label: rawStr(row.input_label, "Enter query"),
      enabled: String(Boolean(row.enabled))
    });
    notify("Editing tool: " + rawStr(row.name), "info");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editPlan(row: Row) {
    setEditingId(String(row.id));
    setForm({
      name: rawStr(row.name),
      description: rawStr(row.description),
      price: rawStr(row.price_inr, "0"),
      credits: rawStr(row.credits, "0"),
      duration: rawStr(row.duration_days, "30"),
      enabled: String(row.is_active !== false)
    });
    notify("Editing plan: " + rawStr(row.name), "info");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editAnnouncement(row: Row) {
    setEditingId(String(row.id));
    setForm({
      name: rawStr(row.title),
      description: rawStr(row.body),
      enabled: String(Boolean(row.is_published ?? row.active))
    });
    notify("Editing announcement: " + rawStr(row.title), "info");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editSetting(row: Row) {
    setEditingId(String(row.key));
    setForm({
      name: rawStr(row.key),
      value: rawStr(row.value, "{}")
    });
    notify("Editing setting: " + rawStr(row.key), "info");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteRecord(table: string, id: string, label: string, keyField = "id") {
    if (!backend) return;
    const { error } = await backend.from(table).delete().eq(keyField, id);
    if (error) notify(error.message, "error");
    else {
      if (editingId === id) { setEditingId(""); setForm({}); }
      notify(label + " deleted.", "success");
      await loadRows();
      await loadCounts();
    }
  }

  async function toggleTool(id: string, enabled: boolean) {
    if (!backend) return;
    const { error } = await backend.from("tools").update({ enabled }).eq("id", id);
    if (error) notify(error.message, "error");
    else { notify(enabled ? "Tool is now visible to users." : "Tool hidden from users.", "success"); await loadRows(); }
  }

  async function updateRow(table: string, id: string, patch: Row, success: string) {
    if (!backend) return;
    const { error } = await backend.from(table).update(patch).eq("id", id);
    if (error) notify(error.message, "error");
    else { notify(success, "success"); await loadRows(); }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(row => {
      if (section === "users") {
        if (userFilter === "admin" && row.role !== "admin") return false;
        if (["active", "suspended", "banned"].includes(userFilter) && row.status !== userFilter) return false;
      }
      if (!q) return true;
      return Object.values(row).some(v => {
        if (v === null || v === undefined) return false;
        return (typeof v === "object" ? JSON.stringify(v) : String(v)).toLowerCase().includes(q);
      });
    });
  }, [rows, search, section, userFilter]);

  const walletStats = useMemo(() => {
    if (section !== "credits") return { total: 0, funded: 0 };
    return rows.reduce<{ total: number; funded: number }>((acc, row) => {
      const bal = Number(row.wallet_balance || 0);
      acc.total += bal;
      if (bal > 0) acc.funded += 1;
      return acc;
    }, { total: 0, funded: 0 });
  }, [rows, section]);

  const addable = ["tools", "plans", "announcements", "settings"].includes(section);

  if (checking) {
    return (
      <div className="admin-loading">
        <div className="admin-spinner" />
        <span>Checking admin access…</span>
      </div>
    );
  }

  if (!backend) {
    return (
      <div className="admin-auth">
        <div className="admin-auth-card">
          <div className="admin-logo"><Shield size={30} /></div>
          <h1>Cyber<span>X</span> OSINT</h1>
          <p>Admin panel configuration required</p>
          <div className="admin-warning">Add NEXT_PUBLIC_FIREBASE_* settings in your hosting environment, then redeploy.</div>
          <a href="https://github.com/Xcyberking/CyberOsintIndia" target="_blank" rel="noreferrer">Open project repository <ArrowRight size={15} /></a>
        </div>
      </div>
    );
  }

  if (!authUser || !isAdmin) {
    return (
      <div className="admin-auth">
        <div className="admin-auth-card">
          <div className="admin-logo"><Shield size={30} /></div>
          <h1>Cyber<span>X</span> OSINT</h1>
          <p>{authUser ? (otpPending ? "Two-step Telegram verification" : "This account does not have active admin access.") : "Secure administrator sign in"}</p>

          {!authUser && (
            <form onSubmit={e => { e.preventDefault(); void login(); }}>
              <label>Email address</label>
              <input value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="admin@example.com" autoComplete="email" />
              <label>Password</label>
              <div className="admin-pw-wrap">
                <input value={password} onChange={e => setPassword(e.target.value)} type={showPassword ? "text" : "password"} placeholder="Your password" autoComplete="current-password" />
                <button type="button" className="admin-pw-toggle" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(v => !v)}>
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <button type="submit" className="admin-primary" disabled={loginBusy}>
                {loginBusy ? <><span className="admin-spinner" /> Signing in…</> : <><LockKeyhole size={16} /> Admin Login</>}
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
              <b>Telegram OTP Verification</b>
              <p className="admin-auth-note">Enter the 6-digit code sent to your configured Admin Telegram chat. Expires in 5 minutes.</p>
              <label>6-digit OTP</label>
              <input
                value={otpCode}
                onChange={e => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                maxLength={6}
              />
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
          <div className="admin-auth-note">
            Only accounts with <code>role=admin</code>, <code>status=active</code>, and verified admin claims can access this console.
          </div>
        </div>
      </div>
    );
  }

  const navGroups = [
    { title: "OVERVIEW", keys: ["dashboard", "analytics"] as SectionKey[] },
    { title: "ACCOUNT", keys: ["profile"] as SectionKey[] },
    { title: "MANAGEMENT", keys: ["users", "banned", "tools", "plans", "payments", "credits", "wallet", "redeem", "referrals"] as SectionKey[] },
    { title: "CONFIGURATION", keys: ["settings", "announcements", "backup"] as SectionKey[] },
    { title: "OPERATIONS", keys: ["support", "logs", "about"] as SectionKey[] }
  ];

  const renderRows = () => {
    if (loading) return <div className="admin-empty"><div className="admin-spinner" />Loading records…</div>;
    if (!filtered.length) return <div className="admin-empty">No matching records found.</div>;

    if (section === "logs") {
      return (
        <div className="admin-table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Administrator</th><th>Action</th><th>Target user</th><th>Details</th></tr></thead>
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

    if (section === "redeem") {
      return (
        <div className="admin-records">
          {filtered.map(row => {
            const code = String(row.code || row.id);
            const isActive = row.active !== false;
            return (
              <div className="admin-record" key={code}>
                <div className="admin-record-icon"><Ticket size={18} /></div>
                <div className="admin-record-main">
                  <strong className="mono">{code}</strong>
                  <small>{rupees(row.credits)} wallet credit · {valueText(row.used_count || 0)} / {valueText(row.max_uses)} uses</small>
                  <small>Created: {dateText(row.created_at)}</small>
                </div>
                <span className={isActive ? "admin-tag" : "admin-user-status"}>{isActive ? "Active" : "Inactive"}</span>
                {isActive && (
                  <button className="admin-small danger" onClick={() => setConfirmState({
                    title: "Deactivate redeem code?",
                    body: `Deactivate code "${code}"? Existing redemptions will stay in history.`,
                    confirmLabel: "Deactivate",
                    danger: true,
                    onConfirm: () => deactivateRedeemCode(code)
                  })}>Deactivate</button>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    if (section === "credits") {
      return (
        <div className="admin-table-wrap">
          <table>
            <thead><tr><th>Email</th><th>Username</th><th>Status</th><th>Wallet Balance</th><th>Actions</th></tr></thead>
            <tbody>
              {filtered.map(row => (
                <tr key={String(row.id)}>
                  <td>{valueText(row.email)}</td>
                  <td>{valueText(row.username || row.display_name)}</td>
                  <td><span className={row.status === "active" ? "admin-tag" : "admin-user-status"}>{valueText(row.status)}</span></td>
                  <td><strong>{rupees(row.wallet_balance)}</strong></td>
                  <td>
                    <div className="admin-inline">
                      <button className="admin-small" onClick={() => void openUserDetails(row)}>Details</button>
                      <button
                        className="admin-small danger"
                        disabled={Number(row.wallet_balance || 0) <= 0}
                        onClick={() => setConfirmState({
                          title: "Clear user wallet?",
                          body: `Set ${rupees(row.wallet_balance)} wallet balance to ₹0.00 for ${valueText(row.email || row.id)}? This will be recorded in the ledger.`,
                          confirmLabel: "Clear Wallet",
                          danger: true,
                          onConfirm: () => clearUserWallet(row)
                        })}
                      >Clear</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (section === "wallet") {
      return (
        <div className="admin-table-wrap">
          <table>
            <thead><tr><th>Date</th><th>User</th><th>Type</th><th>Amount</th><th>Balance After</th><th>Description</th></tr></thead>
            <tbody>
              {filtered.map(row => {
                const amt = Number(row.amount_inr || 0);
                return (
                  <tr key={String(row.id)}>
                    <td>{dateText(row.created_at)}</td>
                    <td className="mono">{String(row.user_id || "").slice(0, 10)}…</td>
                    <td><span className="admin-tag">{valueText(row.transaction_type).replaceAll("_", " ")}</span></td>
                    <td><strong className={amt >= 0 ? "admin-amt-pos" : "admin-amt-neg"}>{amt >= 0 ? "+" : "−"}{rupees(Math.abs(amt))}</strong></td>
                    <td>{rupees(row.balance_after)}</td>
                    <td>{valueText(row.description)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    if (section === "users" || section === "banned") {
      return (
        <div className="admin-user-management">
          {section === "users" && (
            <div className="admin-user-toolbar">
              <div className="admin-chip-row">
                {(["all", "active", "suspended", "banned", "admin"] as const).map(f => (
                  <button
                    key={f}
                    type="button"
                    className={"admin-filter-chip " + (userFilter === f ? "active" : "")}
                    onClick={() => setUserFilter(f)}
                  >{f === "all" ? "All users" : f[0].toUpperCase() + f.slice(1)}</button>
                ))}
              </div>
              <button className="admin-primary" disabled={userExportBusy} onClick={() => void exportAllUsersJson()}>
                <ArrowDownToLine size={15} /> {userExportBusy ? "Preparing…" : "Export JSON"}
              </button>
            </div>
          )}
          <div className="admin-user-grid">
            {filtered.map(row => {
              const id = String(row.id);
              const edit = userEdits[id];
              return (
                <article className="admin-user-card" key={id}>
                  <div className="admin-user-card-top">
                    <div className="admin-user-avatar">
                      {row.avatar_url && String(row.avatar_url).startsWith("http")
                        ? <img src={String(row.avatar_url)} alt="" />
                        : String(row.display_name || row.username || row.email || "U").slice(0, 1).toUpperCase()}
                    </div>
                    <div className="admin-user-ident">
                      <strong>{valueText(row.display_name || row.username || "Unnamed user")}</strong>
                      <small>@{valueText(row.username)} · {valueText(row.email)}</small>
                      <small className="mono">{id.slice(0, 16)}…</small>
                    </div>
                    <span className={row.status === "active" ? "admin-tag" : "admin-user-status"}>{valueText(row.status)}</span>
                  </div>
                  <div className="admin-user-stats">
                    <div><small>Wallet</small><b>{rupees(row.wallet_balance)}</b></div>
                    <div><small>Role / Plan</small><b>{valueText(row.role)} · {valueText(row.plan_name || "Free")}</b></div>
                    <div><small>Joined</small><b>{dateText(row.created_at)}</b></div>
                  </div>
                  <div className="admin-user-actions">
                    <select
                      aria-label="User role"
                      value={edit?.role || String(row.role || "user")}
                      onChange={e => setUserEdits(v => ({
                        ...v,
                        [id]: {
                          role: e.target.value,
                          status: v[id]?.status || String(row.status || "active"),
                          delta: v[id]?.delta || "",
                          reason: v[id]?.reason || "Admin role/status change"
                        }
                      }))}
                    >
                      <option value="user">User</option>
                      <option value="admin">Admin</option>
                    </select>
                    <select
                      aria-label="User status"
                      value={edit?.status || String(row.status || "active")}
                      onChange={e => setUserEdits(v => ({
                        ...v,
                        [id]: {
                          role: v[id]?.role || String(row.role || "user"),
                          status: e.target.value,
                          delta: v[id]?.delta || "",
                          reason: v[id]?.reason || "Admin role/status change"
                        }
                      }))}
                    >
                      <option value="active">Active</option>
                      <option value="suspended">Suspend</option>
                      <option value="banned">Block</option>
                    </select>
                    <button className="admin-small" onClick={() => void saveUserAccess(row)}>Save Access</button>
                    <button className="admin-small" onClick={() => void openUserDetails(row)}>Details</button>
                  </div>
                  <div className="admin-user-actions">
                    <input
                      aria-label="Wallet adjustment in rupees"
                      type="number"
                      step="0.01"
                      placeholder="+/- ₹ amount"
                      value={edit?.delta || ""}
                      onChange={e => setUserEdits(v => ({
                        ...v,
                        [id]: {
                          role: v[id]?.role || String(row.role || "user"),
                          status: v[id]?.status || String(row.status || "active"),
                          delta: e.target.value,
                          reason: v[id]?.reason || "Admin wallet adjustment"
                        }
                      }))}
                    />
                    <button className="admin-small success" onClick={() => void adjustUserWallet(row)}>Adjust Wallet</button>
                    {adminPlans.length > 0 && (
                      <>
                        <select
                          aria-label="Assign plan"
                          value={planEdits[id] || ""}
                          onChange={e => setPlanEdits(v => ({ ...v, [id]: e.target.value }))}
                        >
                          <option value="">Assign plan…</option>
                          {adminPlans.map(p => (
                            <option key={p.id} value={p.id}>{p.name} (+₹{p.credits})</option>
                          ))}
                        </select>
                        <button className="admin-small" disabled={!planEdits[id]} onClick={() => void assignPlanToUser(id)}>Apply</button>
                      </>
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
            const price = Number(row.price_inr || 0);
            return (
              <div className="admin-record" key={String(row.id)}>
                <div className="admin-record-icon"><Wrench size={18} /></div>
                <div className="admin-record-main">
                  <strong>{valueText(row.name)} <span className="admin-price-chip">{price > 0 ? rupees(price) : "FREE"}</span></strong>
                  <small>{valueText(row.description)} · Category: {valueText(row.category)}</small>
                  <small className="mono">{cfg.api_url || "Built-in handler: " + valueText(row.handler)}</small>
                </div>
                <label className="admin-switch" title={row.enabled ? "Hide tool" : "Show tool"}>
                  <input type="checkbox" checked={Boolean(row.enabled)} onChange={e => void toggleTool(String(row.id), e.target.checked)} />
                  <span />
                </label>
                <span className={row.enabled ? "admin-tag" : "admin-user-status"}>{row.enabled ? "Visible" : "Hidden"}</span>
                <button className="admin-small" onClick={() => editTool(row)}><Pencil size={12} /> Edit</button>
                <button className="admin-small danger" onClick={() => setConfirmState({
                  title: "Delete tool?",
                  body: `Permanently delete "${valueText(row.name)}"? Users will no longer be able to access it.`,
                  confirmLabel: "Delete Tool",
                  danger: true,
                  onConfirm: () => deleteRecord("tools", String(row.id), "Tool")
                })}><Trash2 size={12} /></button>
              </div>
            );
          })}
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
                  <small>{valueText(row.body)}</small>
                </div>
                <span className={pub ? "admin-tag" : "admin-user-status"}>{pub ? "Published" : "Draft"}</span>
                <button className="admin-small" onClick={() => void publishAnnouncement(String(row.id), !pub)}>{pub ? "Unpublish" : "Publish"}</button>
                <button className="admin-small" onClick={() => editAnnouncement(row)}><Pencil size={12} /> Edit</button>
                <button className="admin-small danger" onClick={() => setConfirmState({
                  title: "Delete announcement?",
                  body: `Permanently delete "${valueText(row.title)}"?`,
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

    if (section === "plans") {
      return (
        <div className="admin-records">
          {filtered.map(row => (
            <div className="admin-record" key={String(row.id)}>
              <div className="admin-record-icon"><Crown size={18} /></div>
              <div className="admin-record-main">
                <strong>{valueText(row.name)} · {rupees(row.price_inr)}</strong>
                <small>{rupees(row.credits)} wallet bonus · {valueText(row.duration_days)} days · {valueText(row.description)}</small>
              </div>
              <label className="admin-switch">
                <input type="checkbox" checked={Boolean(row.is_active)} onChange={e => void updateRow("premium_plans", String(row.id), { is_active: e.target.checked }, "Plan visibility updated.")} />
                <span />
              </label>
              <button className="admin-small" onClick={() => editPlan(row)}><Pencil size={12} /> Edit</button>
              <button className="admin-small danger" onClick={() => setConfirmState({
                title: "Delete plan?",
                body: `Permanently delete plan "${valueText(row.name)}"?`,
                confirmLabel: "Delete",
                danger: true,
                onConfirm: () => deleteRecord("premium_plans", String(row.id), "Plan")
              })}><Trash2 size={12} /></button>
            </div>
          ))}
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
                <strong>{rupees(row.amount_inr)} · {row.provider === "fampay_auto" ? "FamPay Auto-Verified" : valueText(row.provider)} · {valueText(row.status)}</strong>
                <small>User: {String(row.user_id || "").slice(0, 14)}… · {valueText(row.user_note || row.plan_id)}{Boolean(row.payer_name) ? ` · Payer: ${valueText(row.payer_name)}` : ""}</small>
                <small className="mono">UTR: {valueText(row.provider_reference)}{Boolean(row.txn_id) ? ` · Txn: ${valueText(row.txn_id)}` : ""} · {dateText(row.created_at)}</small>
                {Boolean(row.admin_note) && <small>{valueText(row.admin_note)}</small>}
              </div>
              <span className={row.status === "approved" ? "admin-tag" : "admin-user-status"}>{row.provider === "fampay_auto" ? "Auto-Verified" : valueText(row.status)}</span>
            </div>
          ))}
        </div>
      );
    }

    if (section === "referrals") {
      return (
        <div className="admin-records">
          {filtered.map(row => (
            <div className="admin-record" key={String(row.id)}>
              <div className="admin-record-icon"><Users size={18} /></div>
              <div className="admin-record-main">
                <strong className="mono">{valueText(row.referrer_id)} → {valueText(row.referred_id)}</strong>
                <small>Reward: {valueText(row.reward)} credits · {dateText(row.created_at)}</small>
              </div>
              <select value={valueText(row.status)} onChange={e => void updateRow("referral_claims", String(row.id), { status: e.target.value }, "Referral status updated.")}>
                <option value="pending">Pending</option>
                <option value="qualified">Qualified</option>
                <option value="rejected">Rejected</option>
              </select>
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
                body: `Delete site setting "${valueText(row.key)}"?`,
                confirmLabel: "Delete",
                danger: true,
                onConfirm: () => deleteRecord("site_settings", String(row.key), "Setting", "key")
              })}><Trash2 size={12} /></button>
            </div>
          ))}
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
                <small>User ID: <span className="mono">{String(row.user_id || "").slice(0, 16)}…</span> · {dateText(row.created_at)}</small>
                <p style={{ whiteSpace: "pre-wrap", fontSize: 13, lineHeight: 1.6, margin: "9px 0" }}>{valueText(row.message)}</p>
                {Boolean(row.admin_reply) && (
                  <div className="admin-support-reply">
                    <b>Previous reply</b>
                    <p style={{ whiteSpace: "pre-wrap", margin: "5px 0 0" }}>{valueText(row.admin_reply)}</p>
                  </div>
                )}
                <textarea
                  value={ticketReplies[String(row.id)] ?? ""}
                  onChange={e => setTicketReplies(v => ({ ...v, [String(row.id)]: e.target.value }))}
                  placeholder="Write a reply to this user…"
                  rows={3}
                />
                <div className="admin-inline">
                  <button className="admin-small success" onClick={() => void replyToTicket(String(row.id))}><Send size={12} /> Send Reply</button>
                  <select value={valueText(row.status)} onChange={e => void updateStatus(String(row.id), e.target.value)}>
                    <option value="open">Open</option>
                    <option value="in_progress">In progress</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="admin-table-wrap">
        <table>
          <thead><tr>{(filtered[0] ? Object.keys(filtered[0]).slice(0, 7) : ["Records"]).map(k => <th key={k}>{k.replaceAll("_", " ")}</th>)}</tr></thead>
          <tbody>
            {filtered.map((row, i) => (
              <tr key={String(row.id || i)}>
                {Object.keys(row).slice(0, 7).map(k => (
                  <td key={k}>{k.includes("created_at") || k.includes("updated_at") ? dateText(row[k]) : valueText(row[k]).slice(0, 120)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="admin-app">
      {navOpen && <button type="button" className="admin-nav-backdrop" aria-label="Close admin menu" onClick={() => setNavOpen(false)} />}
      <aside className={"admin-sidebar" + (navOpen ? " is-open" : "")}>
        <div className="admin-brand">
          <div className="admin-brand-mark"><Shield size={22} /></div>
          <div>
            <b>Cyber<span>X</span> OSINT</b>
            <small>ADMIN CONTROL CENTER</small>
          </div>
          <button type="button" className="admin-drawer-close" aria-label="Close menu" onClick={() => setNavOpen(false)}><X size={19} /></button>
        </div>
        <div className="admin-nav-scroll">
          {navGroups.map(group => (
            <div className="admin-nav-group" key={group.title}>
              <div className="admin-nav-label">{group.title}</div>
              {group.keys.map(key => {
                const item = sections.find(s => s.key === key)!;
                const Icon = item.icon;
                const badgeCount = key === "support" ? counts.support_tickets : 0;
                return (
                  <button
                    key={key}
                    type="button"
                    className={section === key ? "active" : ""}
                    onClick={() => switchSection(key)}
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                    {badgeCount > 0 && <em className="admin-badge">{badgeCount}</em>}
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
          <button type="button" title="Logout" onClick={() => void logout()}><LogOut size={17} /></button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <button type="button" className="admin-menu-toggle" aria-label={navOpen ? "Close admin menu" : "Open admin menu"} aria-expanded={navOpen} onClick={() => setNavOpen(v => !v)}>
            {navOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
          <div>
            <div className="admin-kicker">CYBERX OSINT / CONTROL CENTER</div>
            <h1>{active.label}</h1>
          </div>
          <div className="admin-top-actions">
            <span className="admin-online"><i /> Verified</span>
            <a className="admin-small admin-userapp-link" href="/" style={{ textDecoration: "none" }}>User App</a>
            <button type="button" title="Refresh data" onClick={() => { void loadRows(); void loadCounts(); }}><RefreshCw size={16} /></button>
            <button type="button" title="Support tickets" className="admin-bell" onClick={() => switchSection("support")}>
              <Bell size={16} />
              {(counts.support_tickets || 0) > 0 && <span className="admin-dot" />}
            </button>
            <button type="button" className="admin-top-avatar" title="My admin profile" onClick={() => switchSection("profile")}>
              {adminAvatarUrl ? <img src={adminAvatarUrl} alt="Admin profile" /> : (adminProfileDraft.display_name || authUser.email || "CX").slice(0, 2).toUpperCase()}
            </button>
          </div>
        </header>

        <div className="admin-subtitle">{active.description}</div>

        {message && (
          <div className={"admin-message " + messageType} role="status">
            {messageType === "error" ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{message}</span>
            <button type="button" onClick={() => setMessage("")} aria-label="Dismiss"><X size={15} /></button>
          </div>
        )}

        {section === "dashboard" && (
          <>
            <section className="admin-welcome">
              <div>
                <span>ADMINISTRATOR WORKSPACE</span>
                <h2>Welcome back, {adminProfileDraft.display_name || "Admin"}</h2>
                <p>Manage users, research tools, per-query pricing, wallet balances, announcements and security controls from one unified console.</p>
              </div>
              <div className="admin-welcome-icon"><ShieldCheck size={44} /></div>
            </section>
            <div className="admin-stat-grid">
              {[
                { label: "Total users", value: counts.profiles || 0, icon: Users },
                { label: "Available tools", value: counts.tools || 0, icon: Wrench },
                { label: "Premium plans", value: counts.premium_plans || 0, icon: Crown },
                { label: "Support tickets", value: counts.support_tickets || 0, icon: Ticket },
                { label: "Payment records", value: counts.payment_records || 0, icon: CreditCard },
                { label: "Referrals", value: counts.referral_claims || 0, icon: Activity }
              ].map(card => {
                const Icon = card.icon;
                return (
                  <div className="admin-stat" key={card.label}>
                    <div><small>{card.label}</small><b>{card.value.toLocaleString()}</b></div>
                    <span><Icon size={21} /></span>
                  </div>
                );
              })}
            </div>
            <div className="admin-dashboard-grid">
              <div className="admin-panel">
                <h3><Zap size={18} /> Quick Actions</h3>
                <div className="admin-quick-grid">
                  {[
                    { key: "users" as SectionKey, label: "Manage Users", icon: Users },
                    { key: "tools" as SectionKey, label: "Tools & Pricing", icon: Wrench },
                    { key: "credits" as SectionKey, label: "Wallet Balances", icon: Wallet },
                    { key: "wallet" as SectionKey, label: "Wallet Ledger", icon: FileClock },
                    { key: "announcements" as SectionKey, label: "Announcements", icon: Megaphone },
                    { key: "redeem" as SectionKey, label: "Redeem Codes", icon: Ticket }
                  ].map(a => {
                    const Icon = a.icon;
                    return (
                      <button type="button" key={a.key} onClick={() => switchSection(a.key)}>
                        <Icon size={20} />
                        <span>{a.label}</span>
                        <ChevronRight size={15} />
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="admin-panel">
                <h3><ShieldCheck size={18} /> Security Posture</h3>
                <div className="admin-sec-status">
                  <span className="admin-chip ok"><CheckCircle2 size={13} /> Admin claim verified</span>
                  <span className={"admin-chip " + (securityBotConfigured ? "ok" : "off")}>
                    {securityBotConfigured ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                    Telegram 2FA: {securityBotConfigured ? "Enabled" : "Not configured"}
                  </span>
                </div>
                <ul className="admin-checks" style={{ marginTop: 14 }}>
                  <li><CheckCircle2 /> Admin role verified server-side</li>
                  <li><CheckCircle2 /> 1-hour inactivity & closed-tab expiry active</li>
                  <li><CheckCircle2 /> Firestore security rules & audit logs enabled</li>
                  <li><CheckCircle2 /> UPI Auto-Approval Gateway: {gatewayConfig.enabled ? "Active (" + gatewayConfig.upi_id + ")" : "Disabled"}</li>
                </ul>
              </div>
            </div>
          </>
        )}

        {section === "profile" && (
          <div style={{ display: "grid", gap: 16, maxWidth: 780 }}>
            <section className="admin-panel">
              <div className="admin-panel-head">
                <div><h3><UserCircle size={18} /> My Administrator Profile</h3><small>Update your public admin identity and profile photo.</small></div>
                <span className="admin-tag">Admin</span>
              </div>
              <div className="admin-profile-photo-row">
                <div className="admin-profile-photo">
                  {adminAvatarUrl ? <img src={adminAvatarUrl} alt="Admin profile" /> : (adminProfileDraft.display_name || authUser.email || "A").slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <strong>Profile photo</strong>
                  <small>PNG, JPG or WebP · max 5 MB</small>
                  <label className="admin-small admin-file-label">
                    {avatarUploading ? "Uploading…" : "Upload photo"}
                    <input type="file" accept="image/png,image/jpeg,image/webp" disabled={avatarUploading} onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) void uploadAdminAvatar(file);
                      e.currentTarget.value = "";
                    }} />
                  </label>
                </div>
              </div>
              <div className="admin-info-grid">
                <div><small>Login email</small><b>{authUser.email || "—"}</b></div>
                <div><small>Account role</small><b>Administrator</b></div>
                <div><small>Auth user ID</small><b className="mono">{authUser.id}</b></div>
              </div>
              <div className="admin-form-grid" style={{ marginTop: 18 }}>
                <label>Display name<input value={adminProfileDraft.display_name} onChange={e => setAdminProfileDraft(v => ({ ...v, display_name: e.target.value }))} placeholder="Display name" maxLength={60} /></label>
                <label>Username<input value={adminProfileDraft.username} onChange={e => setAdminProfileDraft(v => ({ ...v, username: e.target.value.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24) }))} placeholder="Username (3–24 chars)" maxLength={24} /></label>
              </div>
              <label style={{ display: "block", marginTop: 12, fontSize: 11 }}>
                Bio
                <textarea className="admin-bio-textarea" value={adminProfileDraft.bio} onChange={e => setAdminProfileDraft(v => ({ ...v, bio: e.target.value }))} placeholder="Profile bio" rows={3} maxLength={240} />
              </label>
              <div className="admin-form-foot">
                <button className="admin-primary" disabled={adminProfileSaving} onClick={() => void saveAdminProfile()}>
                  <Save size={15} /> {adminProfileSaving ? "Saving…" : "Save profile"}
                </button>
              </div>
            </section>
            <section className="admin-panel">
              <div className="admin-panel-head">
                <div><h3><LockKeyhole size={18} /> Change Admin Password</h3><small>Confirm your current password before setting a new one.</small></div>
              </div>
              <div className="admin-form-grid" style={{ marginTop: 14 }}>
                <label>Current password<input type="password" autoComplete="current-password" value={passwordDraft.current} onChange={e => setPasswordDraft(v => ({ ...v, current: e.target.value }))} /></label>
                <label>New password<input type="password" autoComplete="new-password" value={passwordDraft.next} onChange={e => setPasswordDraft(v => ({ ...v, next: e.target.value }))} /></label>
                <label>Confirm new password<input type="password" autoComplete="new-password" value={passwordDraft.confirm} onChange={e => setPasswordDraft(v => ({ ...v, confirm: e.target.value }))} /></label>
              </div>
              <div className="admin-form-foot">
                <button className="admin-primary" disabled={passwordSaving || !passwordDraft.current || !passwordDraft.next || !passwordDraft.confirm} onClick={() => void changeAdminPassword()}>
                  {passwordSaving ? "Updating…" : "Update password"}
                </button>
              </div>
            </section>
          </div>
        )}

        {section === "referrals" && (
          <section className="admin-panel" style={{ marginBottom: 18 }}>
            <div className="admin-panel-head" style={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0, marginBottom: 14 }}>
              <div><h3><Users size={18} /> Referral Reward Settings</h3><small>Set signup and referral bonuses issued once after email verification.</small></div>
            </div>
            <div className="admin-form-grid">
              <label>Normal signup credits<input type="number" min="0" max="2147483647" step="1" value={referralRewardForm.signup} onChange={e => setReferralRewardForm(v => ({ ...v, signup: e.target.value }))} /></label>
              <label>Referred user credits<input type="number" min="0" max="2147483647" step="1" value={referralRewardForm.referred} onChange={e => setReferralRewardForm(v => ({ ...v, referred: e.target.value }))} /></label>
              <label>Referrer reward credits<input type="number" min="0" max="2147483647" step="1" value={referralRewardForm.referrer} onChange={e => setReferralRewardForm(v => ({ ...v, referrer: e.target.value }))} /></label>
            </div>
            <div className="admin-form-foot">
              <button className="admin-primary" disabled={referralSettingsSaving} onClick={() => void saveReferralSettings()}>
                <Save size={15} /> {referralSettingsSaving ? "Saving…" : "Save referral rewards"}
              </button>
            </div>
          </section>
        )}

        {section === "analytics" && (
          <div className="admin-stat-grid">
            {Object.entries(counts).map(([key, value]) => (
              <div className="admin-stat" key={key}>
                <div><small>{key.replaceAll("_", " ")}</small><b>{value.toLocaleString()}</b></div>
                <span><Activity size={21} /></span>
              </div>
            ))}
          </div>
        )}

        {section === "backup" && (
          <div className="admin-panel">
            <h3><Database size={18} /> Backup & Restore</h3>
            <div className="admin-warning">Database backups are managed in your Firebase console. This browser panel does not fabricate local backups.</div>
            <ol className="admin-steps">
              <li>Open your Firebase console and select the CyberX OSINT project.</li>
              <li>Configure Firestore scheduled backups or Point-in-Time Recovery.</li>
              <li>Before restoring, verify the target project and backup timestamp.</li>
              <li>After restore, verify Auth, Firestore rules and Supabase Tools access.</li>
            </ol>
            <a className="admin-primary-link" href="https://console.firebase.google.com/" target="_blank" rel="noreferrer">Open Firebase Console <ArrowRight size={15} /></a>
          </div>
        )}

        {section === "about" && (
          <div className="admin-panel">
            <div className="admin-about-logo"><Shield size={40} /></div>
            <h2>CyberX OSINT</h2>
            <p>Public-source intelligence workspace with role-verified administration, per-query wallet billing, and strict safety boundaries.</p>
            <div className="admin-warning">Safety scope: public technical metadata and public links only. No private-person tracking, account intrusion, password discovery, or leaked personal-data search.</div>
            <a href="https://github.com/Xcyberking/CyberOsintIndia" target="_blank" rel="noreferrer">Open Repository <ArrowRight size={15} /></a>
          </div>
        )}

        {section === "settings" && (
          <>
            <section className="admin-panel" style={{ marginBottom: 18 }}>
              <div className="admin-panel-head" style={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0, marginBottom: 14 }}>
                <div><h3><ShieldCheck size={18} /> Telegram Admin Two-Step Verification</h3><small>Protect the Admin Console with 6-digit Telegram OTP codes.</small></div>
                <span className={securityEnabled ? "admin-tag" : "admin-user-status"}>{securityEnabled ? "OTP Enabled" : "OTP Disabled"}</span>
              </div>
              {securityBotConfigured ? (
                <>
                  <div className="admin-telegram-connected">
                    <div className="admin-telegram-connected-icon"><CheckCircle2 size={22} /></div>
                    <div>
                      <strong>Telegram bot connected</strong>
                      <small>Bot token and Admin Chat ID are encrypted server-side and stay hidden until disconnected.</small>
                    </div>
                    <span className="admin-tag">Connected</span>
                  </div>
                  <div className="admin-form-foot admin-btn-row">
                    <button className="admin-small" disabled={testBusy} onClick={() => void testTelegram()}>{testBusy ? "Sending…" : "Send Test Message"}</button>
                    <button className="admin-small danger" disabled={securitySaving} onClick={() => setConfirmState({
                      title: "Disconnect Telegram bot?",
                      body: "Disconnect the saved Telegram bot and disable OTP login protection?",
                      confirmLabel: "Disconnect",
                      danger: true,
                      onConfirm: disconnectTelegram
                    })}>Disconnect Bot</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="admin-form-grid">
                    <label>Telegram Bot Token<input type="password" value={securityBotToken} onChange={e => setSecurityBotToken(e.target.value)} placeholder="Paste bot token from BotFather" autoComplete="new-password" /></label>
                    <label>Admin Telegram Chat ID<input value={securityChatId} onChange={e => setSecurityChatId(e.target.value)} placeholder="Numeric Telegram chat ID" /></label>
                  </div>
                  <div className="admin-form-foot">
                    <button className="admin-primary" disabled={securitySaving || !securityBotToken.trim() || !securityChatId.trim()} onClick={() => void saveTelegramSecurity()}>
                      <Save size={15} /> {securitySaving ? "Checking & connecting…" : "Connect Telegram Bot"}
                    </button>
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

            <section className="admin-panel" style={{ marginBottom: 18 }}>
              <div className="admin-panel-head" style={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0, marginBottom: 14 }}>
                <div>
                  <h3><CreditCard size={18} /> UPI Auto-Approval Payment Gateway</h3>
                  <small>Generates dynamic QR codes for each plan and auto-activates plans once UTR / Transaction ID is verified via your API (one-time use anti-replay enabled).</small>
                </div>
                <span className={gatewayConfig.enabled ? "admin-tag" : "admin-user-status"}>{gatewayConfig.enabled ? "Active" : "Disabled"}</span>
              </div>
              <div className="admin-form-grid">
                <label>UPI ID (QR Receiver)
                  <input value={gatewayConfig.upi_id} onChange={e => setGatewayConfig(v => ({ ...v, upi_id: e.target.value }))} placeholder="anandnothing@fam" />
                </label>
                <label>Payee Name (shown in UPI app)
                  <input value={gatewayConfig.payee_name} onChange={e => setGatewayConfig(v => ({ ...v, payee_name: e.target.value }))} placeholder="CyberX OSINT" maxLength={60} />
                </label>
                <label>QR Expiry Duration (minutes, 1–60)
                  <input type="number" min="1" max="60" step="1" value={gatewayConfig.qr_expiry_minutes} onChange={e => setGatewayConfig(v => ({ ...v, qr_expiry_minutes: e.target.value }))} />
                </label>
                <label>Verification API Base URL
                  <input value={gatewayConfig.verify_api_url} onChange={e => setGatewayConfig(v => ({ ...v, verify_api_url: e.target.value }))} placeholder="https://famgetway.cyberkingapi.workers.dev/api/fampay" />
                </label>
              </div>
              <p className="admin-hint">
                API checks <code>{"?id={}"}</code>, <code>{"?utr={}"}</code>, and <code>{"?transaction={}"}</code> automatically. Once verified, both the UTR and Transaction ID are locked permanently in Firestore so the same payment can never be reused.
              </p>
              <div className="admin-form-foot">
                <label>
                  <input type="checkbox" checked={gatewayConfig.enabled} onChange={e => setGatewayConfig(v => ({ ...v, enabled: e.target.checked }))} />
                  Enable online plan auto-activation
                </label>
                <button type="button" className="admin-primary" disabled={gatewaySaving} onClick={() => void saveGatewaySettings()}>
                  <Save size={15} /> {gatewaySaving ? "Saving…" : "Save Gateway Settings"}
                </button>
              </div>
              {gatewayMessage && (
                <div className={"admin-message " + gatewayMessageType} style={{ marginTop: 12, marginBottom: 0 }}>
                  {gatewayMessageType === "error" ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
                  <span>{gatewayMessage}</span>
                </div>
              )}
            </section>
          </>
        )}

        {section === "redeem" && (
          <section className="admin-panel" style={{ marginBottom: 18 }}>
            <div className="admin-panel-head" style={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0, marginBottom: 14 }}>
              <div><h3><Ticket size={18} /> Create Custom Redeem Code</h3><small>Each user can redeem a code once; the code closes automatically when max uses is reached.</small></div>
            </div>
            <div className="admin-form-grid">
              <label>Redeem code<input value={redeemDraft.code} onChange={e => setRedeemDraft(v => ({ ...v, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 32) }))} placeholder="e.g. CYBERX-100" maxLength={32} /></label>
              <label>Wallet credit per user (₹)<input type="number" min="1" max="1000000" step="1" value={redeemDraft.credits} onChange={e => setRedeemDraft(v => ({ ...v, credits: e.target.value }))} /></label>
              <label>Maximum users<input type="number" min="1" max="100000" step="1" value={redeemDraft.maxUses} onChange={e => setRedeemDraft(v => ({ ...v, maxUses: e.target.value }))} /></label>
            </div>
            <div className="admin-form-foot">
              <button className="admin-primary" disabled={redeemSaving || !redeemDraft.code.trim()} onClick={() => void createRedeemCode()}>
                <Plus size={15} /> {redeemSaving ? "Creating…" : "Create Redeem Code"}
              </button>
            </div>
          </section>
        )}

        {section === "credits" && (
          <>
            <div className="admin-stat-grid">
              <div className="admin-stat"><div><small>Loaded Accounts</small><b>{rows.length}</b></div><span><Users size={21} /></span></div>
              <div className="admin-stat"><div><small>Total Wallet Pool</small><b>{rupees(walletStats.total)}</b></div><span><Wallet size={21} /></span></div>
              <div className="admin-stat"><div><small>Funded Wallets</small><b>{walletStats.funded}</b></div><span><Coins size={21} /></span></div>
            </div>
            <section className="admin-panel" style={{ marginBottom: 18 }}>
              <div className="admin-panel-head" style={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0, marginBottom: 14 }}>
                <div><h3><Coins size={18} /> Bulk Wallet Manager</h3><small>Add or deduct a rupee amount for all users in one audited operation.</small></div>
              </div>
              <div className="admin-form-grid">
                <input type="number" step="0.01" value={bulkCreditDelta} onChange={e => setBulkCreditDelta(e.target.value)} placeholder="₹ to add / deduct" />
                <input value={bulkCreditReason} onChange={e => setBulkCreditReason(e.target.value)} placeholder="Reason shown in wallet ledger" />
              </div>
              <div className="admin-form-foot">
                <button className="admin-primary" disabled={bulkCreditBusy} onClick={() => {
                  const delta = Math.round(Number(bulkCreditDelta) * 100) / 100;
                  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100000) {
                    notify("Enter an amount between -₹100,000 and ₹100,000, excluding zero.", "error");
                    return;
                  }
                  setConfirmState({
                    title: "Apply bulk wallet adjustment?",
                    body: `${delta > 0 ? "Add" : "Deduct"} ${rupees(Math.abs(delta))} ${delta > 0 ? "to" : "from"} every user's wallet?`,
                    confirmLabel: "Apply to All",
                    danger: delta < 0,
                    onConfirm: () => bulkGrantCredits(delta)
                  });
                }}>{bulkCreditBusy ? "Applying…" : "Apply to All Users"}</button>
              </div>
            </section>
          </>
        )}

        {active.table && (
          <section className="admin-panel admin-data-panel">
            <div className="admin-panel-head">
              <div>
                <h3>{active.label}</h3>
                <small>{filtered.length} of {rows.length} records shown (max 100 loaded)</small>
              </div>
              <div className="admin-data-actions">
                <div className="admin-search">
                  <Search size={15} />
                  <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search records…" />
                  {search && <button type="button" className="admin-search-clear" onClick={() => setSearch("")} aria-label="Clear search"><X size={13} /></button>}
                </div>
                <button type="button" onClick={() => void loadRows()} title="Refresh"><RefreshCw size={15} /></button>
              </div>
            </div>

            {addable && (
              <div className="admin-add-form">
                <h4>
                  {editingId ? <Pencil size={15} /> : <Plus size={15} />}
                  {editingId ? "Edit " : "Add "}
                  {section === "tools" ? "tool" : section === "plans" ? "plan" : section === "announcements" ? "announcement" : "setting"}
                </h4>
                <div className="admin-form-grid">
                  <input
                    placeholder={section === "settings" ? "Setting key" : "Name / title"}
                    value={form.name || ""}
                    onChange={e => setForm(v => ({ ...v, name: e.target.value }))}
                  />
                  {section === "tools" && (
                    <>
                      <input placeholder="Icon (Globe, Search, Wifi, Mail, Shield…)" value={form.icon || "Wrench"} onChange={e => setForm(v => ({ ...v, icon: e.target.value }))} />
                      <select value={form.handler || "custom"} onChange={e => setForm(v => ({ ...v, handler: e.target.value }))}>
                        <option value="custom">Custom HTTPS API</option>
                        <option value="ip">Built-in IP lookup</option>
                        <option value="domain">Built-in domain lookup</option>
                        <option value="dns">Built-in DNS lookup</option>
                        <option value="email">Built-in email validation</option>
                        <option value="url">Built-in URL analysis</option>
                        <option value="username">Built-in username links</option>
                        <option value="social">Built-in social links</option>
                        <option value="breach">Built-in breach self-check</option>
                        <option value="image">Built-in reverse image links</option>
                      </select>
                      <input placeholder="HTTPS API URL with {} or {VALUE} (for custom API)" value={form.url || ""} onChange={e => setForm(v => ({ ...v, url: e.target.value }))} />
                      <input placeholder="Category (e.g. Network, Validation)" value={form.category || ""} onChange={e => setForm(v => ({ ...v, category: e.target.value }))} />
                      <input placeholder="Input label (e.g. Enter IP address)" value={form.input_label || "Enter query"} onChange={e => setForm(v => ({ ...v, input_label: e.target.value }))} />
                      <input type="number" min="0" max="100000" step="0.01" placeholder="Price per query (₹)" value={form.price_inr ?? "0"} onChange={e => setForm(v => ({ ...v, price_inr: e.target.value }))} />
                    </>
                  )}
                  {section === "plans" && (
                    <>
                      <input type="number" min="0" step="0.01" placeholder="Price (INR)" value={form.price || ""} onChange={e => setForm(v => ({ ...v, price: e.target.value }))} />
                      <input type="number" min="0" step="0.01" placeholder="Wallet bonus (₹)" value={form.credits || ""} onChange={e => setForm(v => ({ ...v, credits: e.target.value }))} />
                      <input type="number" min="1" step="1" placeholder="Duration (days)" value={form.duration || "30"} onChange={e => setForm(v => ({ ...v, duration: e.target.value }))} />
                    </>
                  )}
                  {section === "settings" ? (
                    <textarea placeholder='JSON value, e.g. {"theme":"royal"}' value={form.value || ""} onChange={e => setForm(v => ({ ...v, value: e.target.value }))} className="mono" />
                  ) : (
                    <textarea placeholder="Description / message body" value={form.description || ""} onChange={e => setForm(v => ({ ...v, description: e.target.value }))} />
                  )}
                </div>
                <div className="admin-form-foot">
                  {section !== "settings" ? (
                    <label>
                      <input
                        type="checkbox"
                        checked={form.enabled === undefined ? (section === "tools" || section === "plans") : form.enabled === "true"}
                        onChange={e => setForm(v => ({ ...v, enabled: e.target.checked ? "true" : "false" }))}
                      />
                      {section === "announcements" ? "Publish immediately" : section === "plans" ? "Active plan" : "Visible to users"}
                    </label>
                  ) : <span />}
                  <div className="admin-btn-row">
                    {editingId && (
                      <button type="button" className="admin-small" onClick={() => { setEditingId(""); setForm({}); }}>Cancel</button>
                    )}
                    <button type="button" className="admin-primary" disabled={saving || !form.name?.trim()} onClick={() => void saveRecord()}>
                      <Save size={14} /> {saving ? "Saving…" : editingId ? "Update" : "Save"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {section === "payments" && (
              <div className="admin-message info" style={{ margin: "14px 18px 0" }}>
                <CheckCircle2 size={16} />
                <span>Payments are auto-verified via your configured FamPay API and each UTR / Transaction ID is permanently locked against reuse.</span>
              </div>
            )}

            {renderRows()}
          </section>
        )}

        {selectedUser && (
          <div className="admin-user-modal-backdrop" onClick={() => setSelectedUser(null)}>
            <section className="admin-user-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="User details">
              <div className="admin-user-modal-head">
                <div className="admin-user-modal-title">
                  {Boolean(selectedUser.avatar_url) && String(selectedUser.avatar_url).startsWith("http") && <img src={String(selectedUser.avatar_url)} alt="User profile" />}
                  <div>
                    <h2>{valueText(selectedUser.display_name || selectedUser.username || "User details")}</h2>
                    <small>{valueText(selectedUser.email)} · @{valueText(selectedUser.username)}</small>
                  </div>
                </div>
                <button className="admin-small" onClick={() => setSelectedUser(null)}><X size={14} /> Close</button>
              </div>
              <div className="admin-info-grid">
                <div><small>User ID</small><b className="mono">{valueText(selectedUser.id)}</b></div>
                <div><small>Status</small><b>{valueText(selectedUser.status)}</b></div>
                <div><small>Role</small><b>{valueText(selectedUser.role)}</b></div>
                <div><small>Wallet</small><b>{rupees(selectedUser.wallet_balance)}</b></div>
                <div><small>Joined</small><b>{dateText(selectedUser.created_at)}</b></div>
                <div><small>Updated</small><b>{dateText(selectedUser.updated_at)}</b></div>
              </div>
              {userDetailLoading ? (
                <div className="admin-empty"><span className="admin-spinner" />Loading payments and usage history…</div>
              ) : (
                <>
                  <h3>Payments ({userDetail.payments.length})</h3>
                  <div className="admin-table-wrap">
                    <table>
                      <thead><tr><th>Date</th><th>Amount</th><th>Type</th><th>Status</th><th>Reference</th></tr></thead>
                      <tbody>{userDetail.payments.map((p, i) => <tr key={String(p.id || i)}><td>{dateText(p.created_at)}</td><td>{rupees(p.amount_inr)}</td><td>{valueText(p.payment_type)}</td><td>{valueText(p.status)}</td><td>{valueText(p.provider_reference)}</td></tr>)}</tbody>
                    </table>
                    {!userDetail.payments.length && <div className="admin-empty">No payment records found.</div>}
                  </div>
                  <h3>Tool Usage ({userDetail.queries.length})</h3>
                  <div className="admin-table-wrap">
                    <table>
                      <thead><tr><th>Date</th><th>Tool</th><th>Query Summary</th></tr></thead>
                      <tbody>{userDetail.queries.map((q, i) => <tr key={String(q.id || i)}><td>{dateText(q.created_at)}</td><td>{valueText(q.tool_slug)}</td><td>{valueText(q.input_summary)}</td></tr>)}</tbody>
                    </table>
                    {!userDetail.queries.length && <div className="admin-empty">No query history found.</div>}
                  </div>
                  <h3>Wallet Ledger ({userDetail.wallet.length})</h3>
                  <div className="admin-table-wrap">
                    <table>
                      <thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Balance After</th><th>Description</th></tr></thead>
                      <tbody>{userDetail.wallet.map((w, i) => <tr key={String(w.id || i)}><td>{dateText(w.created_at)}</td><td>{valueText(w.transaction_type)}</td><td>{rupees(w.amount_inr)}</td><td>{rupees(w.balance_after)}</td><td>{valueText(w.description)}</td></tr>)}</tbody>
                    </table>
                    {!userDetail.wallet.length && <div className="admin-empty">No wallet transactions found.</div>}
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {confirmState && (
          <div className="admin-user-modal-backdrop" onClick={() => !confirmBusy && setConfirmState(null)}>
            <section className="admin-confirm-modal" onClick={e => e.stopPropagation()} role="alertdialog" aria-modal="true" aria-label={confirmState.title}>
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
