import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { route } from "../lib/asyncRoute";
import { sendError, sendValidationError } from "../lib/apiError";
import { parsePublicUrl, SafeFetchError } from "../lib/safeFetch";
import { requireAuth } from "../middleware/auth";
import { deliver, EVENTS, MAX_INTEGRATIONS, newSecret, sealSecret, SHEETS_SCRIPT } from "../services/responderIntegration.service";
import { PLAN_LIMIT_MESSAGE, responderAccess } from "../services/responderPlan.service";

/** The owner's own programs that hear about what happens in the responder (a Google Sheet, Zapier, Make, their server). */
export const responderIntegrationRouter = Router();

const listing = { id: true, name: true, url: true, events: true, isActive: true, lastStatus: true, lastAt: true, createdAt: true } as const;

/** Only a public https address: the message carries customers' details. */
function checkUrl(url: string): string | null {
  try {
    const parsed = parsePublicUrl(url);
    return parsed.protocol === "https:" ? null : "الرابط يجب أن يبدأ بـ https";
  } catch (err) {
    return err instanceof SafeFetchError && err.code === "ADDRESS_NOT_ALLOWED" ? "لا يمكن إرسال الأحداث إلى هذا الرابط" : "الرابط غير صالح";
  }
}

const eventsSchema = z.array(z.enum(EVENTS)).min(1).max(EVENTS.length);
const createSchema = z.object({ name: z.string().trim().min(1).max(60), url: z.string().trim().min(8).max(500), events: eventsSchema });
const patchSchema = z.object({ name: z.string().trim().min(1).max(60).optional(), url: z.string().trim().min(8).max(500).optional(), events: eventsSchema.optional(), isActive: z.boolean().optional() });

const own = async (userId: string, id: string) => {
  const row = await prisma.responderIntegration.findUnique({ where: { id } });
  return row && row.userId === userId ? row : null;
};

responderIntegrationRouter.get("/integrations", requireAuth, route(async (req, res) => {
  res.json(await prisma.responderIntegration.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: "asc" }, select: listing }));
}));

// The script that turns the messages into rows of a Google Sheet.
responderIntegrationRouter.get("/integrations/sheets-script", requireAuth, route(async (_req, res) => {
  res.json({ script: SHEETS_SCRIPT });
}));

// The signing secret is shown here once and never again.
responderIntegrationRouter.post("/integrations", requireAuth, route(async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const bad = checkUrl(parsed.data.url);
  if (bad) return sendError(res, 400, "BAD_REQUEST", bad);
  const { limits } = await responderAccess(req.user!.id);
  if (limits.integrations !== null && (await prisma.responderIntegration.count({ where: { userId: req.user!.id } })) >= limits.integrations) return sendError(res, 403, "PLAN_LIMIT", PLAN_LIMIT_MESSAGE);
  if ((await prisma.responderIntegration.count({ where: { userId: req.user!.id } })) >= MAX_INTEGRATIONS) return sendError(res, 409, "LIMIT", "وصلت إلى الحد الأقصى من الربط");
  const secret = newSecret();
  const row = await prisma.responderIntegration.create({ data: { ...parsed.data, userId: req.user!.id, secretEnc: sealSecret(secret) }, select: listing });
  res.status(201).json({ ...row, secret });
}));

responderIntegrationRouter.patch("/integrations/:id", requireAuth, route(async (req, res) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const existing = await own(req.user!.id, req.params.id);
  if (!existing) return sendError(res, 404, "NOT_FOUND", "الربط غير موجود");
  if (parsed.data.url) {
    const bad = checkUrl(parsed.data.url);
    if (bad) return sendError(res, 400, "BAD_REQUEST", bad);
  }
  res.json(await prisma.responderIntegration.update({ where: { id: existing.id }, data: parsed.data, select: listing }));
}));

responderIntegrationRouter.delete("/integrations/:id", requireAuth, route(async (req, res) => {
  const existing = await own(req.user!.id, req.params.id);
  if (!existing) return sendError(res, 404, "NOT_FOUND", "الربط غير موجود");
  await prisma.responderIntegration.delete({ where: { id: existing.id } });
  res.json({ id: existing.id });
}));

// One example message, to see that it arrives.
responderIntegrationRouter.post("/integrations/:id/test", requireAuth, route(async (req, res) => {
  const existing = await own(req.user!.id, req.params.id);
  if (!existing) return sendError(res, 404, "NOT_FOUND", "الربط غير موجود");
  const ok = await deliver(existing.id, "test", { name: "Test", phone: "+10000000000", email: "test@example.com", channel: "Dalilacom", message: "This is a test message", answers: [{ question: "Question", answer: "Answer" }] });
  const row = await prisma.responderIntegration.findUnique({ where: { id: existing.id }, select: listing });
  res.json({ ok, integration: row });
}));
