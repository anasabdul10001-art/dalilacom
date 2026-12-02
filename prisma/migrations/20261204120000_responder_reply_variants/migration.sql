-- Auto-responder: other wordings of a rule's fixed reply, one chosen at random each time.
ALTER TABLE "ResponderRule" ADD COLUMN "replyVariants" TEXT[] DEFAULT ARRAY[]::TEXT[];
