CREATE TABLE "WalletRenewal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "autoRenew" BOOLEAN NOT NULL DEFAULT true,
    "failedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletRenewal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WalletRenewal_userId_kind_key" ON "WalletRenewal"("userId", "kind");
CREATE INDEX "WalletRenewal_autoRenew_endsAt_idx" ON "WalletRenewal"("autoRenew", "endsAt");
ALTER TABLE "WalletRenewal" ADD CONSTRAINT "WalletRenewal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WalletRenewal" ADD CONSTRAINT "WalletRenewal_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ServicePlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
