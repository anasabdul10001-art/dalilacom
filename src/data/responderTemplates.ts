/**
 * Ready-made rules by kind of business. They only fill the rule form: the owner reads, edits and saves. Every reply is
 * written to be true even if saved as it is (it asks or promises a follow-up, and states no price, hour or address).
 * Arabic is the source text; the other languages come from the server packs in src/i18n.
 */
export interface RuleTemplate {
  name: string;
  /** Comma-separated, so a translation can list its own words. */
  keywords: string;
  reply: string;
  privateReply?: string;
}

export const RESPONDER_TEMPLATES: { key: string; title: string; rules: RuleTemplate[] }[] = [
  {
    key: "shop",
    title: "محل أو متجر",
    rules: [
      { name: "السؤال عن السعر", keywords: "سعر, السعر, بكم, كم, قديش, ثمن, تكلفة, .", reply: "أهلاً {name}، يسعدنا سؤالك. أرسل لنا اسم المنتج في رسالة لنخبرك بسعره.", privateReply: "أهلاً {name}، رأينا تعليقك. أي منتج تريد معرفة سعره؟" },
      { name: "السؤال عن التوصيل", keywords: "توصيل, شحن", reply: "أهلاً {name}، أرسل لنا منطقتك في رسالة لنخبرك بتفاصيل التوصيل." },
      { name: "طلب منتج", keywords: "أريد, طلب, حجز", reply: "أهلاً {name}، شكراً لاهتمامك. اكتب لنا المنتج والكمية، وسنتابع معك طلبك." },
    ],
  },
  {
    key: "restaurant",
    title: "مطعم أو مقهى",
    rules: [
      { name: "طلب قائمة الطعام", keywords: "منيو, القائمة, الأسعار", reply: "أهلاً {name}، يسعدنا اهتمامك. سنرسل لك قائمة الطعام في رسالة.", privateReply: "أهلاً {name}، رأينا تعليقك. هل تريد أن نرسل لك قائمة الطعام؟" },
      { name: "حجز طاولة", keywords: "حجز, طاولة", reply: "أهلاً {name}، اكتب لنا اليوم والساعة وعدد الأشخاص، وسنؤكد لك الحجز." },
      { name: "طلب توصيل", keywords: "توصيل, دليفري", reply: "أهلاً {name}، اكتب لنا طلبك ومنطقتك، وسنتابع معك التوصيل." },
    ],
  },
  {
    key: "clinic",
    title: "عيادة أو مركز خدمات",
    rules: [
      { name: "حجز موعد", keywords: "موعد, حجز", reply: "أهلاً {name}، اكتب لنا اليوم الذي يناسبك، وسنتواصل معك لتأكيد الموعد." },
      { name: "السؤال عن العنوان", keywords: "العنوان, وين, أين", reply: "أهلاً {name}، سنرسل لك العنوان في رسالة." },
      { name: "السؤال عن الدوام", keywords: "دوام, متى, فاتحين", reply: "أهلاً {name}، شكراً لسؤالك. سنرسل لك أوقات الدوام في رسالة." },
    ],
  },
  {
    key: "clothing",
    title: "محل ألبسة",
    rules: [
      { name: "السؤال عن المقاسات", keywords: "مقاس, قياس, نمرة", reply: "أهلاً {name}، اكتب لنا القطعة والمقاس المطلوب لنتأكد لك من توفره." },
      { name: "السؤال عن السعر", keywords: "سعر, السعر, بكم, كم, قديش, ثمن, تكلفة, .", reply: "أهلاً {name}، أرسل لنا صورة القطعة أو اسمها لنخبرك بسعرها.", privateReply: "أهلاً {name}، رأينا تعليقك. أي قطعة تريد معرفة سعرها؟" },
      { name: "التبديل والإرجاع", keywords: "تبديل, إرجاع, ترجيع", reply: "أهلاً {name}، اكتب لنا تفاصيل طلبك وسيتابع معك أحد أعضاء الفريق." },
    ],
  },
];
