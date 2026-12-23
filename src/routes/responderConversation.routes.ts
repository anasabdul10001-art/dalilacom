import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../prisma";
import { route } from "../lib/asyncRoute";
import { sendError, sendValidationError } from "../lib/apiError";
import { requireAuth } from "../middleware/auth";
import { getSubscription, sendThroughConnection } from "../services/responder.service";
import { PLAN_LIMIT_MESSAGE, responderAccess } from "../services/responderPlan.service";
import { assignConversation, staffNames, supportStaff } from "../services/responderTeam.service";
import { MAX_BROADCASTS_PER_DAY, previewBroadcast, sendBroadcast } from "../services/responderBroadcast.service";
import { isPaused, messageFor, PAUSE_FOREVER, pauseAfterOwnerWrote, replyWindowEnds, settleWaiting } from "../services/responderConversation.service";
import { resolveLanguage } from "../lib/languages";
import { translateText } from "../i18n";

/**
 * The owner's side of the direct conversations: read one whole, write in it, silence the responder in it, and keep what
 * is known about the person (the customer list). Everything is scoped to the signed-in account.
 */
export const responderConversationRouter = Router();

const withChannel = { connection: { include: { channel: true } } } satisfies Prisma.ResponderContactInclude;
type Contact = Prisma.ResponderContactGetPayload<{ include: typeof withChannel }>;

/** "Website visitor 1a2b": the name the server gives someone who left none. */
const visitorName = (name: string | null, lang: string) => (name && /^زائر الموقع /.test(name) ? translateText(name, lang) : name);

const view = (c: Contact, lang: string) => {
  const windowEnds = replyWindowEnds(c.connection.channel.driver, c.lastCustomerAt);
  return {
    id: c.id,
    channel: translateText(c.connection.channel.name, lang),
    driver: c.connection.channel.driver,
    authorName: visitorName(c.authorName, lang),
    name: c.name,
    phone: c.phone,
    email: c.email,
    note: c.note,
    tags: c.tags,
    paused: isPaused(c),
    pausedUntil: isPaused(c) && c.pausedUntil!.getTime() < PAUSE_FOREVER.getTime() ? c.pausedUntil : null,
    canReply: !windowEnds || windowEnds.getTime() > Date.now(),
    lastCustomerAt: c.lastCustomerAt,
    lastMessageAt: c.lastMessageAt,
    assignedStaffId: c.assignedStaffId,
  };
};

const own = (userId: string, id: string) => prisma.responderContact.findFirst({ where: { id, userId }, include: withChannel });
const notFound = (res: any) => sendError(res, 404, "NOT_FOUND", "المحادثة غير موجودة");

const listQuery = z.object({ q: z.string().trim().max(80).optional(), tag: z.string().trim().max(40).optional(), assigned: z.string().trim().max(40).optional() });

responderConversationRouter.get("/conversations", requireAuth, route(async (req, res) => {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const { q, tag, assigned } = parsed.data;
  const userId = req.user!.id;
  const contains = q ? { contains: q, mode: "insensitive" as const } : undefined;
  const where: Prisma.ResponderContactWhereInput = {
    userId,
    ...(tag ? { tags: { has: tag } } : {}),
    // "none" = nobody has it; anything else is a staff member's id
    ...(assigned === "none" ? { assignedStaffId: null } : assigned ? { assignedStaffId: assigned } : {}),
    ...(contains ? { OR: [{ authorName: contains }, { name: contains }, { phone: contains }, { email: contains }] } : {}),
  };
  const [contacts, waiting, tagRows] = await Promise.all([
    prisma.responderContact.findMany({ where, include: withChannel, orderBy: { lastMessageAt: "desc" }, take: 100 }),
    prisma.responderInteraction.groupBy({ by: ["connectionId", "conversationRef"], where: { userId, status: { in: ["NEEDS_REVIEW", "FAILED"] } }, _count: { _all: true } }),
    prisma.responderContact.findMany({ where: { userId, NOT: { tags: { equals: [] } } }, select: { tags: true }, take: 2000 }),
  ]);
  const last = contacts.length
    ? await prisma.responderInteraction.findMany({
        where: { userId, OR: contacts.map((c) => ({ connectionId: c.connectionId, conversationRef: c.conversationRef })) },
        orderBy: { createdAt: "desc" },
        distinct: ["connectionId", "conversationRef"],
        select: { connectionId: true, conversationRef: true, message: true, reply: true, byOwner: true },
      })
    : [];
  const same = (a: { connectionId: string; conversationRef: string }, b: { connectionId: string; conversationRef: string }) => a.connectionId === b.connectionId && a.conversationRef === b.conversationRef;
  const names = await staffNames(userId, contacts.map((c) => c.assignedStaffId));
  res.json({
    tags: [...new Set(tagRows.flatMap((r) => r.tags))].sort(),
    conversations: contacts.map((c) => {
      const row = last.find((i) => same(i, c));
      return {
        ...view(c, resolveLanguage(req)),
        assignedName: c.assignedStaffId ? names.get(c.assignedStaffId) ?? null : null,
        preview: (row ? (row.byOwner ? row.reply ?? "" : messageFor(row.message, resolveLanguage(req))) : "").slice(0, 120),
        waiting: waiting.find((w) => same(w, c))?._count._all ?? 0,
      };
    }),
  });
}));

// The customer list as a file. Registered before "/conversations/:id".
responderConversationRouter.get("/conversations/export.csv", requireAuth, route(async (req, res) => {
  const contacts = await prisma.responderContact.findMany({ where: { userId: req.user!.id }, include: withChannel, orderBy: { lastMessageAt: "desc" }, take: 10000 });
  // A cell a spreadsheet would run as a formula gets a quote in front; a plain phone number is left as it is.
  const cell = (value: unknown) => {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text) && !/^\+\d+$/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const rows = [
    ["name", "platform_name", "phone", "email", "tags", "note", "channel", "last_message_at"],
    ...contacts.map((c) => [c.name, c.authorName, c.phone, c.email, c.tags.join(", "), c.note, c.connection.channel.name, c.lastMessageAt.toISOString()]),
  ];
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", 'attachment; filename="customers.csv"');
  res.send("﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n")); // the mark tells Excel it is UTF-8
}));

responderConversationRouter.get("/conversations/:id", requireAuth, route(async (req, res) => {
  const contact = await own(req.user!.id, req.params.id);
  if (!contact) return notFound(res);
  const messages = await prisma.responderInteraction.findMany({
    where: { connectionId: contact.connectionId, conversationRef: contact.conversationRef },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, message: true, reply: true, status: true, reason: true, byOwner: true, staffId: true, greetings: true, createdAt: true },
  });
  const names = await staffNames(req.user!.id, [contact.assignedStaffId, ...messages.map((m) => m.staffId)]);
  res.json({
    ...view(contact, resolveLanguage(req)),
    assignedName: contact.assignedStaffId ? names.get(contact.assignedStaffId) ?? null : null,
    messages: messages.reverse().map(({ staffId, ...m }) => ({ ...m, message: messageFor(m.message, resolveLanguage(req)), staffName: staffId ? names.get(staffId) ?? null : null })),
  });
}));

const replySchema = z.object({ reply: z.string().trim().min(1).max(2000) });

responderConversationRouter.post("/conversations/:id/send", requireAuth, route(async (req, res) => {
  const parsed = replySchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const userId = req.user!.id;
  const contact = await own(userId, req.params.id);
  if (!contact) return notFound(res);
  const sub = await getSubscription(userId);
  if (!sub.enabled) return sendError(res, 403, "FORBIDDEN", "المجيب الآلي متوقف من إعداداتك");
  if (!(await responderAccess(userId)).allowed) return sendError(res, 403, "BASIC_PLAN_REQUIRED", "يجب أن تكون لديك خطة فعّالة لترد على الرسائل");
  if (!view(contact, resolveLanguage(req)).canReply) return sendError(res, 409, "REPLY_WINDOW_CLOSED", "مرّ أكثر من 24 ساعة على آخر رسالة من هذا الزبون، ولا تسمح المنصة بالإرسال قبل أن يكتب من جديد");
  try {
    await sendThroughConnection(contact.connection, parsed.data.reply, contact.conversationRef);
  } catch (err) {
    return sendError(res, 502, "SEND_FAILED", err instanceof Error ? err.message : "تعذّر الإرسال");
  }
  await settleWaiting(contact.connectionId, contact.conversationRef);
  await prisma.responderInteraction.create({
    data: { userId, connectionId: contact.connectionId, conversationRef: contact.conversationRef, authorName: contact.authorName, message: "", reply: parsed.data.reply, status: "SENT", byOwner: true, staffId: req.staffActor?.staff.id ?? null },
  });
  await prisma.responderContact.update({ where: { id: contact.id }, data: { lastMessageAt: new Date() } });
  await pauseAfterOwnerWrote(contact, sub.pauseHours, "REPLY");
  res.status(201).json(view((await own(userId, contact.id))!, resolveLanguage(req)));
}));

// hours: how long the responder stays quiet; null = until resumed; 0 = resume now.
const pauseSchema = z.object({ hours: z.number().int().min(0).max(720).nullable() });

responderConversationRouter.post("/conversations/:id/pause", requireAuth, route(async (req, res) => {
  const parsed = pauseSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const contact = await own(req.user!.id, req.params.id);
  if (!contact) return notFound(res);
  const { hours } = parsed.data;
  const pausedUntil = hours === null ? PAUSE_FOREVER : hours === 0 ? null : new Date(Date.now() + hours * 60 * 60 * 1000);
  await prisma.responderContact.update({ where: { id: contact.id }, data: { pausedUntil, pauseSource: pausedUntil ? "OWNER" : null } });
  res.json(view((await own(req.user!.id, contact.id))!, resolveLanguage(req)));
}));

const optional = (max: number) => z.string().trim().max(max).nullable().transform((v) => v || null);
const detailsSchema = z.object({
  name: optional(80),
  phone: z.string().trim().max(20).regex(/^$|^\+?[0-9 ()-]{5,}$/, "رقم الهاتف غير صالح").nullable().transform((v) => v || null),
  email: z.union([z.string().trim().email().max(120), z.literal("")]).nullable().transform((v) => v || null),
  note: z.string().trim().max(1000),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).transform((tags) => [...new Set(tags)]),
}).partial();

responderConversationRouter.patch("/conversations/:id", requireAuth, route(async (req, res) => {
  const parsed = detailsSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const contact = await own(req.user!.id, req.params.id);
  if (!contact) return notFound(res);
  await prisma.responderContact.update({ where: { id: contact.id }, data: parsed.data });
  res.json(view((await own(req.user!.id, contact.id))!, resolveLanguage(req)));
}));

// Removes the person and everything recorded from this conversation (a customer may ask to be erased).
responderConversationRouter.delete("/conversations/:id", requireAuth, route(async (req, res) => {
  const contact = await own(req.user!.id, req.params.id);
  if (!contact) return notFound(res);
  await prisma.$transaction([
    prisma.responderInteraction.deleteMany({ where: { connectionId: contact.connectionId, conversationRef: contact.conversationRef } }),
    prisma.responderContact.delete({ where: { id: contact.id } }),
  ]);
  res.json({ deleted: true });
}));

/* ---------------- one message to many customers ---------------- */

const broadcastQuery = z.object({ tag: z.string().trim().max(40).optional() });
const broadcastSchema = z.object({ text: z.string().trim().min(1).max(1000), tag: z.string().trim().max(40).optional() });

// What was sent before, and how many people a message would reach now (for the chosen tag).
responderConversationRouter.get("/broadcasts", requireAuth, route(async (req, res) => {
  const parsed = broadcastQuery.safeParse(req.query);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const [history, preview] = await Promise.all([
    prisma.responderBroadcast.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: "desc" }, take: 20 }),
    previewBroadcast(req.user!.id, parsed.data.tag),
  ]);
  res.json({ history, ...preview, perDay: MAX_BROADCASTS_PER_DAY });
}));

responderConversationRouter.post("/broadcasts", requireAuth, route(async (req, res) => {
  const parsed = broadcastSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const userId = req.user!.id;
  const access = await responderAccess(userId);
  if (!access.allowed) return sendError(res, 403, "BASIC_PLAN_REQUIRED", "يجب أن تكون لديك خطة فعّالة لترسل رسالة جماعية");
  if (!access.limits.broadcasts) return sendError(res, 403, "PLAN_LIMIT", PLAN_LIMIT_MESSAGE);
  const result = await sendBroadcast(userId, parsed.data.text, parsed.data.tag);
  if ("error" in result) {
    if (result.error === "DISABLED") return sendError(res, 403, "FORBIDDEN", "المجيب الآلي متوقف من إعداداتك");
    if (result.error === "LIMIT") return sendError(res, 429, "BROADCAST_LIMIT", "يمكنك إرسال 3 رسائل جماعية كل 24 ساعة");
    return sendError(res, 409, "NO_RECIPIENTS", "لا يوجد زبائن يمكن إرسال الرسالة إليهم الآن");
  }
  res.status(201).json(result);
}));

/* ---------------- the team: who answers besides the owner ---------------- */

// The staff members who can take conversations (and, for a staff member, which one is them).
responderConversationRouter.get("/team", requireAuth, route(async (req, res) => {
  const team = await supportStaff(req.user!.id);
  const open = await prisma.responderContact.groupBy({ by: ["assignedStaffId"], where: { userId: req.user!.id, assignedStaffId: { not: null } }, _count: { _all: true } });
  res.json({
    me: req.staffActor?.staff.id ?? null,
    isOwner: !req.staffActor,
    staff: team.map((m) => ({ id: m.id, name: m.name, assigned: open.find((o) => o.assignedStaffId === m.id)?._count._all ?? 0 })),
  });
}));

// null = nobody. The owner gives it to any staff member; a staff member only takes it for themselves or lets it go.
responderConversationRouter.post("/conversations/:id/assign", requireAuth, route(async (req, res) => {
  const parsed = z.object({ staffId: z.string().uuid().nullable() }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const userId = req.user!.id;
  const contact = await own(userId, req.params.id);
  if (!contact) return notFound(res);
  const target = parsed.data.staffId;
  if (req.staffActor) {
    const me = req.staffActor.staff.id;
    if (target !== null && target !== me) return sendError(res, 403, "FORBIDDEN", "دورك لا يسمح لك بهذه العملية");
    if (target === null && contact.assignedStaffId && contact.assignedStaffId !== me) return sendError(res, 403, "FORBIDDEN", "دورك لا يسمح لك بهذه العملية");
  } else if (target && !(await supportStaff(userId)).some((m) => m.id === target)) {
    return sendError(res, 400, "BAD_REQUEST", "الموظف غير موجود");
  }
  // a staff member taking one for themselves does not need telling
  if (req.staffActor && target) await prisma.responderContact.update({ where: { id: contact.id }, data: { assignedStaffId: target, assignedAt: new Date() } });
  else await assignConversation(userId, contact.id, target, { authorName: contact.name || contact.authorName });
  res.json(view((await own(userId, contact.id))!, resolveLanguage(req)));
}));

