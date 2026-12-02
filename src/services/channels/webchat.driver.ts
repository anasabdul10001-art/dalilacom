import { prisma } from "../../prisma";
import { ChannelDriverImpl } from "./types";

/**
 * The chat window on the owner's own website. Nothing arrives through a webhook here: the visitor's window posts to
 * /widget-api (see widget.routes.ts), and what the responder or the owner answers is stored for the window to fetch.
 * The conversation reference is "web:<visitor id>".
 */
export const WEBCHAT_PREFIX = "web:";

/** A site's name as it is written in a browser's address: no scheme, no path, no port. */
export function normalizeDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/:?#].*$/, "");
}

/** Does this page address belong to the owner's website (the site itself or one of its subdomains)? */
export function originMatchesDomain(origin: string | undefined, domain: string): boolean {
  if (!origin) return false;
  let host: string;
  try { host = new URL(origin).hostname.toLowerCase(); } catch { return false; }
  const wanted = normalizeDomain(domain);
  return !!wanted && (host === wanted || host.endsWith(`.${wanted}`));
}

export const webchatDriver: ChannelDriverImpl = {
  parseIncoming() {
    return null; // visitors post through /widget-api
  },

  async sendReply(text, conversationRef, ctx, buttons = []) {
    const connection = await prisma.channelConnection.findUnique({ where: { hookToken: ctx.hookToken }, select: { id: true } });
    if (!connection) throw new Error("The chat window is not connected any more");
    await prisma.webchatMessage.create({ data: { connectionId: connection.id, visitorId: conversationRef.slice(WEBCHAT_PREFIX.length), fromVisitor: false, text, buttons } });
  },

  validateCredentials(creds) {
    const domain = normalizeDomain(creds.domain ?? "");
    if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) return "اكتب نطاق موقعك، مثل example.com";
    if ((creds.title ?? "").length > 40) return "عنوان النافذة طويل";
    if ((creds.greeting ?? "").length > 300) return "رسالة الترحيب طويلة";
    return null;
  },

  async register(ctx) {
    return { accountName: normalizeDomain(ctx.credentials.domain ?? "") };
  },
};
