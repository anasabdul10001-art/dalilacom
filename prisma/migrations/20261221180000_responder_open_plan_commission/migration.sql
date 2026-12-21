-- Owner 2026-12-21: one paid auto-responder plan ($2/month open, 1,000 AI replies), free plan
-- 100 private replies/month + 3 keyword rules + 5 posts + welcome + no AI, and marketer commission
-- $1 first month / $0.5 renewal (the amounts live in settings; defaults in code).
ALTER TABLE "ResponderSubscription" ADD COLUMN "freeQuotaNoticeAt" TIMESTAMP(3);

-- Turn an existing monthly $2 responder plan into the open plan (keeping its id/subscribers), else create it.
DO $$
DECLARE
  plan_id TEXT;
  credits INT;
BEGIN
  SELECT COALESCE((SELECT (value::text)::int FROM "PlatformSetting" WHERE key = 'creditsPerUsd'), 100) INTO credits;
  SELECT id INTO plan_id FROM "ServicePlan"
   WHERE service = 'RESPONDER_BASIC' AND "durationDays" = 30 AND (name = 'المفتوحة' OR "priceCents" = 200)
   ORDER BY "createdAt" ASC LIMIT 1;
  IF plan_id IS NULL THEN
    plan_id := gen_random_uuid()::text;
    INSERT INTO "ServicePlan" (id, service, name, description, "durationDays", "trialDays", "priceCents", currency, "priceCredits",
      "includesAi", "aiReplyLimit", "maxConnections", "removesBadge", limits, "sortOrder", "isActive", "createdAt", "updatedAt")
    VALUES (plan_id, 'RESPONDER_BASIC', 'المفتوحة', 'ردود قواعد وخاص بلا حد، قواعد ومنشورات بلا حد، و1000 رد ذكاء اصطناعي بالشهر',
      30, 0, 200, 'USD', 2 * credits, true, 1000, NULL, true,
      '{"rules":null,"repliesPerMonth":null,"posts":null,"welcome":true,"flows":null,"broadcasts":true,"widget":true,"team":null,"knowledge":null,"integrations":null,"media":true,"followUps":true,"storyMention":true}'::jsonb,
      10, true, NOW(), NOW());
  ELSE
    UPDATE "ServicePlan" SET name = 'المفتوحة',
      description = 'ردود قواعد وخاص بلا حد، قواعد ومنشورات بلا حد، و1000 رد ذكاء اصطناعي بالشهر',
      "trialDays" = 0, "priceCents" = 200, currency = 'USD', "priceCredits" = 2 * credits,
      "includesAi" = true, "aiReplyLimit" = 1000, "maxConnections" = NULL, "removesBadge" = true,
      limits = '{"rules":null,"repliesPerMonth":null,"posts":null,"welcome":true,"flows":null,"broadcasts":true,"widget":true,"team":null,"knowledge":null,"integrations":null,"media":true,"followUps":true,"storyMention":true}'::jsonb,
      "sortOrder" = 10, "isActive" = true, "discountPercent" = 0, "discountEndsAt" = NULL, "updatedAt" = NOW()
    WHERE id = plan_id;
  END IF;
  -- no other responder price is offered
  UPDATE "ServicePlan" SET "isActive" = false, "updatedAt" = NOW()
   WHERE service IN ('RESPONDER_BASIC', 'RESPONDER_CUSTOMER', 'RESPONDER_MERCHANT') AND id <> plan_id;
  DELETE FROM "PlanFeature" WHERE "planId" = plan_id;
  INSERT INTO "PlanFeature" (id, "planId", text, included, "sortOrder") VALUES
    (gen_random_uuid()::text, plan_id, 'ردود قواعد وردود خاصة بلا حد', true, 0),
    (gen_random_uuid()::text, plan_id, 'قواعد كلمات مفتاحية بلا حد', true, 1),
    (gen_random_uuid()::text, plan_id, 'منشورات بلا حد', true, 2),
    (gen_random_uuid()::text, plan_id, '1000 رد ذكاء اصطناعي بالشهر', true, 3),
    (gen_random_uuid()::text, plan_id, 'رد ترحيبي', true, 4),
    (gen_random_uuid()::text, plan_id, 'بدون سطر دليلكم', true, 5);
END $$;

-- Free plan limits in the stored settings (only when a responder setting row already exists;
-- otherwise the code defaults already carry these numbers).
UPDATE "PlatformSetting"
SET value = jsonb_set(
      jsonb_set(value, '{free,enabled}', 'true'::jsonb, true),
      '{free,limits}',
      COALESCE(value #> '{free,limits}', '{}'::jsonb) || '{"rules":3,"repliesPerMonth":100,"posts":5,"welcome":true,"flows":0,"broadcasts":false,"widget":false,"team":0,"knowledge":0,"integrations":0,"media":false,"followUps":false,"storyMention":false}'::jsonb,
      true),
    "updatedAt" = NOW()
WHERE key = 'responder';
