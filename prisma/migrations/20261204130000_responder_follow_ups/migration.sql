-- Auto-responder: one follow-up for a customer who does not answer (off until the owner turns it on).
ALTER TABLE "ResponderSubscription" ADD COLUMN "followUpEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ResponderSubscription" ADD COLUMN "followUpHours" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "ResponderSubscription" ADD COLUMN "followUpMessage" TEXT;
ALTER TABLE "ResponderContact" ADD COLUMN "followUpAt" TIMESTAMP(3);
