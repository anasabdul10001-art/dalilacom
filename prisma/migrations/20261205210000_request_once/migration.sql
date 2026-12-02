-- Writes done once per request id made up by the app, so a resend (bad connection, or kept on the phone) does not do the work twice.
CREATE TABLE "RequestOnce" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "status" INTEGER,
    "body" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RequestOnce_pkey" PRIMARY KEY ("userId","key")
);
CREATE INDEX "RequestOnce_createdAt_idx" ON "RequestOnce"("createdAt");
