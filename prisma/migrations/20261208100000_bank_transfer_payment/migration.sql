-- Plans paid by bank transfer to the owner's account, approved by an admin.
CREATE TABLE "BankTransferPayment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AWAITING',
    "transferNumber" TEXT,
    "payerName" TEXT,
    "receiptMime" TEXT,
    "receipt" BYTEA,
    "adminNote" TEXT,
    "subscriptionId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BankTransferPayment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BankTransferPayment_code_key" ON "BankTransferPayment"("code");
CREATE UNIQUE INDEX "BankTransferPayment_subscriptionId_key" ON "BankTransferPayment"("subscriptionId");
CREATE INDEX "BankTransferPayment_status_submittedAt_idx" ON "BankTransferPayment"("status", "submittedAt");
CREATE INDEX "BankTransferPayment_userId_createdAt_idx" ON "BankTransferPayment"("userId", "createdAt");
ALTER TABLE "BankTransferPayment" ADD CONSTRAINT "BankTransferPayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BankTransferPayment" ADD CONSTRAINT "BankTransferPayment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ServicePlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
