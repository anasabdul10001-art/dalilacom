import { prisma } from "../prisma";
import { notify } from "./notification.service";

/**
 * The people who answer a business's customers besides the owner: staff with the SUPPORT role. A conversation can be
 * assigned to one of them (by the owner, by themselves, or automatically to the one with the fewest open ones). Nothing
 * here gives a staff member anything but the conversations: settings, rules, plans and the customer export stay the owner's.
 */
const OPEN_DAYS = 7;

/** The staff members who can take conversations: active, with an account of their own. */
export async function supportStaff(ownerId: string) {
  return prisma.businessStaff.findMany({ where: { ownerId, role: "SUPPORT", status: "ACTIVE", userId: { not: null } }, select: { id: true, name: true, userId: true }, orderBy: { createdAt: "asc" } });
}

/** Who each assigned conversation belongs to, by name (for lists and threads). */
export async function staffNames(ownerId: string, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map();
  const rows = await prisma.businessStaff.findMany({ where: { ownerId, id: { in: wanted } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

async function tellStaff(userId: string | null, ownerId: string, title: string, body: string, conversationRef: string) {
  if (!userId) return;
  await notify({ userId, type: "SYSTEM", title, body: body.slice(0, 200), data: { kind: "RESPONDER", reason: "assigned", ownerId, conversationRef }, email: false }).catch(() => undefined);
}

/** Gives a conversation to a staff member (or to nobody), and tells them. */
export async function assignConversation(ownerId: string, contactId: string, staffId: string | null, who?: { authorName: string; preview?: string }) {
  await prisma.responderContact.update({ where: { id: contactId }, data: { assignedStaffId: staffId, assignedAt: staffId ? new Date() : null } });
  if (!staffId) return;
  const member = await prisma.businessStaff.findFirst({ where: { id: staffId, ownerId, role: "SUPPORT", status: "ACTIVE" }, select: { userId: true } });
  const contact = await prisma.responderContact.findUnique({ where: { id: contactId }, select: { conversationRef: true } });
  await tellStaff(member?.userId ?? null, ownerId, "محادثة أُسندت إليك", `${who?.authorName ?? ""} ${who?.preview ?? ""}`.trim(), contact?.conversationRef ?? "");
}

/** The staff member with the fewest conversations that were active in the last days, or null when there is none. */
async function leastLoaded(ownerId: string): Promise<string | null> {
  const team = await supportStaff(ownerId);
  if (!team.length) return null;
  const since = new Date(Date.now() - OPEN_DAYS * 24 * 3600 * 1000);
  const loads = await prisma.responderContact.groupBy({ by: ["assignedStaffId"], where: { userId: ownerId, assignedStaffId: { in: team.map((t) => t.id) }, lastMessageAt: { gte: since } }, _count: { _all: true } });
  const load = (id: string) => loads.find((l) => l.assignedStaffId === id)?._count._all ?? 0;
  return [...team].sort((a, b) => load(a.id) - load(b.id))[0].id;
}

/**
 * A message needs a person. When it is assigned, that staff member is told; when it is not, it goes to the least loaded one
 * if the owner turned automatic assignment on, and otherwise every staff member who can take it is told.
 */
export async function routeToTeam(ownerId: string, connectionId: string, conversationRef: string, authorName: string, preview: string, autoAssign: boolean) {
  if (conversationRef.startsWith("comment:")) return;
  const contact = await prisma.responderContact.findUnique({ where: { connectionId_conversationRef: { connectionId, conversationRef } }, select: { id: true, assignedStaffId: true } });
  if (!contact) return;
  const title = "رسالة تحتاج ردّك";
  if (contact.assignedStaffId) {
    const member = await prisma.businessStaff.findFirst({ where: { id: contact.assignedStaffId, ownerId, status: "ACTIVE" }, select: { userId: true } });
    return tellStaff(member?.userId ?? null, ownerId, title, `${authorName}: ${preview}`, conversationRef);
  }
  if (autoAssign) {
    const staffId = await leastLoaded(ownerId);
    if (staffId) return assignConversation(ownerId, contact.id, staffId, { authorName, preview });
  }
  for (const member of (await supportStaff(ownerId)).slice(0, 10)) await tellStaff(member.userId, ownerId, title, `${authorName}: ${preview}`, conversationRef);
}
