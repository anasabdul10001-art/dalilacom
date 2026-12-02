-- Auto-responder plans: what a plan allows besides its price and AI replies (rules, replies, flows, broadcasts, chat window, team, sources, integrations, media).
ALTER TABLE "ServicePlan" ADD COLUMN "limits" JSONB;
