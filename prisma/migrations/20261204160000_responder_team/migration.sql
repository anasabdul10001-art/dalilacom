-- Auto-responder team: a support role for staff, conversations assigned to a staff member, who wrote a reply, automatic assignment.
ALTER TYPE "BusinessStaffRole" ADD VALUE 'SUPPORT';
ALTER TABLE "ResponderContact" ADD COLUMN "assignedStaffId" TEXT;
ALTER TABLE "ResponderContact" ADD COLUMN "assignedAt" TIMESTAMP(3);
CREATE INDEX "ResponderContact_userId_assignedStaffId_idx" ON "ResponderContact"("userId", "assignedStaffId");
ALTER TABLE "ResponderInteraction" ADD COLUMN "staffId" TEXT;
ALTER TABLE "ResponderSubscription" ADD COLUMN "autoAssign" BOOLEAN NOT NULL DEFAULT false;
