import { ChannelDriverImpl, DriverContext, IncomingMessage, MediaRef, UNSUPPORTED_TEXT } from "./types";
import { downloadCapped, isMetaMediaUrl, MAX_AUDIO_BYTES, MAX_IMAGE_BYTES } from "../../lib/mediaDownload";

/**
 * WhatsApp through Meta's official Cloud API only (no unofficial phone linking: it gets numbers banned).
 * A connection is one business phone number: its Phone Number ID, the WhatsApp Business Account ID it belongs to, and
 * an access token with whatsapp_business_messaging and whatsapp_business_management. Free text can be sent only within
 * 24 hours of the customer's last message; this responder only ever answers, so it never needs a template.
 */
const graphBase = () => `https://graph.facebook.com/${process.env.META_GRAPH_VERSION ?? "v21.0"}`;

async function graph<T = any>(path: string, token: string, init?: { method?: "GET" | "POST" | "DELETE"; body?: unknown }): Promise<T> {
  const res = await fetch(`${graphBase()}/${path}`, {
    method: init?.method ?? "GET",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(`Meta: ${data?.error?.message ?? res.status}`);
  return data as T;
}

/** Countries whose businesses Meta does not allow on the WhatsApp Business Platform: Cuba, Iran, North Korea, Syria. */
export const RESTRICTED_WHATSAPP_COUNTRIES = ["CU", "IR", "KP", "SY"];
const RESTRICTED_PREFIXES = ["53", "98", "850", "963"];
export const WHATSAPP_RESTRICTED_MESSAGE = "منصة واتساب للأعمال من Meta غير متاحة لأرقام هذا البلد";

export function isRestrictedWhatsappNumber(displayNumber: string): boolean {
  const digits = displayNumber.replace(/\D/g, "").replace(/^00/, "");
  return RESTRICTED_PREFIXES.some((prefix) => digits.startsWith(prefix));
}

/** "wa:<phone>" for most customers; "wau:<id>" for one whose phone number Meta does not share (they use a username). */
function recipientOf(conversationRef: string): Record<string, string> {
  const split = conversationRef.indexOf(":");
  const id = conversationRef.slice(split + 1);
  return conversationRef.slice(0, split) === "wau" ? { recipient: id } : { to: id };
}

/** Meta's limits for a message with reply buttons: three unique titles of up to 20 characters, a body of up to 1024. */
const BUTTON_BODY_LIMIT = 1024;

export const whatsappDriver: ChannelDriverImpl = {
  /** A picture or voice note: the media id gives a short-lived address, fetched with the business's own token. */
  async fetchMedia(media, ctx) {
    const token = ctx.credentials.accessToken;
    const info = await graph<{ url?: string; mime_type?: string; file_size?: number }>(encodeURIComponent(media.ref), token).catch(() => null);
    const max = media.kind === "image" ? MAX_IMAGE_BYTES : MAX_AUDIO_BYTES;
    if (!info?.url || !isMetaMediaUrl(info.url) || (info.file_size ?? 0) > max) return null;
    const data = await downloadCapped(info.url, max, { authorization: `Bearer ${token}` });
    return data ? { data, mime: info.mime_type ?? media.mime } : null;
  },

  validateCredentials(creds) {
    if (!/^\d{5,}$/.test(creds.phoneNumberId ?? "")) return "phoneNumberId غير صالح (أرقام فقط)";
    if (!/^\d{5,}$/.test(creds.wabaId ?? "")) return "wabaId غير صالح (أرقام فقط)";
    if ((creds.accessToken ?? "").length < 20) return "accessToken غير صالح";
    return null;
  },

  parseIncoming: () => null, // Meta posts to the single app-level /hooks/meta endpoint, parsed by parseWhatsappWebhook()

  async sendReply(text, conversationRef, ctx: DriverContext, buttons = []) {
    const titles = [...new Set(buttons)].slice(0, 3);
    const content = titles.length && Array.from(text).length <= BUTTON_BODY_LIMIT
      ? { type: "interactive", interactive: { type: "button", body: { text }, action: { buttons: titles.map((title, i) => ({ type: "reply", reply: { id: `b${i + 1}`, title } })) } } }
      : { type: "text", text: { body: text } };
    await graph(`${ctx.credentials.phoneNumberId}/messages`, ctx.credentials.accessToken, {
      method: "POST",
      body: { messaging_product: "whatsapp", recipient_type: "individual", ...recipientOf(conversationRef), ...content },
    });
  },

  async register(ctx) {
    const { phoneNumberId, wabaId, accessToken } = ctx.credentials;
    // The number must be one of this account's own: the token alone does not prove the two ids belong together.
    const list = await graph<{ data?: { id: string; display_phone_number?: string; verified_name?: string }[] }>(
      `${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name&limit=100`, accessToken);
    const phone = (list.data ?? []).find((p) => String(p.id) === phoneNumberId);
    if (!phone) throw new Error("رقم الهاتف لا يتبع حساب واتساب للأعمال هذا");
    if (isRestrictedWhatsappNumber(phone.display_phone_number ?? "")) throw new Error(WHATSAPP_RESTRICTED_MESSAGE);
    // Without this the account's messages never reach our webhook.
    await graph(`${wabaId}/subscribed_apps`, accessToken, { method: "POST" });
    return { externalAccountId: phoneNumberId, accountName: [phone.verified_name, phone.display_phone_number].filter(Boolean).join(" · ") || undefined };
  },

  async unregister(ctx) {
    await graph(`${ctx.credentials.wabaId}/subscribed_apps`, ctx.credentials.accessToken, { method: "DELETE" }).catch(() => undefined);
  },

  /** What the number's own business profile says: the only facts an AI reply may take from WhatsApp. */
  async describe(ctx) {
    const data = await graph<{ data?: any[] }>(
      `${ctx.credentials.phoneNumberId}/whatsapp_business_profile?fields=about,address,description,email,websites`, ctx.credentials.accessToken,
    ).catch(() => ({ data: [] as any[] }));
    const profile = data.data?.[0] ?? {};
    const clip = (v: unknown, n = 400) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
    return [
      profile.about ? `About: ${clip(profile.about)}` : "",
      profile.description ? `Description: ${clip(profile.description, 800)}` : "",
      profile.address ? `Address: ${clip(profile.address, 200)}` : "",
      profile.email ? `Email: ${clip(profile.email, 120)}` : "",
      Array.isArray(profile.websites) && profile.websites.length ? `Website: ${clip(profile.websites[0], 200)}` : "",
    ].filter(Boolean).join("\n");
  },
};

/** Message types that carry something a person has to look at. Anything else without text (reactions, system notices) is ignored. */
const ATTACHMENT_TYPES = new Set(["image", "audio", "video", "document", "sticker", "location", "contacts", "order", "unsupported"]);

/** The picture or voice note of a WhatsApp message (its media id), if it is one. */
function whatsappMedia(m: any): MediaRef | undefined {
  const part = m.type === "image" ? m.image : m.type === "audio" ? m.audio : null;
  return part?.id ? { kind: m.type, ref: String(part.id), mime: part.mime_type } : undefined;
}

/** Flattens a WhatsApp webhook delivery into the customer messages in it. Delivery reports ("statuses") are ignored. */
export function parseWhatsappWebhook(body: any): { accountId: string; message: IncomingMessage }[] {
  const events: { accountId: string; message: IncomingMessage }[] = [];
  if (body?.object !== "whatsapp_business_account") return events;
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages") continue;
      const value = change.value ?? {};
      const accountId = String(value.metadata?.phone_number_id ?? "");
      if (!accountId) continue;
      for (const m of value.messages ?? []) {
        const ref = m.from ? `wa:${m.from}` : m.from_user_id ? `wau:${m.from_user_id}` : null;
        if (!ref || !m.id) continue;
        // A tapped reply button says its title, so the owner's keyword rules match it like typed text.
        const text: string | undefined = m.text?.body || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || m.button?.text;
        const unsupported = !text && ATTACHMENT_TYPES.has(String(m.type));
        if (!text && !unsupported) continue;
        const contact = (value.contacts ?? []).find((c: any) => (m.from && c.wa_id === m.from) || (m.from_user_id && c.user_id === m.from_user_id));
        events.push({
          accountId,
          message: {
            conversationRef: ref,
            authorName: contact?.profile?.name || "WhatsApp user",
            text: text || UNSUPPORTED_TEXT,
            externalId: String(m.id),
            ...(unsupported ? { unsupported: true } : {}),
            ...(unsupported && whatsappMedia(m) ? { media: whatsappMedia(m) } : {}),
          },
        });
      }
    }
  }
  return events;
}
