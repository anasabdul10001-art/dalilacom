-- Auto-responder: conversations the owner can take over, a customer list, welcome / away messages.
ALTER TABLE "ResponderSubscription"
  ADD COLUMN "pauseHours" INTEGER NOT NULL DEFAULT 12,
  ADD COLUMN "welcomeMessage" TEXT,
  ADD COLUMN "awayMessage" TEXT,
  ADD COLUMN "workingHours" JSONB,
  ADD COLUMN "timezone" TEXT,
  ADD COLUMN "contactQuestion" TEXT;

ALTER TABLE "ResponderInteraction"
  ADD COLUMN "byOwner" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "greetings" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "ResponderContact" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "conversationRef" TEXT NOT NULL,
  "authorName" TEXT NOT NULL,
  "name" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "note" TEXT NOT NULL DEFAULT '',
  "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "pausedUntil" TIMESTAMP(3),
  "pauseSource" TEXT,
  "welcomedAt" TIMESTAMP(3),
  "awaySentAt" TIMESTAMP(3),
  "askedAt" TIMESTAMP(3),
  "lastCustomerAt" TIMESTAMP(3),
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ResponderContact_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ResponderContact_connectionId_conversationRef_key" ON "ResponderContact"("connectionId", "conversationRef");
CREATE INDEX "ResponderContact_userId_lastMessageAt_idx" ON "ResponderContact"("userId", "lastMessageAt");
ALTER TABLE "ResponderContact" ADD CONSTRAINT "ResponderContact_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "ChannelConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Conversations that already have messages. Someone who wrote before is not welcomed again.
INSERT INTO "ResponderContact" ("id", "userId", "connectionId", "conversationRef", "authorName", "welcomedAt", "lastCustomerAt", "lastMessageAt", "createdAt")
SELECT md5("connectionId" || '|' || "conversationRef"), min("userId"), "connectionId", "conversationRef",
       (array_agg("authorName" ORDER BY "createdAt" DESC))[1], min("createdAt"), max("createdAt"), max("createdAt"), min("createdAt")
FROM "ResponderInteraction"
WHERE "conversationRef" NOT LIKE 'comment:%'
GROUP BY "connectionId", "conversationRef";
