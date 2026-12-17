-- Auto-responder: comments under a YouTube channel's videos (read by polling: YouTube sends no webhook for comments).
ALTER TYPE "ChannelDriver" ADD VALUE 'YOUTUBE';
-- Comments older than this are never answered (set again when a paused connection is switched back on).
ALTER TABLE "ChannelConnection" ADD COLUMN "pollSince" TIMESTAMP(3);
