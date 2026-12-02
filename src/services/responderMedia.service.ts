import type { ChannelDriverImpl, DriverContext, MediaRef } from "./channels/types";
import { describeChatImage, transcribeAudio } from "./ai.service";
import { sniffImageMime } from "../lib/mediaDownload";

/**
 * A picture or a voice note a customer sent, turned into text so the AI can answer it: the picture is described, the voice
 * note is written out. Only when the owner switched it on and has an AI plan. The file is fetched for the moment it takes
 * and dropped; only the resulting text is kept (the owner sees it in the conversation, marked as a picture or a voice note).
 */
export interface Understood {
  kind: "image" | "audio";
  /** What the reply is written from. */
  text: string;
  /** What the owner sees in the conversation. */
  label: string;
}

export async function understandMedia(driver: ChannelDriverImpl, ctx: DriverContext, media: MediaRef): Promise<Understood | null> {
  const file = await driver.fetchMedia?.(media, ctx);
  if (!file || !file.data.length) return null;
  if (media.kind === "image") {
    const mime = sniffImageMime(file.data);
    if (!mime) return null;
    const described = await describeChatImage({ mime, data: file.data });
    return described ? { kind: "image", text: `The customer sent a picture. It shows: ${described}`, label: `🖼 ${described}` } : null;
  }
  const said = await transcribeAudio(file.data, file.mime ?? media.mime);
  return said ? { kind: "audio", text: said, label: `🎤 ${said}` } : null;
}
