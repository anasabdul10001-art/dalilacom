import crypto from "crypto";
import { prisma } from "../prisma";
import { postJson, SafeFetchError } from "../lib/safeFetch";
import { decryptJson, encryptJson } from "./crypto.service";

/**
 * Sending what happens in the responder to the owner's own programs (a Google Sheet through a small script of theirs, Zapier,
 * Make, n8n, their own server). Each message is JSON, signed with the integration's secret (header X-Dalilacom-Signature:
 * sha256=HMAC of the body), and carries only what the owner can already see in their conversations. One retry after a minute.
 */
export const EVENTS = ["contact.created", "flow.completed", "needs_person"] as const;
export type IntegrationEvent = (typeof EVENTS)[number];
export const MAX_INTEGRATIONS = 5;
const RETRY_MS = 60 * 1000;

export const newSecret = () => crypto.randomBytes(24).toString("hex");
export const sealSecret = (secret: string) => encryptJson({ secret });
const secretOf = (sealed: string) => decryptJson<{ secret: string }>(sealed).secret;

export const sign = (secret: string, body: string) => `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;

/** One delivery. Returns whether the receiver took it (any answer from 200 to 399), and records what happened. */
export async function deliver(integrationId: string, event: string, data: unknown): Promise<boolean> {
  const row = await prisma.responderIntegration.findUnique({ where: { id: integrationId } });
  if (!row) return false;
  const body = JSON.stringify({ event, at: new Date().toISOString(), data });
  let status = "";
  let ok = false;
  try {
    const code = await postJson(row.url, body, { "X-Dalilacom-Event": event, "X-Dalilacom-Signature": sign(secretOf(row.secretEnc), body) });
    ok = code >= 200 && code < 400;
    status = ok ? `OK ${code}` : `HTTP ${code}`;
  } catch (err) {
    status = err instanceof SafeFetchError ? (err.message !== err.code ? `${err.code} (${err.message})` : err.code).slice(0, 120) : err instanceof Error ? err.message.slice(0, 80) : "FAILED";
  }
  await prisma.responderIntegration.update({ where: { id: row.id }, data: { lastStatus: status, lastAt: new Date() } }).catch(() => undefined);
  return ok;
}

/** Tells every active integration of the owner that listens to this event. Never throws and never waits for the receivers. */
export function emitIntegrationEvent(userId: string, event: IntegrationEvent, data: unknown): void {
  prisma.responderIntegration.findMany({ where: { userId, isActive: true, events: { has: event } }, select: { id: true } })
    .then((rows) => {
      for (const { id } of rows) {
        deliver(id, event, data).then((ok) => {
          if (!ok) setTimeout(() => { deliver(id, event, data).catch(() => undefined); }, RETRY_MS).unref();
        }).catch(() => undefined);
      }
    })
    .catch((err) => console.warn("Sending an event to the owner's programs failed:", err instanceof Error ? err.message : err));
}

/** The small script the owner pastes into Google Sheets (Extensions, Apps Script): every event becomes a row. */
export const SHEETS_SCRIPT = `function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  var x = d.data || {};
  var answers = (x.answers || []).map(function (a) { return a.question + ": " + a.answer; }).join(" | ");
  SpreadsheetApp.getActiveSheet().appendRow([new Date(d.at), d.event, x.name || "", x.phone || "", x.email || "", x.channel || "", x.flow || x.message || "", answers]);
  return ContentService.createTextOutput("ok");
}`;
