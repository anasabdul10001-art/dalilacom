-- Auto-responder: private reply to commenters, quick-reply buttons, rule scope, hidden comments, connections per plan.
ALTER TABLE "ServicePlan" ADD COLUMN "maxConnections" INTEGER;
ALTER TABLE "ResponderSubscription" ADD COLUMN "hideWords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ResponderRule" ADD COLUMN "appliesTo" TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE "ResponderRule" ADD COLUMN "privateReply" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ResponderRule" ADD COLUMN "buttons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ResponderInteraction" ADD COLUMN "privateReply" TEXT;
