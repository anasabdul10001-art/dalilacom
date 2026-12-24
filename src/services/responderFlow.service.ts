import type { ChannelConnection, ResponderContact, ResponderFlow, ResponderFlowRun, SocialChannel } from "@prisma/client";
import { prisma } from "../prisma";
import { translateText } from "../i18n";
import { detectCustomerLanguage } from "../lib/customerLanguage";
import { notify } from "./notification.service";
import { normalizeText } from "./category.service";
import { isCancelRequest } from "../lib/stopWords";
import { findEmail, findPhone } from "./responderConversation.service";
import { emitIntegrationEvent } from "./responderIntegration.service";

/**
 * Conversations with several steps. The owner writes the questions; the customer is asked them one after the other (buttons
 * for a choice, when there are three or fewer); the answers are kept together and the owner is told when it is complete.
 * A name, a phone number or an email given on the way also fills the customer list. Direct messages only.
 * Nothing here is written by AI: the owner's own words are sent as they are. A run left for a day is dropped.
 */
export type StepKind = "TEXT" | "NAME" | "PHONE" | "EMAIL" | "CHOICE";
export interface FlowStep { question: string; kind: StepKind; options: string[] }
export interface FlowAnswer { question: string; answer: string }

export const MAX_FLOWS = 10;
export const MAX_STEPS = 8;
const RUN_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MAX_TRIES = 2;

type Connection = ChannelConnection & { channel: SocialChannel };
export interface FlowReply { text: string; buttons: string[]; done?: boolean }

export const stepsOf = (flow: Pick<ResponderFlow, "steps">): FlowStep[] => (Array.isArray(flow.steps) ? (flow.steps as unknown as FlowStep[]) : []);

/** The question as it is sent, with the numbered choices when they do not fit as buttons. */
function ask(step: FlowStep): FlowReply {
  if (step.kind !== "CHOICE") return { text: step.question, buttons: [] };
  if (step.options.length <= 3) return { text: step.question, buttons: step.options };
  return { text: [step.question, ...step.options.map((option, i) => `${i + 1}. ${option}`)].join("\n"), buttons: [] };
}

/** The value a step takes from what was written, or null when it is not what the step asks for. */
function readAnswer(step: FlowStep, text: string): string | null {
  const said = text.trim();
  if (!said) return null;
  if (step.kind === "PHONE") return findPhone(said, true);
  if (step.kind === "EMAIL") return findEmail(said);
  if (step.kind === "CHOICE") {
    const n = Number(said);
    if (Number.isInteger(n) && n >= 1 && n <= step.options.length) return step.options[n - 1];
    const wanted = normalizeText(said);
    return step.options.find((option) => normalizeText(option) === wanted) ?? null;
  }
  return said.slice(0, 500);
}

const say = (text: string, language: string | null) => translateText(text, language ?? "ar");

/**
 * Moves the conversation on. Returns what to send, or null when no flow is involved (nothing is active and no flow starts
 * with this message), so the rules answer as usual.
 */
export async function advanceFlow(
  connection: Connection,
  msg: { conversationRef: string; authorName: string; text: string },
  contact: ResponderContact,
  opts: { allowStart: boolean },
): Promise<FlowReply | null> {
  const language = detectCustomerLanguage(msg.text);
  let run = await prisma.responderFlowRun.findFirst({
    where: { connectionId: connection.id, conversationRef: msg.conversationRef, status: "ACTIVE" },
    include: { flow: true },
    orderBy: { startedAt: "desc" },
  });
  if (run && (!run.flow.isActive || Date.now() - run.updatedAt.getTime() > RUN_LIFETIME_MS)) {
    await prisma.responderFlowRun.update({ where: { id: run.id }, data: { status: "CANCELLED", finishedAt: new Date() } });
    run = null;
  }
  if (run) return continueRun(run, msg.text, contact, language, connection.channel.name);
  if (!opts.allowStart) return null;
  return startFlow(connection, msg);
}

async function startFlow(connection: Connection, msg: { conversationRef: string; authorName: string; text: string }): Promise<FlowReply | null> {
  const flows = await prisma.responderFlow.findMany({ where: { userId: connection.userId, isActive: true }, orderBy: { createdAt: "asc" } });
  const said = normalizeText(msg.text);
  const flow = flows.find((f) =>
    (!f.channelId || f.channelId === connection.channelId) &&
    stepsOf(f).length > 0 &&
    f.keywords.some((k) => { const keyword = normalizeText(k); return keyword && said.includes(keyword); }));
  if (!flow) return null;
  await prisma.responderFlowRun.create({ data: { userId: connection.userId, flowId: flow.id, connectionId: connection.id, conversationRef: msg.conversationRef, authorName: msg.authorName } });
  return ask(stepsOf(flow)[0]);
}

async function continueRun(run: ResponderFlowRun & { flow: ResponderFlow }, text: string, contact: ResponderContact, language: string | null, channelName: string): Promise<FlowReply> {
  const steps = stepsOf(run.flow);
  const step = steps[run.stepIndex];
  if (!step) {
    await prisma.responderFlowRun.update({ where: { id: run.id }, data: { status: "CANCELLED", finishedAt: new Date() } });
    return { text: await say("حدث خطأ في هذه المحادثة. اكتب رسالتك من جديد.", language), buttons: [] };
  }
  if (isCancelRequest(text)) {
    await prisma.responderFlowRun.update({ where: { id: run.id }, data: { status: "CANCELLED", finishedAt: new Date() } });
    return { text: await say("تم إلغاء الطلب.", language), buttons: [] };
  }
  let answer = readAnswer(step, text);
  if (answer === null) {
    if (run.attempts + 1 < MAX_TRIES) {
      await prisma.responderFlowRun.update({ where: { id: run.id }, data: { attempts: run.attempts + 1, updatedAt: new Date() } });
      const again = ask(step);
      return { text: `${await say("لم أفهم إجابتك. حاول مرة أخرى.", language)}\n${again.text}`, buttons: again.buttons };
    }
    // asked twice: take what was written rather than trapping the customer (the owner reads the answers anyway)
    answer = text.trim().slice(0, 500);
  }
  const answers = [...((run.answers as unknown as FlowAnswer[]) ?? []), { question: step.question, answer }];
  const next = run.stepIndex + 1;
  if (next < steps.length) {
    await prisma.responderFlowRun.update({ where: { id: run.id }, data: { answers: answers as any, stepIndex: next, attempts: 0, updatedAt: new Date() } });
    return ask(steps[next]);
  }
  await finishRun(run, steps, answers, contact, channelName);
  const done = run.flow.doneMessage.trim() || (await say("شكرًا لك، استلمنا طلبك وسنتواصل معك قريبًا.", language));
  return { text: done, buttons: [], done: true };
}

async function finishRun(run: ResponderFlowRun & { flow: ResponderFlow }, steps: FlowStep[], answers: FlowAnswer[], contact: ResponderContact, channelName: string) {
  await prisma.responderFlowRun.update({ where: { id: run.id }, data: { answers: answers as any, stepIndex: steps.length, status: "DONE", finishedAt: new Date(), updatedAt: new Date() } });
  // what the customer gave about themselves goes to the customer list, never over what the owner already put there
  const fill: Record<string, string> = {};
  steps.forEach((step, i) => {
    const value = answers[i]?.answer;
    if (!value) return;
    if (step.kind === "NAME" && !contact.name) fill.name = value.slice(0, 80);
    if (step.kind === "PHONE" && !contact.phone) fill.phone = value;
    if (step.kind === "EMAIL" && !contact.email) fill.email = value.slice(0, 120);
  });
  if (Object.keys(fill).length) await prisma.responderContact.update({ where: { id: contact.id }, data: fill });
  emitIntegrationEvent(run.userId, "flow.completed", {
    flow: run.flow.name, name: fill.name || contact.name || run.authorName, phone: fill.phone || contact.phone, email: fill.email || contact.email, channel: channelName, answers,
  });
  const body = answers.map((a) => `${a.question}: ${a.answer}`).join("\n");
  await notify({ userId: run.userId, type: "SYSTEM", title: run.flow.name, body: `${run.authorName}\n${body}`.slice(0, 900), data: { kind: "RESPONDER", reason: "flow_done", flowConversationRef: run.conversationRef }, email: false }).catch(() => undefined);
}
