import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { route } from "../lib/asyncRoute";
import { sendError, sendValidationError } from "../lib/apiError";
import { requireAuth } from "../middleware/auth";
import { MAX_FLOWS, MAX_STEPS } from "../services/responderFlow.service";
import { PLAN_LIMIT_MESSAGE, responderAccess } from "../services/responderPlan.service";

/** The owner's multi-step conversations, and the requests customers completed through them. */
export const responderFlowRouter = Router();

const stepSchema = z.object({
  question: z.string().trim().min(1).max(500),
  kind: z.enum(["TEXT", "NAME", "PHONE", "EMAIL", "CHOICE"]).default("TEXT"),
  options: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
}).refine((s) => s.kind !== "CHOICE" || s.options.length >= 2, "اكتب خيارين على الأقل");

const flowSchema = z.object({
  name: z.string().trim().min(1).max(80),
  keywords: z.array(z.string().trim().min(1).max(60)).min(1).max(30),
  steps: z.array(stepSchema).min(1).max(MAX_STEPS),
  doneMessage: z.string().trim().max(900).default(""),
  channelId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().default(true),
});

const own = async (userId: string, id: string) => {
  const flow = await prisma.responderFlow.findUnique({ where: { id } });
  return flow && flow.userId === userId ? flow : null;
};

responderFlowRouter.get("/flows", requireAuth, route(async (req, res) => {
  res.json(await prisma.responderFlow.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: "asc" } }));
}));

responderFlowRouter.post("/flows", requireAuth, route(async (req, res) => {
  const parsed = flowSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const { limits } = await responderAccess(req.user!.id);
  if (limits.flows !== null && (await prisma.responderFlow.count({ where: { userId: req.user!.id } })) >= limits.flows) return sendError(res, 403, "PLAN_LIMIT", PLAN_LIMIT_MESSAGE);
  if ((await prisma.responderFlow.count({ where: { userId: req.user!.id } })) >= MAX_FLOWS) return sendError(res, 409, "LIMIT", "وصلت إلى الحد الأقصى من المحادثات متعددة الخطوات");
  res.status(201).json(await prisma.responderFlow.create({ data: { ...parsed.data, userId: req.user!.id, channelId: parsed.data.channelId ?? null } }));
}));

// Defaults belong to creation only (zod keeps them inside .partial()), so a small edit must not clear anything.
const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  keywords: z.array(z.string().trim().min(1).max(60)).min(1).max(30).optional(),
  steps: z.array(stepSchema).min(1).max(MAX_STEPS).optional(),
  doneMessage: z.string().trim().max(900).optional(),
  channelId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

responderFlowRouter.patch("/flows/:id", requireAuth, route(async (req, res) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const existing = await own(req.user!.id, req.params.id);
  if (!existing) return sendError(res, 404, "NOT_FOUND", "المحادثة غير موجودة");
  res.json(await prisma.responderFlow.update({ where: { id: existing.id }, data: parsed.data }));
}));

responderFlowRouter.delete("/flows/:id", requireAuth, route(async (req, res) => {
  const existing = await own(req.user!.id, req.params.id);
  if (!existing) return sendError(res, 404, "NOT_FOUND", "المحادثة غير موجودة");
  await prisma.responderFlow.delete({ where: { id: existing.id } });
  res.json({ id: existing.id });
}));

// Completed requests, newest first: who, and every question with its answer.
responderFlowRouter.get("/flow-requests", requireAuth, route(async (req, res) => {
  const rows = await prisma.responderFlowRun.findMany({
    where: { userId: req.user!.id, status: "DONE" },
    orderBy: { finishedAt: "desc" },
    take: 50,
    select: { id: true, authorName: true, answers: true, finishedAt: true, flow: { select: { name: true } } },
  });
  res.json(rows.map(({ flow, ...rest }) => ({ ...rest, flow: flow.name })));
}));
