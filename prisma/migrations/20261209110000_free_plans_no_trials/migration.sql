-- Owner 2026-12-04: no free trial months on any plan; every section has a free plan that never ends instead.
UPDATE "ServicePlan" SET "trialDays" = 0 WHERE "trialDays" <> 0;
-- The store's free allowance goes from 3 to 10 products a month (only where the admin never changed it from 3).
UPDATE "PlatformSetting" SET "value" = jsonb_set("value"::jsonb, '{freeListingsPerMonth}', '10'::jsonb) WHERE "key" = 'marketplace' AND ("value"::jsonb ->> 'freeListingsPerMonth') = '3';
