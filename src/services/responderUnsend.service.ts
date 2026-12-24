import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { DELETED_TEXT, STORY_MENTION_TEXT, UNSUPPORTED_TEXT } from "./channels/types";
import { waitForAnswer } from "./responder.service";
import { findEmail, findPhone } from "./responderConversation.service";

/**
 * A customer deleted ("unsent") a direct message. Meta requires that what they took back is no longer kept or shown:
 * the text goes from the conversation, from the owner's notifications and from what was read out of it (phone, email,
 * answers in a multi-step conversation). What the business itself answered stays.
 */

// A deletion can arrive before (or in the same delivery as) the message: that message is then not answered or kept at all.
const deletedFirst = new Map<string, number>();
const DELETED_TTL = 60 * 60 * 1000;
const keyOf = (accountId: string, externalId: string) => `${accountId}\n${externalId}`;

export const wasDeleted = (accountId: string, externalId: string | undefined): boolean =>
  !!externalId && Date.now() - (deletedFirst.get(keyOf(accountId, externalId)) ?? 0) < DELETED_TTL;

export async function forgetDeletedMessage(deletion: { accountId: string; externalId: string }) {
  const now = Date.now();
  if (deletedFirst.size > 5000) for (const [key, at] of deletedFirst) if (now - at > DELETED_TTL) deletedFirst.delete(key);
  deletedFirst.set(keyOf(deletion.accountId, deletion.externalId), now);

  // Also for an account whose link is switched off now: what it stored earlier is taken back all the same.
  const connections = await prisma.channelConnection.findMany({
    where: { externalAccountId: deletion.accountId, channel: { driver: { in: ["FACEBOOK", "INSTAGRAM"] } } },
    select: { id: true },
  });
  for (const connection of connections) {
    await waitForAnswer(connection.id, deletion.externalId); // being answered right now: its row is written at the end
    const row = await prisma.responderInteraction.findUnique({
      where: { connectionId_externalId: { connectionId: connection.id, externalId: deletion.externalId } },
    });
    if (!row || row.byOwner || row.message === DELETED_TEXT) continue;
    const waiting = row.status === "NEEDS_REVIEW" || row.status === "FAILED";
    await prisma.responderInteraction.update({
      where: { id: row.id },
      data: { message: DELETED_TEXT, reason: "message_deleted", noMatchingRule: false, ...(waiting ? { status: "SKIPPED" } : {}) },
    });
    const text = row.message.replace(/^↩️ /, "").trim();
    if (text && text !== UNSUPPORTED_TEXT && text !== STORY_MENTION_TEXT) await forgetWhatItSaid(row, text);
  }
}

async function forgetWhatItSaid(row: { connectionId: string; conversationRef: string; authorName: string; createdAt: Date }, text: string) {
  const { connectionId, conversationRef } = row;
  const phone = findPhone(text, true);
  const email = findEmail(text);
  const contact = await prisma.responderContact.findUnique({ where: { connectionId_conversationRef: { connectionId, conversationRef } } });
  if (contact) {
    const data: Prisma.ResponderContactUpdateInput = {
      ...(phone && contact.phone === phone ? { phone: null } : {}),
      ...(email && contact.email === email ? { email: null } : {}),
      ...(contact.name === text ? { name: null } : {}),
    };
    if (Object.keys(data).length) await prisma.responderContact.update({ where: { id: contact.id }, data });
  }

  const runs = await prisma.responderFlowRun.findMany({ where: { connectionId, conversationRef, updatedAt: { gte: row.createdAt } } });
  for (const run of runs) {
    const answers = (run.answers as unknown as { question: string; answer: string }[]) ?? [];
    const said = (answer: string) => answer === text || (!!phone && answer === phone) || (!!email && answer === email);
    if (!answers.some((a) => said(a.answer))) continue;
    await prisma.responderFlowRun.update({ where: { id: run.id }, data: { answers: answers.map((a) => (said(a.answer) ? { ...a, answer: DELETED_TEXT } : a)) } });
  }

  // The owner's and the staff's notifications quote the start of the message ("name: text"), or an answer per line.
  const quoted = `: ${text.slice(0, 90)}`;
  const notices = await prisma.notification.findMany({
    where: {
      type: "SYSTEM", createdAt: { gte: new Date(row.createdAt.getTime() - 60 * 1000) }, body: { contains: quoted },
      OR: [{ data: { path: ["conversationRef"], equals: conversationRef } }, { data: { path: ["flowConversationRef"], equals: conversationRef } }],
    },
    select: { id: true, body: true },
  });
  const clean = (part: string) => (part.endsWith(quoted) ? `${part.slice(0, -quoted.length)}: ${DELETED_TEXT}` : part);
  for (const notice of notices) {
    const body = notice.body!.endsWith(quoted) ? clean(notice.body!) : notice.body!.split("\n").map(clean).join("\n");
    await prisma.notification.update({ where: { id: notice.id }, data: { body } });
  }
}
