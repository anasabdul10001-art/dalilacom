import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

/**
 * Reads a public web page the owner pointed us to. The address is the owner's to give, so it must never reach our own
 * network: every address a name resolves to is checked at the moment the connection is made (so a name that changes its
 * answer afterwards gains nothing), redirects are followed by hand with the same check, and the answer is cut at a size.
 */
const MAX_BYTES = 1_500_000;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

/** An address that is not a public one: loopback, private, link-local, shared, documentation, multicast, reserved. */
export function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(address)) {
    const lower = address.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return lower === "::" || lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || /^fe[89ab]/.test(lower) || lower.startsWith("ff") || lower.startsWith("2001:db8");
  }
  return true;
}

/** The lookup the connection uses: it refuses a name that leads anywhere private. */
const guardedLookup: typeof dns.lookup = ((hostname: string, options: any, callback: any) => {
  const done = typeof options === "function" ? options : callback;
  const opts = typeof options === "function" ? {} : options;
  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) return done(err);
    const list = addresses as unknown as dns.LookupAddress[];
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) return done(new Error("ADDRESS_NOT_ALLOWED"));
    if (opts.all) return done(null, list);
    done(null, list[0].address, list[0].family);
  });
}) as typeof dns.lookup;

export class SafeFetchError extends Error {
  constructor(public code: "BAD_URL" | "ADDRESS_NOT_ALLOWED" | "TOO_MANY_REDIRECTS" | "NOT_TEXT" | "FAILED", message?: string) { super(message ?? code); }
}

function once(url: URL): Promise<{ status: number; location?: string; type: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const request = lib.request(url, { method: "GET", lookup: guardedLookup as any, timeout: TIMEOUT_MS, headers: { "User-Agent": "DalilacomBot/1.0 (+https://dalilacom.com)", Accept: "text/html,text/plain;q=0.9,*/*;q=0.1" } }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) { response.destroy(); resolve({ status: response.statusCode ?? 0, location: response.headers.location, type: String(response.headers["content-type"] ?? ""), body: Buffer.concat(chunks) }); return; }
        chunks.push(chunk);
      });
      response.on("end", () => resolve({ status: response.statusCode ?? 0, location: response.headers.location, type: String(response.headers["content-type"] ?? ""), body: Buffer.concat(chunks) }));
      response.on("error", reject);
    });
    request.on("timeout", () => request.destroy(new Error("TIMEOUT")));
    request.on("error", (err) => reject(err.message === "ADDRESS_NOT_ALLOWED" ? new SafeFetchError("ADDRESS_NOT_ALLOWED") : new SafeFetchError("FAILED", err.message)));
    request.end();
  });
}

export function parsePublicUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new SafeFetchError("BAD_URL"); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SafeFetchError("BAD_URL");
  if (url.username || url.password) throw new SafeFetchError("BAD_URL");
  if (url.port && url.port !== "80" && url.port !== "443") throw new SafeFetchError("BAD_URL");
  // an address written as numbers is checked at once; a name is checked when the connection is made
  if (net.isIP(url.hostname.replace(/^\[|\]$/g, "")) && isPrivateAddress(url.hostname.replace(/^\[|\]$/g, ""))) throw new SafeFetchError("ADDRESS_NOT_ALLOWED");
  if (url.hostname === "localhost" || url.hostname.endsWith(".localhost") || url.hostname.endsWith(".internal")) throw new SafeFetchError("ADDRESS_NOT_ALLOWED");
  return url;
}

/** The page's text: HTML turned into plain text, plain text as it is. */
export async function fetchPageText(raw: string): Promise<{ title: string; text: string }> {
  let url = parsePublicUrl(raw);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const answer = await once(url);
    if (answer.status >= 300 && answer.status < 400 && answer.location) {
      if (hop === MAX_REDIRECTS) throw new SafeFetchError("TOO_MANY_REDIRECTS");
      url = parsePublicUrl(new URL(answer.location, url).toString());
      continue;
    }
    if (answer.status < 200 || answer.status >= 300) throw new SafeFetchError("FAILED", `HTTP ${answer.status}`);
    if (!/text\/(html|plain)|application\/xhtml/i.test(answer.type)) throw new SafeFetchError("NOT_TEXT");
    return htmlToText(answer.body.toString("utf8"), /text\/plain/i.test(answer.type));
  }
  throw new SafeFetchError("TOO_MANY_REDIRECTS");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

const decodeEntities = (text: string) =>
  text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity[0] === "#") { const code = entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10); return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " "; }
    return ENTITIES[entity.toLowerCase()] ?? whole;
  });

export function htmlToText(source: string, plain = false): { title: string; text: string } {
  if (plain) return { title: "", text: source.replace(/\s+/g, " ").trim() };
  const title = decodeEntities(source.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const text = decodeEntities(source
    .replace(/<(script|style|noscript|svg|head|nav|footer|form|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  return { title, text };
}

/**
 * Sends one JSON message to an address the owner gave (a program of theirs). Only https, with the same checks on where the
 * name leads. The answer's status is returned; a redirect is not followed (the receiver already has the message).
 */
export function postJson(raw: string, body: string, headers: Record<string, string>): Promise<number> {
  const url = parsePublicUrl(raw);
  if (url.protocol !== "https:") return Promise.reject(new SafeFetchError("BAD_URL"));
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method: "POST",
      lookup: guardedLookup as any,
      timeout: TIMEOUT_MS,
      headers: { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(body)), "User-Agent": "DalilacomBot/1.0 (+https://dalilacom.com)", ...headers },
    }, (response) => {
      response.resume(); // what the receiver answers is of no use to us
      response.on("end", () => resolve(response.statusCode ?? 0));
      response.on("error", reject);
    });
    request.on("timeout", () => request.destroy(new Error("TIMEOUT")));
    request.on("error", (err) => reject(err.message === "ADDRESS_NOT_ALLOWED" ? new SafeFetchError("ADDRESS_NOT_ALLOWED") : new SafeFetchError("FAILED", err.message)));
    request.end(body);
  });
}
