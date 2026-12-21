/**
 * What an auto-responder plan allows, besides the columns a plan already has (price, days, AI replies, connections, badge).
 * A number is a count; null means no limit. Everything is set by the admin: per plan in the plan's `limits`, and for the free
 * plan in the settings. A plan that never had limits written keeps working as before: nothing is limited.
 */
export interface ResponderLimits {
  /** Replies rules. */
  rules: number | null;
  /** Private replies sent per calendar month (null = no limit). Public comment replies do not count. */
  repliesPerMonth: number | null;
  /** Distinct posts keyword rules may be limited to (null = no limit). */
  posts: number | null;
  /** The welcome reply to a new customer. */
  welcome: boolean;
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
  rules: null, repliesPerMonth: null, posts: null, welcome: true, flows: null, broadcasts: true, widget: true, team: null, knowledge: null, integrations: null, media: true, followUps: true, storyMention: true,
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
  limits: { rules: 3, repliesPerMonth: 100, posts: 5, welcome: true, flows: 0, broadcasts: false, widget: false, team: 0, knowledge: 0, integrations: 0, media: false, followUps: false, storyMention: false },
};

/** The one paid auto-responder plan (owner 2026-12-21): $2/month, everything open, 1,000 AI replies a month. No other responder price is offered. */
export const RESPONDER_OPEN_PLAN = {
  key: "open", name: "المفتوحة", description: "ردود قواعد وخاص بلا حد، قواعد ومنشورات بلا حد، و1000 رد ذكاء اصطناعي بالشهر", priceUsd: 2,
  includesAi: true, aiReplyLimit: 1000, maxConnections: null as number | null, removesBadge: true, trialDays: 0,
  limits: UNLIMITED,
  features: ["ردود قواعد وردود خاصة بلا حد", "قواعد كلمات مفتاحية بلا حد", "منشورات بلا حد", "1000 رد ذكاء اصطناعي بالشهر", "رد ترحيبي", "بدون سطر دليلكم"],
};
export const SUGGESTED_PLANS = [RESPONDER_OPEN_PLAN];
