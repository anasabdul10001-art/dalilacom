import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { sendError } from "../lib/apiError";

/**
 * A phone with a bad connection may send the same write twice (the first answer got lost, or it was kept on the phone and sent
 * later). The app puts a random id of its own on such a write (`X-Request-Id`); the first time it is done and its answer is kept,
 * and the same id again from the same account gets that same answer back without doing the work a second time.
 */
const ID_FORMAT = /^[A-Za-z0-9-]{8,64}$/;

export async function onceByRequestId(req: Request, res: Response, next: NextFunction) {
  const key = req.header("x-request-id");
  if (req.method !== "POST" || !key || !ID_FORMAT.test(key) || !req.user) return next();
  const userId = req.user.id;
  try {
    await prisma.requestOnce.create({ data: { userId, key } });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) return next(err);
    const done = await prisma.requestOnce.findUnique({ where: { userId_key: { userId, key } } });
    if (done?.status != null) return void res.status(done.status).json(done.body ?? {});
    return sendError(res, 409, "REQUEST_IN_PROGRESS", "This request is already being processed");
  }
  if (Math.random() < 0.02) void prisma.requestOnce.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 14 * 24 * 3600_000) } } }).catch(() => undefined);
  let saved = false;
  const json = res.json.bind(res);
  res.json = (body?: unknown) => {
    if (!saved) {
      saved = true;
      const status = res.statusCode;
      // a server error is not an answer worth keeping: the same id may try again
      const write = status >= 500 ? prisma.requestOnce.deleteMany({ where: { userId, key } }) : prisma.requestOnce.update({ where: { userId_key: { userId, key } }, data: { status, body: (body ?? {}) as Prisma.InputJsonValue } });
      void write.catch(() => undefined);
    }
    return json(body);
  };
  // an answer that was not JSON (or none at all) leaves nothing to replay: free the id again
  res.on("finish", () => { if (!saved) void prisma.requestOnce.deleteMany({ where: { userId, key } }).catch(() => undefined); });
  next();
}
