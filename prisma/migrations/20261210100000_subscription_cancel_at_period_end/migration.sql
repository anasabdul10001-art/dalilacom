-- The customer stopped the automatic renewal: the plan stays on until the paid period ends.
ALTER TABLE "PlatformSubscription" ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false;
