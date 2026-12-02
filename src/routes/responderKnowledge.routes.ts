import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { route } from "../lib/asyncRoute";
import { sendError, sendValidationError } from "../lib/apiError";
import { requireAuth } from "../middleware/auth";
import { fetchPageText, SafeFetchError } from "../lib/safeFetch";
import { MAX_CHARS, MAX_SOURCES } from "../services/responderKnowledge.service";
import { PLAN_LIMIT_MESSAGE, responderAccess } from "../services/responderPlan.service";

/** What the owner taught the AI: typed notes, text files, and the pages of their own website. */
export const responderKnowledgeRouter = Router();

const listing = { id: true, title: true, kind: true, url: true, fetchedAt: true, createdAt: true } as const;
const withSize = <T extends { id: string }>(row: T, content: string) => ({ ...row, length: content.length, preview: content.slice(0, 160) });

const textSchema = z.object({ title: z.string().trim().min(1).max(80), text: z.string().trim().min(1).max(MAX_CHARS) });
const urlSchema = z.object({ url: z.string().trim().min(8).max(500), title: z.string().trim().max(80).optional() });

const own = async (userId: string, id: string) => {
  const row = await prisma.responderKnowledge.findUnique({ where: { id } });
  return row && row.userId === userId ? row : null;
};

/** A page's text for the owner's notes, or the reason it could not be read. */
async function readPage(res: any, url: string) {
  try {
    const page = await fetchPageText(url);
    const text = page.text.slice(0, MAX_CHARS);
    if (text.length < 20) { sendError(res, 422, "EMPTY_PAGE", "لم نجد نصًا في هذه الصفحة"); return null; }
    return { title: page.title, text };
  } catch (err) {
    if (err instanceof SafeFetchError) {
      if (err.code === "BAD_URL") sendError(res, 400, "BAD_REQUEST", "الرابط غير صالح");
      else if (err.code === "ADDRESS_NOT_ALLOWED") sendError(res, 400, "BAD_REQUEST", "لا يمكن قراءة هذا الرابط");
      else if (err.code === "NOT_TEXT") sendError(res, 422, "NOT_TEXT", "هذا الرابط ليس صفحة نصية");
      else sendError(res, 502, "FETCH_FAILED", "تعذّر فتح هذا الرابط");
    } else {
      sendError(res, 502, "FETCH_FAILED", "تعذّر فتح هذا الرابط");
    }
    return null;
  }
}

responderKnowledgeRouter.get("/knowledge", requireAuth, route(async (req, res) => {
  const rows = await prisma.responderKnowledge.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: "asc" }, select: { ...listing, content: true } });
  res.json(rows.map(({ content, ...row }) => withSize(row, content)));
}));

responderKnowledgeRouter.post("/knowledge", requireAuth, route(async (req, res) => {
  const userId = req.user!.id;
  const { limits } = await responderAccess(userId);
  if (limits.knowledge !== null && (await prisma.responderKnowledge.count({ where: { userId } })) >= limits.knowledge) return sendError(res, 403, "PLAN_LIMIT", PLAN_LIMIT_MESSAGE);
  if ((await prisma.responderKnowledge.count({ where: { userId } })) >= MAX_SOURCES) return sendError(res, 409, "LIMIT", "وصلت إلى الحد الأقصى من المصادر");
  if (typeof req.body?.url === "string") {
    const parsed = urlSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    const page = await readPage(res, parsed.data.url);
    if (!page) return;
    const row = await prisma.responderKnowledge.create({
      data: { userId, kind: "URL", url: parsed.data.url, title: (parsed.data.title || page.title || new URL(parsed.data.url).hostname).slice(0, 80), content: page.text, fetchedAt: new Date() },
    });
    return res.status(201).json(withSize({ id: row.id, title: row.title, kind: row.kind, url: row.url, fetchedAt: row.fetchedAt, createdAt: row.createdAt }, row.content));
  }
  const parsed = textSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const row = await prisma.responderKnowledge.create({ data: { userId, kind: "TEXT", title: parsed.data.title, content: parsed.data.text } });
  res.status(201).json(withSize({ id: row.id, title: row.title, kind: row.kind, url: row.url, fetchedAt: row.fetchedAt, createdAt: row.createdAt }, row.content));
}));

// Reads the page again (the owner changed their website).
responderKnowledgeRouter.post("/knowledge/:id/refresh", requireAuth, route(async (req, res) => {
  const row = await own(req.user!.id, req.params.id);
  if (!row) return sendError(res, 404, "NOT_FOUND", "المصدر غير موجود");
  if (row.kind !== "URL" || !row.url) return sendError(res, 400, "BAD_REQUEST", "هذا المصدر ليس رابطًا");
  const page = await readPage(res, row.url);
  if (!page) return;
  const updated = await prisma.responderKnowledge.update({ where: { id: row.id }, data: { content: page.text, fetchedAt: new Date() } });
  res.json(withSize({ id: updated.id, title: updated.title, kind: updated.kind, url: updated.url, fetchedAt: updated.fetchedAt, createdAt: updated.createdAt }, updated.content));
}));

responderKnowledgeRouter.delete("/knowledge/:id", requireAuth, route(async (req, res) => {
  const row = await own(req.user!.id, req.params.id);
  if (!row) return sendError(res, 404, "NOT_FOUND", "المصدر غير موجود");
  await prisma.responderKnowledge.delete({ where: { id: row.id } });
  res.json({ id: row.id });
}));
