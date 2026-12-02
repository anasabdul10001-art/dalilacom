-- Auto-responder: what is said to someone who mentions the Instagram account in their story.
ALTER TABLE "ResponderSubscription" ADD COLUMN "storyMentionReply" TEXT;
