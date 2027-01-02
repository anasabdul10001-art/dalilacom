import { Router } from "express";
import { z } from "zod";
import { route } from "../lib/asyncRoute";
import { requireAuth } from "../middleware/auth";
import { sendError, sendValidationError } from "../lib/apiError";
import {
  cancelScheduledPost, createScheduledPost, listScheduledPosts, publishNow, ScheduledPostError,
} from "../services/scheduledPost.service";

export const scheduledPostRouter = Router();

const createSchema = z.object({
  connectionId: z.string().min(1),
  mediaUrl: z.string().url().optional(),
  mediaType: z.enum(["VIDEO", "IMAGE", "TEXT"]),
  caption: z.string().max(5000).optional(),
  scheduledAt: z.string().datetime(),
});

function handle(res: any, err: unknown) {
  if (err instanceof ScheduledPostError) return sendError(res, err.status, err.code, err.message);
  throw err;
}

scheduledPostRouter.get("/", requireAuth, route(async (req, res) => {
  res.json({ posts: await listScheduledPosts(req.user!.id) });
}));

scheduledPostRouter.post("/", requireAuth, route(async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  try {
    const post = await createScheduledPost(req.user!.id, {
      ...parsed.data, scheduledAt: new Date(parsed.data.scheduledAt),
    });
    res.status(201).json({ post });
  } catch (err) { handle(res, err); }
}));

scheduledPostRouter.delete("/:id", requireAuth, route(async (req, res) => {
  try { res.json({ post: await cancelScheduledPost(req.user!.id, req.params.id) }); }
  catch (err) { handle(res, err); }
}));

scheduledPostRouter.post("/:id/publish-now", requireAuth, route(async (req, res) => {
  try { res.json({ post: await publishNow(req.user!.id, req.params.id) }); }
  catch (err) { handle(res, err); }
}));
