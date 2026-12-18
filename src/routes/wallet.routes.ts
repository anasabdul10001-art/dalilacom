import { route } from "../lib/asyncRoute";
import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { ApiError, sendError, sendValidationError } from "../lib/apiError";
import { publicBankAccount } from "../services/bankTransfer.service";
import { paypalTakes } from "../services/paypalOrder.service";
import { bankAsWallet, BANK, MAX_USD, MIN_USD, startOnlineTopup } from "../services/walletTopup.service";
import { requireAuth } from "../middleware/auth";
import { getSettings } from "../services/settings.service";
import { isSyrianLocalWallet, SYRIA_ONLY_MESSAGE, viewerInSyria } from "../services/syriaOnly.service";
import { adjustBalance, creditsForAmount, creditsForShamCash, usdRateFor, normalizeReference, SHAM_CASH, shamCashConfigured, verifyShamCashTransfer, verifyUsdtTransfer } from "../services/wallet.service";
import { resolveLanguage } from "../lib/languages";
import { translateText } from "../i18n";
import { translateReasons } from "../services/contentTranslation.service";

/** Said when a transaction number was already submitted (by anyone): a number is accepted once. */
const DUPLICATE_TOPUP = "هذا الطلب موجود سابقًا — رقم العملية مستخدم من قبل";

export const walletRouter = Router();

/** Public: how many wallet units make one US dollar, so every screen can show prices and balances in USD (the unit itself is never shown). */
walletRouter.get("/rate", route(async (_req, res) => {
  res.json({ creditsPerUsd: (await getSettings()).creditsPerUsd });
}));

walletRouter.get("/", requireAuth, route(async (req, res) => {
  const settings = await getSettings();
  const wallet = await prisma.wallet.findUnique({ where: { userId: req.user!.id } });
  const transactions = await prisma.walletTransaction.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  res.json({ balance: wallet?.balance ?? 0, creditName: settings.creditName, transactions });
}));

// How the user can pay: the platform's USDT address and local wallet accounts, exactly as the super admin set them.
// Syrian accounts (Sham Cash, Syriatel Cash, ...) are listed only to someone in Syria (see syriaOnly.service).
walletRouter.get("/methods", requireAuth, route(async (req, res) => {
  const s = await getSettings();
  const inSyria = await viewerInSyria(req, req.user!.id);
  const bank = await publicBankAccount();
  const localWallets = s.payment.localWallets.filter((w) => inSyria || !isSyrianLocalWallet(w));
  // the owner's bank account is one more place to send money to: the team confirms it like the other transfers
  if (bank && !localWallets.some((w) => w.key === BANK)) localWallets.push(bankAsWallet(bank));
  res.json({
    // paid online and added to the balance at once
    online: { card: !!process.env.STRIPE_SECRET_KEY && !!process.env.PUBLIC_APP_URL, paypal: paypalTakes("USD") && !!process.env.PUBLIC_APP_URL, minUsd: MIN_USD, maxUsd: MAX_USD },
    creditName: s.creditName,
    creditsPerUsd: s.creditsPerUsd,
    usdtTrc20Address: s.payment.usdtTrc20Address || null,
    // auto: the transfer is checked and credited at once; currency: what people pay this account in; usdRate: units of it per dollar (0 = the team converts by hand)
    localWallets: (await translateReasons(resolveLanguage(req), localWallets, ["label"])).map((w) => ({ ...w, currency: (w.currency || "USD").toUpperCase(), usdRate: usdRateFor(w.currency, s.payment), auto: w.key === SHAM_CASH && shamCashConfigured() })),
    sypPerUsd: inSyria ? s.payment.sypPerUsd : 0,
  });
}));

const topUpSchema = z.object({
  method: z.string().min(2),
  reference: z.string().trim().min(4).max(128),
  amountClaimed: z.number().positive().optional(),
});

walletRouter.post("/topups", requireAuth, route(async (req, res) => {
  const parsed = topUpSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const { method, reference, amountClaimed } = parsed.data;
  const userId = req.user!.id;
  const settings = await getSettings();

  try {
    if (method === "USDT_TRC20") {
      const address = settings.payment.usdtTrc20Address;
      if (!address) return sendError(res, 503, "SERVICE_UNAVAILABLE", "الشحن بـ USDT غير مفعّل حاليًا");
      if (!/^[0-9a-fA-F]{64}$/.test(reference)) {
        return sendError(res, 400, "BAD_REQUEST", "يجب أن يكون رقم العملية (txid) من 64 خانة");
      }
      const check = await verifyUsdtTransfer(reference.toLowerCase(), address);
      if (!check.ok) {
        return check.reason === "NOT_FOUND"
          ? sendError(res, 404, "NOT_FOUND", "لم نجد هذا التحويل إلى عنوان المنصة — تأكد من الـ txid أو انتظر قليلًا حتى يتأكد في الشبكة")
          : sendError(res, 502, "BAD_GATEWAY", "تعذّر الاتصال بالشبكة للتحقق، جرّب بعد قليل");
      }
      const credits = Math.floor(check.usdAmount * settings.creditsPerUsd);
      if (credits <= 0) return sendError(res, 400, "BAD_REQUEST", "المبلغ صغير جدًا");

      const request = await prisma.$transaction(async (tx) => {
        const created = await tx.topUpRequest.create({
          data: {
            userId,
            method,
            reference: reference.toLowerCase(),
            amountClaimed: check.usdAmount,
            currency: "USD",
            amountCredits: credits,
            status: "APPROVED",
            verifiedBy: "AUTO",
          },
        });
        await adjustBalance(tx, userId, credits, "TOPUP", `usdt:${created.reference}`);
        return created;
      });
      return res.status(201).json(request);
    }

    const bank = method === BANK ? await publicBankAccount() : null;
    if (bank && !settings.payment.localWallets.some((w) => w.key === BANK)) settings.payment.localWallets = [...settings.payment.localWallets, bankAsWallet(bank)];

    if (!settings.payment.localWallets.some((w) => w.key === method)) {
      return sendError(res, 400, "BAD_REQUEST", "طريقة دفع غير معروفة");
    }
    if (isSyrianLocalWallet(settings.payment.localWallets.find((w) => w.key === method)!) && !(await viewerInSyria(req, userId))) {
      return sendError(res, 403, "SYRIA_ONLY", SYRIA_ONLY_MESSAGE);
    }
    if (!amountClaimed) return sendError(res, 400, "BAD_REQUEST", "أدخل المبلغ الذي دفعته");
    const walletCurrency = (settings.payment.localWallets.find((w) => w.key === method)?.currency || "USD").toUpperCase();

    // A transaction number is taken once, whatever the way it was written and whichever method it came with: asking again is refused.
    const number = normalizeReference(reference);
    if (await prisma.topUpRequest.findFirst({ where: { OR: [{ reference: number }, { reference }] }, select: { id: true } })) {
      return sendError(res, 409, "CONFLICT", DUPLICATE_TOPUP);
    }

    if (method === SHAM_CASH && shamCashConfigured()) {
      const check = await verifyShamCashTransfer(number);
      if (!check.ok && check.reason === "NOT_FOUND") {
        // not taken: the transfer may simply not be visible yet, so the same number can be tried again
        return sendError(res, 404, "NOT_FOUND", "لم نجد هذه الحوالة على حسابنا في شام كاش — تأكد من الرقم أو جرّب بعد دقيقة");
      }
      const credits = check.ok
        ? creditsForShamCash(check.amount, check.currency, settings.creditsPerUsd, settings.payment.sypPerUsd) ?? creditsForAmount(check.amount, check.currency, settings)
        : null;
      const amountMatches = check.ok && check.amount !== undefined && Math.abs(check.amount - amountClaimed) <= Math.max(0.01, check.amount * 0.01);
      if (check.ok && credits && credits > 0 && amountMatches) {
        const approved = await prisma.$transaction(async (tx) => {
          const created = await tx.topUpRequest.create({
            data: { userId, method, reference: number, amountClaimed: check.amount, currency: check.currency ?? walletCurrency, amountCredits: credits, status: "APPROVED", verifiedBy: "AUTO" },
          });
          await adjustBalance(tx, userId, credits, "TOPUP", `shamcash:${number}`);
          return created;
        });
        return res.status(201).json(approved);
      }
      // the transfer exists but cannot be credited by itself (amount unknown or different from what was typed, unknown currency, provider down)
      const note = !check.ok ? "تعذّر التحقق الآلي من شام كاش" : "الحوالة موجودة لكن المبلغ أو العملة تحتاج مراجعة";
      const pending = await prisma.topUpRequest.create({ data: { userId, method, reference: number, amountClaimed, currency: walletCurrency, status: "PENDING", note } });
      return res.status(201).json({ ...pending, note: translateText(note, resolveLanguage(req)) });
    }

    const request = await prisma.topUpRequest.create({
      data: { userId, method, reference: method === SHAM_CASH ? number : reference, amountClaimed, currency: walletCurrency, status: "PENDING" },
    });
    return res.status(201).json(request);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return sendError(res, 409, "CONFLICT", DUPLICATE_TOPUP);
    }
    throw err;
  }
}));

walletRouter.post("/topups/online", requireAuth, route(async (req, res) => {
  const parsed = z.object({ provider: z.enum(["STRIPE", "PAYPAL"]), usd: z.number().min(MIN_USD).max(MAX_USD) }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  try {
    res.status(201).json(await startOnlineTopup(req.user!.id, parsed.data.provider, parsed.data.usd));
  } catch (err) {
    if (err instanceof ApiError) return sendError(res, err.status, err.code, err.message);
    throw err;
  }
}));

walletRouter.get("/topups", requireAuth, route(async (req, res) => {
  // an online payment that was opened and left is not a request anyone is waiting on
  const list = await prisma.topUpRequest.findMany({ where: { userId: req.user!.id, NOT: { method: { in: ["STRIPE", "PAYPAL"] }, status: "PENDING" } }, orderBy: { createdAt: "desc" }, take: 50 });
  const lang = resolveLanguage(req);
  res.json(list.map((t) => ({ ...t, note: t.note ? translateText(t.note, lang) : t.note })));
}));
