import { prisma } from "../prisma";
import { normalizeText } from "./category.service";

/**
 * What the owner taught the AI: notes they typed or loaded from a text file, and the text of pages of their own site. When the
 * AI writes a reply, only the passages that fit the customer's question are handed to it (never everything), and it is told
 * they are the only facts it may state. Nothing here is read for a fixed reply.
 */
export const MAX_SOURCES = 10;
export const MAX_CHARS = 20_000;
const PASSAGE = 700;
const PASSAGES_USED = 3;

const bare = (word: string) => word.replace(/^(وال|بال|لل|ال)(?=.{2,})/, "");
const wordsOf = (text: string) => [...new Set(normalizeText(text).split(" ").map(bare).filter((w) => w.length >= 3))];

/** The text cut into passages at line ends, each about [PASSAGE] characters. */
export function passagesOf(text: string): string[] {
  const out: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (current && current.length + line.length + 1 > PASSAGE) { out.push(current); current = ""; }
    // a very long line is cut where it is
    for (let i = 0; i < line.length; i += PASSAGE) {
      const piece = line.slice(i, i + PASSAGE);
      if (piece.length === PASSAGE && i + PASSAGE < line.length) out.push(piece);
      else current = current ? `${current}\n${piece}` : piece;
    }
  }
  if (current) out.push(current);
  return out;
}

/** The passages of all the owner's sources that best fit the question, as one text for the AI, or undefined. */
export async function knowledgeFor(userId: string, question: string): Promise<string | undefined> {
  const sources = await prisma.responderKnowledge.findMany({ where: { userId }, select: { title: true, content: true }, orderBy: { createdAt: "asc" }, take: MAX_SOURCES });
  if (!sources.length) return undefined;
  const asked = wordsOf(question);
  const scored: { title: string; text: string; score: number }[] = [];
  for (const source of sources) {
    for (const text of passagesOf(source.content)) {
      const have = new Set(wordsOf(text));
      scored.push({ title: source.title, text, score: asked.filter((w) => have.has(w)).length });
    }
  }
  let chosen = scored.filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, PASSAGES_USED);
  // nothing fits the words: a small collection is given whole, a large one is not guessed at
  if (!chosen.length) {
    const total = scored.reduce((sum, p) => sum + p.text.length, 0);
    if (total <= 1500) chosen = scored;
  }
  if (!chosen.length) return undefined;
  return ["Notes written by the owner of the business:", ...chosen.map((p) => `[${p.title}]\n${p.text}`)].join("\n\n");
}
