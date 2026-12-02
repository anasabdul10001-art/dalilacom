-- Auto-responder: send a link to order a product or book an appointment (both off until the owner turns them on).
ALTER TABLE "ResponderSubscription" ADD COLUMN "orderLinks" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ResponderSubscription" ADD COLUMN "bookingLinks" BOOLEAN NOT NULL DEFAULT false;
