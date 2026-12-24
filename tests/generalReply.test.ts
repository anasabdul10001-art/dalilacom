import { describe, it, expect } from "vitest";
import { DEFAULT_GENERAL_REPLY_PUBLIC, GENERAL_REPLY_PUBLIC_ONLY, claimsPrivateMessage, PRICE_KEYWORDS, keywordMatches, deservesGeneralReply, isEmojiOnly, isThanksOnly } from "../src/lib/generalReply";

describe("price keywords (owner 2026-12-22)", () => {
  it("covers every wording a customer uses for the price, dot included", () => {
    expect(PRICE_KEYWORDS).toEqual(["سعر", "السعر", "بكم", "كم", "قديش", "ثمن", "تكلفة", "."]);
    for (const [comment, keyword] of [
      ["السعر؟", "السعر"], ["شو سعرها", "سعر"], ["بكم هاد", "بكم"], ["كم حقها", "كم"],
      ["قديش", "قديش"], ["شو الثمن", "ثمن"], ["التكلفة كم", "تكلفة"], [".", "."], ["..", "."],
    ] as const) expect(keywordMatches(comment, keyword), comment).toBe(true);
  });

  it("does not let a short keyword match inside another word", () => {
    expect(keywordMatches("كمان بدي واحد", "كم")).toBe(false);
    expect(keywordMatches("حكم المحكمة", "كم")).toBe(false);
    expect(keywordMatches("في توصيل؟", "سعر")).toBe(false);
  });
});

describe("a public answer that promises a private message", () => {
  it("is told apart from one that does not", () => {
    for (const text of [DEFAULT_GENERAL_REPLY_PUBLIC, "رديت عالخاص", "We sent you a private message", "Check your inbox"]) expect(claimsPrivateMessage(text), text).toBe(true);
    for (const text of [GENERAL_REPLY_PUBLIC_ONLY, "عندنا عرض خاص اليوم", "Welcome"]) expect(claimsPrivateMessage(text), text).toBe(false);
  });
});

describe("the general reply's anti-spam guards", () => {
  it("stays quiet for emoji-only comments, but a dot is a price comment", () => {
    expect(isEmojiOnly("😍😍")).toBe(true);
    expect(isEmojiOnly("👍")).toBe(true);
    expect(isEmojiOnly(".")).toBe(false);
    expect(deservesGeneralReply("😍")).toBe(false);
  });

  it("stays quiet for common thank-yous", () => {
    for (const text of ["شكرا", "شكراً", "يسلمو", "يعطيك العافية", "تمام", "اوك", "ok", "شكرا كتير 🙏"])
      expect(isThanksOnly(text), text).toBe(true);
    expect(deservesGeneralReply("شكراً")).toBe(false);
  });

  it("answers a real question that matched no keyword", () => {
    expect(deservesGeneralReply("في مقاسات كبيرة؟")).toBe(true);
    expect(deservesGeneralReply("وين المحل بالضبط")).toBe(true);
  });
});
