-- Owner 2026-12-04: the auto-responder plans are bought straight away, with no free trial; the free plan (in the settings) is the way to try it.
UPDATE "ServicePlan" SET "trialDays" = 0 WHERE "service" = 'RESPONDER_BASIC';
