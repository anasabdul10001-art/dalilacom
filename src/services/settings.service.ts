import { prisma } from "../prisma";
import { DEFAULT_FREE_PLAN, type FreeResponderPlan } from "../lib/responderLimits";

// Super-admin-managed settings live in PlatformSetting; these defaults apply until the admin sets them.
/** The owner's bank account that customers pay plans into by transfer. Typed by the owner in the admin panel only. */
export interface BankAccount {
  enabled: boolean;
  bankName: string;
  accountName: string;
  iban: string;
  swift: string;
  /** The currency the account receives (ISO code); empty = the plan's own currency. */
  currency: string;
  instructions: string;
}
export const EMPTY_BANK: BankAccount = { enabled: false, bankName: "", accountName: "", iban: "", swift: "", currency: "", instructions: "" };
/** Bank transfer is offered only when it is switched on and has an account holder and a number to pay into. */
export const bankReady = (b: BankAccount | undefined): b is BankAccount => !!b && b.enabled && !!b.accountName.trim() && !!b.iban.trim();

export interface LocalWallet {
  key: string;
  label: string;
  accountNumber: string;
  instructions?: string;
  /** The currency people pay this account in (ISO code such as SYP, TRY, EUR); missing = USD. */
  currency?: string;
}

/** Advertising space in the store: how long a shop may rent it and for how many credits (the admin sets both). */
export interface AdSettings {
  packages: { days: number; credits: number }[];
  /** The same for the big banners: how long and for how many credits (the admin then contacts the shop to make it). */
  bannerPackages: { days: number; credits: number }[];
  /** True = a paid booking is shown at once; false = the admin approves each one first. */
  autoApprove: boolean;
  /** How long each big banner of the store's front page stays before the next one. */
  bannerSeconds: number;
  /** How long each slide of a section's intro page (accounting, HR, auto-responder) stays before the next one. */
  siteSlideSeconds: number;
}

/** A monthly AI package a shop can buy: a fixed price in wallet credits for a number of uses over some days. */
export interface AiPackage {
  id: string;
  name: string;
  days: number;
  uses: number;
  credits: number;
}
export interface AiModelPrice { provider: string; model: string; inputUsdPerMillion: number | null; outputUsdPerMillion: number | null }

export interface PlatformSettings {
  creditName: string;
  creditsPerUsd: number;
  responder: {
    priceCustomer: number;
    priceMerchant: number;
    periodDays: number;
    trialDays: number;
    monthlyAiReplyLimit: number;
    /** What an account gets with no paid plan and no trial running (the free plan). */
    free: FreeResponderPlan;
  };
  responderBadge: { enabled: boolean; text: string };
  payment: {
    usdtTrc20Address: string;
    localWallets: LocalWallet[];
    /** How many Syrian pounds are one US dollar: used to turn a Sham Cash transfer in pounds into credits (0 = pounds are reviewed by hand). */
    sypPerUsd: number;
    /** How many units of each currency make one US dollar (e.g. { TRY: 34, EUR: 0.92 }); set by the super admin. A currency with no rate is converted by hand. */
    usdRates: Record<string, number>;
    bank: BankAccount;
  };
  /** Merchants' announcements (broadcast.service): what a shop may do when no plan says otherwise. */
  broadcasts: {
    merchantDefaultMonthly: number;
    maxRadiusKm: number;
    merchantMaxAudience: number;
    /** What one announcement costs a shop, in wallet credits, once its plan's included announcements are used (0 = not for sale). */
    pricePerAnnouncement: number;
  };
  ads: AdSettings;
  /**
   * Who is told when the team approves a new discount of a shop (the super admin changes this any time):
   * OFF nobody · CITY the people of the shop's city · CITY_MEMBERS only card holders of that city · MEMBERS every card holder ·
   * FOLLOWERS those who saved the shop · RADIUS everyone within radiusKm of the shop · COUNTRY the shop's whole country · EVERYONE every account.
   * alsoFollowers adds the shop's followers to whatever the mode picks.
   */
  discountNotify: { mode: "OFF" | "CITY" | "CITY_MEMBERS" | "MEMBERS" | "FOLLOWERS" | "RADIUS" | "COUNTRY" | "EVERYONE"; radiusKm: number; alsoFollowers: boolean };
  /** The AI for shops (descriptions from photos, photo editing): free uses per month, then a price in wallet credits. */
  ai: { freePerMonth: number; creditsPerUse: number; packages: AiPackage[] };
  /** Marketplace: free monthly listing count and whether the free tier can include new products. */
  marketplace: { freeListingsPerMonth: number; allowNewProducts: boolean };
  /**
   * The free plans that never end (owner 2026-12-04), for an account with no paid plan. A number is a count (null = no limit).
   * Accounting: operations recorded per calendar month, and whether reading invoices from photos and the export are included.
   * HR: how many employees the company may have.
   */
  freePlans: FreePlans;
  /**
   * Who is asked for the Instagram permissions when linking through Facebook. Admins always are. Before Meta approves them,
   * only the accounts listed here are asked too (the App Review test account); `instagramForAll` opens it to everyone after approval.
   */
  metaReview: { instagramForAll: boolean; instagramEmails: string[] };
/** Admin entered costs for a million input/output tokens; unknown rates are stored as unknown, never guessed. */
  aiModelPrices: AiModelPrice[];

  /**
   * What marketers earn (0 = nothing until the owner sets it). A marketer gets `marketerPercent` of what the people he
   * brought spend and `marketerSignupCredits` for each of them who verifies the account; a marketing manager gets
   * `managerPercent` and `managerSignupCredits` for the people his team brought. A person's own numbers override these.
   */
  referral: { marketerPercent: number; marketerSignupCredits: number; managerPercent: number; managerSignupCredits: number; firstPaymentUsd: number; renewalUsd: number };
}

export interface FreePlans {
  accounting: { enabled: boolean; operationsPerMonth: number | null; invoiceScan: boolean; export: boolean };
  hr: { enabled: boolean; maxEmployees: number | null };
}

export const DEFAULT_FREE_PLANS: FreePlans = {
  accounting: { enabled: true, operationsPerMonth: 50, invoiceScan: false, export: false },
  hr: { enabled: true, maxEmployees: 3 },
};

export const DEFAULT_SETTINGS: PlatformSettings = {
  creditName: "دليلكم كوين",
  creditsPerUsd: 100,
  responder: { priceCustomer: 500, priceMerchant: 1000, periodDays: 30, trialDays: 7, monthlyAiReplyLimit: 500, free: DEFAULT_FREE_PLAN },
  responderBadge: { enabled: true, text: "⚡ بواسطة دليلكم" },
  payment: { usdtTrc20Address: "", localWallets: [], sypPerUsd: 0, usdRates: {}, bank: EMPTY_BANK },
  broadcasts: { merchantDefaultMonthly: 10, maxRadiusKm: 50, merchantMaxAudience: 2000, pricePerAnnouncement: 0 },
  discountNotify: { mode: "CITY", radiusKm: 10, alsoFollowers: true },
  ads: {
    packages: [
      { days: 1, credits: 300 },
      { days: 2, credits: 500 },
      { days: 3, credits: 700 },
      { days: 5, credits: 1000 },
    ],
    bannerPackages: [
      { days: 1, credits: 1500 },
      { days: 3, credits: 3500 },
      { days: 7, credits: 7000 },
    ],
    autoApprove: false,
    bannerSeconds: 5,
    siteSlideSeconds: 11,
  },
  referral: { marketerPercent: 0, marketerSignupCredits: 0, managerPercent: 0, managerSignupCredits: 0, firstPaymentUsd: 1, renewalUsd: 0.5 },
  ai: {
    freePerMonth: 10,
    creditsPerUse: 5,
    packages: [
      { id: "basic", name: "الباقة الأساسية", days: 30, uses: 100, credits: 1500 },
      { id: "pro", name: "الباقة الاحترافية", days: 30, uses: 400, credits: 4000 },
    ],
  },
  marketplace: { freeListingsPerMonth: 10, allowNewProducts: true },
  freePlans: DEFAULT_FREE_PLANS,
  metaReview: { instagramForAll: false, instagramEmails: [] },
aiModelPrices: [],

};

export async function getSettings(): Promise<PlatformSettings> {
  const rows = await prisma.platformSetting.findMany();
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Partial<PlatformSettings>;
  return {
    creditName: stored.creditName ?? DEFAULT_SETTINGS.creditName,
    creditsPerUsd: stored.creditsPerUsd ?? DEFAULT_SETTINGS.creditsPerUsd,
    responder: { ...DEFAULT_SETTINGS.responder, ...(stored.responder ?? {}), free: { ...DEFAULT_FREE_PLAN, ...(stored.responder?.free ?? {}), limits: { ...DEFAULT_FREE_PLAN.limits, ...(stored.responder?.free?.limits ?? {}) } } },
    responderBadge: { ...DEFAULT_SETTINGS.responderBadge, ...(stored.responderBadge ?? {}) },
    payment: { ...DEFAULT_SETTINGS.payment, ...(stored.payment ?? {}), bank: { ...EMPTY_BANK, ...(stored.payment?.bank ?? {}) } },
    broadcasts: { ...DEFAULT_SETTINGS.broadcasts, ...(stored.broadcasts ?? {}) },
    ads: { ...DEFAULT_SETTINGS.ads, ...(stored.ads ?? {}) },
    discountNotify: { ...DEFAULT_SETTINGS.discountNotify, ...(stored.discountNotify ?? {}) },
    ai: { ...DEFAULT_SETTINGS.ai, ...(stored.ai ?? {}) },
    marketplace: { ...DEFAULT_SETTINGS.marketplace, ...(stored.marketplace ?? {}) },
    metaReview: { ...DEFAULT_SETTINGS.metaReview, ...(stored.metaReview ?? {}) },
    freePlans: { accounting: { ...DEFAULT_FREE_PLANS.accounting, ...(stored.freePlans?.accounting ?? {}) }, hr: { ...DEFAULT_FREE_PLANS.hr, ...(stored.freePlans?.hr ?? {}) } },
aiModelPrices: stored.aiModelPrices ?? DEFAULT_SETTINGS.aiModelPrices,

    referral: { ...DEFAULT_SETTINGS.referral, ...(stored.referral ?? {}) },
  };
}

export async function saveSettings(patch: Partial<PlatformSettings>) {
  const current = await getSettings();
  const next: PlatformSettings = {
    creditName: patch.creditName ?? current.creditName,
    creditsPerUsd: patch.creditsPerUsd ?? current.creditsPerUsd,
    responder: { ...current.responder, ...(patch.responder ?? {}), free: { ...current.responder.free, ...(patch.responder?.free ?? {}), limits: { ...current.responder.free.limits, ...(patch.responder?.free?.limits ?? {}) } } },
    responderBadge: { ...current.responderBadge, ...(patch.responderBadge ?? {}) },
    payment: { ...current.payment, ...(patch.payment ?? {}) },
    broadcasts: { ...current.broadcasts, ...(patch.broadcasts ?? {}) },
    ads: { ...current.ads, ...(patch.ads ?? {}) },
    discountNotify: { ...current.discountNotify, ...(patch.discountNotify ?? {}) },
    ai: { ...current.ai, ...(patch.ai ?? {}) },
    marketplace: { ...current.marketplace, ...(patch.marketplace ?? {}) },
    metaReview: { ...current.metaReview, ...(patch.metaReview ?? {}) },
    freePlans: { accounting: { ...current.freePlans.accounting, ...(patch.freePlans?.accounting ?? {}) }, hr: { ...current.freePlans.hr, ...(patch.freePlans?.hr ?? {}) } },
aiModelPrices: patch.aiModelPrices ?? current.aiModelPrices,

    referral: { ...current.referral, ...(patch.referral ?? {}) },
  };
  for (const [key, value] of Object.entries(next)) {
    await prisma.platformSetting.upsert({ where: { key }, update: { value: value as object }, create: { key, value: value as object } });
  }
  return next;
}
