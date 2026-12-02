import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { route } from "../lib/asyncRoute";
import { widgetRateLimiter } from "../middleware/rateLimit";
import { decryptJson } from "../services/crypto.service";
import { handleIncoming } from "../services/responder.service";
import { responderAccess } from "../services/responderPlan.service";
import { originMatchesDomain, WEBCHAT_PREFIX } from "../services/channels/webchat.driver";

/**
 * What the chat window on an owner's website calls (nobody is signed in). The window's key is the connection's token; a call
 * is accepted only from a page of the website the owner named; a visitor reaches only the conversation of the id their own
 * browser made. Everything else about the responder works as for any channel.
 */
export const widgetRouter = Router();

const VISITOR = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_VISITOR_MESSAGES_PER_HOUR = 30;

type Found = { connection: NonNullable<Awaited<ReturnType<typeof findConnection>>>; creds: Record<string, string> };

const findConnection = (key: string) =>
  prisma.channelConnection.findFirst({ where: { hookToken: key, isActive: true, channel: { driver: "WEBCHAT", isEnabled: true } }, include: { channel: true } });

/** The connection for this key when the call comes from the owner's website, else null (the answer has been sent). */
async function admit(req: Request, res: Response): Promise<Found | null> {
  const connection = await findConnection(String(req.params.key));
  const creds = connection ? decryptJson<Record<string, string>>(connection.credentialsEnc) : null;
  const origin = req.header("origin");
  if (!connection || !creds || !originMatchesDomain(origin, creds.domain ?? "") || !(await responderAccess(connection.userId)).limits.widget) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "Not allowed" } });
    return null;
  }
  // this one page may call us; the window sends no cookies
  res.setHeader("Access-Control-Allow-Origin", origin!);
  res.setHeader("Vary", "Origin");
  return { connection, creds };
}

// The browser asks first. The answer is the same for every key (nothing is revealed); the real calls check the origin.
widgetRouter.options("/:key/*", (req, res) => {
  const origin = req.header("origin");
  if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Max-Age", "600");
  res.status(204).end();
});

widgetRouter.get("/:key/config", widgetRateLimiter, route(async (req, res) => {
  const found = await admit(req, res);
  if (!found) return;
  res.json({ title: found.creds.title || "", greeting: found.creds.greeting || "" });
}));

const sendSchema = z.object({ visitor: z.string().regex(VISITOR), name: z.string().trim().max(60).optional(), text: z.string().trim().min(1).max(1000) });

widgetRouter.post("/:key/messages", widgetRateLimiter, route(async (req, res) => {
  const found = await admit(req, res);
  if (!found) return;
  const parsed = sendSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: "BAD_REQUEST", message: "Invalid message" } });
  const { connection } = found;
  const { visitor, text } = parsed.data;
  const recent = await prisma.webchatMessage.count({ where: { connectionId: connection.id, visitorId: visitor, fromVisitor: true, createdAt: { gte: new Date(Date.now() - 3600 * 1000) } } });
  if (recent >= MAX_VISITOR_MESSAGES_PER_HOUR) return res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many messages" } });
  const saved = await prisma.webchatMessage.create({ data: { connectionId: connection.id, visitorId: visitor, fromVisitor: true, text } });
  // the answer is written while the window keeps asking for new messages
  handleIncoming(connection, {
    conversationRef: `${WEBCHAT_PREFIX}${visitor}`,
    authorName: parsed.data.name || `زائر الموقع ${visitor.slice(0, 4)}`,
    text,
    externalId: `w${saved.id}`,
  }).catch((err) => console.warn("A chat window message failed:", err instanceof Error ? err.message : err));
  res.status(202).json({ id: String(saved.id) });
}));

// The messages of one visitor after the last one the window has (ids grow).
widgetRouter.get("/:key/messages", widgetRateLimiter, route(async (req, res) => {
  const found = await admit(req, res);
  if (!found) return;
  const visitor = String(req.query.visitor ?? "");
  if (!VISITOR.test(visitor)) return res.status(400).json({ error: { code: "BAD_REQUEST", message: "Invalid visitor" } });
  const after = /^\d{1,18}$/.test(String(req.query.after ?? "")) ? BigInt(String(req.query.after)) : 0n;
  const rows = await prisma.webchatMessage.findMany({ where: { connectionId: found.connection.id, visitorId: visitor, id: { gt: after } }, orderBy: { id: "asc" }, take: 100 });
  res.json({ messages: rows.map((m) => ({ id: String(m.id), from: m.fromVisitor ? "visitor" : "business", text: m.text, buttons: m.buttons, at: m.createdAt })) });
}));
