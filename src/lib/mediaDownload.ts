/**
 * Pictures and voice notes customers send, fetched for a moment so the AI can read or hear them. The address always comes
 * from a platform we are connected to (Telegram, Meta), never from a customer; it is still held to https and, for Meta's
 * picture servers, to Meta's own hosts. Nothing is stored: the bytes live only while the AI reads them.
 */
export const MAX_IMAGE_BYTES = 4_000_000;
export const MAX_AUDIO_BYTES = 8_000_000;
const TIMEOUT_MS = 10_000;

/** Hosts Meta serves customers' attachments from. */
const META_MEDIA_HOSTS = [/(^|\.)fbcdn\.net$/i, /(^|\.)fbsbx\.com$/i, /(^|\.)facebook\.com$/i, /(^|\.)cdninstagram\.com$/i];
export const isMetaMediaUrl = (raw: string): boolean => {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password && META_MEDIA_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
};

/** The bytes at an address, or null when it is not there, not https, or larger than [maxBytes]. */
export async function downloadCapped(url: string, maxBytes: number, headers: Record<string, string> = {}): Promise<Buffer | null> {
  if (!url.startsWith("https://")) return null;
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
    if (!res.ok || !res.body) return null;
    if (Number(res.headers.get("content-length") ?? 0) > maxBytes) return null;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > maxBytes) return null;
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  } catch {
    return null;
  }
}

/** What a picture really is, by its first bytes (the platform's word for it is not trusted). */
export function sniffImageMime(data: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length > 12 && data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}
