-- Auto-responder: the AI may look at pictures and listen to voice notes (off until the owner turns it on).
ALTER TABLE "ResponderSubscription" ADD COLUMN "mediaUnderstanding" BOOLEAN NOT NULL DEFAULT false;
