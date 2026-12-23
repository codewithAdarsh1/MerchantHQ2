import type { VoiceLang } from "./voice-commands.ts";

export interface AiCouponDraft {
  enabled: boolean;
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  min_subtotal_npr: number;
  label?: string;
}

export interface AiPageAction {
  type:
    | "whatsapp_open_chat"
    | "payments_show_proof"
    | "inventory_focus"
    | "combos_focus"
    | "coupon_draft"
    | "poster_draft"
    | "page_scroll";
  query?: string;
  view?: "orders" | "accounting" | "payments";
  status?: "all" | "completed" | "pending";
  filter?: "all" | "active" | "completed";
  lowStockOnly?: boolean;
  prefill?: string;
  scrollTo?: "top" | "bottom" | "up" | "down";
  couponDraft?: AiCouponDraft;
}

export interface PageControlIntent {
  matched: boolean;
  route?: string;
  titleEn: string;
  titleNe: string;
  detailEn: string;
  detailNe: string;
  pageAction: AiPageAction;
  markSelector?: string;
  markTextMatch?: string;
  markLabelEn?: string;
  markLabelNe?: string;
  language: VoiceLang;
}

const NAME_TRANSLITERATIONS: Record<string, string[]> = {
  रमेश: ["ramesh"],
  राम: ["ram"],
  सीता: ["sita", "seeta"],
  सिता: ["sita", "seeta"],
  गीता: ["gita", "geeta"],
  हरि: ["hari"],
  अनिता: ["anita"],
  सुमन: ["suman"],
  विकास: ["bikash", "vikas"],
  बिकास: ["bikash", "vikas"],
  अर्जुन: ["arjun"],
  पूजा: ["puja", "pooja"],
  पुजा: ["puja", "pooja"],
  कमल: ["kamal"],
  दीपक: ["dipak", "deepak"],
  दिपक: ["dipak", "deepak"],
  सन्तोष: ["santosh"],
  प्रकाश: ["prakash"],
  किरण: ["kiran"],
  माया: ["maya"],
  अमित: ["amit"],
  रोहित: ["rohit"],
  सुनिता: ["sunita"],
  राहुल: ["rahul"],
  प्रिया: ["priya"],
  गोपाल: ["gopal"],
  मोहन: ["mohan"],
  राजु: ["raju"],
  निशा: ["nisha"],
  विवेक: ["bibek", "vivek"],
  बिबेक: ["bibek", "vivek"],
  अजय: ["ajay"],
  आकाश: ["aakash", "akash"],
  मनिष: ["manish"],
  नवीन: ["nabin", "naveen"],
  नबिन: ["nabin", "naveen"],
  सागर: ["sagar"],
  सुरज: ["suraj"],
  सुवास: ["subash", "suwas"],
  अनिल: ["anil"],
  सुशील: ["sushil"],
  राजेश: ["rajesh"],
};

export function detectSpokenLanguage(text: string, fallback: VoiceLang = "en"): VoiceLang {
  if (/[\u0900-\u097F]/.test(text)) return "ne";
  if (
    /\b(kati|kaha|kata|khol|khola|dekhau|dekhaunu|hernu|gar|gara|bata|mero|hamro|cha|chha|bhayo|huncha|hunchha|ramro|banau|banaunu|pathau|pathaunu|saman|bikri|hisab|baki|bill\s+khol|chat\s+khol|tala|mathi)\b/i.test(
      text
    )
  ) {
    return "ne";
  }
  if (/\b(show|open|where|scroll|bills?|pending|orders?|chat|profit|sales|create|polish)\b/i.test(text)) {
    return "en";
  }
  return fallback;
}

/**
 * Generates normalized match candidates for a customer/item name across both
 * Devanagari and Latin scripts (e.g. "रमेश" -> ["रमेश", "ramesh"]).
 */
export function expandBilingualSearchTerms(query: string): string[] {
  const clean = (query || "").trim().toLowerCase();
  if (!clean) return [];
  const terms = new Set<string>([clean]);

  for (const [dev, romans] of Object.entries(NAME_TRANSLITERATIONS)) {
    if (clean.includes(dev)) {
      romans.forEach((r) => terms.add(r));
    }
    for (const r of romans) {
      if (clean.includes(r)) {
        terms.add(dev);
      }
    }
  }
  return Array.from(terms);
}

export function extractChatCustomerQuery(rawText: string): string | null {
  const text = rawText.trim();

  // Devanagari pattern: "रमेशको च्याट खोल", "रमेश को म्यासेज देखाऊ"
  const neMatch = text.match(/([^\s,?.!]+?)(?:को|का|की)?\s+(?:च्याट|म्यासेज|सन्देश|वार्ता|कुरा|इनबक्स)/);
  if (neMatch?.[1]) {
    const cleaned = neMatch[1].replace(/^(मेरो|यो|त्यो)\s+/, "").trim();
    if (cleaned.length >= 2 && !/^(ह्वाट्सएप|whatsapp|सबै|all)$/i.test(cleaned)) {
      return cleaned;
    }
  }

  // English / Nepglish pattern: "open Ramesh chat", "show Sita's messages", "Ramesh ko chat khol"
  const enPoss = text.match(
    /(?:open|show|view|find|go\s+to|check|see|read|select)?\s*([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s'-]{1,26}?)(?:'s|\s+ko|\s+ka|\s+ki)?\s+(?:whatsapp\s+)?(?:chat|thread|conversation|messages?|msgs?|inbox|dm)\b/i
  );
  if (enPoss?.[1]) {
    const cleaned = enPoss[1]
      .replace(/^(?:the|my|me|a|an|open|show|view|find|go\s+to|check|see|read|select|to|on|in|for|whatsapp)\s+/gi, "")
      .replace(/\s+(?:on|in|from|with)$/i, "")
      .trim();
    if (
      cleaned.length >= 2 &&
      !/^(the|my|me|all|this|that|whatsapp|latest|recent|open|show|new|unread|active|completed)$/i.test(
        cleaned
      )
    ) {
      return cleaned;
    }
  }

  // Pattern: "chat with Ramesh", "messages from Ramesh"
  const withMatch = text.match(
    /\b(?:chat|conversation|messages?|thread)\s+(?:with|from|of|for)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s'-]{1,26})/i
  );
  if (withMatch?.[1]) {
    const cleaned = withMatch[1].replace(/\s+(?:please|now|on\s+whatsapp)$/i, "").trim();
    if (cleaned.length >= 2) return cleaned;
  }

  // 5. Show combos tab inside Inventory
  if (/\b(combos?|bundles?)\b/.test(lower) || /(कम्बो|बन्डल)/.test(text)) {
    return {
      matched: true,
      route: "/inventory?tab=combos",
      language,
      titleEn: "Stock Combos",
      titleNe: "स्टक कम्बोहरू",
      detailEn: "Opened Inventory → Combos so you can inspect, edit, or delete bundles.",
      detailNe: "स्टकको कम्बो ट्याब खोलिदिएँ।",
      pageAction: {
        type: "combos_focus",
        scrollTo: "top",
      },
      markSelector: '[data-ai-field="combos-section"]',
      markLabelEn: "Combos",
      markLabelNe: "कम्बोहरू",
    };
  }

  return null;
}

export function parseDeletePosterIntent(
  rawText: string,
  fallbackLang: VoiceLang = "en"
): { productQuery?: string; language: VoiceLang } | null {
  const text = (rawText || "").trim();
  const lower = text.toLowerCase();
  const language = detectSpokenLanguage(text, fallbackLang);

  const isDelete =
    (/\b(delete|remove|trash|erase|discard)\b/.test(lower) &&
      /\b(poster|campaign|photo|ad|image|post)\b/.test(lower)) ||
    /(पोस्टर|प्रचार|फोटो).*(डिलिट|हटाऊ|फाल)/.test(text);

  if (!isDelete) return null;

  const qMatch = text.match(
    /(?:delete|remove|trash|erase)\s+(?:the\s+|this\s+|that\s+|latest\s+|last\s+)?([a-zA-Z\u0900-\u097F\s-]{2,28}?)\s+(?:poster|campaign|photo|ad|image)\b/i
  );
  const cleaned = qMatch?.[1]
    ?.replace(/\b(the|this|that|my|latest|last|campaign|poster|photo)\b/gi, "")
    .trim();

  return {
    productQuery: cleaned && cleaned.length >= 2 ? cleaned : undefined,
    language,
  };
}

export function parseDeleteComboIntent(
  rawText: string,
  fallbackLang: VoiceLang = "en"
): { comboQuery?: string; language: VoiceLang } | null {
  const text = (rawText || "").trim();
  const lower = text.toLowerCase();
  const language = detectSpokenLanguage(text, fallbackLang);

  const isDelete =
    (/\b(delete|remove|trash)\b/.test(lower) && /\b(combo|bundle)\b/.test(lower)) ||
    /(कम्बो|बन्डल).*(डिलिट|हटाऊ)/.test(text);

  if (!isDelete) return null;

  const m = text.match(
    /(?:delete|remove|trash)\s+(?:the\s+|this\s+)?([a-zA-Z\u0900-\u097F\s-]{2,32}?)\s+(?:combo|bundle)\b/i
  );
  const afterM = text.match(
    /(?:delete|remove|trash)\s+(?:the\s+)?(?:combo|bundle)\s+(?:called\s+|named\s+)?([a-zA-Z\u0900-\u097F\s-]{2,32})/i
  );
  const q = (m?.[1] || afterM?.[1] || "")
    .replace(/\b(the|this|that|my)\b/gi, "")
    .trim();

  return {
    comboQuery: q.length >= 2 ? q : undefined,
    language,
  };
}

export function parseCouponDraftIntent(
  rawText: string,
  fallbackLang: VoiceLang = "en"
): { draft: AiCouponDraft; language: VoiceLang } | null {
  const text = (rawText || "").trim();
  const lower = text.toLowerCase();
  const language = detectSpokenLanguage(text, fallbackLang);

  const mentionsCoupon =
    (/\b(add|create|make|set|setup|new|give|apply|open)\b/.test(lower) &&
      /\b(coupon|promo(?:\s*code)?|discount(?:\s*(?:code|rule))?|voucher|offer\s*code)\b/.test(lower)) ||
    /\b(coupon|promo\s*code|voucher)\b/.test(lower) ||
    /(कुपन|छुट\s*कोड|प्रोमो)/.test(text);

  if (!mentionsCoupon) return null;

  // Percent vs Fixed amount
  const pctMatch = text.match(/(\d{1,2})\s*%/);
  const fixedMatch = text.match(/(?:NPR|Rs\.?|₹|\$)\s*(\d{1,6})/i) || text.match(/\b(\d{2,5})\s*(?:npr|rs|rupees|off|discount)\b/i);
  const discountType: "percent" | "fixed" = pctMatch ? "percent" : fixedMatch ? "fixed" : "percent";
  const discountValue = pctMatch
    ? Math.min(90, Math.max(1, Number(pctMatch[1])))
    : fixedMatch
      ? Math.max(1, Number(fixedMatch[1]))
      : 10;

  // Min subtotal e.g. "min 500", "above 1000", "minimum 800"
  const minMatch = text.match(/(?:min(?:imum)?|above|over)\s*(?:NPR|Rs\.?|₹|\$)?\s*(\d{2,6})/i);
  const minSubtotal = minMatch ? Math.max(0, Number(minMatch[1])) : 500;

  // Promo code token (all-caps/alnum word like SAVE15, FESTIVE20, DASH10)
  const codeMatch = text.match(
    /\b(?:code|coupon|promo)\s+(?:named\s+|called\s+)?([A-Za-z][A-Za-z0-9_-]{2,15})\b/i
  ) || text.match(/\b([A-Z][A-Z0-9_-]{3,15})\b/);
  const rawCode = codeMatch?.[1]?.toUpperCase();
  const code =
    rawCode && !/^(CODE|COUPON|PROMO|OFFER|SAVE|SHOW|OPEN|MAKE|LIST|TEST|WITH|FROM|DISCOUNT|RULE)$/.test(rawCode)
      ? rawCode
      : discountType === "percent"
        ? `SAVE${discountValue}`
        : `OFF${discountValue}`;

  return {
    language,
    draft: {
      enabled: true,
      code,
      discount_type: discountType,
      discount_value: discountValue,
      min_subtotal_npr: minSubtotal,
      label:
        discountType === "percent"
          ? `${discountValue}% Off Promo`
          : `${discountValue} Off Promo`,
    },
  };
}


export function extractBillCustomerQuery(rawText: string): string | null {
  const m = rawText.match(
    /\b(?:bill|invoice|order|payment)s?\s+(?:of|for|from)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s'-]{1,26})/i
  );
  if (m?.[1]) {
    const cleaned = m[1].replace(/\s+(?:please|now|proof)$/i, "").trim();
    if (cleaned.length >= 2 && !/^(today|yesterday|all|me|my|this|month|week)$/i.test(cleaned)) {
      return cleaned;
    }
  }
  const ne = rawText.match(/([^\s,?.!]+?)(?:को|का)?\s+(?:बिल|अर्डर|भुक्तानी|पैसा)/);
  if (ne?.[1]) {
    const c = ne[1].trim();
    if (c.length >= 2 && !/^(आज|मेरो|बाँकी|सबै|कुल|हिजो|यस|today)$/i.test(c)) {
      return c;
    }
  }
  return null;
}

/**
 * Resolves deep in-page AI control actions (WhatsApp thread open, Bills proof tabs/filters,
 * scrolling, etc.) across English, Nepali, and Nepglish.
 */
export function resolvePageControlIntent(
  rawText: string,
  fallbackLang: VoiceLang = "en"
): PageControlIntent | null {
  const text = (rawText || "").trim();
  const lower = text.toLowerCase();
  const language = detectSpokenLanguage(text, fallbackLang);
  if (!text) return null;

  // 1. Scroll control anywhere on screen
  if (
    /\b(scroll\s+(?:down|up|top|bottom)|go\s+to\s+(?:the\s+)?(?:top|bottom))\b/.test(lower) ||
    /(तल\s*स्क्रोल|माथि\s*स्क्रोल|तल\s*जाऊ|माथि\s*जाऊ|तल\s*देखाऊ|माथि\s*देखाऊ)/.test(text)
  ) {
    const direction: "top" | "bottom" | "up" | "down" =
      /\btop\b|माथि\s*जाऊ/.test(text)
        ? "top"
        : /\bbottom\b|तल\s*जाऊ/.test(text)
          ? "bottom"
          : /\bup\b|माथि/.test(text)
            ? "up"
            : "down";
    return {
      matched: true,
      language,
      titleEn: `Scrolling ${direction}`,
      titleNe: `${direction === "up" || direction === "top" ? "माथि" : "तल"} स्क्रोल गर्दै`,
      detailEn: `Scrolled the screen ${direction}.`,
      detailNe: `स्क्रिन ${direction === "up" || direction === "top" ? "माथि" : "तल"} स्क्रोल भयो।`,
      pageAction: {
        type: "page_scroll",
        scrollTo: direction,
      },
    };
  }

  // 2. Open/show a specific WhatsApp chat (e.g. "open Ramesh chat", "रमेशको च्याट खोल")
  const chatCustomer = extractChatCustomerQuery(text);
  if (chatCustomer) {
    return {
      matched: true,
      route: "/whatsapp-orders",
      language,
      titleEn: `Opening ${chatCustomer}'s chat`,
      titleNe: `${chatCustomer} को च्याट खोल्दै`,
      detailEn: `Opened WhatsApp and focused ${chatCustomer}'s conversation.`,
      detailNe: `ह्वाट्सएप खोलेर ${chatCustomer} को च्याट देखाइदिएँ।`,
      pageAction: {
        type: "whatsapp_open_chat",
        query: chatCustomer,
        scrollTo: "bottom",
      },
      markSelector: '[data-ai-field="wa-active-header"], [data-ai-field="wa-composer"]',
      markLabelEn: `${chatCustomer}'s chat`,
      markLabelNe: `${chatCustomer} को च्याट`,
    };
  }

  // 3. Filter WhatsApp threads (active / completed chats)
  if (
    /\b(active|completed|unread|pending)\s+(?:whatsapp\s+)?chats?\b/.test(lower) ||
    /(सक्रिय|पूरा|नयाँ)\s*च्याट/.test(text)
  ) {
    const filter: "all" | "active" | "completed" =
      /\bcompleted\b|पूरा/.test(text) ? "completed" : "active";
    return {
      matched: true,
      route: "/whatsapp-orders",
      language,
      titleEn: `Showing ${filter} WhatsApp chats`,
      titleNe: `${filter === "completed" ? "पूरा भएका" : "सक्रिय"} च्याट देखाउँदै`,
      detailEn: `Filtered WhatsApp inbox to ${filter} conversations.`,
      detailNe: `ह्वाट्सएप इनबक्स ${filter === "completed" ? "पूरा भएका" : "सक्रिय"} च्याटमा फिल्टर भयो।`,
      pageAction: {
        type: "whatsapp_open_chat",
        filter,
        scrollTo: "top",
      },
      markSelector: '[data-ai-field="wa-thread-list"]',
      markLabelEn: `${filter} chats`,
      markLabelNe: `च्याट सूची`,
    };
  }

  // 4. Bills / Profit & Loss / Expenses / QR Setup proof — ALWAYS open /chat/payments & switch tab!
  const mentionsProfitOrExpense =
    /\b(profit|loss|p&l|pnl|expense|expenses|accounting|vat|margin|net\s+income|bookkeeping)\b/.test(
      lower
    ) || /(नाफा|नोक्सान|खर्च|हिसाब|भ्याट)/.test(text);

  if (mentionsProfitOrExpense) {
    return {
      matched: true,
      route: "/chat/payments?view=accounting",
      language,
      titleEn: "Profit & Loss proof",
      titleNe: "नाफा-नोक्सान हिसाब",
      detailEn: "Opened Bills → Profit & Loss so you can see every expense and margin live.",
      detailNe: "बिलको नाफा-नोक्सान ट्याब खोलिदिएँ — सबै खर्च र नाफा यहाँ देख्न सक्नुहुन्छ।",
      pageAction: {
        type: "payments_show_proof",
        view: "accounting",
        scrollTo: "top",
      },
      markSelector: '[data-ai-field="payments-tab-accounting"], [data-ai-field="payments-summary"]',
      markLabelEn: "Profit & Loss",
      markLabelNe: "नाफा-नोक्सान",
    };
  }

  const mentionsQr =
    /\b(qr\s*code|esewa\s*qr|khalti\s*qr|qr\s*setup|payment\s*qr)\b/.test(lower) ||
    /(क्यूआर|क्युआर|इ-सेवा\s*क्यूआर|खल्ती\s*क्यूआर)/.test(text);

  if (mentionsQr) {
    return {
      matched: true,
      route: "/chat/payments?view=payments",
      language,
      titleEn: "QR Setup",
      titleNe: "QR सेटअप",
      detailEn: "Opened Bills → QR Setup for eSewa & Khalti.",
      detailNe: "बिलको QR सेटअप ट्याब खोलिदिएँ।",
      pageAction: {
        type: "payments_show_proof",
        view: "payments",
        scrollTo: "top",
      },
      markSelector: '[data-ai-field="payments-tab-payments"]',
      markLabelEn: "QR Setup",
      markLabelNe: "QR सेटअप",
    };
  }

  const billCustomer = extractBillCustomerQuery(text);
  const mentionsPendingBill =
    /\b(pending|unpaid|due|awaiting|owe|owes)\b/.test(lower) &&
    /\b(bills?|orders?|payments?|invoices?|money|amount)\b/.test(lower);
  const mentionsCompletedBill =
    /\b(paid|completed|settled)\b/.test(lower) &&
    /\b(bills?|orders?|payments?|invoices?)\b/.test(lower);
  const mentionsNePendingBill = /(बाँकी|पेन्डिङ|तिर्न\s*बाँकी|लिन\s*बाँकी).*(बिल|पैसा|अर्डर|भुक्तानी)|(बिल|अर्डर).*(बाँकी|पेन्डिङ)/.test(text);
  const mentionsShowBill =
    /\b(show|proof|open|check|view|see|list|find)\b/.test(lower) &&
    /\b(bills?|invoices?|orders?|payments?|receipts?)\b/.test(lower);

  if (billCustomer || mentionsPendingBill || mentionsCompletedBill || mentionsNePendingBill || mentionsShowBill) {
    const status: "all" | "completed" | "pending" =
      mentionsPendingBill || mentionsNePendingBill
        ? "pending"
        : mentionsCompletedBill
          ? "completed"
          : "all";
    const statusQs = status !== "all" ? `?status=${status}` : "";
    return {
      matched: true,
      route: `/chat/payments${statusQs}`,
      language,
      titleEn: billCustomer
        ? `Bill for ${billCustomer}`
        : status === "pending"
          ? "Pending Bills"
          : status === "completed"
            ? "Paid Bills"
            : "Orders & Bills",
      titleNe: billCustomer
        ? `${billCustomer} को बिल`
        : status === "pending"
          ? "बाँकी बिलहरू"
          : status === "completed"
            ? "भुक्तानी भएका बिल"
            : "बिल र अर्डरहरू",
      detailEn: billCustomer
        ? `Opened Bills and filtered for ${billCustomer}.`
        : `Opened Bills tab filtered to ${status === "all" ? "all orders" : status}.`,
      detailNe: billCustomer
        ? `बिल पेज खोलेर ${billCustomer} को बिल देखाइदिएँ।`
        : `बिल पेज खोलेर ${status === "pending" ? "बाँकी" : status === "completed" ? "तिरेका" : "सबै"} बिल देखाइदिएँ।`,
      pageAction: {
        type: "payments_show_proof",
        view: "orders",
        status,
        query: billCustomer || undefined,
        scrollTo: "top",
      },
      markSelector: billCustomer
        ? '[data-ai-order-row], [data-ai-field="payments-table"]'
        : '[data-ai-field="payments-table"], [data-ai-field="payments-summary"]',
      markTextMatch: billCustomer || undefined,
      markLabelEn: billCustomer || (status === "pending" ? "Pending Bills" : "Bills Proof"),
      markLabelNe: billCustomer || (status === "pending" ? "बाँकी बिल" : "बिल प्रमाण"),
    };
  }

  return null;
}
