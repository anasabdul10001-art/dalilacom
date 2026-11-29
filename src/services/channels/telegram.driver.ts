import crypto from "crypto";
import { ChannelDriverImpl, DriverContext, TEST_MODE, UNSUPPORTED_TEXT } from "./types";

// Telegram Bot API — works immediately with a bot token from @BotFather, no platform approval needed.
export function telegramSecret(hookToken: string): string {
  return crypto.createHash("sha256").update(`tg:${hookToken}`).digest("hex").slice(0, 32);
}

export const telegramDriver: ChannelDriverImpl = {
  validateCredentials(creds) {
    return /^\d+:[\w-]{20,}$/.test(creds.botToken ?? "") ? null : "botToken غير صالح (مثل 123456:ABC...)";
  },

  parseIncoming(body, headers, ctx) {
    if (headers["x-telegram-bot-api-secret-token"] !== telegramSecret(ctx.hookToken)) return null;
    const msg = body?.message;
    if (!msg?.chat?.id) return null;
    const unsupported = !msg.text && Boolean(msg.photo || msg.voice || msg.audio || msg.video || msg.document || msg.sticker);
    if (!msg.text && !unsupported) return null;
    const from = msg.from ?? {};
    const name = [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || "Telegram user";
    return {
      conversationRef: String(msg.chat.id),
      authorName: name,
      text: msg.text || UNSUPPORTED_TEXT,
      // Message numbers are per chat: together they name one message, so a redelivery is not answered twice.
      ...(msg.message_id ? { externalId: `${msg.chat.id}:${msg.message_id}` } : {}),
      ...(unsupported ? { unsupported: true } : {}),
    };
  },

  async sendReply(text, conversationRef, ctx, buttons = []) {
    if (TEST_MODE) return;
    const res = await fetch(`https://api.telegram.org/bot${ctx.credentials.botToken}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: conversationRef,
        text,
        ...(buttons.length ? { reply_markup: { keyboard: buttons.map((title) => [{ text: title }]), resize_keyboard: true, one_time_keyboard: true } } : {}),
      }),
    });
    if (!res.ok) throw new Error(`Telegram sendMessage failed: ${res.status}`);
  },

  async register(ctx) {
    const base = process.env.PUBLIC_BASE_URL;
    if (!base) throw new Error("PUBLIC_BASE_URL is not configured on the server");
    if (TEST_MODE) return { externalAccountId: "test-bot" };
    const api = `https://api.telegram.org/bot${ctx.credentials.botToken}`;
    const set = await fetch(`${api}/setWebhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: `${base}/hooks/${ctx.hookToken}`,
        secret_token: telegramSecret(ctx.hookToken),
        allowed_updates: ["message"],
      }),
    });
    const setBody = (await set.json()) as { ok?: boolean; description?: string };
    if (!setBody.ok) throw new Error(setBody.description ?? "Telegram rejected the webhook");
    const me = (await (await fetch(`${api}/getMe`)).json()) as { result?: { username?: string } };
    return { externalAccountId: me.result?.username, accountName: me.result?.username ? `@${me.result.username}` : undefined };
  },
};
