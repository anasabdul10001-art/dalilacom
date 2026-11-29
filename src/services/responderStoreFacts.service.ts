import { prisma } from "../prisma";
import { liveDiscountWhere, discountScopeInfo } from "../lib/discounts";
import { altView, displayCurrencyOf, shopMoney } from "../lib/pricing";
import { normalizeText } from "./category.service";
import { DAY_KEYS, openingHoursSchema } from "./hours.service";
import { marketOfUser } from "./viewerCountry.service";

/**
 * What the AI may say from the owner's own Dalilacom shop, used only when the owner switched it on. It is limited to what
 * a shopper already reads on the shop page: never cost prices, member prices, stock counts, hidden or unreviewed products,
 * or discounts that are not running.
 */
const MAX_LOOKED_AT = 500;
const MAX_PRODUCTS = 40;

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const money = (cents: number, currency: string) => `${(cents / 100).toFixed(cents % 100 ? 2 : 0)} ${currency}`;

function hoursLine(raw: unknown): string {
  const parsed = openingHoursSchema.safeParse(raw);
  if (!parsed.success || DAY_KEYS.every((day) => !(parsed.data[day] ?? []).length)) return "";
  return `Opening hours: ${DAY_KEYS.map((day) => `${day} ${(parsed.data[day] ?? []).map((r) => (r.open === r.close ? "all day" : `${r.open}-${r.close}`)).join(", ") || "closed"}`).join("; ")}`;
}

/** Products whose name shares a word with the question come first, so a large shop still answers about the right one. */
function rank<T extends { name: string }>(products: T[], question: string): { product: T; matched: boolean }[] {
  // Arabic words often carry "ال" in the question and not in the name, or the reverse.
  const bare = (word: string) => word.replace(/^(وال|بال|لل|ال)(?=.{2,})/, "");
  const words = [...new Set(normalizeText(question).split(/\s+/).map(bare).filter((w) => w.length >= 3))];
  return products
    .map((product, order) => {
      const name = normalizeText(product.name);
      return { product, order, score: words.filter((w) => name.includes(w)).length };
    })
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ product, score }) => ({ product, matched: score > 0 }));
}

export async function storeFactsFor(userId: string, question: string): Promise<string | undefined> {
  const shop = await prisma.merchantProfile.findUnique({ where: { userId } });
  if (!shop || shop.approvalStatus !== "APPROVED") return undefined;
  // a product sold by auction has no fixed price to quote
  const where = { merchantId: shop.id, isActive: true, moderation: "APPROVED" as const, auction: { is: null } };
  const [market, products, total, discounts] = await Promise.all([
    marketOfUser(userId),
    prisma.product.findMany({
      where,
      orderBy: [{ soldCount: "desc" }, { createdAt: "desc" }],
      take: MAX_LOOKED_AT,
      select: { name: true, description: true, stock: true, priceCents: true, memberPriceCents: true, enteredPriceCents: true, enteredMemberPriceCents: true },
    }),
    prisma.product.count({ where }),
    prisma.discount.findMany({ where: { merchantId: shop.id, ...liveDiscountWhere() }, orderBy: { percent: "desc" }, take: 10 }),
  ]);

  const typed = shopMoney(shop, market);
  const both = displayCurrencyOf(shop, market) === "BOTH";
  const priceOf = (p: (typeof products)[number]) => {
    const own = typed && typed !== market && p.enteredPriceCents != null ? money(p.enteredPriceCents, typed) : money(p.priceCents, market);
    if (!both) return own;
    const alt = altView(p, shop, market);
    return alt.altCurrency && alt.altPriceCents != null ? `${money(p.priceCents, market)} (${money(alt.altPriceCents, alt.altCurrency)})` : own;
  };

  const listed = rank(products, question).slice(0, MAX_PRODUCTS);
  const productLines = listed.map(({ product, matched }) =>
    `- ${clip(product.name, 90)}: ${priceOf(product)}${product.stock > 0 ? "" : " (out of stock)"}${matched && product.description ? ` | ${clip(product.description, 160)}` : ""}`);

  const scopeOf = await discountScopeInfo(discounts);
  const discountLines = discounts.map((d) => {
    const scope = scopeOf(d);
    const covers = scope.scope === "PRODUCTS" ? ` on: ${scope.productNames.slice(0, 10).map((n) => clip(n, 60)).join(", ")}` : scope.section ? ` on the section: ${clip(scope.section.name, 60)}` : "";
    return `- ${clip(d.title, 90)}: ${d.percent}%${covers}${d.endDate ? `, until ${d.endDate.toISOString().slice(0, 10)}` : ""}${d.maxCustomers !== null || d.perCustomerLimit !== null ? " (limited, conditions apply)" : ""}`;
  });

  return [
    `Shop: ${clip(shop.businessName, 120)}`,
    shop.address ? `Address: ${clip(shop.address, 200)}` : "",
    shop.phone ? `Phone: ${clip(shop.phone, 40)}` : "",
    hoursLine(shop.openingHours),
    productLines.length ? `Products and prices${total > productLines.length ? " (only part of the catalogue: for a product that is not listed, say the team will check, never that it is not sold)" : ""}:` : "",
    ...productLines,
    discountLines.length ? "Discounts running now, for holders of the Dalilacom discount card:" : "",
    ...discountLines,
  ].filter(Boolean).join("\n").slice(0, 6000);
}
