import type { VoiceLang } from "./voice-commands.ts";

export interface ScreenMarkEvent {
  type: "ui_mark";
  selector: string;
  label: string;
  value?: string;
  phase?: "focus" | "fill" | "click" | "success";
  delayMs?: number;
}

const ROUTE_ALIASES: Record<string, string> = {
  "/": "/dashboard",
  "/home": "/dashboard",
  "/dashboard": "/dashboard",
  "/chat/dashboard": "/dashboard",
  "/overview": "/dashboard",
  "/inventory": "/inventory",
  "/chat/inventory": "/inventory",
  "/stock": "/inventory",
  "/products": "/inventory",
  "/items": "/inventory",
  "/whatsapp-orders": "/whatsapp-orders",
  "/whatsapp": "/whatsapp-orders",
  "/chat/sales": "/whatsapp-orders",
  "/messages": "/whatsapp-orders",
  "/inbox": "/whatsapp-orders",
  "/payments": "/chat/payments",
  "/chat/payments": "/chat/payments",
  "/bills": "/chat/payments",
  "/orders": "/chat/payments",
  "/accounting": "/chat/payments",
  "/chat/accounts": "/chat/payments",
  "/campaigns": "/campaigns",
  "/marketing": "/campaigns",
  "/posters": "/campaigns",
  "/ads": "/campaigns",
  "/automations": "/automations",
  "/automation": "/automations",
  "/rules": "/automations",
  "/workflows": "/automations",
  "/settings": "/chat/settings",
  "/chat/settings": "/chat/settings",
  "/profile": "/chat/settings",
  "/chat": "/chat",
  "/ai": "/chat",
  "/advisor": "/chat",
};

export const VALID_APP_ROUTES = new Set<string>([
  "/dashboard",
  "/inventory",
  "/whatsapp-orders",
  "/chat/payments",
  "/campaigns",
  "/automations",
  "/chat/settings",
  "/chat",
]);

export function normalizeAppRoute(raw: string): string | null {
  const cleaned = (raw || "").trim().toLowerCase().replace(/\/+$/, "") || "/";
  const mapped = ROUTE_ALIASES[cleaned] || ROUTE_ALIASES[`/${cleaned}`];
  if (mapped && VALID_APP_ROUTES.has(mapped)) {
    return mapped;
  }
  return null;
}

export type ExtendedAgentIntent =
  | {
      kind: "create_campaign";
      productName: string;
      price?: string;
      offer?: string;
      autoPublishAll?: boolean;
      language: VoiceLang;
    }
  | {
      kind: "publish_campaign_all";
      productQuery?: string;
      language: VoiceLang;
    }
  | {
      kind: "create_automation";
      name: string;
      trigger: string;
      action: string;
      channel:
        | "Sales Connector"
        | "Agent Payments"
        | "Inventory Config"
        | "Accounts Agent"
        | "Marketing Hub";
      language: VoiceLang;
    }
  | {
      kind: "toggle_automation";
      name: string;
      enabled: boolean;
      language: VoiceLang;
    }
  | {
      kind: "send_whatsapp_message";
      recipient: string;
      text: string;
      broadcastAll?: boolean;
      language: VoiceLang;
    }
  | {
      kind: "delete_item";
      itemName: string;
      language: VoiceLang;
    }
  | {
      kind: "none";
      language: VoiceLang;
    };

function detectLangSimple(text: string, preferred: VoiceLang): VoiceLang {
  if (/[\u0900-\u097F]/.test(text)) return "ne";
  return preferred;
}

function cleanProductPhrase(raw: string): string {
  return raw
    .replace(
      /\b(with\s+(?:a\s+)?photos?|and\s+(?:send|publish|post)\s+(?:it\s+)?to\s+all(?:\s+platforms?)?|for\s+my\s+shop|for\s+the\s+store|please|pls|now|today|on\s+whatsapp|on\s+instagram|to\s+all\s+platforms?)\b/gi,
      " "
    )
    .replace(/\b(the|a|an)\b/gi, " ")
    .replace(/[?.!,;:"'()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleCaseClean(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export function parseExtendedAgentIntent(
  rawText: string,
  preferredLang: VoiceLang = "en"
): ExtendedAgentIntent {
  const text = (rawText || "").trim();
  const language = detectLangSimple(text, preferredLang);
  if (!text) return { kind: "none", language };

  // 1. Create campaign / poster (with optional auto-publish to all platforms)
  // Check BEFORE publish_campaign_all so "Create a campaign for tomato and send to all platforms" creates first!
  if (
    /\b(create|make|generate|design|build|launch|banau|banaunu)\b|बनाउ|बनाउनु/i.test(text) &&
    /\b(campaign|poster|ad|promo|promotion|post|banner)\b|प्रचार|पोस्टर|विज्ञापन/i.test(text)
  ) {
    const autoPublishAll = /\b(send|publish|post|broadcast)\b.*\b(all|every|platforms?|channels?|everywhere)\b/i.test(
      text
    );
    const forMatch =
      text.match(/\b(?:for|about|of)\s+(?:the\s+)?([^,.!?]+?)(?:\s+(?:at|with|price|offer|rs\.?|npr|and\s+send|and\s+publish|to\s+all|$))/i) ||
      text.match(/(?:campaign|poster|ad|promo|promotion)\s+(?:for|of|about)?\s*([^,.!?]+)/i);
    const priceMatch = text.match(/\b(?:npr|rs\.?|rupees?)\s*(\d+(?:\.\d+)?)\b|\b(\d+(?:\.\d+)?)\s*(?:npr|rs\.?|rupees?|\/\w+)\b/i);
    const offerMatch = text.match(/\b(\d+%\s*off|free\s+delivery|buy\s+\d+\s+get\s+\d+|special\s+offer|discount)\b/i);
    const extracted = forMatch ? cleanProductPhrase(forMatch[1]) : "";
    const productName = titleCaseClean(extracted) || "Featured Product";
    const priceVal = priceMatch?.[1] || priceMatch?.[2];

    return {
      kind: "create_campaign",
      productName,
      price: priceVal ? `NPR ${priceVal}` : undefined,
      offer: offerMatch?.[1] || undefined,
      autoPublishAll,
      language,
    };
  }

  // 2. Publish / send campaign to ALL platforms
  if (
    /\b(send|publish|post|share|broadcast)\b/i.test(text) &&
    /\b(campaign|poster|ad|promo)\b/i.test(text) &&
    /\b(all|every|platforms?|channels?|social|everywhere)\b/i.test(text)
  ) {
    const productMatch = text.match(/\b(?:for|about)\s+([a-zA-Z0-9\s&'-]{2,40}?)(?:\s+(?:to|on|across)\b|$)/i);
    const cleanedProd = productMatch ? cleanProductPhrase(productMatch[1]) : "";
    return {
      kind: "publish_campaign_all",
      productQuery: cleanedProd || undefined,
      language,
    };
  }

  // 3. Toggle automation pause/enable
  if (
    /\b(pause|disable|stop|turn\s+off|enable|activate|resume|turn\s+on)\b/i.test(text) &&
    /\b(automation|rule|workflow|auto[\s-]?reply)\b/i.test(text)
  ) {
    const enabled = /\b(enable|activate|resume|turn\s+on)\b/i.test(text);
    const nameMatch = text.match(/\b(?:automation|rule|workflow)\s+(?:called|named)?\s*([^,.!?]+)/i);
    return {
      kind: "toggle_automation",
      name: (nameMatch?.[1] || (/auto[\s-]?reply/i.test(text) ? "Auto-Reply" : "")).trim(),
      enabled,
      language,
    };
  }

  // 4. Create automation rule
  if (
    /\b(create|add|make|new|set\s*up|build|banau)\b|बनाउ|थप/i.test(text) &&
    /\b(automation|automate|rule|workflow|auto[\s-]?reply)\b|अटोमेसन|नियम/i.test(text)
  ) {
    const cleanRest = text
      .replace(/\b(create|add|make|new|set\s*up|build|a|an|the|please|pls|automation|automate|rule|workflow|called|named)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();

    let channel:
      | "Sales Connector"
      | "Agent Payments"
      | "Inventory Config"
      | "Accounts Agent"
      | "Marketing Hub" = "Sales Connector";
    if (/\b(payment|paid|bill|invoice|esewa|khalti|verify)\b/i.test(text)) {
      channel = "Agent Payments";
    } else if (/\b(stock|inventory|low\s+stock|restock|item)\b/i.test(text)) {
      channel = "Inventory Config";
    } else if (/\b(expense|profit|bookkeeping|vat|ledger|daily\s+summary)\b/i.test(text)) {
      channel = "Accounts Agent";
    } else if (/\b(campaign|poster|promo|instagram|facebook|marketing)\b/i.test(text)) {
      channel = "Marketing Hub";
    }

    const whenThen = cleanRest.match(/when\s+(.+?)\s+(?:then|send|do|reply|alert|create|notify)\s+(.+)/i);
    const nameRaw =
      cleanRest.length >= 3
        ? titleCaseClean(cleanRest.slice(0, 48))
        : channel === "Inventory Config"
          ? "Low Stock Alert"
          : channel === "Agent Payments"
            ? "Payment Confirmation"
            : channel === "Marketing Hub"
              ? "Campaign Auto-Broadcast"
              : "Customer Auto-Reply";

    return {
      kind: "create_automation",
      name: nameRaw,
      trigger: whenThen?.[1]
        ? whenThen[1].trim()
        : channel === "Inventory Config"
          ? "Item drops below low-stock threshold"
          : channel === "Agent Payments"
            ? "Customer payment received"
            : channel === "Marketing Hub"
              ? "New campaign created"
              : "New WhatsApp message received",
      action: whenThen?.[2]
        ? whenThen[2].trim()
        : channel === "Inventory Config"
          ? "Alert shop owner and suggest restock"
          : channel === "Agent Payments"
            ? "Mark bill paid and send receipt on WhatsApp"
            : channel === "Marketing Hub"
              ? "Post campaign to all connected platforms"
              : "Reply with live price and order link",
      channel,
      language,
    };
  }

  // 5. Send WhatsApp / customer message
  if (
    /\b(send|message|msg|text|reply)\b/i.test(text) &&
    (/\b(whatsapp|customer|message|msg)\b/i.test(text) || /\bto\s+[a-zA-Z0-9+]+/i.test(text)) &&
    !/\bcampaign\b/i.test(text)
  ) {
    const broadcastAll = /\b(all\s+customers?|everyone|all\s+buyers?|all\s+threads?|all\s+platforms?)\b/i.test(text);
    const toSayMatch = text.match(
      /\bto\s+([A-Za-z0-9+ ]{2,32}?)\s+(?:saying|that|:|-|message)\s+(.+)$/i
    );
    const simpleToMatch = text.match(/\bmessage\s+([A-Za-z0-9+ ]{2,28}?)\s+(.+)$/i);
    if (broadcastAll) {
      const msgBody =
        text
          .replace(/^.*?\b(?:saying|that|:)\s*/i, "")
          .replace(/^(?:send\s+(?:a\s+)?(?:whatsapp\s+)?message\s+to\s+all(?:\s+customers?)?\s*)/i, "")
          .trim() || "Hello! Check out our latest fresh offers at our shop today.";
      return {
        kind: "send_whatsapp_message",
        recipient: "all",
        text: msgBody,
        broadcastAll: true,
        language,
      };
    }
    if (toSayMatch) {
      return {
        kind: "send_whatsapp_message",
        recipient: toSayMatch[1].trim(),
        text: toSayMatch[2].trim(),
        language,
      };
    }
    if (simpleToMatch) {
      return {
        kind: "send_whatsapp_message",
        recipient: simpleToMatch[1].trim(),
        text: simpleToMatch[2].trim(),
        language,
      };
    }
  }

  return { kind: "none", language };
}

/**
 * Ensures brand/activity/unusual product names like "Skydive", "OpenAI", "iPhone 16",
 * "Yoga Class" are always preserved cleanly without phonetic mangling or rejection.
 */
export function preserveSafeProductName(raw: string): string {
  return (raw || "")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
