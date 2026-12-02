-- Auto-responder: what the owner taught the AI (typed notes, a text file, or the text of a page of their website).
CREATE TABLE "ResponderKnowledge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "url" TEXT,
    "content" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResponderKnowledge_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ResponderKnowledge_userId_idx" ON "ResponderKnowledge"("userId");
