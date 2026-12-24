export interface IncomingMessage {
  conversationRef: string; // where to send the reply
  authorName: string;
  /** The platform's id for whoever wrote it (Facebook/Instagram comments) — one general private reply per person per post. */
  authorId?: string;
  text: string;
  externalAccountId?: string;
  /** The post a comment was made on (Facebook/Instagram) — lets rules target specific posts. */
  postId?: string;
  /** The platform's id for this message/comment, used to ignore webhook redeliveries. */
  externalId?: string;
  /** A picture, voice note, sticker... with no text: it waits for a person instead of being answered by rules. */
  unsupported?: boolean;
  /** The picture or voice note itself, when the driver can fetch it (only used if the owner lets the AI look at and listen to them). */
  media?: MediaRef;
  /** Instagram: the message answers one of the account's stories ("reply"), or is a story that mentions the account ("mention", no text). */
  story?: "reply" | "mention";
  /** Nothing automatic may be sent for this one (a platform limit was reached): it waits for a person, with this reason. */
  hold?: string;
}

export interface MediaRef {
  kind: "image" | "audio";
  /** What the driver needs to fetch it: a file id, an address or a media id. */
  ref: string;
  mime?: string;
}

/** What [text] holds for a message that has no text of its own. */
export const UNSUPPORTED_TEXT = "[مرفق بلا نص]";
/** What stands for a story that mentions the account (it has no text of its own). */
export const STORY_MENTION_TEXT = "[ذكر في قصة]";
/** What stays in place of a message its author deleted. */
export const DELETED_TEXT = "[رسالة محذوفة]";

export interface PostSummary {
  id: string;
  text: string;
  createdAt?: string;
  url?: string;
  image?: string;
}

export interface ChannelDriverImpl {
  /** Turns a raw webhook request into a message (null = nothing to answer, e.g. an edit or a non-text update). */
  parseIncoming(body: any, headers: Record<string, string | string[] | undefined>, ctx: DriverContext): IncomingMessage | null;
  /** [buttons] are quick-reply suggestions under a direct message; a platform without them ignores them. */
  sendReply(text: string, conversationRef: string, ctx: DriverContext, buttons?: string[]): Promise<void>;
  /** A private message to whoever wrote a comment (Facebook/Instagram allow one, within 7 days of the comment). */
  sendPrivateReply?(text: string, conversationRef: string, ctx: DriverContext): Promise<void>;
  /** Hides a comment from the public. */
  hideComment?(conversationRef: string, ctx: DriverContext): Promise<void>;
  /** Called when a user connects: registers the webhook with the platform where needed. */
  register?(ctx: DriverContext): Promise<{ externalAccountId?: string; accountName?: string }>;
  /** Validates the credentials a user must supply, or returns an error message. */
  validateCredentials(creds: Record<string, string>): string | null;
  /** Recent posts of the connected account, so a rule can be limited to specific ones. */
  listPosts?(ctx: DriverContext): Promise<PostSummary[]>;
  /** Called when a connection is deleted: stops the platform from sending this account's events to us. Best effort. */
  unregister?(ctx: DriverContext): Promise<void>;
  /** The bytes of a picture or voice note this driver reported in [IncomingMessage.media]; null when it cannot be had. */
  fetchMedia?(media: MediaRef, ctx: DriverContext): Promise<{ data: Buffer; mime?: string } | null>;
  /** What the connected account says about itself (about, address, hours, recent posts): the only facts an AI reply may use. */
  describe?(ctx: DriverContext): Promise<string>;
}

export interface DriverContext {
  credentials: Record<string, string>;
  hookToken: string;
  channelConfig: Record<string, any>;
}

export const TEST_MODE = process.env.RESPONDER_TEST_MODE === "1";
