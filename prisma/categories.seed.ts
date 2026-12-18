import { PrismaClient } from "@prisma/client";
import { CATEGORY_TREE, CategorySeed } from "./categories.data";
import { CATEGORY_TR } from "./categories.tr";

const words = (list?: string) => (list ? list.split("|").map((w) => w.trim()).filter(Boolean) : []);

/**
 * Creates / refreshes the section > profession > specialty tree (see categories.data.ts).
 * Idempotent: safe to run on every deploy. Rows are matched by slug, so existing merchants and
 * products that point at a category keep pointing at it.
 */
export async function seedCategories(prisma: PrismaClient): Promise<number> {
  let count = 0;
  // This runs on every deploy: what is there already is read once, and only what changed is written
  const known = new Map((await prisma.category.findMany({ include: { translations: true } })).map((c) => [c.slug, c]));
  const fresh: { categoryId: string; lang: string; name: string | null; synonyms: string[] }[] = [];
  const walk = async (nodes: CategorySeed[], parentId: string | null) => {
    for (const [index, node] of nodes.entries()) {
      const data = { name: node.ar, parentId, icon: node.icon ?? null, sortOrder: (index + 1) * 10, isOnline: node.online === true };
      const old = known.get(node.slug);
      const same = old && old.name === data.name && old.parentId === data.parentId && old.icon === data.icon && old.sortOrder === data.sortOrder && old.isOnline === data.isOnline;
      const category = same ? old : await prisma.category.upsert({ where: { slug: node.slug }, update: data, create: { slug: node.slug, ...data } });
      // Arabic is the base language (Category.name); its row only carries the words people type.
      const rows: [string, string | null, string[]][] = [
        ["ar", null, words(node.synAr)],
        ["en", node.en, words(node.synEn)],
        ...Object.entries({ ...(node.tr ?? {}), ...(CATEGORY_TR[node.slug] ?? {}) }).map(([lang, entry]): [string, string | null, string[]] => [lang, entry.name, words(entry.syn)]),
      ];
      for (const [lang, name, synonyms] of rows) {
        const written = old?.translations.find((x) => x.lang === lang);
        if (!written) fresh.push({ categoryId: category.id, lang, name, synonyms });
        else if (written.name !== name || written.synonyms.join("|") !== synonyms.join("|")) {
          await prisma.categoryTranslation.update({ where: { categoryId_lang: { categoryId: category.id, lang } }, data: { name, synonyms } });
        }
      }
      count++;
      if (node.children) await walk(node.children, category.id);
    }
  };
  await walk(CATEGORY_TREE, null);
  await prisma.categoryTranslation.createMany({ data: fresh, skipDuplicates: true });
  return count;
}
