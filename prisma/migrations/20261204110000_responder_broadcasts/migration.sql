-- Auto-responder: one message to many customers, and the customers' opt-out.
ALTER TABLE "ResponderContact" ADD COLUMN "optedOut" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ResponderBroadcast" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "tag" TEXT,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResponderBroadcast_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ResponderBroadcast_userId_createdAt_idx" ON "ResponderBroadcast"("userId", "createdAt");
