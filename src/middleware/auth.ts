import { NextFunction, Request, Response } from "express";
import { Role } from "@prisma/client";
import { verifyAuthToken } from "../utils/jwt";
import { prisma } from "../prisma";
import { sendError } from "../lib/apiError";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: { id: string; role: Role };
    }
  }
}

/** What a business marketer may reach: the shop's discounts and its announcements (no ads, no money). */
function marketerMayUse(method: string, path: string): boolean {
  return /^\/merchant\/discounts(\/[^/]+)?$/.test(path) || /^\/broadcasts(\/preview)?$/.test(path) && ["GET", "POST"].includes(method.toUpperCase());
}

/** What a business support staff member may reach: the owner's direct conversations and the inbox (no settings, no export, no deleting). */
function supportMayUse(method: string, path: string): boolean {
  const m = method.toUpperCase();
  if (m === "GET") return /^\/responder\/(conversations|team|inbox)$/.test(path) || /^\/responder\/conversations\/(?!export\.csv$)[^/]+$/.test(path);
  if (m === "POST") return /^\/responder\/conversations\/[^/]+\/(send|pause|assign)$/.test(path) || /^\/responder\/inbox\/[^/]+\/send$/.test(path);
  if (m === "PATCH") return /^\/responder\/conversations\/[^/]+$/.test(path);
  return false;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return sendError(res, 401, "AUTH_MISSING_TOKEN", "Missing bearer token");
  }
  try {
    const payload = verifyAuthToken(header.slice("Bearer ".length));
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, tokenVersion: true, isDisabled: true },
    });
    // tokenVersion mismatch means the user logged out (or reset their password) since this
    // token was issued — reject it even though the JWT signature itself is still valid.
    if (!user || user.tokenVersion !== payload.tokenVersion) {
      return sendError(res, 401, "AUTH_TOKEN_REVOKED", "Token has been revoked, please log in again");
    }
    // A disabled account must lose access immediately, even mid-session on an otherwise-valid token.
    if (user.isDisabled) {
      return sendError(res, 403, "ACCOUNT_DISABLED", "This account has been disabled");
    }
    req.user = { id: user.id, role: user.role };
    // a business marketer works on the owner's offers and announcements, and on nothing else
    const owner = req.headers["x-business-owner"];
    const path = req.originalUrl.split("?")[0];
    const staffRole = typeof owner === "string" && owner && owner !== user.id ? (marketerMayUse(req.method, path) ? "MARKETER" : supportMayUse(req.method, path) ? "SUPPORT" : null) : null;
    if (staffRole) {
      const staff = await prisma.businessStaff.findFirst({ where: { ownerId: owner as string, userId: user.id, role: staffRole, status: "ACTIVE" } });
      const boss = staff ? await prisma.user.findUnique({ where: { id: owner as string }, select: { id: true, role: true, isDisabled: true } }) : null;
      if (!staff || !boss || boss.isDisabled) return sendError(res, 403, "FORBIDDEN", "ليست لديك صلاحية على هذا النشاط");
      req.user = { id: boss.id, role: boss.role };
      req.staffActor = { staff, userId: user.id };
    }
    next();
  } catch {
    return sendError(res, 401, "AUTH_INVALID_TOKEN", "Invalid or expired token");
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return sendError(res, 403, "FORBIDDEN", "Forbidden");
    }
    next();
  };
}
