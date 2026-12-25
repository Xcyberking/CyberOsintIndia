"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/firebase/compat";
import AiSupportStudio from "@/components/AiSupportStudio";
import {
  Activity, AlertCircle, ArrowLeft, ArrowRight, Bell, Check, CheckCircle2, ChevronRight,
  CircleHelp, Clock3, Coins, Compass, Copy, Crown, Database, Download, Edit3, ExternalLink,
  Eye, EyeOff, Facebook, Fingerprint, Gift, Globe2, History, Home, Image as ImageIcon,
  Instagram, LayoutGrid, Link2, Lock, LockKeyhole, LogOut, Mail, MessageCircle, Network, QrCode, RefreshCw,
  Save, Search, Send, Settings, Share2, Shield, ShieldCheck, Smartphone, Sparkles, Store, Trash2, User,
  UserRoundSearch, Users, Wallet, Wifi, Wrench, X
} from "lucide-react";
import {
  canUserAccessToolTier, getToolRequiredTier, getUserEffectiveTier, inferTierFromPlanName,
  isPlanCurrentlyActive, TIER_LABEL, type ToolTier
} from "@/lib/plans";

type ToolKey = string;
type ToolInfo = { key: ToolKey; title: string; description: string; icon: typeof Globe2; category: string };
type DbTool = {
  slug: string;
  name: string;
  description: string;
  category: string;
  enabled: boolean;
  handler: string;
  credit_cost: number;
  price_inr: number;
  input_label: string;
  result_note: string;
  created_at?: string;
  config?: Record<string, unknown>;
};
type PlanItem = {
  id: string;
  name: string;
  description: string;
  price_inr: number;
  credits: number;
  duration_days: number;
  tier?: ToolTier;
  is_featured?: boolean;
};
type OfferItem = {
  id: string;
  title: string;
  description: string;
  badge: string;
  discount_text: string;
  cta_label: string;
  cta_target: string;
  price_inr: number;
  original_price_inr?: number | null;
  duration_days: number;
  tier?: ToolTier;
  one_time?: boolean;
  plan_id?: string | null;
  plan_name?: string | null;
  expires_at: string | null;
  created_at: string;
};
type ActivePaymentOrder = {
  id: string;
  order_type?: "plan" | "offer";
  plan_id: string | null;
  offer_id?: string | null;
  plan_name: string;
  plan_tier?: ToolTier;
  amount_inr: number;
  credits: number;
  duration_days: number;
  upi_id: string;
  payee_name: string;
  upi_uri: string;
  qr_data_url: string;
  expires_at: number;
  expiry_minutes: number;
};
type PaymentHistoryItem = {
  id: string;
  provider?: string;
  provider_reference?: string | null;
  txn_id?: string | null;
  payer_name?: string | null;
  amount_inr: number;
  status: string;
  user_note?: string | null;
  created_at: string;
};
type VerifySuccessInfo = {
  plan_name: string;
  plan_expires_at: string;
  wallet_balance: number;
  bonus_added: number;
  utr: string;
  txn_id: string;
  payer_name: string;
  amount_inr: number;
};
type HistoryItem = { slug: string; title: string; query: string; date: string };
type AuthSessionUser = { id: string; email?: string | null; user_metadata?: Record<string, unknown>; getIdToken?: () => Promise<string> };

const BUILTIN_TOOLS: ToolInfo[] = [
  { key: "username", title: "Username Tracker", description: "Build direct links to public profile pages; no private account scraping.", icon: UserRoundSearch, category: "Public profiles" },
  { key: "email", title: "Email Validator", description: "Validate email format and inspect its public mail domain.", icon: Mail, category: "Validation" },
  { key: "ip", title: "IP Lookup", description: "View approximate metadata for a public IP address.", icon: Wifi, category: "Network" },
  { key: "domain", title: "Domain Analyzer", description: "Review public RDAP registration and nameserver records.", icon: Globe2, category: "Web intelligence" },
  { key: "url", title: "Website Analyzer", description: "Inspect URL structure, HTTPS and hostname information.", icon: ShieldCheck, category: "Web intelligence" },
  { key: "dns", title: "DNS Lookup", description: "Query public A, AAAA, MX, NS and TXT DNS records.", icon: Network, category: "Network" },
  { key: "image", title: "Reverse Image Search", description: "Open public reverse-image search engines for an image URL.", icon: ImageIcon, category: "Media" },
  { key: "social", title: "Social Media Analyzer", description: "Open public profile links for a username across platforms.", icon: Share2, category: "Public profiles" },
  { key: "breach", title: "Breach Self-Check", description: "Open an official service to check your own email safely.", icon: Fingerprint, category: "Account safety" }
];

const TOOL_SLUG: Record<string, string> = {
  username: "username-tracker",
  email: "email-validator",
  ip: "ip-lookup",
  domain: "domain-lookup",
  url: "url-safety",
  dns: "dns-lookup",
  image: "reverse-image-search",
  social: "social-media-analyzer",
  breach: "breach-self-check"
};

const SLUG_TO_KEY: Record<string, string> = Object.fromEntries(
  Object.entries(TOOL_SLUG).map(([k, v]) => [v, k])
);

const ICON_MAP: Record<string, typeof Globe2> = {
  Globe: Globe2, Globe2, Search, Compass, Mail, Wifi, Network,
  Shield: ShieldCheck, Image: ImageIcon, Users, User: UserRoundSearch,
  Database, Link: Link2, Wrench
};

const backend = createClient();

function isLinkPairList(value: unknown): value is [string, string][] {
  return Array.isArray(value) && value.length > 0 && value.every(
    entry => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string" && typeof entry[1] === "string" && /^https?:\/\//i.test(entry[1])
  );
}

function isDnsRecordGroups(value: unknown): value is { type: string; status?: number; records: { value: string; ttl?: number }[] }[] {
  return Array.isArray(value) && value.length > 0 && value.every(
    entry => entry && typeof entry === "object" && typeof (entry as { type?: unknown }).type === "string" && Array.isArray((entry as { records?: unknown }).records)
  );
}

function formatPriceBadge(price: number) {
  return price > 0 ? "₹" + price.toFixed(2) : "FREE";
}

export default function HomePage() {
  const [page, setPage] = useState("Home");
  const [tool, setTool] = useState<ToolKey>("ip");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needDeposit, setNeedDeposit] = useState<{ required: number; balance: number } | null>(null);
  const [lockedTier, setLockedTier] = useState<ToolTier | null>(null);
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [popupOffer, setPopupOffer] = useState<OfferItem | null>(null);
  const [unreadNotices, setUnreadNotices] = useState(0);
  const [storeShortfall, setStoreShortfall] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historySearch, setHistorySearch] = useState("");
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  const [toolSearch, setToolSearch] = useState("");
  const [toolCategory, setToolCategory] = useState("All");

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [userId, setUserId] = useState("");

  const [profileName, setProfileName] = useState("");
  const [profileBio, setProfileBio] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [profileStatus, setProfileStatus] = useState<"success" | "error">("success");

  const [announcements, setAnnouncements] = useState<{ title: string; body: string; created_at: string }[]>([]);
  const [noticeLoading, setNoticeLoading] = useState(false);
  const [noticeError, setNoticeError] = useState("");

  const [authMessage, setAuthMessage] = useState("");
  const [authStatus, setAuthStatus] = useState<"info" | "error">("error");
  const [authBusy, setAuthBusy] = useState(false);

  const [dbTools, setDbTools] = useState<DbTool[]>([]);
  const [username, setUsername] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [planName, setPlanName] = useState("Free");
  const [planTier, setPlanTier] = useState<string>("");
  const [planExpires, setPlanExpires] = useState("");
  const [claimedOfferIds, setClaimedOfferIds] = useState<string[]>([]);
  const [referralCode, setReferralCode] = useState("");
  const [referralCount, setReferralCount] = useState(0);
  const [referralCredits, setReferralCredits] = useState(0);
  const [referralRewards, setReferralRewards] = useState({ signup: 3, referred: 7, referrer: 3 });
  const [referralCopied, setReferralCopied] = useState(false);
  const [referralShareMessage, setReferralShareMessage] = useState("");

  const [walletBalance, setWalletBalance] = useState(0);
  const [role, setRole] = useState("user");
  const [redeemCode, setRedeemCode] = useState("");
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemMessage, setRedeemMessage] = useState("");
  const [redeemOk, setRedeemOk] = useState(false);
  const [walletTransactions, setWalletTransactions] = useState<{ id: string; amount_inr: number; balance_after: number; transaction_type: string; description: string; created_at: string }[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [plansLoading, setPlansLoading] = useState(false);
  const [myPayments, setMyPayments] = useState<PaymentHistoryItem[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [activeOrder, setActiveOrder] = useState<ActivePaymentOrder | null>(null);
  const [qrBusyPlanId, setQrBusyPlanId] = useState("");
  const [qrError, setQrError] = useState("");
  const [remainingSec, setRemainingSec] = useState(0);
  const [utrInput, setUtrInput] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState("");
  const [verifyStatus, setVerifyStatus] = useState<"" | "failed" | "already_used">("");
  const [verifySuccess, setVerifySuccess] = useState<VerifySuccessInfo | null>(null);
  const [copiedField, setCopiedField] = useState<"" | "upi" | "amount">("");

  const [supportTickets, setSupportTickets] = useState<{ id: string; subject: string; message: string; status: string; admin_reply: string | null; created_at: string; updated_at: string }[]>([]);
  const [supportSubject, setSupportSubject] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  const [supportNotice, setSupportNotice] = useState("");
  const [supportOk, setSupportOk] = useState(false);
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportLoading, setSupportLoading] = useState(false);

  const [copiedJson, setCopiedJson] = useState(false);

  const enabledDbTools = useMemo(() => dbTools.filter(item => item.enabled), [dbTools]);

  const visibleTools: ToolInfo[] = useMemo(() => enabledDbTools.map(item => {
    const built = BUILTIN_TOOLS.find(t => TOOL_SLUG[t.key] === item.slug);
    return built
      ? { ...built, title: item.name || built.title, description: item.description || built.description, category: item.category || built.category }
      : { key: item.slug, title: item.name, description: item.description, category: item.category || "Research", icon: ICON_MAP[String(item.config?.icon || "Wrench")] || Wrench };
  }), [enabledDbTools]);

  const toolCategories = useMemo(() => {
    const unique = Array.from(new Set(visibleTools.map(t => t.category || "General").filter(Boolean)));
    return ["All", ...unique];
  }, [visibleTools]);

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    return visibleTools.filter(item => {
      const catOk = toolCategory === "All" || item.category === toolCategory;
      const textOk = !q || item.title.toLowerCase().includes(q) || item.description.toLowerCase().includes(q) || item.category.toLowerCase().includes(q);
      return catOk && textOk;
    });
  }, [visibleTools, toolSearch, toolCategory]);

  const getDbTool = (key: string) => dbTools.find(t => t.slug === (TOOL_SLUG[key] || key) || t.slug === key);

  const selectedTool = useMemo(() => {
    const match = visibleTools.find(item => item.key === tool);
    if (match) return match;
    const raw = getDbTool(tool);
    return {
      key: tool,
      title: raw?.name || tool,
      description: raw?.description || "Administrator tool",
      icon: Wrench,
      category: raw?.category || "Custom"
    };
  }, [tool, visibleTools, dbTools]);

  const resolveHistoryTitle = (item: HistoryItem) => {
    const byKey = BUILTIN_TOOLS.find(entry => entry.key === item.slug || TOOL_SLUG[entry.key] === item.slug);
    if (byKey) {
      const dbMatch = dbTools.find(t => t.slug === TOOL_SLUG[byKey.key]);
      return dbMatch?.name || byKey.title;
    }
    const dbMatch = dbTools.find(entry => entry.slug === item.slug);
    return dbMatch?.name || item.title || item.slug;
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return history;
    return history.filter(item =>
      resolveHistoryTitle(item).toLowerCase().includes(q) ||
      item.query.toLowerCase().includes(q)
    );
  }, [history, historySearch, dbTools]);

  async function hydrateUser(user: AuthSessionUser) {
    if (!backend) return;
    const { data: profile } = await backend
      .from("profiles")
      .select("status,display_name,bio,username,avatar_url,credits,wallet_balance,role,plan_name,plan_tier,plan_expires_at,referral_code")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.status && profile.status !== "active") {
      await backend.auth.signOut();
      setUserEmail("");
      setUserId("");
      setAuthStatus("error");
      setAuthMessage("This account is currently suspended or restricted. Contact the site administrator.");
      return;
    }

    setUserId(user.id);
    setUserEmail(user.email || "");
    setProfileName(profile?.display_name || (typeof user.user_metadata?.name === "string" ? user.user_metadata.name : user.email?.split("@")[0]) || "");
    setProfileBio(profile?.bio || "");
    setUsername(profile?.username || "");
    if (profile?.avatar_url) {
      if (String(profile.avatar_url).startsWith("http")) {
        setAvatarUrl(String(profile.avatar_url));
      } else {
        const { data: av } = await backend.storage.from("cyberx-avatars").createSignedUrl(profile.avatar_url, 3600);
        setAvatarUrl(av?.signedUrl || "");
      }
    } else {
      setAvatarUrl("");
    }
    setWalletBalance(Number(profile?.wallet_balance || 0));
    setRole(profile?.role || "user");
    setPlanName(profile?.plan_name || "Free");
    setPlanTier(String(profile?.plan_tier || ""));
    setPlanExpires(profile?.plan_expires_at || "");
    setReferralCode(profile?.referral_code || "");
    void (async () => {
      try {
        const token = await user.getIdToken?.();
        if (!token) return;
        const r = await fetch("/api/offers/claimed", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
        const b = await r.json().catch(() => ({}));
        if (r.ok && Array.isArray(b.claimed)) setClaimedOfferIds(b.claimed as string[]);
      } catch {}
    })();

    const { data } = await backend
      .from("search_history")
      .select("tool_slug,input_summary,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30);

    if (data) {
      setHistory(data.map((item: { tool_slug: string; input_summary: string; created_at: string }) => ({
        slug: item.tool_slug,
        title: item.tool_slug,
        query: item.input_summary,
        date: new Date(item.created_at).toLocaleString()
      })));
    }

    const [{ data: claims }, { data: transactions }] = await Promise.all([
      backend.from("referral_claims").select("id,reward,status").eq("referrer_id", user.id),
      backend.from("credit_transactions").select("delta").eq("user_id", user.id).ilike("reason", "%Referral reward%")
    ]);
    setReferralCount(claims?.length || 0);
    setReferralCredits((transactions || []).reduce((sum: number, row: { delta?: number }) => sum + (row.delta || 0), 0));
  }

  const loadCatalog = async () => {
    try {
      const res = await fetch("/api/public/catalog", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) {
        if (Array.isArray(body.tools)) setDbTools(body.tools as DbTool[]);
        if (Array.isArray(body.plans)) setPlans(body.plans as PlanItem[]);
        if (Array.isArray(body.offers)) {
          const liveOffers = body.offers as OfferItem[];
          setOffers(liveOffers);
          setUnreadNotices(liveOffers.length);
          if (liveOffers.length > 0) {
            const top = liveOffers[0];
            try {
              const dismissed = localStorage.getItem("cx_dismissed_offer");
              if (dismissed !== top.id) setPopupOffer(top);
            } catch {
              setPopupOffer(top);
            }
          }
        }
      }
    } catch {}
  };

  useEffect(() => {
    let active = true;
    // Always open straight on the Home page and load public tools, plans & offers immediately.
    void loadCatalog();
    if (!backend) return;

    void backend.auth.getSession().then(({ data }: { data: { session: { user: AuthSessionUser } | null } }) => {
      if (!active) return;
      if (data.session?.user) {
        void hydrateUser(data.session.user);
      }
    });

    const { data: { subscription } } = backend.auth.onAuthStateChange((_event: string, session: { user: AuthSessionUser } | null) => {
      if (!active) return;
      if (!session) {
        setUserEmail("");
        setUserId("");
        setProfileName("");
        setProfileBio("");
        setAvatarUrl("");
        setWalletBalance(0);
        setPlanName("Free");
        setPlanTier("");
        setPlanExpires("");
        setClaimedOfferIds([]);
        setRole("user");
        setHistory([]);
      } else {
        setUserEmail(session.user.email || "");
        let pendingPlan = "";
        let pendingOffer = "";
        try {
          pendingPlan = sessionStorage.getItem("cx_pending_plan_id") || "";
          pendingOffer = sessionStorage.getItem("cx_pending_offer_id") || "";
          if (pendingPlan) sessionStorage.removeItem("cx_pending_plan_id");
          if (pendingOffer) sessionStorage.removeItem("cx_pending_offer_id");
        } catch {}
        if (pendingOffer) {
          setPage("Store");
          Promise.resolve().then(() => {
            void hydrateUser(session.user);
            void loadCatalog();
            void loadStoreData();
            window.setTimeout(() => { void startOfferCheckout(pendingOffer); }, 250);
          });
        } else if (pendingPlan) {
          setPage("Store");
          Promise.resolve().then(() => {
            void hydrateUser(session.user);
            void loadCatalog();
            void loadStoreData();
            window.setTimeout(() => { void startPlanCheckout(pendingPlan); }, 250);
          });
        } else {
          setPage(prev => (prev === "Login" || prev === "Register" ? "Home" : prev));
          Promise.resolve().then(() => {
            void hydrateUser(session.user);
            void loadCatalog();
          });
        }
      }
    });

    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!backend || !userId) return;
    const channel = backend
      .channel("profile-credit-balance-" + userId)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "profiles",
        filter: "id=eq." + userId
      }, (payload: { new: Record<string, unknown> }) => {
        const nextWallet = Number((payload.new as { wallet_balance?: unknown }).wallet_balance);
        if (Number.isFinite(nextWallet) && nextWallet >= 0) setWalletBalance(nextWallet);
      })
      .subscribe();
    return () => { void backend.removeChannel(channel); };
  }, [userId]);

  const goTool = (key: ToolKey, prefillQuery = "") => {
    const resolvedKey = SLUG_TO_KEY[key] && visibleTools.some(v => v.key === SLUG_TO_KEY[key]) ? SLUG_TO_KEY[key] : key;
    setTool(resolvedKey);
    setPage("Tool");
    setQuery(prefillQuery);
    setResult(null);
    setError("");
    setNeedDeposit(null);
    setCopiedJson(false);
  };

  const addHistory = async (slugKey: string, title: string, value: string) => {
    const storedSlug = TOOL_SLUG[slugKey] || slugKey;
    setHistory(old => [{ slug: storedSlug, title, query: value, date: new Date().toLocaleString() }, ...old].slice(0, 30));
    if (backend && userId) {
      try {
        await backend.from("search_history").insert({
          user_id: userId,
          tool_slug: storedSlug,
          input_summary: value.slice(0, 200)
        });
      } catch {}
    }
  };

  async function runTool() {
    if (!query.trim() || busy) return;
    if (!userEmail) {
      setAuthStatus("error");
      setAuthMessage("Please login or register to run research tools.");
      setAuthMode("login");
      setPage("Login");
      return;
    }

    const configuredTool = getDbTool(tool);
    const requiredTier = getToolRequiredTier(configuredTool);
    setNeedDeposit(null);
    setLockedTier(null);

    if (!canUserAccessToolTier(role, planName, planExpires, requiredTier, planTier)) {
      setError("");
      setResult(null);
      setLockedTier(requiredTier);
      return;
    }

    setBusy(true);
    setError("");
    setResult(null);
    setCopiedJson(false);
    try {
      let data: unknown;

      if (configuredTool && configuredTool.handler === "custom") {
        if (!backend) throw new Error("Firebase Authentication is unavailable.");
        const { data: { user } } = await backend.auth.getUser();
        if (!user?.getIdToken) throw new Error("Please sign in again.");
        const token = await user.getIdToken();
        const proxyResponse = await fetch("/api/tools/run", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ slug: configuredTool.slug, query: query.trim() })
        });
        const proxyResult = await proxyResponse.json().catch(() => ({}));
        if (!proxyResponse.ok || proxyResult?.error) {
          if (proxyResult?.required_tier) {
            setLockedTier(proxyResult.required_tier as ToolTier);
            setError("");
            return;
          }
          throw new Error(proxyResult?.error || "Custom API query failed.");
        }
        data = proxyResult.result;
      } else if (tool === "ip") {
        const response = await fetch("/api/ip?address=" + encodeURIComponent(query.trim()));
        data = await response.json();
        if (!response.ok) throw new Error((data as { error?: string }).error || "Lookup failed.");
      } else if (tool === "domain") {
        const response = await fetch("/api/domain?domain=" + encodeURIComponent(query.trim()));
        data = await response.json();
        if (!response.ok) throw new Error((data as { error?: string }).error || "Lookup failed.");
      } else if (tool === "dns") {
        const host = query.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
        const response = await fetch("/api/dns?domain=" + encodeURIComponent(host));
        data = await response.json();
        if (!response.ok) throw new Error((data as { error?: string }).error || "DNS lookup failed.");
      } else if (!BUILTIN_TOOLS.some(t => t.key === tool)) {
        const handler = configuredTool?.handler || "custom";
        if (handler === "email") {
          const parts = query.trim().split("@");
          if (parts.length !== 2 || !parts[0] || !parts[1].includes(".")) throw new Error("Enter a valid email address.");
          data = { email: query.trim(), note: "Syntax validation only; mailbox ownership is not verified." };
        } else if (handler === "url") {
          const parsed = new URL(query.trim().startsWith("http") ? query.trim() : "https://" + query.trim());
          if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Only HTTP and HTTPS are supported.");
          data = { url: parsed.href, protocol: parsed.protocol, hostname: parsed.hostname };
        } else if (handler === "username" || handler === "social") {
          const handle = query.trim().replace(/^@/, "");
          if (handle.length < 2 || handle.length > 30 || !/^[a-zA-Z0-9._-]+$/.test(handle)) throw new Error("Enter a public username.");
          data = { username: handle, note: "Public links only; no scraping or identity claims." };
        } else if (handler === "breach") {
          data = { service: "Have I Been Pwned", links: [["Open official self-check", "https://haveibeenpwned.com/"]], note: "Use the official service to check your own email." };
        } else if (handler === "image") {
          const imageUrl = new URL(query.trim());
          if (imageUrl.protocol !== "https:" && imageUrl.protocol !== "http:") throw new Error("Enter a public image URL.");
          data = { imageUrl: imageUrl.href, publicSearchLinks: [["Google Lens", "https://lens.google.com/uploadbyurl?url=" + encodeURIComponent(imageUrl.href)]] };
        } else {
          throw new Error("This tool has no API URL configured. Ask the administrator to add its HTTPS API URL.");
        }
      } else if (tool === "image") {
        const imageUrl = new URL(query.trim());
        if (!["http:", "https:"].includes(imageUrl.protocol)) throw new Error("Enter a public HTTP or HTTPS image URL.");
        data = {
          imageUrl: imageUrl.href,
          publicSearchLinks: [
            ["Google Lens", "https://lens.google.com/uploadbyurl?url=" + encodeURIComponent(imageUrl.href)],
            ["Bing Visual Search", "https://www.bing.com/images/searchbyimage?cbir=sbi&imgurl=" + encodeURIComponent(imageUrl.href)],
            ["TinEye", "https://tineye.com/search?url=" + encodeURIComponent(imageUrl.href)]
          ],
          note: "The image URL is shared with the search provider only when you open its link. Use images you own or have permission to search."
        };
      } else if (tool === "social") {
        const handle = query.trim().replace(/^@/, "");
        if (!/^[a-zA-Z0-9._-]{2,30}$/.test(handle)) throw new Error("Enter a public username (2–30 letters, numbers, dots, underscores or hyphens).");
        data = {
          username: handle,
          publicLinks: [
            ["Instagram", "https://www.instagram.com/" + encodeURIComponent(handle) + "/"],
            ["Facebook", "https://www.facebook.com/" + encodeURIComponent(handle)],
            ["X", "https://x.com/" + encodeURIComponent(handle)],
            ["TikTok", "https://www.tiktok.com/@" + encodeURIComponent(handle)],
            ["YouTube", "https://www.youtube.com/@" + encodeURIComponent(handle)],
            ["LinkedIn", "https://www.linkedin.com/in/" + encodeURIComponent(handle) + "/"]
          ],
          note: "These are links only. The app does not scrape profiles or confirm identity."
        };
      } else if (tool === "breach") {
        const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(query.trim());
        if (!valid) throw new Error("Enter your own email address in a valid format.");
        data = {
          service: "Have I Been Pwned",
          email: query.trim(),
          links: [["Open official self-check", "https://haveibeenpwned.com/"]],
          note: "For privacy, this app does not submit your email or retrieve breach records. Open the official service yourself."
        };
      } else if (tool === "email") {
        const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(query.trim());
        const domain = query.trim().split("@")[1] || "";
        if (!valid) throw new Error("Enter an email address in a valid format.");
        const response = await fetch("/api/dns?domain=" + encodeURIComponent(domain));
        const dnsData = await response.json();
        if (!response.ok) throw new Error((dnsData as { error?: string }).error || "Mail domain lookup failed.");
        const mx = (dnsData as { records?: { type: string; records: { value: string }[] }[] }).records?.find(record => record.type === "MX")?.records || [];
        data = { email: query.trim(), syntax: "Valid format", domain, mailDomainRecords: mx, note: "MX records indicate mail routing only; they do not identify the owner or verify mailbox access." };
      } else if (tool === "url") {
        const parsed = new URL(query.match(/^https?:\/\//) ? query : "https://" + query);
        if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Only HTTP and HTTPS website URLs are supported.");
        const dnsResponse = await fetch("/api/dns?domain=" + encodeURIComponent(parsed.hostname));
        const dnsData = await dnsResponse.json();
        data = {
          url: parsed.href,
          protocol: parsed.protocol.replace(":", "").toUpperCase(),
          hostname: parsed.hostname,
          port: parsed.port || "Default",
          secureTransport: parsed.protocol === "https:" ? "HTTPS enabled" : "HTTP only",
          dns: dnsResponse.ok ? dnsData : (dnsData as { error?: string }).error,
          note: "This checks URL structure and public DNS only; it is not a malware or reputation verdict."
        };
      } else {
        const handle = query.trim().replace(/^@/, "");
        if (!/^[a-zA-Z0-9._-]{2,30}$/.test(handle)) throw new Error("Enter a public username (2–30 letters, numbers, dots, underscores or hyphens).");
        data = {
          username: handle,
          publicLinks: [
            ["GitHub", "https://github.com/" + encodeURIComponent(handle)],
            ["Instagram", "https://www.instagram.com/" + encodeURIComponent(handle) + "/"],
            ["X", "https://x.com/" + encodeURIComponent(handle)],
            ["TikTok", "https://www.tiktok.com/@" + encodeURIComponent(handle)],
            ["Reddit", "https://www.reddit.com/user/" + encodeURIComponent(handle) + "/"]
          ],
          note: "These are direct public profile links. No accounts are scraped and no match is claimed."
        };
      }

      setResult(data);
      await addHistory(tool, selectedTool.title, query.trim());
    } catch (e) {
      const message = e instanceof Error ? e.message : "Something went wrong.";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function authenticate() {
    if (authBusy) return;
    setAuthMessage("");
    setAuthStatus("error");
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setAuthMessage("Enter a valid email address.");
      return;
    }
    if (!password) {
      setAuthMessage("Enter your password.");
      return;
    }
    if (authMode === "register" && !displayName.trim()) {
      setAuthMessage("Enter your display name.");
      return;
    }
    if (authMode === "register" && password.length < 8) {
      setAuthMessage("Use a password with at least 8 characters.");
      return;
    }
    if (authMode === "register" && password !== confirmPassword) {
      setAuthMessage("Passwords do not match.");
      return;
    }
    if (!backend) {
      setAuthMessage("Firebase is not configured. Add the NEXT_PUBLIC_FIREBASE_* settings in hosting.");
      return;
    }

    setAuthBusy(true);
    try {
      const response = authMode === "login"
        ? await backend.auth.signInWithPassword({ email: normalizedEmail, password })
        : await backend.auth.signUp({
            email: normalizedEmail,
            password,
            options: {
              data: {
                name: displayName.trim(),
                referral_code: new URLSearchParams(window.location.search).get("ref") || ""
              },
              emailRedirectTo: window.location.origin + "/auth/callback?next=%2F"
            }
          });

      if (response.error) {
        const message = response.error.message;
        if (/email not confirmed/i.test(message)) {
          setAuthMessage("Your email is not verified yet. Open the confirmation email sent by CyberX OSINT, verify it, then log in.");
        } else if (/invalid login credentials/i.test(message)) {
          setAuthMessage("Email or password is incorrect. If this is a new account, register first and verify your email.");
        } else if (/user already registered/i.test(message)) {
          setAuthMessage("This email already has an account. Switch to Login or use Forgot password.");
        } else {
          setAuthMessage(message);
        }
        return;
      }

      if (authMode === "register" && response.data.user && !response.data.session) {
        setAuthStatus("info");
        setAuthMessage("Account created successfully. Check your inbox (and spam folder) and verify your email before logging in.");
        setPassword("");
        setConfirmPassword("");
        return;
      }

      if (response.data.user && response.data.session) {
        await hydrateUser(response.data.user);
        setPage("Home");
        setAuthMessage("");
      } else {
        setAuthStatus("info");
        setAuthMessage(authMode === "register"
          ? "Account created. Verify your email, then log in."
          : "Login did not return an active session. Please try again.");
      }
    } catch (err) {
      setAuthMessage(err instanceof Error ? err.message : "Authentication failed. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function oauthSignIn(provider: "google" | "github") {
    if (!backend) {
      setAuthStatus("error");
      setAuthMessage("Firebase is not configured.");
      return;
    }
    setAuthBusy(true);
    setAuthMessage("");
    try {
      const { error: oauthErr } = await backend.auth.signInWithOAuth({ provider });
      if (oauthErr) throw new Error(oauthErr.message);
      const { data: { user } } = await backend.auth.getUser();
      if (user) {
        await hydrateUser(user);
        setPage("Home");
        setAuthMessage("");
      }
    } catch (e) {
      setAuthStatus("error");
      setAuthMessage(e instanceof Error ? e.message : (provider === "google" ? "Google" : "GitHub") + " sign-in failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function openNotifications() {
    setPage("Notifications");
    setUnreadNotices(0);
    setNoticeLoading(true);
    setNoticeError("");
    try {
      const res = await fetch("/api/announcements", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not load announcements.");
      setAnnouncements((body.announcements || []) as typeof announcements);
    } catch (err) {
      setNoticeError(err instanceof Error ? err.message : "Could not load notifications.");
    }
    setNoticeLoading(false);
  }

  const dismissPopupOffer = () => {
    if (popupOffer) {
      try { localStorage.setItem("cx_dismissed_offer", popupOffer.id); } catch {}
    }
    setPopupOffer(null);
  };

  const referralInviteUrl = () => typeof window !== "undefined"
    ? window.location.origin + "/?ref=" + encodeURIComponent(referralCode)
    : "/?ref=" + encodeURIComponent(referralCode);

  async function copyReferralInvite() {
    const link = referralInviteUrl();
    try {
      await navigator.clipboard.writeText(link);
      setReferralCopied(true);
      setReferralShareMessage("Referral link copied! Send it to your friends.");
      window.setTimeout(() => setReferralCopied(false), 2000);
    } catch {
      setReferralShareMessage("Copy is unavailable here. Select and copy the link shown above.");
    }
  }

  async function shareReferral(platform: "whatsapp" | "telegram" | "facebook" | "instagram") {
    const link = referralInviteUrl();
    const text = "Join CyberX OSINT with my invite link. You receive " + referralRewards.referred + " credits and I receive " + referralRewards.referrer + " referral credits after your email is verified.";
    const encoded = encodeURIComponent(text + " " + link);
    if (platform === "instagram") {
      await copyReferralInvite();
      window.open("https://www.instagram.com/direct/new/", "_blank", "noopener,noreferrer");
      setReferralShareMessage("Referral link copied. Paste it into an Instagram message.");
      return;
    }
    const url = platform === "whatsapp"
      ? "https://wa.me/?text=" + encoded
      : platform === "telegram"
      ? "https://t.me/share/url?url=" + encodeURIComponent(link) + "&text=" + encodeURIComponent(text)
      : "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(link);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function saveProfile() {
    if (!backend) return;
    setProfileSaving(true);
    setProfileMessage("");
    const { data: { user } } = await backend.auth.getUser();
    if (!user) {
      setProfileStatus("error");
      setProfileMessage("Please sign in again.");
      setProfileSaving(false);
      return;
    }
    const { error: saveErr } = await backend.from("profiles").update({
      display_name: profileName.trim(),
      username: username.trim() || null,
      bio: profileBio.trim(),
      updated_at: new Date().toISOString()
    }).eq("id", user.id);
    if (saveErr) {
      setProfileStatus("error");
      setProfileMessage(saveErr.message);
    } else {
      setProfileStatus("success");
      setProfileMessage("Profile updated successfully.");
      await hydrateUser(user);
    }
    setProfileSaving(false);
  }

  async function uploadAvatar(file: File) {
    if (!backend) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setProfileStatus("error");
      setProfileMessage("Choose a JPG, PNG or WebP image under 5 MB.");
      return;
    }
    setAvatarUploading(true);
    setProfileMessage("");
    try {
      const { data: { user } } = await backend.auth.getUser();
      if (!user) {
        setProfileStatus("error");
        setProfileMessage("Please sign in again.");
        return;
      }
      const ext = file.name.split(".").pop() || "png";
      const path = user.id + "/avatar-" + Date.now() + "." + ext;
      const { error: uploadErr } = await backend.storage.from("cyberx-avatars").upload(path, file, { upsert: true, contentType: file.type });
      if (uploadErr) {
        setProfileStatus("error");
        setProfileMessage(uploadErr.message);
        return;
      }
      const { data } = await backend.storage.from("cyberx-avatars").createSignedUrl(path, 3600);
      if (data?.signedUrl) {
        const { error: saveErr } = await backend.from("profiles").update({ avatar_url: path, updated_at: new Date().toISOString() }).eq("id", user.id);
        if (saveErr) {
          setProfileStatus("error");
          setProfileMessage(saveErr.message);
        } else {
          setAvatarUrl(data.signedUrl);
          setProfileStatus("success");
          setProfileMessage("Profile photo updated.");
        }
      }
    } finally {
      setAvatarUploading(false);
    }
  }

  async function submitRedeemCode() {
    if (!backend || !redeemCode.trim()) {
      setRedeemOk(false);
      setRedeemMessage("Enter a redeem code first.");
      return;
    }
    setRedeemBusy(true);
    setRedeemMessage("");
    const { data, error: rpcErr } = await backend.rpc("redeem_code", { p_code: redeemCode.trim().toUpperCase() });
    if (rpcErr) {
      setRedeemOk(false);
      setRedeemMessage(rpcErr.message);
    } else {
      const res = data as { credits?: number; balance?: number } | null;
      if (res && Number.isFinite(res.balance)) setWalletBalance(Number(res.balance));
      setRedeemOk(true);
      setRedeemMessage("Success! ₹" + String(res?.credits || 0) + " added to your wallet.");
      setRedeemCode("");
      void loadWalletLedger();
    }
    setRedeemBusy(false);
  }

  async function loadWalletLedger() {
    if (!backend) return;
    setLedgerLoading(true);
    const { data: { user } } = await backend.auth.getUser();
    if (!user) { setLedgerLoading(false); return; }
    const { data: ledger } = await backend
      .from("wallet_transactions")
      .select("id,amount_inr,balance_after,transaction_type,description,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30);
    setWalletTransactions((ledger || []) as typeof walletTransactions);
    setLedgerLoading(false);
  }

  async function loadStoreData() {
    setPlansLoading(true);
    try {
      const catRes = await fetch("/api/public/catalog", { cache: "no-store" });
      const catBody = await catRes.json().catch(() => ({}));
      if (catRes.ok && Array.isArray(catBody.plans)) setPlans(catBody.plans as PlanItem[]);
    } catch {}
    setPlansLoading(false);

    if (!backend) return;
    const { data: { user } } = await backend.auth.getUser();
    if (!user) { setMyPayments([]); return; }
    setPaymentsLoading(true);
    const paymentsRes = await backend
      .from("payment_records")
      .select("id,provider,provider_reference,txn_id,payer_name,amount_inr,status,user_note,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (paymentsRes && paymentsRes.data) setMyPayments(paymentsRes.data as PaymentHistoryItem[]);
    setPaymentsLoading(false);
  }

  async function startOfferCheckout(offerId: string) {
    if (!backend) { setQrError("Firebase is not configured."); return; }
    const { data: { user } } = await backend.auth.getUser();
    if (!user?.getIdToken) {
      try { sessionStorage.setItem("cx_pending_offer_id", offerId); } catch {}
      setAuthStatus("info");
      setAuthMessage("Sign in or create an account to claim this one-time offer.");
      setAuthMode("login");
      setPage("Login");
      return;
    }
    if (claimedOfferIds.includes(offerId)) {
      setQrError("You have already claimed this one-time offer.");
      return;
    }
    setQrBusyPlanId("offer:" + offerId);
    setQrError("");
    setVerifyError("");
    setVerifyStatus("");
    setVerifySuccess(null);
    setUtrInput("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/payments/create-session", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ offerId })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.order) throw new Error(body.error || "Could not generate offer QR code.");
      setActiveOrder(body.order as ActivePaymentOrder);
      setRemainingSec(Math.max(0, Math.floor((Number(body.order.expires_at) - Date.now()) / 1000)));
      window.setTimeout(() => {
        document.getElementById("qr-checkout-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : "Could not generate offer QR.");
    } finally {
      setQrBusyPlanId("");
    }
  }

  async function startPlanCheckout(planId: string) {
    if (!backend) { setQrError("Firebase is not configured."); return; }
    const { data: { user } } = await backend.auth.getUser();
    if (!user?.getIdToken) {
      try { sessionStorage.setItem("cx_pending_plan_id", planId); } catch {}
      setAuthStatus("info");
      setAuthMessage("Sign in or create an account to generate your UPI QR and activate this plan.");
      setAuthMode("login");
      setPage("Login");
      return;
    }
    setQrBusyPlanId(planId);
    setQrError("");
    setVerifyError("");
    setVerifyStatus("");
    setVerifySuccess(null);
    setUtrInput("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/payments/create-session", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ planId })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.order) throw new Error(body.error || "Could not generate UPI QR code.");
      setActiveOrder(body.order as ActivePaymentOrder);
      setRemainingSec(Math.max(0, Math.floor((Number(body.order.expires_at) - Date.now()) / 1000)));
      window.setTimeout(() => {
        document.getElementById("qr-checkout-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : "Could not generate payment QR.");
    } finally {
      setQrBusyPlanId("");
    }
  }

  async function verifyPlanPayment() {
    if (!backend || !activeOrder || verifyBusy) return;
    const cleanRef = utrInput.trim().replace(/\s+/g, "");
    if (!cleanRef) {
      setVerifyStatus("failed");
      setVerifyError("Enter your UTR, Transaction ID, or Payment ID first.");
      return;
    }
    if (remainingSec <= 0) {
      setVerifyStatus("failed");
      setVerifyError("QR code expired! Generate a new QR code to continue.");
      return;
    }
    setVerifyBusy(true);
    setVerifyError("");
    setVerifyStatus("");
    try {
      const { data: { user } } = await backend.auth.getUser();
      if (!user?.getIdToken) throw new Error("Please sign in again.");
      const token = await user.getIdToken();
      const response = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ orderId: activeOrder.id, reference: cleanRef })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) {
        const st = body.status === "already_used" || response.status === 409 ? "already_used" : "failed";
        setVerifyStatus(st);
        setVerifyError(String(body.error || (st === "already_used" ? "Already Used! This payment ID has already been used." : "Payment Failed! Verification did not succeed.")));
        return;
      }
      setPlanName(String(body.plan_name || activeOrder.plan_name));
      if (body.plan_tier) setPlanTier(String(body.plan_tier));
      setPlanExpires(String(body.plan_expires_at || ""));
      if (body.offer_id) setClaimedOfferIds(prev => (prev.includes(String(body.offer_id)) ? prev : [...prev, String(body.offer_id)]));
      if (typeof body.wallet_balance === "number") setWalletBalance(body.wallet_balance);
      setVerifyStatus("");
      setVerifySuccess({
        plan_name: String(body.plan_name || activeOrder.plan_name),
        plan_expires_at: String(body.plan_expires_at || ""),
        wallet_balance: Number(body.wallet_balance || 0),
        bonus_added: Number(body.bonus_added || 0),
        utr: String(body.utr || cleanRef),
        txn_id: String(body.txn_id || ""),
        payer_name: String(body.payer_name || ""),
        amount_inr: Number(body.amount_inr || activeOrder.amount_inr)
      });
      setActiveOrder(null);
      setUtrInput("");
      void loadStoreData();
    } catch (err) {
      setVerifyStatus("failed");
      setVerifyError(err instanceof Error ? err.message : "Payment Failed! Could not verify payment.");
    } finally {
      setVerifyBusy(false);
    }
  }

  useEffect(() => {
    if (!activeOrder) { setRemainingSec(0); return; }
    const update = () => {
      const secs = Math.max(0, Math.floor((activeOrder.expires_at - Date.now()) / 1000));
      setRemainingSec(secs);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [activeOrder]);

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  };

  const copyCheckoutValue = async (field: "upi" | "amount", value: string) => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(""), 1800);
    } catch {}
  };

  async function loadSupportTickets() {
    if (!backend) return;
    setSupportLoading(true);
    const { data: { user } } = await backend.auth.getUser();
    if (!user) { setSupportLoading(false); return; }
    const { data, error: fetchErr } = await backend
      .from("support_tickets")
      .select("id,subject,message,status,admin_reply,created_at,updated_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30);
    if (!fetchErr) setSupportTickets((data || []) as typeof supportTickets);
    setSupportLoading(false);
  }

  async function submitSupportTicket() {
    if (!backend || !supportSubject.trim() || supportMessage.trim().length < 10) {
      setSupportOk(false);
      setSupportNotice("Enter a subject and explain your issue in at least 10 characters.");
      return;
    }
    setSupportBusy(true);
    setSupportNotice("");
    const { data: { user } } = await backend.auth.getUser();
    if (!user) {
      setSupportOk(false);
      setSupportNotice("Please sign in to contact support.");
      setSupportBusy(false);
      return;
    }
    const { error: insertErr } = await backend.from("support_tickets").insert({
      user_id: user.id,
      subject: supportSubject.trim().slice(0, 120),
      message: supportMessage.trim().slice(0, 5000),
      status: "open"
    });
    if (insertErr) {
      setSupportOk(false);
      setSupportNotice(insertErr.message);
    } else {
      setSupportSubject("");
      setSupportMessage("");
      setSupportOk(true);
      setSupportNotice("Your support request was sent to the administrator.");
      await loadSupportTickets();
    }
    setSupportBusy(false);
  }

  async function clearHistory() {
    if (backend) {
      const { data: { user } } = await backend.auth.getUser();
      if (user) {
        const { error: delErr } = await backend.from("search_history").delete().eq("user_id", user.id);
        if (delErr) {
          setError("Could not clear saved history: " + delErr.message);
          return;
        }
      }
    }
    setHistory([]);
    setConfirmClearHistory(false);
  }

  // User session stays active until manual Logout, with automatic sign-out after 24 hours.
  useEffect(() => {
    if (!userId || !backend) return;
    const key = "cyberx-user-login-at:" + userId;
    const maxAge = 24 * 60 * 60 * 1000;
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
  }, [userId]);

  async function logout() {
    if (userId) {
      try { localStorage.removeItem("cyberx-user-login-at:" + userId); } catch {}
    }
    if (backend) await backend.auth.signOut();
    setUserEmail("");
    setUserId("");
    setProfileName("");
    setProfileBio("");
    setAvatarUrl("");
    setWalletBalance(0);
    setPlanName("Free");
    setPlanTier("");
    setPlanExpires("");
    setClaimedOfferIds([]);
    setRole("user");
    setHistory([]);
    setPage("Home");
  }

  const copyResultJson = async () => {
    try {
      await navigator.clipboard?.writeText(JSON.stringify(result, null, 2));
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {}
  };

  const downloadResultJson = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = (selectedTool.key || "tool") + "-response.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(downloadUrl);
  };

  const nav = [
    { label: "Home", icon: Home },
    { label: "All Tools", icon: LayoutGrid },
    { label: "Store", icon: Store },
    { label: "History", icon: History },
    { label: "Support", icon: CircleHelp },
    { label: "Profile", icon: User },
    { label: "Settings", icon: Settings }
  ];

  const openOfferAction = (offer: OfferItem) => {
    setPage("Store");
    setStoreShortfall(null);
    void loadStoreData();
    window.setTimeout(() => {
      document.getElementById("offer-card-" + offer.id)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
  };

  const navTo = (label: string) => {
    setPage(label);
    if (label !== "Store") {
      setStoreShortfall(null);
      setQrError("");
      setVerifyError("");
    }
    if (label === "Support") void loadSupportTickets();
    if (label === "Store") void loadStoreData();
  };

  const PageIcon = selectedTool.icon;
  const currentToolPrice = Number(getDbTool(tool)?.price_inr || 0);
  const responsePayload = result && typeof result === "object" && !Array.isArray(result)
    && typeof (result as Record<string, unknown>).response === "string"
    && Object.keys(result as Record<string, unknown>).length === 1
    ? (result as Record<string, unknown>).response
    : result;

  if (page === "Splash") {
    return (
      <div className="auth-wrap">
        <div className="auth-card" style={{ textAlign: "center" }}>
          <div className="auth-logo"><div className="brand-mark brand-mark-lg"><Shield size={32} /></div></div>
          <h1>Cyber<span>X</span> OSINT</h1>
          <p>Explore · Analyze · Investigate</p>
          <div className="auth-spinner" aria-label="Loading" />
        </div>
      </div>
    );
  }

  if (page === "Login" || page === "Register") {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <div className="auth-logo"><div className="brand-mark brand-mark-lg"><Shield size={26} /></div></div>
          <h1>Cyber<span>X</span> OSINT</h1>
          <p>{authMode === "login" ? "Sign in to your intelligence workspace" : "Create your secure research account"}</p>
          <form onSubmit={e => { e.preventDefault(); void authenticate(); }} noValidate>
            {authMode === "register" && (
              <>
                <label className="field-label">Display name</label>
                <input className="field" placeholder="Your name" value={displayName} onChange={e => setDisplayName(e.target.value)} autoComplete="name" />
              </>
            )}
            <label className="field-label">Email address</label>
            <input className="field" type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
            <label className="field-label">Password</label>
            <div className="password-field">
              <input className="field" type={showPassword ? "text" : "password"} placeholder="Enter password" value={password} onChange={e => setPassword(e.target.value)} autoComplete={authMode === "login" ? "current-password" : "new-password"} />
              <button type="button" className="pw-toggle" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(v => !v)}>
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {authMode === "register" && (
              <>
                <label className="field-label">Confirm password</label>
                <input className="field" type={showPassword ? "text" : "password"} placeholder="Confirm password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" />
              </>
            )}
            {authMode === "login" && (
              <div className="auth-forgot-row">
                <button type="button" className="text-link" onClick={async () => {
                  if (!backend || !email.trim()) {
                    setAuthStatus("error");
                    setAuthMessage("Enter your email address first.");
                    return;
                  }
                  const { error: resetErr } = await backend.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
                  setAuthStatus(resetErr ? "error" : "info");
                  setAuthMessage(resetErr ? resetErr.message : "Password reset email sent if the account exists.");
                }}>Forgot password?</button>
              </div>
            )}
            <button type="submit" className="primary-btn auth-submit" disabled={authBusy}>
              {authBusy ? <><span className="btn-spinner" /> Please wait…</> : <>{authMode === "login" ? "Sign In" : "Create Account"} <ArrowRight size={15} /></>}
            </button>
          </form>
          {authMessage && (
            <div className={authStatus === "info" ? "alert-banner info" : "alert-banner error"} role="status">
              {authStatus === "info" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{authMessage}</span>
            </div>
          )}
          <div className="auth-switch">
            {authMode === "login" ? "Don't have an account?" : "Already registered?"}{" "}
            <button type="button" onClick={() => { setAuthMode(authMode === "login" ? "register" : "login"); setAuthMessage(""); setConfirmPassword(""); }}>
              {authMode === "login" ? "Register" : "Login"}
            </button>
          </div>
          <div className="oauth-divider"><span>OR CONTINUE WITH</span></div>
          <div className="oauth-grid">
            <button type="button" className="secondary-btn oauth-btn" disabled={authBusy} onClick={() => void oauthSignIn("google")}>
              <Globe2 size={15} /> Google
            </button>
            <button type="button" className="secondary-btn oauth-btn" disabled={authBusy} onClick={() => void oauthSignIn("github")}>
              <Link2 size={15} /> GitHub
            </button>
          </div>
          <div className="notice auth-foot-note">Public-source workspace only. Never share your password or verification codes.</div>
          <button type="button" className="secondary-btn" style={{ width: "100%", marginTop: 12 }} onClick={() => setPage("Home")}>Back to Home</button>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Shield size={22} /></div>
          <div>
            <div className="brand-name">Cyber<span>X</span> OSINT</div>
            <div className="brand-sub">INTELLIGENCE WORKSPACE</div>
          </div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <div className="nav-list">
          {nav.map(({ label, icon: Icon }) => (
            <button key={label} className={"nav-item " + (page === label || (label === "All Tools" && page === "Tool") ? "active" : "")} onClick={() => navTo(label)}>
              <Icon size={17} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        {role === "admin" && (
          <>
            <div className="nav-label" style={{ marginTop: 18 }}>ADMINISTRATION</div>
            <a className="nav-item nav-admin-link" href="/admin">
              <Crown size={17} />
              <span>Admin Console</span>
              <ArrowRight size={14} style={{ marginLeft: "auto" }} />
            </a>
          </>
        )}
        <div className="sidebar-bottom">
          <div className="sidebar-wallet">
            <div className="sidebar-wallet-head">
              <span><Crown size={14} /> Current Plan</span>
              <button type="button" onClick={() => navTo("Store")}>Upgrade</button>
            </div>
            <strong>{planName}</strong>
          </div>
          <div className="sidebar-safe">
            <Sparkles size={14} />
            <p>Use public information lawfully. Respect privacy and terms.</p>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <div className="mobile-header">
              <div className="brand-mark" style={{ width: 34, height: 34, borderRadius: 11 }}><Shield size={18} /></div>
              <div className="mobile-brand">Cyber<span>X</span> OSINT</div>
            </div>
            <div className="eyebrow">CYBERX INTELLIGENCE / {page.toUpperCase()}</div>
            <h1 className="page-title">{page === "Tool" ? selectedTool.title : page === "Home" ? "Dashboard" : page}</h1>
          </div>
          <div className="top-actions">
            {userEmail && (
              <button type="button" className="wallet-pill" onClick={() => navTo("Store")} title="Active Membership Plan">
                <Crown size={15} />
                <span>{planName}</span>
              </button>
            )}
            <button type="button" className="icon-btn notif-bell-btn" aria-label="Notifications" title="Notifications" onClick={() => void openNotifications()}>
              <Bell size={17} />
              {unreadNotices > 0 && <span className="notif-badge">{unreadNotices}</span>}
            </button>
            {userEmail ? (
              <>
                {role === "admin" && (
                  <a className="secondary-btn top-admin-btn" href="/admin">
                    <Crown size={14} /> Admin
                  </a>
                )}
                <button type="button" className="avatar-btn" onClick={() => navTo("Profile")} title="My Profile">
                  {avatarUrl ? <img src={avatarUrl} alt="Profile" /> : (profileName || userEmail)[0].toUpperCase()}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="secondary-btn" onClick={() => { setAuthMode("login"); setPage("Login"); }}>Login</button>
                <button type="button" className="primary-btn" onClick={() => { setAuthMode("register"); setPage("Register"); }}>Register</button>
              </>
            )}
          </div>
        </header>

        {page === "Home" && (
          <>
            <section className="welcome">
              <div className="welcome-content">
                <div className="eyebrow welcome-eyebrow">YOUR PUBLIC-SOURCE RESEARCH HUB</div>
                <h2>{userEmail ? `Welcome back, ${profileName || userEmail.split("@")[0]}` : "Welcome to CyberX OSINT"}</h2>
                <p>Analyze public domains, DNS records, IP metadata, and curated intelligence utilities in one clean, privacy-first workspace.</p>
                <div className="welcome-actions">
                  <button type="button" className="welcome-cta" onClick={() => navTo("All Tools")}>
                    Explore Tools <ArrowRight size={15} />
                  </button>
                  <button type="button" className="welcome-ghost" onClick={() => navTo("Store")}>
                    <Crown size={15} /> View Plans
                  </button>
                </div>
              </div>
              <div className="welcome-tag"><span className="status-dot" /> SYSTEM READY</div>
            </section>

            {offers.some(o => !claimedOfferIds.includes(o.id)) && (() => {
              const homeOffer = offers.find(o => !claimedOfferIds.includes(o.id))!;
              return (
                <section className="offer-home-banner" role="region" aria-label="One-Time Offer">
                  <div className="offer-home-left">
                    <span className="offer-badge-chip"><Gift size={13} /> {homeOffer.badge || "ONE-TIME OFFER"}</span>
                    {homeOffer.discount_text && <span className="offer-discount-chip">{homeOffer.discount_text}</span>}
                    <div>
                      <strong>
                        {homeOffer.title}{" "}
                        {homeOffer.price_inr > 0 && (
                          <span style={{ color: "#0744b8" }}>
                            — ₹{homeOffer.price_inr.toFixed(2)}
                            {homeOffer.original_price_inr ? <s style={{ color: "#64748b", fontWeight: 500, fontSize: 13, marginLeft: 6 }}>₹{homeOffer.original_price_inr.toFixed(2)}</s> : null}
                          </span>
                        )}
                      </strong>
                      <p>{homeOffer.description} · {homeOffer.duration_days || 30} days · One-time claim only!</p>
                    </div>
                  </div>
                  <button type="button" className="primary-btn" onClick={() => openOfferAction(homeOffer)}>
                    Claim Offer <ArrowRight size={15} />
                  </button>
                </section>
              );
            })()}

            <section className="stats stats-4">
              <div className="stat-card">
                <div className="stat-icon"><LayoutGrid size={20} /></div>
                <div>
                  <div className="stat-label">AVAILABLE TOOLS</div>
                  <div className="stat-value">{visibleTools.length.toString().padStart(2, "0")}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon"><History size={20} /></div>
                <div>
                  <div className="stat-label">YOUR SEARCHES</div>
                  <div className="stat-value">{history.length.toString().padStart(2, "0")}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon"><ShieldCheck size={20} /></div>
                <div>
                  <div className="stat-label">PRIVACY MODE</div>
                  <div className="stat-value stat-value-sm">Protected</div>
                </div>
              </div>
              <div className="stat-card stat-card-click" onClick={() => navTo("Store")} role="button" tabIndex={0} onKeyDown={e => { if (e.key === "Enter") navTo("Store"); }}>
                <div className="stat-icon"><Crown size={20} /></div>
                <div>
                  <div className="stat-label">ACTIVE PLAN</div>
                  <div className="stat-value stat-value-sm">{planName}</div>
                </div>
              </div>
            </section>

            <div className="section-head">
              <h3>Quick Tools</h3>
              <button type="button" className="text-link" onClick={() => navTo("All Tools")}>View all ({visibleTools.length}) <ArrowRight size={14} style={{ verticalAlign: "middle" }} /></button>
            </div>
            {visibleTools.length ? (
              <div className="tool-grid">
                {visibleTools.slice(0, 6).map(item => {
                  const Icon = item.icon;
                  const tier = getToolRequiredTier(getDbTool(item.key));
                  const unlocked = canUserAccessToolTier(role, planName, planExpires, tier, planTier);
                  return (
                    <button type="button" className="tool-card" key={item.key} onClick={() => goTool(item.key)}>
                      <div className="tool-card-top">
                        <div className="tool-icon"><Icon size={21} /></div>
                        <span className={"tier-badge " + tier}>
                          {!unlocked && <Lock size={10} />} {TIER_LABEL[tier]}
                        </span>
                      </div>
                      <span className="tool-cat">{item.category}</span>
                      <strong>{item.title}</strong>
                      <small>{item.description}</small>
                      <span className="tool-launch">{unlocked ? <>Launch tool <ArrowRight size={13} /></> : <><Lock size={12} /> Requires {TIER_LABEL[tier]} plan</>}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="panel empty">No tools are enabled yet. Check back soon or contact the administrator.</div>
            )}

            <section className="premium">
              <div>
                <h3><Crown size={17} style={{ verticalAlign: "middle", marginRight: 7, color: "#ffd66b" }} /> CyberX Membership Plans</h3>
                <p>Choose a plan, scan your instant UPI QR code, and auto-activate with UTR verification.</p>
              </div>
              <button type="button" className="primary-btn" onClick={() => navTo("Store")}>Activate Plan</button>
            </section>

            <div className="section-head">
              <h3>Recent Activity</h3>
              <button type="button" className="text-link" onClick={() => navTo("History")}>Full history <ArrowRight size={14} style={{ verticalAlign: "middle" }} /></button>
            </div>
            {history.length ? (
              <div className="tool-list">
                {history.slice(0, 4).map((item, i) => (
                  <button type="button" className="tool-row" key={i} onClick={() => goTool(item.slug, item.query)}>
                    <div className="tool-icon"><Clock3 size={18} /></div>
                    <span>
                      <strong>{resolveHistoryTitle(item)}</strong>
                      <small>{item.query} · {item.date}</small>
                    </span>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="panel empty">Your recent research will appear here after your first lookup.</div>
            )}
          </>
        )}

        {page === "All Tools" && (
          <>
            <div className="tools-toolbar">
              <div className="search-box">
                <Search size={17} />
                <input
                  value={toolSearch}
                  onChange={e => setToolSearch(e.target.value)}
                  placeholder="Search tools by name, category or description…"
                  aria-label="Search tools"
                />
                {toolSearch && (
                  <button type="button" className="search-clear" onClick={() => setToolSearch("")} aria-label="Clear search">
                    <X size={15} />
                  </button>
                )}
              </div>
              <div className="chip-row" role="tablist" aria-label="Filter by category">
                {toolCategories.map(cat => (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={toolCategory === cat}
                    className={"filter-chip " + (toolCategory === cat ? "active" : "")}
                    onClick={() => setToolCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {filteredTools.length ? (
              <div className="tool-grid">
                {filteredTools.map(item => {
                  const Icon = item.icon;
                  const tier = getToolRequiredTier(getDbTool(item.key));
                  const unlocked = canUserAccessToolTier(role, planName, planExpires, tier, planTier);
                  return (
                    <button type="button" className="tool-card" key={item.key} onClick={() => goTool(item.key)}>
                      <div className="tool-card-top">
                        <div className="tool-icon"><Icon size={21} /></div>
                        <span className={"tier-badge " + tier}>
                          {!unlocked && <Lock size={10} />} {TIER_LABEL[tier]}
                        </span>
                      </div>
                      <span className="tool-cat">{item.category}</span>
                      <strong>{item.title}</strong>
                      <small>{item.description}</small>
                      <span className="tool-launch">{unlocked ? <>Open workspace <ArrowRight size={13} /></> : <><Lock size={12} /> Requires {TIER_LABEL[tier]} plan</>}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="panel empty">
                {visibleTools.length ? "No tools match your search or selected category." : "No tools are enabled by the administrator yet."}
              </div>
            )}
            <div className="notice" style={{ marginTop: 18 }}>
              Only tools enabled by the administrator are shown. CyberX does not offer private-person tracking, account intrusion, password discovery, or leaked personal-data searches.
            </div>
          </>
        )}

        {page === "Tool" && (
          <div className="content-panel">
            <div className="page-topline">
              <button type="button" className="back-btn" onClick={() => navTo("All Tools")} aria-label="Back to tools"><ArrowLeft size={19} /></button>
              <div>
                <strong>{selectedTool.title}</strong>
                <div className="notice" style={{ margin: 0 }}>{selectedTool.description}</div>
              </div>
            </div>
            <div className="tool-icon" style={{ width: 58, height: 58, marginTop: 22 }}><PageIcon size={28} /></div>
            <div className="notice tool-meta-bar">
              {role === "admin" ? (
                <span><Crown size={13} /> Admin mode — full access to all tiers</span>
              ) : (() => {
                const reqTier = getToolRequiredTier(getDbTool(tool));
                const ok = canUserAccessToolTier(role, planName, planExpires, reqTier, planTier);
                return (
                  <>
                    <span className={"tier-badge " + reqTier}>{TIER_LABEL[reqTier]} Tool</span>
                    <span>·</span>
                    <span>Your plan: <b>{planName}</b> ({ok ? "Unlocked" : `Upgrade to ${TIER_LABEL[reqTier]}`})</span>
                  </>
                );
              })()}
            </div>
            <label className="field-label">
              {getDbTool(tool)?.input_label || (
                tool === "ip" ? "Enter public IP address" :
                tool === "domain" || tool === "dns" ? "Enter domain name" :
                tool === "email" || tool === "breach" ? "Enter email address" :
                tool === "username" || tool === "social" ? "Enter public username" :
                tool === "image" ? "Enter public image URL" :
                "Enter website URL"
              )}
            </label>
            <div className="form-row">
              <input
                className="field"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={
                  tool === "ip" ? "8.8.8.8" :
                  tool === "domain" || tool === "dns" ? "example.com" :
                  tool === "email" || tool === "breach" ? "name@example.com" :
                  tool === "username" || tool === "social" ? "public_username" :
                  "https://example.com"
                }
                onKeyDown={e => { if (e.key === "Enter") void runTool(); }}
              />
              {query && (
                <button type="button" className="icon-clear-btn" onClick={() => setQuery("")} aria-label="Clear query">
                  <X size={16} />
                </button>
              )}
              <button type="button" className="primary-btn" disabled={busy || !query.trim()} onClick={() => void runTool()}>
                {busy ? <><span className="btn-spinner" /> Checking…</> : <>{tool === "ip" || tool === "dns" ? "Lookup" : tool === "domain" || tool === "url" ? "Analyze" : "Check"} <ArrowRight size={15} /></>}
              </button>
            </div>

            {error && (
              <div className="alert-banner error" role="alert">
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            {lockedTier && (
              <div className="deposit-alert" role="alert">
                <strong><Lock size={16} /> {TIER_LABEL[lockedTier]} Plan Required</strong>
                <p>
                  This tool is available on <b>{TIER_LABEL[lockedTier]}</b> and higher plans.
                  Your current plan is <b>{planName}</b>. Activate a {TIER_LABEL[lockedTier]} plan to unlock it instantly!
                </p>
                <button type="button" className="primary-btn" onClick={() => { setLockedTier(null); navTo("Store"); }}>
                  Upgrade Plan <ArrowRight size={15} />
                </button>
              </div>
            )}

            {needDeposit && (
              <div className="deposit-alert" role="alert">
                <strong><Crown size={16} /> Plan upgrade required</strong>
                <p>Activate a plan to unlock all premium research tools instantly.</p>
                <button type="button" className="primary-btn" onClick={() => navTo("Store")}>
                  View Plans <ArrowRight size={15} />
                </button>
              </div>
            )}

            {result !== null && (
              <section className="api-result-panel" aria-live="polite">
                <div className="api-result-heading">
                  <div>
                    <span className="api-result-kicker">LIVE API RESULT</span>
                    <h3><CheckCircle2 size={19} /> {selectedTool.title} response</h3>
                    <small>
                      {Array.isArray(responsePayload)
                        ? `${responsePayload.length} results`
                        : responsePayload && typeof responsePayload === "object"
                        ? `${Object.keys(responsePayload as Record<string, unknown>).length} data fields`
                        : "Original API response"}
                    </small>
                  </div>
                  <div className="api-result-actions">
                    <button className="secondary-btn" type="button" onClick={() => void copyResultJson()}>
                      {copiedJson ? <><Check size={14} /> Copied!</> : <><Copy size={14} /> Copy JSON</>}
                    </button>
                    <button className="secondary-btn" type="button" onClick={downloadResultJson}>
                      <Download size={14} /> Download
                    </button>
                  </div>
                </div>
                <div className="api-result-grid">
                  {typeof responsePayload === "string" ? (
                    <article className="api-field-card api-single-value">
                      <div className="api-field-label">Response text</div>
                      <pre className="api-text-response">{responsePayload || "The API returned an empty response."}</pre>
                    </article>
                  ) : Array.isArray(responsePayload) ? (
                    responsePayload.length ? responsePayload.map((value, index) => (
                      <article className="api-field-card" key={index}>
                        <div className="api-field-label">Result {index + 1}</div>
                        {value === null || value === undefined ? (
                          <div className="api-field-value api-muted">—</div>
                        ) : typeof value === "object" ? (
                          <pre className="api-nested-value">{JSON.stringify(value, null, 2)}</pre>
                        ) : (
                          <div className="api-field-value">{String(value)}</div>
                        )}
                      </article>
                    )) : (
                      <article className="api-field-card api-single-value">
                        <div className="api-field-value api-muted">The API returned an empty list.</div>
                      </article>
                    )
                  ) : responsePayload && typeof responsePayload === "object" ? (
                    Object.entries(responsePayload as Record<string, unknown>).length ? (
                      Object.entries(responsePayload as Record<string, unknown>).map(([key, value]) => {
                        if (isLinkPairList(value)) {
                          return (
                            <article className="api-field-card api-single-value" key={key}>
                              <div className="api-field-label">{key.replace(/([A-Z])/g, " $1").replace(/[_-]/g, " ")}</div>
                              <div className="result-link-grid">
                                {value.map(([label, url]) => (
                                  <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="result-link-card">
                                    <span>{label}</span>
                                    <ExternalLink size={14} />
                                  </a>
                                ))}
                              </div>
                            </article>
                          );
                        }
                        if (key === "records" && isDnsRecordGroups(value)) {
                          return (
                            <article className="api-field-card api-single-value" key={key}>
                              <div className="api-field-label">DNS Records</div>
                              <div className="dns-groups">
                                {value.map(group => (
                                  <div className="dns-group" key={group.type}>
                                    <div className="dns-type">{group.type}</div>
                                    {group.records.length ? (
                                      <div className="dns-values">
                                        {group.records.map((rec, i) => (
                                          <div className="dns-value" key={i}>
                                            <code>{rec.value}</code>
                                            {rec.ttl !== undefined && <small>TTL {rec.ttl}s</small>}
                                          </div>
                                        ))}
                                      </div>
                                    ) : (
                                      <div className="api-muted" style={{ fontSize: 12 }}>No records found</div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </article>
                          );
                        }
                        return (
                          <article className="api-field-card" key={key}>
                            <div className="api-field-label">{key.replace(/([A-Z])/g, " $1").replace(/[_-]/g, " ")}</div>
                            {value === null || value === undefined ? (
                              <div className="api-field-value api-muted">—</div>
                            ) : typeof value === "object" ? (
                              <pre className="api-nested-value">{JSON.stringify(value, null, 2)}</pre>
                            ) : (
                              <div className="api-field-value">{String(value)}</div>
                            )}
                          </article>
                        );
                      })
                    ) : (
                      <article className="api-field-card api-single-value">
                        <div className="api-field-value api-muted">The API returned an empty object.</div>
                      </article>
                    )
                  ) : (
                    <article className="api-field-card api-single-value">
                      <div className="api-field-label">Response value</div>
                      <div className="api-field-value">{responsePayload === null || responsePayload === undefined ? "No response content" : String(responsePayload)}</div>
                    </article>
                  )}
                </div>
                <details className="api-raw-details">
                  <summary>View raw JSON response</summary>
                  <div className="api-json-toolbar">
                    <small>Original payload · formatted JSON</small>
                    <button className="secondary-btn" type="button" onClick={() => void copyResultJson()}>
                      {copiedJson ? <><Check size={13} /> Copied!</> : <><Copy size={13} /> Copy</>}
                    </button>
                  </div>
                  <pre>{JSON.stringify(result, null, 2)}</pre>
                </details>
              </section>
            )}
            <p className="notice">
              <ShieldCheck size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
              Use only information you are authorized to access. Results may be approximate or incomplete; verify important details with primary sources.
            </p>
          </div>
        )}

        {page === "Notifications" && (
          <div className="content-panel" style={{ maxWidth: "none" }}>
            <div className="section-head" style={{ marginTop: 0 }}>
              <h3><Bell size={18} style={{ verticalAlign: "middle", marginRight: 7 }} />Announcements & Updates</h3>
              <button type="button" className="secondary-btn" onClick={() => void openNotifications()}><RefreshCw size={14} /> Refresh</button>
            </div>
            {noticeError && <div className="alert-banner error"><AlertCircle size={16} /><span>{noticeError}</span></div>}
            {noticeLoading ? (
              <div className="empty"><div className="auth-spinner" /></div>
            ) : announcements.length ? (
              <div className="tool-list">
                {announcements.map((item, i) => (
                  <article className="notice-card" key={i}>
                    <div className="tool-icon"><Bell size={18} /></div>
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.body}</p>
                      <small>{new Date(item.created_at).toLocaleString()}</small>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="empty">No new announcements right now.</div>
            )}
          </div>
        )}

        {page === "Store" && (
          <div className="store-grid">
            <section className="wallet-hero">
              <div>
                <span className="eyebrow welcome-eyebrow">ACTIVE MEMBERSHIP</span>
                <div className="wallet-hero-amount">{planName}</div>
                <p>
                  {planExpires && new Date(planExpires).getTime() > Date.now()
                    ? `Active until ${new Date(planExpires).toLocaleString()} · Wallet bonus: ₹${walletBalance.toFixed(2)}`
                    : `Select a plan below to pay via UPI QR and auto-activate instantly · Wallet bonus: ₹${walletBalance.toFixed(2)}`}
                </p>
              </div>
              <div className="hero-plan-badge">
                <Crown size={18} />
                <span>{planExpires && new Date(planExpires).getTime() > Date.now() ? "ACTIVE PLAN" : "FREE TIER"}</span>
              </div>
            </section>

            {storeShortfall !== null && storeShortfall > 0 && (
              <div className="deposit-alert" role="status">
                <strong><AlertCircle size={16} /> More balance needed (₹{storeShortfall.toFixed(2)} shortfall)</strong>
                <p>Activate a plan below to get instant access to premium tools.</p>
              </div>
            )}

            {offers.length > 0 && (
              <section className="content-panel" id="offers-grid-section" style={{ maxWidth: "none" }}>
                <div className="section-head" style={{ marginTop: 0 }}>
                  <h3><Gift size={18} style={{ verticalAlign: "middle", marginRight: 7, color: "#0b63f6" }} />One-Time Special Offers</h3>
                  <span className="status-pill ok">Use Once Only</span>
                </div>
                <div className="plans-grid">
                  {offers.map(offer => {
                    const claimed = claimedOfferIds.includes(offer.id);
                    const isBusy = qrBusyPlanId === "offer:" + offer.id;
                    const isSelected = activeOrder?.offer_id === offer.id;
                    const tier = inferTierFromPlanName(offer.title, offer.tier || "pro");
                    return (
                      <article
                        id={"offer-card-" + offer.id}
                        className={"plan-card offer-plan-card " + (isSelected ? "selected" : "") + (claimed ? " claimed" : "")}
                        key={offer.id}
                      >
                        <div className="plan-card-head">
                          <span className={"tier-badge " + tier}>{TIER_LABEL[tier]}</span>
                          <span className="offer-badge-chip" style={{ fontSize: 9, padding: "3px 8px" }}>ONE-TIME</span>
                        </div>
                        {offer.discount_text && <span className="offer-discount-chip" style={{ alignSelf: "flex-start" }}>{offer.discount_text}</span>}
                        <h4>{offer.title}</h4>
                        <div className="offer-price-row">
                          <div className="plan-price">₹{Number(offer.price_inr || 0).toFixed(2)}</div>
                          {offer.original_price_inr ? <s className="offer-mrp">₹{Number(offer.original_price_inr).toFixed(2)}</s> : null}
                        </div>
                        <span className="plan-duration" style={{ alignSelf: "flex-start" }}>{offer.duration_days || 30} Days Validity</span>
                        <p>{offer.description}</p>
                        {offer.expires_at && <small className="notice" style={{ marginTop: 0, marginBottom: 8 }}>Valid till {new Date(offer.expires_at).toLocaleDateString()}</small>}
                        <button
                          type="button"
                          className={claimed ? "secondary-btn" : "primary-btn"}
                          style={{ width: "100%", marginTop: "auto" }}
                          disabled={claimed || Boolean(qrBusyPlanId)}
                          onClick={() => void startOfferCheckout(offer.id)}
                        >
                          {claimed ? (
                            <><CheckCircle2 size={15} /> Already Claimed</>
                          ) : isBusy ? (
                            <><span className="btn-spinner" /> Generating QR…</>
                          ) : (
                            <><QrCode size={15} /> {isSelected ? "Regenerate QR" : "Buy Offer"}</>
                          )}
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {verifySuccess && (
              <section className="plan-success-card" role="status">
                <div className="plan-success-icon"><CheckCircle2 size={28} /></div>
                <div>
                  <h3>Plan Activated Successfully!</h3>
                  <p>
                    <strong>{verifySuccess.plan_name}</strong> is now active until{" "}
                    <b>{new Date(verifySuccess.plan_expires_at).toLocaleString()}</b>.
                    {verifySuccess.bonus_added > 0 && <> Bonus <b>₹{verifySuccess.bonus_added.toFixed(2)}</b> added to your wallet.</>}
                  </p>
                  <div className="plan-receipt-meta">
                    <span>Paid: <b>₹{verifySuccess.amount_inr.toFixed(2)}</b></span>
                    <span>UTR: <code>{verifySuccess.utr}</code></span>
                    {verifySuccess.txn_id && <span>Txn ID: <code>{verifySuccess.txn_id}</code></span>}
                    {verifySuccess.payer_name && <span>Payer: <b>{verifySuccess.payer_name}</b></span>}
                  </div>
                </div>
              </section>
            )}

            {qrError && (
              <div className="alert-banner error" role="alert">
                <AlertCircle size={16} />
                <span>{qrError}</span>
              </div>
            )}

            {activeOrder && (
              <section id="qr-checkout-panel" className="qr-checkout-panel" aria-live="polite">
                <div className="qr-checkout-head">
                  <div>
                    <span className="eyebrow">INSTANT UPI AUTO-ACTIVATION</span>
                    <h3><QrCode size={19} /> Pay ₹{activeOrder.amount_inr.toFixed(2)} for {activeOrder.plan_name}</h3>
                    <small>{activeOrder.duration_days} days validity{activeOrder.credits > 0 ? ` · +₹${activeOrder.credits.toFixed(2)} wallet bonus` : ""}</small>
                  </div>
                  <div className={"qr-timer " + (remainingSec <= 60 ? "urgent" : "")}>
                    <Clock3 size={15} />
                    <span>{remainingSec > 0 ? formatCountdown(remainingSec) : "EXPIRED"}</span>
                  </div>
                </div>
                <div className="qr-progress-track">
                  <div
                    className={"qr-progress-fill " + (remainingSec <= 60 ? "urgent" : "")}
                    style={{ width: `${Math.max(0, Math.min(100, (remainingSec / Math.max(1, activeOrder.expiry_minutes * 60)) * 100))}%` }}
                  />
                </div>

                <div className="qr-checkout-body">
                  <div className="qr-image-box">
                    <div className={"qr-frame " + (remainingSec <= 0 ? "expired" : "")}>
                      <img src={activeOrder.qr_data_url} alt={`UPI QR code for ₹${activeOrder.amount_inr.toFixed(2)}`} />
                      {remainingSec <= 0 && (
                        <div className="qr-expired-overlay">
                          <strong>QR Expired</strong>
                          <small>Generate a new QR to pay</small>
                        </div>
                      )}
                    </div>
                    {remainingSec > 0 ? (
                      <a href={activeOrder.upi_uri} className="secondary-btn upi-open-btn">
                        <Smartphone size={15} /> Open in UPI App
                      </a>
                    ) : (
                      <button type="button" className="primary-btn" onClick={() => void (activeOrder.offer_id ? startOfferCheckout(activeOrder.offer_id) : activeOrder.plan_id ? startPlanCheckout(activeOrder.plan_id) : undefined)}>
                        <RefreshCw size={14} /> Generate New QR
                      </button>
                    )}
                    <button type="button" className="text-link" style={{ marginTop: 8 }} onClick={() => { setActiveOrder(null); setVerifyError(""); }}>
                      Cancel checkout
                    </button>
                  </div>

                  <div className="qr-details-box">
                    <div className="qr-copy-card">
                      <div>
                        <small>PAY TO UPI ID</small>
                        <strong className="mono-input">{activeOrder.upi_id}</strong>
                      </div>
                      <button type="button" className="secondary-btn" onClick={() => void copyCheckoutValue("upi", activeOrder.upi_id)}>
                        {copiedField === "upi" ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy</>}
                      </button>
                    </div>
                    <div className="qr-copy-card">
                      <div>
                        <small>EXACT AMOUNT</small>
                        <strong>₹{activeOrder.amount_inr.toFixed(2)}</strong>
                      </div>
                      <button type="button" className="secondary-btn" onClick={() => void copyCheckoutValue("amount", activeOrder.amount_inr.toFixed(2))}>
                        {copiedField === "amount" ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy</>}
                      </button>
                    </div>

                    <div className="qr-verify-box">
                      <label className="field-label" style={{ marginTop: 6 }}>Enter UTR / Transaction ID / Payment ID</label>
                      <input
                        className="field mono-input"
                        value={utrInput}
                        onChange={e => { setUtrInput(e.target.value.replace(/\s+/g, "").slice(0, 100)); setVerifyError(""); setVerifyStatus(""); }}
                        placeholder="e.g. 675211859567 or FMPIB7272329700"
                        maxLength={100}
                        disabled={remainingSec <= 0 || verifyBusy}
                        onKeyDown={e => { if (e.key === "Enter") void verifyPlanPayment(); }}
                      />
                      <button
                        type="button"
                        className="primary-btn qr-verify-btn"
                        disabled={verifyBusy || remainingSec <= 0 || !utrInput.trim()}
                        onClick={() => void verifyPlanPayment()}
                      >
                        {verifyBusy ? <><span className="btn-spinner" /> Verifying Payment…</> : <><ShieldCheck size={16} /> Verify & Activate Plan</>}
                      </button>
                      {verifyError && (
                        <div className={verifyStatus === "already_used" ? "alert-banner warn" : "alert-banner error"} role="alert">
                          <AlertCircle size={16} />
                          <div>
                            <strong style={{ display: "block", marginBottom: 2 }}>
                              {verifyStatus === "already_used" ? "Already Used!" : "Payment Failed!"}
                            </strong>
                            <span>{verifyError}</span>
                          </div>
                        </div>
                      )}
                      <p className="notice" style={{ marginTop: 10, marginBottom: 0 }}>
                        Pay the exact amount shown above, then enter your UTR or Transaction ID. Each UTR / Transaction ID can only be used once and verifies automatically.
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            )}

            <section className="content-panel" id="plans-grid-section" style={{ maxWidth: "none" }}>
              <div className="section-head" style={{ marginTop: 0 }}>
                <h3><Crown size={18} style={{ verticalAlign: "middle", marginRight: 7 }} />Choose a Plan to Activate</h3>
                <button type="button" className="secondary-btn" onClick={() => void loadStoreData()} style={{ padding: "8px 12px", fontSize: 12 }}>
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>
              {plansLoading ? (
                <div className="empty"><div className="auth-spinner" /></div>
              ) : plans.length ? (
                <div className="plans-grid">
                  {plans.map(plan => {
                    const isSelected = activeOrder?.plan_id === plan.id;
                    const isBusy = qrBusyPlanId === plan.id;
                    const tier = inferTierFromPlanName(plan.name, plan.tier);
                    return (
                      <article
                        id={"plan-card-" + plan.id}
                        className={"plan-card " + (isSelected ? "selected" : "") + (plan.is_featured ? " featured" : "")}
                        style={{ cursor: "pointer" }}
                        key={plan.id}
                        onClick={() => { if (!qrBusyPlanId) void startPlanCheckout(plan.id); }}
                      >
                        <div className="plan-card-head">
                          <span className={"tier-badge " + tier}>{TIER_LABEL[tier]}</span>
                          <span className="plan-duration">{plan.duration_days} Days</span>
                        </div>
                        {plan.is_featured && <span className="offer-discount-chip" style={{ alignSelf: "flex-start" }}>★ Most Popular</span>}
                        <h4>{plan.name}</h4>
                        <div className="plan-price">₹{Number(plan.price_inr).toFixed(2)}</div>
                        <p>{plan.description || `Unlocks ${TIER_LABEL[tier]} tools for ${plan.duration_days} days with instant UPI QR verification.`}</p>
                        <button
                          type="button"
                          className="primary-btn"
                          style={{ width: "100%", marginTop: "auto" }}
                          disabled={Boolean(qrBusyPlanId)}
                          onClick={e => { e.stopPropagation(); void startPlanCheckout(plan.id); }}
                        >
                          {isBusy ? <><span className="btn-spinner" /> Generating QR…</> : <><QrCode size={15} /> {isSelected ? "Regenerate QR" : "Activate Plan"}</>}
                        </button>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="empty">No plans are currently available. Please check back soon or ask the administrator to add plans.</div>
              )}
            </section>

            <div className="store-two-col">
              <section className="content-panel" style={{ maxWidth: "none" }}>
                <div className="section-head" style={{ marginTop: 0 }}>
                  <h3><Clock3 size={18} style={{ verticalAlign: "middle", marginRight: 7 }} />My Plan Payments</h3>
                </div>
                {paymentsLoading ? (
                  <div className="empty"><div className="auth-spinner" /></div>
                ) : myPayments.length ? (
                  <div className="ledger-list">
                    {myPayments.map(item => (
                      <div className="ledger-row" key={item.id}>
                        <div className={"ledger-icon " + (item.status === "approved" ? "credit" : "debit")}>
                          <ShieldCheck size={17} />
                        </div>
                        <div className="ledger-main">
                          <strong>{item.user_note || "Plan activation"}</strong>
                          <small>
                            UTR: {item.provider_reference || "—"}
                            {item.txn_id ? ` · ${item.txn_id}` : ""}
                            {` · ${new Date(item.created_at).toLocaleString()}`}
                          </small>
                        </div>
                        <div className="ledger-amount">
                          <span className={item.status === "approved" ? "amt-pos" : ""}>₹{Number(item.amount_inr || 0).toFixed(2)}</span>
                          <small>{item.status}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty">Your verified plan payments will appear here.</div>
                )}
              </section>

              <section className="content-panel" style={{ maxWidth: "none" }}>
                <div className="section-head" style={{ marginTop: 0 }}>
                  <h3><Gift size={18} style={{ verticalAlign: "middle", marginRight: 7 }} />Redeem a Promo Code</h3>
                </div>
                <p className="notice" style={{ marginTop: 0 }}>Have a bonus code from the administrator? Redeem it here for instant wallet credits.</p>
                <label className="field-label">Redeem code</label>
                <div className="form-row">
                  <input
                    className="field mono-input"
                    value={redeemCode}
                    onChange={e => setRedeemCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 32))}
                    placeholder="CYBERX-100"
                    maxLength={32}
                    onKeyDown={e => { if (e.key === "Enter") void submitRedeemCode(); }}
                  />
                  <button type="button" className="primary-btn" disabled={redeemBusy || !redeemCode.trim()} onClick={() => void submitRedeemCode()}>
                    {redeemBusy ? "Redeeming…" : "Redeem"}
                  </button>
                </div>
                {redeemMessage && (
                  <div className={"alert-banner " + (redeemOk ? "success" : "error")}>
                    {redeemOk ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                    <span>{redeemMessage}</span>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {page === "Support" && (
          <div className="store-grid">
            <AiSupportStudio />
            <section className="content-panel" style={{ maxWidth: "none" }}>
              <div className="section-head" style={{ marginTop: 0 }}>
                <h3><CircleHelp size={18} style={{ verticalAlign: "middle", marginRight: 7 }} />Human Admin Support Ticket</h3>
                <span className="status-pill neutral">Optional</span>
              </div>
              <p className="notice" style={{ marginTop: 0 }}>Describe the issue you are facing. Your request is private and only visible to you and the administrator.</p>
              <label className="field-label">Issue subject</label>
              <input className="field" value={supportSubject} onChange={e => setSupportSubject(e.target.value)} placeholder="Example: Tool response error or wallet question" maxLength={120} />
              <label className="field-label">Describe your issue</label>
              <textarea className="field" rows={4} value={supportMessage} onChange={e => setSupportMessage(e.target.value)} placeholder="Explain what happened, including the page or tool involved…" maxLength={5000} />
              <button type="button" className="primary-btn" style={{ marginTop: 14 }} disabled={supportBusy} onClick={() => void submitSupportTicket()}>
                {supportBusy ? "Sending…" : <><Send size={14} /> Send support request</>}
              </button>
              {supportNotice && (
                <div className={"alert-banner " + (supportOk ? "success" : "error")}>
                  {supportOk ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                  <span>{supportNotice}</span>
                </div>
              )}
            </section>

            <section className="content-panel" style={{ maxWidth: "none" }}>
              <div className="section-head" style={{ marginTop: 0 }}>
                <h3>My Support Requests</h3>
                <button type="button" className="secondary-btn" onClick={() => void loadSupportTickets()} style={{ padding: "8px 12px", fontSize: 12 }}>
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>
              {supportLoading ? (
                <div className="empty"><div className="auth-spinner" /></div>
              ) : supportTickets.length ? (
                <div className="ticket-list">
                  {supportTickets.map(ticket => (
                    <article className="ticket-card" key={ticket.id}>
                      <div className="ticket-head">
                        <strong>{ticket.subject}</strong>
                        <span className={"status-pill " + (ticket.status === "closed" ? "neutral" : ticket.status === "in_progress" ? "ok" : "warn")}>
                          {ticket.status.replaceAll("_", " ")}
                        </span>
                      </div>
                      <p className="ticket-body">{ticket.message}</p>
                      <small className="notice" style={{ marginTop: 6 }}>{new Date(ticket.created_at).toLocaleString()}</small>
                      {ticket.admin_reply && (
                        <div className="ticket-reply">
                          <strong><ShieldCheck size={14} /> Administrator reply</strong>
                          <p>{ticket.admin_reply}</p>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty">You have not contacted support yet.</div>
              )}
            </section>
          </div>
        )}

        {page === "History" && (
          <div className="content-panel" style={{ maxWidth: "none" }}>
            <div className="section-head" style={{ marginTop: 0 }}>
              <h3>Search History ({history.length})</h3>
              {history.length > 0 && (
                confirmClearHistory ? (
                  <div className="inline-confirm">
                    <span>Clear all history?</span>
                    <button type="button" className="danger-btn" onClick={() => void clearHistory()}>Yes, clear</button>
                    <button type="button" className="secondary-btn" onClick={() => setConfirmClearHistory(false)}>Cancel</button>
                  </div>
                ) : (
                  <button type="button" className="secondary-btn" onClick={() => setConfirmClearHistory(true)} style={{ padding: "8px 12px", fontSize: 12 }}>
                    <Trash2 size={13} /> Clear history
                  </button>
                )
              )}
            </div>
            {history.length > 0 && (
              <div className="search-box" style={{ marginBottom: 14 }}>
                <Search size={16} />
                <input
                  value={historySearch}
                  onChange={e => setHistorySearch(e.target.value)}
                  placeholder="Filter history by tool or query…"
                />
                {historySearch && (
                  <button type="button" className="search-clear" onClick={() => setHistorySearch("")}><X size={15} /></button>
                )}
              </div>
            )}
            {filteredHistory.length ? (
              <div className="tool-list">
                {filteredHistory.map((item, i) => (
                  <button type="button" className="tool-row" key={i} onClick={() => goTool(item.slug, item.query)}>
                    <div className="tool-icon"><Clock3 size={18} /></div>
                    <span>
                      <strong>{resolveHistoryTitle(item)}</strong>
                      <small>{item.query} · {item.date}</small>
                    </span>
                    <span className="rerun-tag">Run again</span>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="empty">{history.length ? "No history entries match your filter." : "No searches yet. Your activity will show here."}</div>
            )}
          </div>
        )}

        {page === "Profile" && (
          <div className="store-grid">
            <div className="profile-card">
              <div className="profile-avatar">
                {avatarUrl ? <img src={avatarUrl} alt="Profile" /> : <User size={26} />}
              </div>
              <div className="profile-head-meta">
                <strong>{profileName || userEmail?.split("@")[0] || "Guest workspace"}</strong>
                <div className="notice" style={{ margin: "2px 0 0" }}>{userEmail || "Not signed in"}</div>
                <div className="profile-badges">
                  <span className="status-pill ok">{planName}</span>
                  {role === "admin" && <span className="status-pill warn">Administrator</span>}
                </div>
              </div>
              {userEmail && (
                <button type="button" className="secondary-btn profile-logout-btn" onClick={() => void logout()}>
                  <LogOut size={14} /> Logout
                </button>
              )}
            </div>

            {userEmail ? (
              <>
                <div className="stats stats-2">
                  <div className="stat-card">
                    <div className="stat-icon"><Crown size={20} /></div>
                    <div>
                      <div className="stat-label">CURRENT PLAN</div>
                      <div className="stat-value stat-value-sm">{planName}</div>
                      <small className="stat-sub">{planExpires ? "Expires " + new Date(planExpires).toLocaleDateString() : "No expiry"}</small>
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-icon"><Wallet size={20} /></div>
                    <div>
                      <div className="stat-label">WALLET BALANCE</div>
                      <div className="stat-value">₹{walletBalance.toFixed(2)}</div>
                      <small className="stat-sub">Available for paid queries</small>
                    </div>
                  </div>
                </div>

                <section className="content-panel" style={{ maxWidth: "none" }}>
                  <h3 style={{ marginTop: 0 }}><Edit3 size={17} style={{ verticalAlign: "middle", marginRight: 7 }} />Edit Profile</h3>
                  <label className="field-label">Profile photo</label>
                  <input className="field" type="file" accept="image/png,image/jpeg,image/webp" disabled={avatarUploading} onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) void uploadAvatar(file);
                    e.currentTarget.value = "";
                  }} />
                  <div className="profile-form-grid">
                    <div>
                      <label className="field-label">Display name</label>
                      <input className="field" value={profileName} onChange={e => setProfileName(e.target.value)} maxLength={60} />
                    </div>
                    <div>
                      <label className="field-label">Username</label>
                      <input className="field" value={username} onChange={e => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24))} placeholder="your_username" maxLength={24} />
                    </div>
                  </div>
                  <label className="field-label">Bio</label>
                  <textarea className="field" value={profileBio} onChange={e => setProfileBio(e.target.value)} maxLength={240} rows={3} placeholder="Tell us a bit about your research focus…" />
                  <div className="profile-actions">
                    <button type="button" className="primary-btn" disabled={profileSaving || avatarUploading} onClick={() => void saveProfile()}>
                      <Save size={15} /> {profileSaving ? "Saving…" : "Save profile"}
                    </button>
                  </div>
                  {profileMessage && (
                    <div className={"alert-banner " + (profileStatus === "success" ? "success" : "error")}>
                      {profileStatus === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                      <span>{profileMessage}</span>
                    </div>
                  )}
                </section>

                <section className="content-panel" style={{ maxWidth: "none" }}>
                  <h3 style={{ marginTop: 0 }}><Gift size={18} style={{ verticalAlign: "middle", marginRight: 7 }} />Referral Program</h3>
                  <p className="notice" style={{ marginTop: 0 }}>
                    Normal signup: <b>{referralRewards.signup}</b> credits. With your invite link: new member gets <b>{referralRewards.referred}</b> credits and you earn <b>{referralRewards.referrer}</b> credits after email verification.
                  </p>
                  <label className="field-label">Your personal invite link</label>
                  <div className="form-row">
                    <input className="field mono-input" value={referralCode ? referralInviteUrl() : "Generating referral link…"} readOnly />
                    <button type="button" className="secondary-btn" disabled={!referralCode} onClick={() => void copyReferralInvite()}>
                      {referralCopied ? <><Check size={14} /> Copied!</> : <><Copy size={14} /> Copy link</>}
                    </button>
                  </div>
                  <div className="share-row">
                    <button type="button" className="secondary-btn" disabled={!referralCode} onClick={() => void shareReferral("whatsapp")}><MessageCircle size={15} /> WhatsApp</button>
                    <button type="button" className="secondary-btn" disabled={!referralCode} onClick={() => void shareReferral("instagram")}><Instagram size={15} /> Instagram</button>
                    <button type="button" className="secondary-btn" disabled={!referralCode} onClick={() => void shareReferral("facebook")}><Facebook size={15} /> Facebook</button>
                    <button type="button" className="secondary-btn" disabled={!referralCode} onClick={() => void shareReferral("telegram")}><Send size={15} /> Telegram</button>
                  </div>
                  {referralShareMessage && <p className="notice">{referralShareMessage}</p>}
                  <div className="stats stats-2" style={{ marginBottom: 0 }}>
                    <div className="stat-card">
                      <div className="stat-icon"><Users size={18} /></div>
                      <div><div className="stat-label">REFERRALS</div><div className="stat-value">{referralCount}</div></div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-icon"><Coins size={18} /></div>
                      <div><div className="stat-label">CREDITS EARNED</div><div className="stat-value">{referralCredits}</div></div>
                    </div>
                  </div>
                </section>
              </>
            ) : (
              <section className="content-panel" style={{ maxWidth: "none" }}>
                <p className="notice">Sign in or create an account to edit your profile and sync research history.</p>
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="button" className="primary-btn" onClick={() => { setAuthMode("login"); setPage("Login"); }}>Login</button>
                  <button type="button" className="secondary-btn" onClick={() => { setAuthMode("register"); setPage("Register"); }}>Register</button>
                </div>
              </section>
            )}
          </div>
        )}

        {page === "Settings" && (
          <div className="content-panel" style={{ maxWidth: "none" }}>
            <h3 style={{ marginTop: 0 }}><Settings size={18} style={{ verticalAlign: "middle", marginRight: 7 }} />Settings & Privacy</h3>
            <div className="tool-list">
              <div className="tool-row">
                <div className="tool-icon"><ShieldCheck size={19} /></div>
                <span><strong>Privacy-first research</strong><small>Only public technical metadata and curated lookup utilities are enabled.</small></span>
                <span className="status-pill ok">Active</span>
              </div>
              <div className="tool-row">
                <div className="tool-icon"><Database size={19} /></div>
                <span><strong>Cloud sync</strong><small>Signed-in search history and preferences are stored securely in Firebase.</small></span>
                <span className={"status-pill " + (backend ? "ok" : "warn")}>{backend ? "Connected" : "Offline"}</span>
              </div>
              <div className="tool-row">
                <div className="tool-icon"><LockKeyhole size={19} /></div>
                <span><strong>Authentication</strong><small>{backend ? "Persistent session enabled. You stay signed in until you press Logout." : "Firebase is not configured yet."}</small></span>
                <CheckCircle2 size={18} color="#10b981" />
              </div>
            </div>
            <div className="notice">Use the floating palette button in the bottom-right corner to switch between 5 curated colour themes across the entire app and admin console.</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 18 }}>
              <button type="button" className="primary-btn" onClick={() => navTo("Profile")}>Account settings</button>
              <button type="button" className="secondary-btn" onClick={() => navTo("Support")}>Contact support</button>
            </div>
          </div>
        )}
      </main>

      {popupOffer && !claimedOfferIds.includes(popupOffer.id) && page === "Home" && (
        <div className="offer-popup-card" role="dialog" aria-label="New offer notification">
          <div className="offer-popup-top">
            <span className="offer-badge-chip"><Gift size={12} /> {popupOffer.badge || "NEW OFFER"}</span>
            <button type="button" className="offer-popup-close" onClick={dismissPopupOffer} aria-label="Dismiss"><X size={15} /></button>
          </div>
          <h4>{popupOffer.title}</h4>
          {popupOffer.discount_text && <span className="offer-discount-chip">{popupOffer.discount_text}</span>}
          <p>{popupOffer.description}</p>
          <div className="offer-popup-actions">
            <button type="button" className="primary-btn" style={{ flex: 1, padding: "9px 14px", fontSize: 12 }} onClick={() => { dismissPopupOffer(); openOfferAction(popupOffer); }}>
              {popupOffer.cta_label || "Claim Offer"}
            </button>
            <button type="button" className="secondary-btn" style={{ padding: "9px 12px", fontSize: 12 }} onClick={dismissPopupOffer}>Later</button>
          </div>
        </div>
      )}

      <nav className="mobile-nav" aria-label="Primary navigation">
        {[
          { label: "Home", icon: Home },
          { label: "Tools", icon: LayoutGrid },
          { label: "Store", icon: Store },
          { label: "Support", icon: CircleHelp },
          { label: "Profile", icon: User }
        ].map(({ label, icon: Icon }) => (
          <button
            type="button"
            key={label}
            className={(page === label || (label === "Tools" && (page === "All Tools" || page === "Tool")) ? "active" : "")}
            onClick={() => navTo(label === "Tools" ? "All Tools" : label)}
          >
            <Icon />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
