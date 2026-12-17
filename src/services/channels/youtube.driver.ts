import { holdComment, latestVideos, myChannel, replyToComment, revokeYoutube } from "../youtubeApi";
import { ChannelDriverImpl, DriverContext } from "./types";

/**
 * Comments under the videos of the owner's YouTube channel. YouTube has no webhook for comments and no private messages:
 * new comments are read every few minutes (youtubePoll.service.ts), and every answer is a public reply.
 * The conversation reference is "comment:<comment id>"; the post id is the video's id.
 */
const auth = (ctx: DriverContext) => ({ refreshToken: ctx.credentials.refreshToken });
const commentId = (ref: string) => ref.replace(/^comment:/, "");

export const youtubeDriver: ChannelDriverImpl = {
  parseIncoming: () => null,
  validateCredentials: () => "تُربط قناة يوتيوب بتسجيل الدخول بحساب غوغل من زر «ربط يوتيوب»",

  async sendReply(text, conversationRef, ctx) {
    await replyToComment(auth(ctx), commentId(conversationRef), text);
  },

  async hideComment(conversationRef, ctx) {
    await holdComment(auth(ctx), commentId(conversationRef));
  },

  async listPosts(ctx) {
    return (await latestVideos(auth(ctx), ctx.credentials.channelId)).map((v) => ({ id: v.id, text: v.title, createdAt: v.publishedAt, url: `https://www.youtube.com/watch?v=${v.id}`, image: v.image }));
  },

  async describe(ctx) {
    const channel = await myChannel(auth(ctx));
    return channel ? [`YouTube channel: ${channel.title}`, channel.description].filter(Boolean).join("\n") : "";
  },

  async unregister(ctx) {
    await revokeYoutube(ctx.credentials.refreshToken);
  },
};
