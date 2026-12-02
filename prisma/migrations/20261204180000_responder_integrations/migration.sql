-- Auto-responder: the owner's own programs that hear about what happens (signed JSON messages).
CREATE TABLE "ResponderIntegration" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "events" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastStatus" TEXT,
    "lastAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResponderIntegration_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ResponderIntegration_userId_idx" ON "ResponderIntegration"("userId");
