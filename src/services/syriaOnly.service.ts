import type { Request } from "express";
import { prisma } from "../prisma";
import { verifyAuthToken } from "../utils/jwt";
import { locateIp } from "./viewerCountry.service";
import type { LocalWallet } from "./settings.service";

/**
 * Syrian money services (Sham Cash, Syriatel Cash, MTN Cash, Bank Al-Sham) exist only for people in Syria. The owner's rule
 * (2026-12-04): someone in Syria sees them; someone outside Syria never sees them anywhere, and cannot save or pick one.
 * Saved records are kept as they are: they are only hidden and ignored outside Syria, never deleted.
 */

/** Checkout and payout methods that are Syrian services (the SellerPaymentProvider values). */
export const SYRIAN_PAYMENT_METHODS = ["BANK_ALSHAM", "SYRIATEL", "MTN"] as const;
export const isSyrianPaymentMethod = (method: string) => (SYRIAN_PAYMENT_METHODS as readonly string[]).includes(method);

const SYRIAN_WALLET_HINT = /SHAM|SYRIATEL|SYRIA|MTN|شام|سيريتل|سيرياتل|سوري|ام تي ان|إم تي إن/i;

/** A top-up account the admin set up that belongs to a Syrian service: by its key, its name, or because it is paid in Syrian pounds. */
export function isSyrianLocalWallet(w: Pick<LocalWallet, "key" | "label" | "currency">): boolean {
  return (w.currency ?? "").toUpperCase() === "SYP" || SYRIAN_WALLET_HINT.test(w.key) || SYRIAN_WALLET_HINT.test(w.label ?? "");
}

const iso2 = (v: unknown): string | null => (typeof v === "string" && /^[A-Za-z]{2}$/.test(v.trim()) ? v.trim().toUpperCase() : null);

/** The country the request comes from: the address lookup first (it cannot be typed by the app), then the edge's header. */
async function connectionCountry(req: Request): Promise<string | null> {
  const fromIp = (await locateIp(req.ip ?? ""))?.code ?? null;
  if (fromIp) return fromIp;
  const edge = iso2(req.headers["cf-ipcountry"]) ?? iso2(req.headers["x-country-code"]);
  return edge && edge !== "XX" && edge !== "T1" ? edge : null;
}

async function accountCountry(req: Request, userId?: string | null): Promise<{ signedIn: boolean; country: string | null }> {
  let id = userId ?? null;
  if (!id) {
    const header = req.headers.authorization;
    if (header?.startsWith("Bearer ")) {
      try {
        id = verifyAuthToken(header.slice(7)).sub;
      } catch {
        id = null;
      }
    }
  }
  if (!id) return { signedIn: false, country: null };
  const user = await prisma.user.findUnique({ where: { id }, select: { countryCode: true } });
  return { signedIn: !!user, country: iso2(user?.countryCode) };
}

/**
 * True only when the person is in Syria, by the strictest rule we can tell: the account's country (when it has one) is Syria
 * AND the connection's country (when it can be told) is Syria, and at least one of the two is known. Anything else is "outside".
 * The country a visitor picks in the app is not used: it is a choice, not a place.
 */
export async function viewerInSyria(req: Request, userId?: string | null): Promise<boolean> {
  const [account, connection] = await Promise.all([accountCountry(req, userId), connectionCountry(req)]);
  if (account.country && account.country !== "SY") return false;
  if (connection && connection !== "SY") return false;
  return account.country === "SY" || connection === "SY";
}

/** Said when someone outside Syria tries to save or use a Syrian money service. */
export const SYRIA_ONLY_MESSAGE = "هذه الوسيلة متاحة داخل سوريا فقط";
