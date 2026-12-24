import { route } from "../lib/asyncRoute";
import { Router } from "express";
import { prisma } from "../prisma";
import { sendError } from "../lib/apiError";
import { decryptJson } from "../services/crypto.service";
import { drivers } from "../services/channels";
import { fetchMetaSenderName, parseMetaDeletions, parseMetaEchoes, parseMetaWebhook, verifyMetaSignature } from "../services/channels/meta.driver";
import { noteOwnerEcho } from "../services/responderConversation.service";
import { metaAppId } from "../services/metaOAuth.service";
import { parseWhatsappWebhook } from "../services/channels/whatsapp.driver";
import { handleIncoming } from "../services/responder.service";
import { forgetDeletedMessage, wasDeleted } from "../services/responderUnsend.service";

export const webhookRouter = Router();

// Meta (Facebook, Instagram and WhatsApp) uses ONE app-level webhook for every connected page, not a per-connection URL.
// Step 1 — subscription handshake: Meta calls this once with a challenge when the webhook is saved in the dashboard.
webhookRouter.get("/meta", (req, res) => {
  const expected = process.env.META_VERIFY_TOKEN;
  if (expected && req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === expected) {
    return res.status(200).type("text/plain").send(String(req.query["hub.challenge"] ?? ""));
  }
  return sendError(res, 403, "FORBIDDEN", "Verification failed");
});

// Step 2 — deliveries. Every body is signed with the app secret; unsigned/mis-signed requests are refused.
webhookRouter.post("/meta", route(async (req, res) => {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return sendError(res, 503, "SERVICE_UNAVAILABLE", "Meta app secret is not configured");
  if (!verifyMetaSignature((req as any).rawBody, req.headers["x-hub-signature-256"] as string | undefined, secret)) {
    return sendError(res, 401, "AUTH_INVALID_SIGNATURE", "Invalid signature");
  }

  // A phone number id and a Page id are different things: each delivery only ever looks among its own kind.
  const whatsapp = req.body?.object === "whatsapp_business_account";
  // What the Page's own people wrote in Messenger or Instagram: the responder steps back from that conversation.
  for (const echo of whatsapp ? [] : parseMetaEchoes(req.body, metaAppId())) {
    try {
      const connection = await prisma.channelConnection.findFirst({
        where: { externalAccountId: echo.accountId, isActive: true, channel: { isEnabled: true, driver: { in: ["FACEBOOK", "INSTAGRAM"] } } },
        include: { channel: true },
      });
      if (connection) await noteOwnerEcho(connection, echo);
    } catch (err) {
      console.error("Meta echo failed:", err instanceof Error ? err.message : err);
    }
  }
  // Before the messages: one that is already taken back is not answered.
  for (const deletion of whatsapp ? [] : parseMetaDeletions(req.body)) {
    try {
      await forgetDeletedMessage(deletion);
    } catch (err) {
      console.error("Meta message deletion failed:", err instanceof Error ? err.message : err);
    }
  }
  for (const event of whatsapp ? parseWhatsappWebhook(req.body) : parseMetaWebhook(req.body)) {
    if (wasDeleted(event.accountId, event.message.externalId)) continue;
    try {
      const connection = await prisma.channelConnection.findFirst({
        where: {
          externalAccountId: event.accountId,
          isActive: true,
          channel: { isEnabled: true, driver: { in: whatsapp ? ["WHATSAPP"] : ["FACEBOOK", "INSTAGRAM"] } },
        },
        include: { channel: true },
      });
      if (connection) {
        // A direct message arrives without the sender's name: ask Meta once so {name} is the real name.
        const generic = event.message.authorName === "Messenger user" || event.message.authorName === "Instagram user";
        if (generic && !whatsapp) {
          const name = await fetchMetaSenderName(decryptJson(connection.credentialsEnc), event.message.conversationRef, connection.channel.driver === "INSTAGRAM" ? "instagram" : "facebook");
          if (name) event.message.authorName = name;
        }
        await handleIncoming(connection, event.message);
      }
    } catch (err) {
      // One bad event must not make Meta retry (and re-send) the whole batch.
      console.error("Meta webhook event failed:", err instanceof Error ? err.message : err);
    }
  }
  res.status(200).json({ ok: true });
}));

// Public endpoint platforms call with new customer messages. The unguessable hookToken in the path identifies
// the connection; each driver also checks its own secret, so a leaked URL alone isn't enough.
webhookRouter.post("/:hookToken", route(async (req, res) => {
  const connection = await prisma.channelConnection.findUnique({
    where: { hookToken: req.params.hookToken },
    include: { channel: true },
  });
  // Always answer 200 quickly so the platform doesn't retry; failures are recorded in the inbox instead.
  if (!connection || !connection.isActive || !connection.channel.isEnabled) return res.status(200).json({ ok: true });

  const driver = drivers[connection.channel.driver];
  const msg = driver.parseIncoming(req.body, req.headers, {
    credentials: decryptJson(connection.credentialsEnc),
    hookToken: connection.hookToken,
    channelConfig: connection.channel.config as Record<string, any>,
  });
  if (!msg) return res.status(200).json({ ok: true });

  await handleIncoming(connection, msg);
  res.status(200).json({ ok: true });
}));
