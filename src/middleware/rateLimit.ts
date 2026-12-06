import rateLimit from "express-rate-limit";
import { sendError } from "../lib/apiError";
import { logSecurityEvent } from "../services/securityEvent.service";

/**
 * Builds a rate limiter whose limit/window are configurable via env vars (never hardcoded —
 * section: Rate Limiting). E.g. name="AUTH_LOGIN" reads AUTH_LOGIN_RATE_LIMIT (max requests)
 * and AUTH_LOGIN_RATE_WINDOW_MINUTES (window size), falling back to the given defaults.
 */
function makeLimiter(name: string, defaultMax: number, defaultWindowMinutes: number) {
  const max = Number(process.env[`${name}_RATE_LIMIT`] ?? defaultMax);
  const windowMs = Number(process.env[`${name}_RATE_WINDOW_MINUTES`] ?? defaultWindowMinutes) * 60 * 1000;
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      logSecurityEvent({ type: "RATE_LIMIT_EXCEEDED", req, metadata: { route: name } }).catch(() => {});
      sendError(res, 429, "RATE_LIMITED", "تجاوز عدد المحاولات الحد المسموح، حاول لاحقًا");
    },
  });
}

export const reverseGeocodeRateLimiter = makeLimiter("GEO_REVERSE", 60, 1);
export const addressSuggestRateLimiter = makeLimiter("GEO_SUGGEST", 30, 1);
export const loginRateLimiter = makeLimiter("AUTH_LOGIN", 10, 15);
export const socialLoginRateLimiter = makeLimiter("AUTH_SOCIAL", 40, 15);
export const registerRateLimiter = makeLimiter("AUTH_REGISTER", 10, 60);
export const forgotPasswordRateLimiter = makeLimiter("AUTH_FORGOT_PASSWORD", 5, 15);
export const resetPasswordRateLimiter = makeLimiter("AUTH_RESET_PASSWORD", 10, 15);
export const verifyEmailRateLimiter = makeLimiter("AUTH_VERIFY_EMAIL", 20, 15);
export const resendVerificationRateLimiter = makeLimiter("AUTH_RESEND_VERIFICATION", 5, 15);
export const widgetRateLimiter = makeLimiter("WIDGET", 90, 1);
// the website asks for the translation of texts left in another language: a page or two a minute per visitor, cached after
export const translateRateLimiter = makeLimiter("TRANSLATE", 40, 1);
export const qrRedeemRateLimiter = makeLimiter("QR_REDEEM", 30, 1);
export const qrVerifyRateLimiter = makeLimiter("QR_VERIFY", 60, 1);
export const routeRateLimiter = makeLimiter("ROUTE", 40, 1);
// The HR system's server calls: generous enough for retries of many payroll runs, tight enough to stop guessing of link codes.
// Invitation codes are secrets: guessing one, or flooding someone with invitations, is slowed down.
export const hrInviteRateLimiter = makeLimiter("HR_INVITE", 30, 15);
