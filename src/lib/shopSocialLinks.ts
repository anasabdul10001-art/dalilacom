/**
 * The social media pages and the website a shop puts on its own public page. All optional: only the ones it filled in are
 * stored, and only those are shown. (Dalilacom's own pages are a different thing: services/socialLinks.service.ts.)
 */
export const SHOP_SOCIAL_PLATFORMS = ["facebook", "instagram", "tiktok", "youtube", "telegram", "website"] as const;
export type ShopSocialPlatform = (typeof SHOP_SOCIAL_PLATFORMS)[number];
export type ShopSocialLinks = Partial<Record<ShopSocialPlatform, string>>;

/** The websites a platform's address may be on, and where a bare user name leads. */
const PLATFORM: Record<Exclude<ShopSocialPlatform, "website">, { hosts: string[]; page: (name: string) => string }> = {
  facebook: { hosts: ["facebook.com", "fb.com", "fb.me"], page: (n) => `https://www.facebook.com/${n}` },
  instagram: { hosts: ["instagram.com", "instagr.am"], page: (n) => `https://www.instagram.com/${n}` },
  tiktok: { hosts: ["tiktok.com"], page: (n) => `https://www.tiktok.com/@${n}` },
  youtube: { hosts: ["youtube.com", "youtu.be"], page: (n) => `https://www.youtube.com/@${n}` },
  telegram: { hosts: ["t.me", "telegram.me"], page: (n) => `https://t.me/${n}` },
};

const MAX_LENGTH = 300;
/** What "share" adds to a copied link: it says who shared it, so it does not belong on a public page. */
const TRACKING = /^(utm_.+|fbclid|igsh|igshid|mibextid|si|_t|_r|is_from_webapp|sender_device)$/i;

export class ShopSocialLinkError extends Error {
  constructor(public platform: ShopSocialPlatform) {
    super("INVALID_SOCIAL_LINK");
  }
}

/** A clean address for one platform; a user name (with or without @) is enough. "" when empty; throws for anything else. */
export function normalizeShopLink(platform: ShopSocialPlatform, raw: string): string {
  const text = raw.trim();
  if (!text) return "";
  const refuse = () => new ShopSocialLinkError(platform);
  if (text.length > MAX_LENGTH) throw refuse();

  if (platform !== "website") {
    const { hosts, page } = PLATFORM[platform];
    const name = /^@?([A-Za-z0-9._-]{2,60})$/.exec(text)?.[1];
    // "my.shop" is a user name, "instagram.com" and "www.shop.com" are not
    const looksLikeSite = !text.startsWith("@") && /^www\.|\.(com|net|org|me|be)$/i.test(text);
    if (name && !looksLikeSite) return page(name);
    const url = parse(text);
    const host = url?.hostname.toLowerCase();
    if (!url || !host || !hosts.some((h) => host === h || host.endsWith("." + h))) throw refuse();
    if (url.pathname === "/" && !url.search) throw refuse(); // the platform itself, not a page on it
    url.protocol = "https:";
    return clean(url);
  }

  const url = parse(text);
  // a public site has a name with a dot in it: not "localhost", not a bare IP address
  if (!url || !/^([^\s.]+\.)+[^\s.\d][^\s.]+$/.test(url.hostname)) throw refuse();
  return clean(url);
}

function parse(text: string): URL | null {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/:]+\.[^/:]+:\d/.test(text) ? text : "https://" + text.replace(/^\/+/, ""));
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function clean(url: URL): string {
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.hash = "";
  return url.toString();
}

/** What is stored in the profile's Json column, read safely (unknown keys and non-texts are left out). */
export function readShopLinks(stored: unknown): ShopSocialLinks {
  const links: ShopSocialLinks = {};
  if (!stored || typeof stored !== "object") return links;
  for (const platform of SHOP_SOCIAL_PLATFORMS) {
    const url = (stored as Record<string, unknown>)[platform];
    if (typeof url === "string" && /^https?:\/\//.test(url)) links[platform] = url;
  }
  return links;
}

/** The stored links with the sent ones applied: "" or null takes one away, a platform that was not sent stays as it is. */
export function mergeShopLinks(stored: unknown, sent: Partial<Record<ShopSocialPlatform, string | null>>): ShopSocialLinks {
  const links = readShopLinks(stored);
  for (const platform of SHOP_SOCIAL_PLATFORMS) {
    const value = sent[platform];
    if (value === undefined) continue;
    const url = normalizeShopLink(platform, value ?? "");
    if (url) links[platform] = url;
    else delete links[platform];
  }
  return links;
}

/** One whole sentence per platform (a sentence is what gets translated). */
export const SHOP_LINK_REFUSED: Record<ShopSocialPlatform, string> = {
  facebook: "رابط فيسبوك غير صحيح. انسخ رابط صفحتك والصقه كما هو.",
  instagram: "رابط إنستغرام غير صحيح. اكتب اسم المستخدم أو الصق رابط حسابك.",
  tiktok: "رابط تيك توك غير صحيح. اكتب اسم المستخدم أو الصق رابط حسابك.",
  youtube: "رابط يوتيوب غير صحيح. انسخ رابط قناتك والصقه كما هو.",
  telegram: "رابط تيليغرام غير صحيح. اكتب اسم المستخدم أو الصق رابط قناتك.",
  website: "رابط الموقع الإلكتروني غير صحيح. اكتب عنوان موقعك كاملًا.",
};
