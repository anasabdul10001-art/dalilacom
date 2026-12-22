-- Administrative service grants (owner 2026-12-22): one account, one service, special price or free,
-- full features or custom limits, timed or permanent, with who granted it and when.
CREATE TABLE "ServiceGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "service" "ServiceKind" NOT NULL,
    "planId" TEXT,
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "creditsPaid" INTEGER NOT NULL DEFAULT 0,
    "limits" JSONB,
    "maxConnections" INTEGER,
    "aiReplyLimit" INTEGER,
    "permanent" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "grantedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceGrant_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ServiceGrant_userId_service_isActive_idx" ON "ServiceGrant"("userId", "service", "isActive");
CREATE INDEX "ServiceGrant_service_isActive_endsAt_idx" ON "ServiceGrant"("service", "isActive", "endsAt");

ALTER TABLE "ServiceGrant" ADD CONSTRAINT "ServiceGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServiceGrant" ADD CONSTRAINT "ServiceGrant_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ServiceGrant" ADD CONSTRAINT "ServiceGrant_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ServicePlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
