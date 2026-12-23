import type { VoiceLang } from "./voice-commands.ts";

export interface ScreenPointerTarget {
  shouldPoint: boolean;
  intent: "point" | "none";
  route?: string;
  selector?: string;
  textMatch?: string;
  label?: string;
  pointerStyle?: "beacon" | "ring";
  phase?: "focus" | "fill" | "click" | "success";
  summaryEn?: string;
  summaryNe?: string;
}

export interface EnhancePosterIntent {
  matched: boolean;
  target: "latest" | "first" | "product";
  productQuery?: string;
  preferStudioPhoto: boolean;
  language: VoiceLang;
}

function detectLanguage(text: string, fallback: VoiceLang): VoiceLang {
  if (/[\u0900-\u097F]/.test(text)) return "ne";
  return fallback;
}

function isPureInfoQuestion(lower: string): boolean {
  const hasPointerVerb =
    /\b(where\s+is|where's|wheres|show\s+me|point\s+to|point\s+out|highlight|mark\s+it|locate|find\s+the\s+button|which\s+button|how\s+do\s+i\s+click)\b/.test(
      lower
    ) ||
    /(कहाँ\s*छ|कता\s*छ|देखाऊ|देखाउनु|कुन\s*बटन|चिनो\s*लगाऊ|मार्क\s*गर)/.test(lower);

  if (hasPointerVerb) return false;

  return (
    /\b(how\s+much|how\s+many|what\s+is|what's|total\s+sales|today'?s?\s+sales|revenue|summary|count|stock\s+of|price\s+of|status\s+of|tell\s+me\s+about|explain)\b/.test(
      lower
    ) || /(कति\s*छ|कति\s*भयो|के\s*छ|भन्नुहोस्|जानकारी|बिक्री\s*कति)/.test(lower)
  );
}

const KNOWN_UI_TARGETS: Array<{
  pattern: RegExp;
  route: string;
  selector: string;
  labelEn: string;
  labelNe: string;
  summaryEn: string;
  summaryNe: string;
}> = [
  {
    pattern:
      /\b(send\s+to\s+all|publish\s+all|broadcast\s+button|share\s+all)\b|(सबैमा\s*पठाउ|सबै\s*प्लेटफर्म)/,
    route: "/campaigns",
    selector: '[data-ai-field="send-all-platforms-btn"]',
    labelEn: "Send to all",
    labelNe: "सबैमा पठाउ",
    summaryEn: "Here is the Send to all button on Campaigns.",
    summaryNe: "प्रचार पेजमा 'सबैमा पठाउ' बटन यहाँ छ।",
  },
  {
    pattern:
      /\b(polish|enhance\s+button|upgrade\s+photo\s+button)\b|(फोटो\s*पोलिस|सुधार\s*बटन)/,
    route: "/campaigns",
    selector: '[data-ai-field="polish-poster-btn-0"], [data-ai-field="campaign-card-0"]',
    labelEn: "Polish Photo",
    labelNe: "फोटो पोलिस",
    summaryEn: "Tap Polish right on the poster card to enhance it in place.",
    summaryNe: "पोस्टर कार्डमै 'पोलिस' बटन थिचेर फोटो सुधार्न सक्नुहुन्छ।",
  },
  {
    pattern:
      /\b(create\s+campaign|new\s+campaign|make\s+poster\s+button|campaign\s+button)\b|(नयाँ\s*प्रचार|पोस्टर\s*बटन)/,
    route: "/campaigns",
    selector: 'button',
    labelEn: "Create Campaign",
    labelNe: "नयाँ प्रचार",
    summaryEn: "Use Create Campaign at the top right of Marketing Hub.",
    summaryNe: "मार्केटिङ हबको माथि दायाँ 'Create Campaign' बटन छ।",
  },
  {
    pattern:
      /\b(add\s+item\s+button|new\s+item\s+button|add\s+product\s+button|add\s+stock\s+button)\b|(नयाँ\s*सामान\s*बटन|सामान\s*थप्ने\s*बटन)/,
    route: "/inventory",
    selector: '[data-ai-field="add-item-btn"], button',
    labelEn: "Add Item",
    labelNe: "सामान थप",
    summaryEn: "The Add Item button is right here in Inventory.",
    summaryNe: "स्टक पेजमा 'Add Item' बटन यहाँ छ।",
  },
  {
    pattern:
      /\b(create\s+automation|new\s+automation|automation\s+button)\b|(अटोमेसन\s*बटन|नयाँ\s*अटोमेसन)/,
    route: "/automations",
    selector: '[data-ai-field="automation-create-btn"], button',
    labelEn: "Automations",
    labelNe: "अटोमेसन",
    summaryEn: "Here is where you create and manage automations.",
    summaryNe: "अटोमेसन बनाउने ठाउँ यहाँ छ।",
  },
  {
    pattern:
      /\b(whatsapp\s+composer|message\s+box|reply\s+box|send\s+message\s+box)\b|(म्यासेज\s*बक्स|सन्देश\s*बक्स)/,
    route: "/whatsapp-orders",
    selector: '[data-ai-field="wa-composer"]',
    labelEn: "Message Box",
    labelNe: "म्यासेज बक्स",
    summaryEn: "Here is the WhatsApp message composer.",
    summaryNe: "ह्वाट्सएप म्यासेज लेख्ने बक्स यहाँ छ।",
  },
  {
    pattern:
      /\b(campaign|poster|posters|marketing\s+hub)\b|(प्रचार|पोस्टर|अभियान)/,
    route: "/campaigns",
    selector: '[data-ai-field="campaign-card-0"], [data-ai-field="campaign-grid"]',
    labelEn: "Latest Campaign",
    labelNe: "पछिल्लो पोस्टर",
    summaryEn: "Here are your latest campaign posters.",
    summaryNe: "तपाईंका पछिल्ला प्रचार पोस्टरहरू यहाँ छन्।",
  },
  {
    pattern: /\b(low\s+stock|out\s+of\s+stock)\b|(कम\s*स्टक|सकिन\s*लागेको)/,
    route: "/inventory",
    selector: '[data-ai-field="inventory-list"], main',
    labelEn: "Inventory",
    labelNe: "स्टक सूची",
    summaryEn: "Here is your inventory where low-stock items are highlighted.",
    summaryNe: "कम स्टक भएको सामान यहाँ सूचीमा देख्न सक्नुहुन्छ।",
  },
  {
    pattern: /\b(bills?|payments?|invoices?|orders?)\b|(बिल|भुक्तानी|अर्डर)/,
    route: "/chat/payments",
    selector: '[data-ai-field="payments-table"], main',
    labelEn: "Bills & Payments",
    labelNe: "बिल र भुक्तानी",
    summaryEn: "Here are your bills and payment records.",
    summaryNe: "तपाईंका बिल र भुक्तानीहरू यहाँ छन्।",
  },
  {
    pattern: /\b(settings?|business\s+profile|qr\s+code)\b|(सेटिङ|प्रोफाइल)/,
    route: "/chat/settings",
    selector: '[data-ai-field="settings-form"], main',
    labelEn: "Settings",
    labelNe: "सेटिङ",
    summaryEn: "Here are your shop settings.",
    summaryNe: "पसलको सेटिङ यहाँ छ।",
  },
];

function extractDynamicTextTarget(raw: string): string | null {
  const quoted = raw.match(/["“']([^"”']{2,40})["”']/);
  if (quoted?.[1]?.trim()) return quoted[1].trim();

  const enMatch = raw.match(
    /(?:where\s+is|where's|wheres|show\s+me|point\s+to|point\s+out|highlight|find)\s+(?:the\s+|my\s+|item\s+|product\s+|poster\s+|campaign\s+|button\s+)?([a-zA-Z0-9][a-zA-Z0-9\s-]{1,28})/i
  );
  if (enMatch?.[1]) {
    const cleaned = enMatch[1]
      .replace(/\s+(button|poster|campaign|card|item|product|page|section|on\s+screen|here)$/i, "")
      .trim();
    if (
      cleaned.length >= 2 &&
      !/^(it|this|that|them|everything|all|the|my|me)$/i.test(cleaned)
    ) {
      return cleaned;
    }
  }

  const neMatch = raw.match(/(.{2,26}?)\s+(?:कहाँ\s*छ|कता\s*छ|देखाऊ|देखाउनु)/);
  if (neMatch?.[1]) {
    const cleaned = neMatch[1].replace(/^(मेरो|यो|त्यो)\s+/, "").trim();
    if (cleaned.length >= 2) return cleaned;
  }

  return null;
}

/**
 * Decides whether a user request deserves a visual screen pointer/beacon or should
 * be answered calmly with text/voice alone (no noisy box on pure info questions).
 */
export function resolveScreenPointer(
  rawText: string,
  currentPath: string = "/",
  fallbackLang: VoiceLang = "en"
): ScreenPointerTarget {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const lang = detectLanguage(text, fallbackLang);

  if (!text || isPureInfoQuestion(lower)) {
    return { shouldPoint: false, intent: "none" };
  }

  const isLocationIntent =
    /\b(where\s+is|where's|wheres|show\s+me|point\s+to|point\s+out|highlight|mark|locate|which\s+button|find\s+)\b/.test(
      lower
    ) ||
    /(कहाँ\s*छ|कता\s*छ|देखाऊ|देखाउनु|चिनो\s*लगाऊ|मार्क\s*गर|कुन\s*बटन)/.test(lower);

  if (!isLocationIntent) {
    return { shouldPoint: false, intent: "none" };
  }

  for (const target of KNOWN_UI_TARGETS) {
    if (target.pattern.test(lower)) {
      const isButtonLookup = target.selector === "button";
      return {
        shouldPoint: true,
        intent: "point",
        route: target.route,
        selector: isButtonLookup ? "button" : target.selector,
        textMatch: isButtonLookup ? target.labelEn : undefined,
        label: lang === "ne" ? target.labelNe : target.labelEn,
        pointerStyle: "beacon",
        phase: "focus",
        summaryEn: target.summaryEn,
        summaryNe: target.summaryNe,
      };
    }
  }

  const dynamicName = extractDynamicTextTarget(text);
  if (dynamicName) {
    const fallbackRoute = /campaign|poster/i.test(lower)
      ? "/campaigns"
      : /automation/i.test(lower)
        ? "/automations"
        : /bill|payment|order/i.test(lower)
          ? "/chat/payments"
          : currentPath && currentPath.startsWith("/")
            ? currentPath
            : "/inventory";

    return {
      shouldPoint: true,
      intent: "point",
      route: fallbackRoute,
      selector: '[data-ai-field], article, tr, button, a, h1, h2, h3',
      textMatch: dynamicName,
      label: dynamicName,
      pointerStyle: "beacon",
      phase: "focus",
      summaryEn: `Pointing to ${dynamicName} on screen.`,
      summaryNe: `स्क्रिनमा ${dynamicName} यहाँ देखाउँदै छु।`,
    };
  }

  return { shouldPoint: false, intent: "none" };
}

/**
 * Matches requests to upgrade/polish/replace an EXISTING poster photo in place
 * without creating a duplicate campaign.
 */
export function parseEnhancePosterIntent(
  rawText: string,
  fallbackLang: VoiceLang = "en"
): EnhancePosterIntent | null {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const language = detectLanguage(text, fallbackLang);

  const hasEnhanceVerb =
    /\b(enhance|polish|upgrade|improve|beautify|restyle|transform|make\s+(?:it|this|that).{0,24}(?:marketing|selling|poster|polished|professional|studio|better|brighter)|change\s+(?:this|that|the)?\s*(?:photo|picture|image|pic)|replace\s+(?:this|that|the)?\s*(?:photo|picture|image|pic))\b/.test(
      lower
    ) ||
    /(पोलिस|सुधार|राम्रो\s*बनाउ|पोस्टर\s*बनाउ|फोटो\s*फेर|तस्बिर\s*फेर|फोटो\s*बदल|प्रोफेसनल\s*बनाउ|मार्केटिङ\s*फोटो)/.test(
      lower
    );

  const mentionsPosterOrPhoto =
    /\b(photo|picture|image|pic|poster|campaign|selfie|camera\s+shot|existing)\b/.test(
      lower
    ) || /(फोटो|तस्बिर|पोस्टर|प्रचार|अभियान)/.test(lower);

  const avoidCreateNew =
    !/\b(create\s+(?:a\s+)?new\s+campaign|new\s+campaign\s+for|make\s+(?:a\s+)?new\s+poster)\b/.test(
      lower
    );

  if (!hasEnhanceVerb || !mentionsPosterOrPhoto || !avoidCreateNew) {
    return null;
  }

  const preferStudioPhoto =
    /\b(studio|stock|real\s+product|clean\s+product|replace\s+with)\b/.test(lower) ||
    /(स्टुडियो|नयाँ\s*फोटोले\s*फेर)/.test(lower);

  const productMatch = lower.match(
    /\b(?:for|of)\s+(?:the\s+)?([a-z]{3,24})(?:\s+(?:photo|picture|image|poster|campaign))?\b/
  );
  const candidate = productMatch?.[1];
  const stopWords = new Set([
    "this",
    "that",
    "the",
    "my",
    "photo",
    "picture",
    "image",
    "poster",
    "marketing",
    "selling",
    "polished",
    "studio",
    "existing",
  ]);
  const productQuery =
    candidate && !stopWords.has(candidate) ? candidate : undefined;

  return {
    matched: true,
    target: productQuery ? "product" : "latest",
    productQuery,
    preferStudioPhoto,
    language,
  };
}
