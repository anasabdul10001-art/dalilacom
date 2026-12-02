-- Auto-responder: a chat window for the owner's own website.
ALTER TYPE "ChannelDriver" ADD VALUE 'WEBCHAT';

CREATE TABLE "WebchatMessage" (
    "id" BIGSERIAL NOT NULL,
    "connectionId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "fromVisitor" BOOLEAN NOT NULL,
    "text" TEXT NOT NULL,
    "buttons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WebchatMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WebchatMessage_connectionId_visitorId_id_idx" ON "WebchatMessage"("connectionId", "visitorId", "id");
CREATE INDEX "WebchatMessage_createdAt_idx" ON "WebchatMessage"("createdAt");
ALTER TABLE "WebchatMessage" ADD CONSTRAINT "WebchatMessage_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "ChannelConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
