-- The owner may let the AI read their own Dalilacom shop page. Off for everyone until they turn it on.
ALTER TABLE "ResponderSubscription" ADD COLUMN "storeFacts" BOOLEAN NOT NULL DEFAULT false;
