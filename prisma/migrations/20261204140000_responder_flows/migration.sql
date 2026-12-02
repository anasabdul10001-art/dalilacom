-- Auto-responder: conversations with several steps (questions asked one after the other) and the customers' runs through them.
CREATE TABLE "ResponderFlow" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keywords" TEXT[],
    "steps" JSONB NOT NULL,
    "doneMessage" TEXT NOT NULL DEFAULT '',
    "channelId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResponderFlow_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ResponderFlow_userId_idx" ON "ResponderFlow"("userId");

CREATE TABLE "ResponderFlowRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "conversationRef" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "stepIndex" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "answers" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "ResponderFlowRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ResponderFlowRun_connectionId_conversationRef_status_idx" ON "ResponderFlowRun"("connectionId", "conversationRef", "status");
CREATE INDEX "ResponderFlowRun_userId_finishedAt_idx" ON "ResponderFlowRun"("userId", "finishedAt");
ALTER TABLE "ResponderFlowRun" ADD CONSTRAINT "ResponderFlowRun_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "ResponderFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
