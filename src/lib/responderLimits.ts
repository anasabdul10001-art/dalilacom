/**
 * What an auto-responder plan allows, besides the columns a plan already has (price, days, AI replies, connections, badge).
 * A number is a count; null means no limit. Everything is set by the admin: per plan in the plan's `limits`, and for the free
 * plan in the settings. A plan that never had limits written keeps working as before: nothing is limited.
 */
export interface ResponderLimits {
  /** Replies rules. */
  rules: number | null;
  /** Automatic replies sent per 30 days (null = no limit). Counts every answer the responder sends. */
  repliesPerMonth: number | null;
  /** Multi-step conversations (0 = not included). */
  flows: number | null;
  broadcasts: boolean;
  /** The chat window on the owner's website. */
  widget: boolean;
  /** Reply-team staff (0 = not included). */
  team: number | null;
  /** Notes and pages the AI learns from (0 = not included). */
  knowledge: number | null;
  /** Programs the owner's data is sent to (0 = not included). */
  integrations: number | null;
  /** The AI looks at pictures and listens to voice notes. */
  media: boolean;
  followUps: boolean;
  /** The thank-you to someone who mentions the Instagram account in a story. */
  storyMention: boolean;
}

export const UNLIMITED: ResponderLimits = {
  rules: null, repliesPerMonth: null, flows: null, broadcasts: true, widget: true, team: null, knowledge: null, integrations: null, media: true, followUps: true, storyMention: true,
};

export interface FreeResponderPlan {
  /** Off: an account with no plan gets no answers (as before the free plan existed). */
  enabled: boolean;
  maxConnections: number | null;
  limits: ResponderLimits;
}

export const DEFAULT_FREE_PLAN: FreeResponderPlan = {
  enabled: true,
  maxConnections: 1,
  limits: { rules: 3, repliesPerMonth: 100, flows: 0, broadcasts: false, widget: false, team: 0, knowledge: 0, integrations: 0, media: false, followUps: false, storyMention: false },
};

/** The plans suggested for the launch (2026-12-02), written by the admin's "create the suggested plans" button. */
export const SUGGESTED_PLANS: {
  key: string;
  name: string;
  description: string;
  priceUsd: number;
  includesAi: boolean;
  aiReplyLimit: number;
  maxConnections: number;
  removesBadge: boolean;
  trialDays: number;
  limits: ResponderLimits;
  features: string[];
}[] = [
  {
    key: "basic", name: "الأساسية", description: "ردود ثابتة بلا حد، تعليقات ورسائل، بلا سطر دليلكم", priceUsd: 2, includesAi: false, aiReplyLimit: 0, maxConnections: 1, removesBadge: true, trialDays: 0,
    limits: { rules: null, repliesPerMonth: null, flows: 2, broadcasts: false, widget: false, team: 0, knowledge: 0, integrations: 0, media: false, followUps: true, storyMention: true },
    features: ["صفحة أو حساب واحد", "ردود ثابتة بلا حد", "محادثتان متعددتا الخطوات", "متابعة الزبائن وردود القصص", "بدون سطر دليلكم"],
  },
  {
    key: "smart", name: "الذكية", description: "ذكاء اصطناعي، رسائل جماعية، نافذة موقع، فريق", priceUsd: 5, includesAi: true, aiReplyLimit: 1000, maxConnections: 2, removesBadge: true, trialDays: 0,
    limits: { rules: null, repliesPerMonth: null, flows: 10, broadcasts: true, widget: true, team: 2, knowledge: 3, integrations: 1, media: false, followUps: true, storyMention: true },
    features: ["صفحتان أو حسابان", "حوالي ألف رد ذكي بالشهر", "رسائل جماعية ونافذة محادثة لموقعك", "موظفان للردود", "تعليم الذكاء من 3 مصادر", "ربط برنامج خارجي واحد"],
  },
  {
    key: "business", name: "الأعمال", description: "كل الميزات، 5 صفحات، صور وصوت بالذكاء الاصطناعي", priceUsd: 10, includesAi: true, aiReplyLimit: 3000, maxConnections: 5, removesBadge: true, trialDays: 30,
    limits: { rules: null, repliesPerMonth: null, flows: 10, broadcasts: true, widget: true, team: 5, knowledge: 10, integrations: 5, media: true, followUps: true, storyMention: true },
    features: ["5 صفحات أو حسابات", "حوالي 3000 رد ذكي بالشهر", "قراءة الصور والاستماع للرسائل الصوتية", "5 موظفين للردود", "10 مصادر للذكاء و5 روابط خارجية"],
  },
];
