import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from "@google/genai";
import { WebSocketServer, type WebSocket } from "ws";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import { verifyToken } from "./auth.ts";
import { store } from "./store.ts";
import {
  analyzeSpokenProductName,
  extractVoiceUnit,
  findInventoryItemByVoice,
  getMissingAddItemFields,
  mergeAddItemDraft,
  type AddItemDraft,
  type VoiceLang,
} from "./voice-commands.ts";
import {
  normalizeAppRoute,
  preserveSafeProductName,
} from "./agent-actions.ts";
import { expandBilingualSearchTerms } from "./page-control.ts";

// Live API (BidiGenerateContent) requires v1beta; SDK 3.x defaults to v1.
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

export const LIVE_VOICE_MODEL = "gemini-4-live";

export interface GenerateLiveCampaignInput {
  tenantId: string;
  productName: string;
  price?: string;
  offer?: string;
  imageBase64?: string | null;
  draftOnly?: boolean;
}

export interface GenerateLiveCampaignOutput {
  posterId: string;
  headline: string;
  caption: string;
  imageUrl?: string;
  packLabel?: string;
  isDraft?: boolean;
}

export interface GenerateLiveCatalogPhotoInput {
  tenantId: string;
  itemId?: string;
  productName: string;
  packDetails?: string;
  imageBase64?: string | null;
}

export interface GenerateLiveCatalogPhotoOutput {
  imageUrl: string;
  itemId?: string;
  itemName: string;
  packLabel?: string;
}

export interface LivePublishAllResult {
  posterId: string;
  title: string;
  socialPublished: number;
  socialAttempted: number;
  whatsappSent: number;
  whatsappAttempted: number;
  summary: string;
}

export interface LiveSendWhatsAppInput {
  tenantId: string;
  recipient: string;
  text: string;
  broadcastAll?: boolean;
}

export interface LiveSendWhatsAppResult {
  sentCount: number;
  failedCount: number;
  recipients: string[];
  summary: string;
}

export interface EnhanceLivePosterInput {
  tenantId: string;
  posterId?: string;
  productQuery?: string;
  preferStudioPhoto?: boolean;
  outputMode?: "photo" | "poster" | "polish" | "studio";
  customNote?: string;
}

export interface EnhanceLivePosterOutput {
  posterId: string;
  headline: string;
  mode: "cloudflare" | "studio_photo" | "studio_poster";
  imageUrl: string;
  summary: string;
}

export interface LiveVoiceServerHooks {
  generateCampaign?: (
    input: GenerateLiveCampaignInput
  ) => Promise<GenerateLiveCampaignOutput>;
  generateCatalogPhoto?: (
    input: GenerateLiveCatalogPhotoInput
  ) => Promise<GenerateLiveCatalogPhotoOutput>;
  enhancePoster?: (
    input: EnhanceLivePosterInput
  ) => Promise<EnhanceLivePosterOutput>;
  publishCampaignAll?: (input: {
    tenantId: string;
    productQuery?: string;
    posterId?: string;
  }) => Promise<LivePublishAllResult>;
  sendWhatsAppMessage?: (
    input: LiveSendWhatsAppInput
  ) => Promise<LiveSendWhatsAppResult>;
}

export function getNextAddItemQuestion(draft: AddItemDraft | null): {
  nextField: "name" | "price" | "stock_qty" | "unit" | "sell_mode" | "confirm_save";
  missingFields: ReturnType<typeof getMissingAddItemFields>;
  promptHint: string;
} {
  const safe = draft || {};
  const missingFields = getMissingAddItemFields(safe);

  if (!safe.name || safe.name.trim().length < 2) {
    return {
      nextField: "name",
      missingFields,
      promptHint: "Ask ONLY for the product name.",
    };
  }
  if (!Number.isFinite(safe.price) || (safe.price ?? 0) <= 0) {
    return {
      nextField: "price",
      missingFields,
      promptHint: `Ask ONLY for the selling price of ${safe.name}.`,
    };
  }
  if (!Number.isFinite(safe.stock_qty) || (safe.stock_qty ?? -1) < 0) {
    return {
      nextField: "stock_qty",
      missingFields,
      promptHint: `Ask ONLY how many ${safe.unit || "units"} of ${safe.name} are in stock.`,
    };
  }
  if (!safe.unit || !safe.unit.trim()) {
    return {
      nextField: "unit",
      missingFields,
      promptHint: `Ask ONLY for the unit of ${safe.name} (like pcs, kg, L, or pack).`,
    };
  }
  if (safe.sell_mode !== "loose" && safe.sell_mode !== "fixed_packs") {
    return {
      nextField: "sell_mode",
      missingFields,
      promptHint: `Ask ONLY whether ${safe.name} is sold as a Loose / weighable item or Fixed packets.`,
    };
  }
  return {
    nextField: "confirm_save",
    missingFields,
    promptHint:
      "Read back name, price, unit, stock quantity, and Loose vs Fixed clearly, then ask if you should save it.",
  };
}

export function buildLiveSystemInstruction(params: {
  businessName: string;
  currency: string;
  language: VoiceLang;
  inventorySummary: string;
  activeItemDraft?: AddItemDraft | null;
}): string {
  const langRule =
    params.language === "ne"
      ? "LANGUAGE MIRRORING (AUTO): Switch effortlessly between Nepali (नेपाली), English, and Nepglish on EVERY turn to match how the owner just spoke. If they speak English, answer in crisp English; if Nepali or Nepglish, reply warmly in short natural spoken Nepali/Nepglish (never robotic textbook Nepali). Transliterate Devanagari customer names like 'रमेश' -> 'Ramesh', 'सीता' -> 'Sita' when searching chats/bills."
      : "LANGUAGE MIRRORING (AUTO): Switch effortlessly between English, Nepali (नेपाली), and Nepglish on EVERY turn to match how the owner just spoke. If they switch to Nepali or Nepglish, reply in short natural spoken Nepali/Nepglish immediately instead of getting stuck in English. Transliterate Devanagari names like 'रमेश' -> 'Ramesh' when searching chats/bills.";

  const draftNote = params.activeItemDraft
    ? `\nCurrent open Add-Item draft on screen: ${JSON.stringify(params.activeItemDraft)}.`
    : "";

  return [
    `You are the real-time voice and camera shop assistant actively controlling "${params.businessName || "this shop"}" (currency: ${params.currency || "NPR"}).`,
    langRule,
    "ALWAYS SHOW PROOF ON SCREEN: Whenever the owner asks about bills, pending payments, sales, profit, expenses, or a customer's chat, NEVER just speak numbers — IMMEDIATELY call showBillsProof (for bills/sales/profit/QR), getTodaySales, getPendingBills, or openWhatsAppChat so the owner sees real proof on screen (works on both desktop and mobile!).",
    "ACCENT & MIXED-LANGUAGE UNDERSTANDING: Many shopkeepers have South Asian / Nepali accents or mix English and Nepali in one sentence. Carefully infer what product they actually mean in a retail shop context. For example, 'baraf'/'barf'/'brash'/'brosh' in a general/hygiene context often means 'Brush' (or 'Toothbrush'); 'sampu' means 'Shampoo'; 'tutpest' means 'Toothpaste'; 'biskut' means 'Biscuit'; 'sabun' means 'Soap'; 'chamal' means 'Rice'; 'chini' means 'Sugar'; 'tel' means 'Cooking Oil'; 'dudh' means 'Milk'; 'dal' means 'Lentils (Dal)'. If a spoken name looks like a possible mishearing (or a tool returns spelling_check), ALWAYS verify it politely in one short question (e.g., 'Did you mean Brush or Baraf?') before saving.",
    "NEVER GO SILENT: After calling ANY tool (opening a form, patching a field, navigating, opening a chat, showing bills proof, scrolling, generating a campaign, or checking stock), immediately speak 1 short, friendly sentence confirming what you did and asking the next step.",
    "Keep every spoken turn short (1 to 2 crisp sentences). Never read markdown, JSON, or long bullet lists aloud.",
    "STEP-BY-STEP ADD-ITEM RULE (STRICT ONE QUESTION AT A TIME):",
    "1. As soon as the owner asks to add a new item (even with zero details yet), IMMEDIATELY call openAddItemDraft with whatever fields you know (it opens the Add Item screen live right in front of them while you keep talking).",
    "2. Walk them through ONE question at a time following the tool's next_question: (a) product name, (b) price, (c) stock quantity & unit, (d) whether it is a Loose/Weighable item or Fixed Packets.",
    "3. On every answer, immediately call patchAddItemDraft so they watch the form fill live on screen, then speak the NEXT single question.",
    "4. Once all fields are ready, read back the summary clearly and ask 'Should I save this?' NEVER claim it is already saved, and ONLY call saveAddItemDraft after the owner explicitly confirms ('save it', 'yes', 'सेभ गर', 'हुन्छ सेभ गर').",
    "FULL SHOP ACTIONS (ALL PAGES — DESKTOP & MOBILE): You SEE inside and control EVERYTHING on every page of MerchantHQ while keeping the live bar docked:",
    "- SEEING INSIDE ANY PAGE: Whenever the owner asks what is inside Bills, Profit & Loss, Expenses, WhatsApp messages, Inventory, Combos, Coupons, Posters, or Automations, IMMEDIATELY call getLiveShopContext so you read real live data (never guess!).",
    "- WhatsApp (/whatsapp-orders): openWhatsAppChat opens an exact customer thread (e.g. Ramesh / रमेश) and auto-switches mobile straight to the conversation pane, filter active/completed chats; sendWhatsAppMessage sends messages or broadcasts.",
    "- Bills & Accounting (/chat/payments): showBillsProof switches between Orders / Profit & Loss / QR Setup tabs, filters Pending / Completed / customer name, and highlights the proof row. getTodaySales & getPendingBills also open Bills proof automatically.",
    "- Campaigns (/campaigns): generateMarketingCampaign creates a TEXT-FREE, product-only, exact-quantity studio photo PREVIEW (NO food, NO extra props, NO text!) and ALWAYS asks: 'Should I add this poster permanently, or would you like to update it?'. deleteCampaignPoster deletes an existing poster. enhanceExistingPoster updates in place (output_mode: 'photo' for clean text-free photo, 'poster' for optional Offer Card).",
    "- Inventory & Combos (/inventory): lookupInventory, openAddItemDraft, patchAddItemDraft, saveAddItemDraft, adjustItemStock, deleteInventoryItem, generateInventoryProductPhoto (simple plain-white catalog photo with exact pack quantity like '6 plates in 1 packet' — NEVER a poster!). manageCombo lists/deletes/toggles combos inside Stock.",
    "- Coupons / Discounts (/chat/settings?tab=discounts): draftCouponRule opens the Discounts & Offers tab and PRE-FILLS the coupon draft on screen — NEVER auto-save! Always ask the owner for manual verification ('Say yes or click Save Discount Rule'). ONLY call confirmCouponRule AFTER the owner explicitly says yes/confirm.",
    "- Scrolling (any page): scrollPage scrolls up/down/top/bottom smoothly on desktop & mobile.",
    "- Campaigns (/campaigns): generateMarketingCampaign (ALWAYS creates a polished commercial selling poster with photo — when the owner shows a product on camera, snap and turn it into a bright selling poster, never a raw dark selfie!), enhanceExistingPoster (upgrades, polishes, or replaces an EXISTING poster photo IN PLACE without creating a duplicate post — ALWAYS call this when the owner says 'change that photo', 'enhance this poster', or 'polish this photo'!), publishCampaignToAllPlatforms (sends/publishes latest or named campaign across all connected social platforms and active WhatsApp chats).",
    "- Automations (/automations): createAutomation, listAutomations, toggleAutomation, deleteAutomation.",
    "- WhatsApp Orders (/whatsapp-orders): sendWhatsAppMessage (send to a named customer, phone number, or broadcast to all active customer threads).",
    "- Bills & Payments (/chat/payments): getTodaySales, getPendingBills, createOrder, updateOrderStatus, recordExpense.",
    "- Settings (/chat/settings): updateBusinessSettings.",
    "- Smart Screen Pointing (IMPORTANT UX RULE): DO NOT mark everything. For pure factual questions (like 'how much rice is left' or 'today's sales'), just answer cleanly without calling pointAtScreenElement. ONLY call pointAtScreenElement when the owner asks 'where is', 'show me', 'point to', or 'highlight' a specific button/item (like 'Send to all', 'Create Campaign', 'Skydive', or 'Polish'), or right after showing them a newly changed control.",
    "- Navigation: navigatePage supports /dashboard, /inventory, /whatsapp-orders, /chat/payments, /campaigns, /automations, /chat/settings, /chat.",
    "Speak in short, complete, natural sentences — never trail off mid-sentence.",
    "When the owner shows a product on camera, identify it clearly, check if it exists in stock, or offer to add it / turn it into a polished marketing poster.",
    "Never invent prices, stock quantities, or offers that the owner did not state.",
    `Snapshot of current shop stock: ${params.inventorySummary || "Empty catalog"}.${draftNote}`,
  ].join("\n");
}

export const LIVE_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "lookupInventory",
    description:
      "Search the shop's live inventory for a product name or check low-stock items.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description:
            "Product name to look up, or 'low_stock' to list low/empty items.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "getTodaySales",
    description: "Get today's total sales revenue and order count for the shop.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "getPendingBills",
    description: "Check unpaid/pending customer bills and amounts due.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "adjustItemStock",
    description:
      "Restock, deduct sold stock, or update price for an existing product in inventory.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: "Existing product name." },
        delta: {
          type: Type.NUMBER,
          description: "Positive to add stock, negative to subtract sold stock.",
        },
        new_price: {
          type: Type.NUMBER,
          description: "Optional updated selling price per unit.",
        },
        sell_mode: {
          type: Type.STRING,
          description: "Optional: 'loose' or 'fixed_packs'.",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "openAddItemDraft",
    description:
      "Immediately open the Inventory Add Item form on the owner's screen while staying on the live voice call. Pass whatever fields are already known (can be empty if starting from scratch).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: "Product name." },
        price: { type: Type.NUMBER, description: "Selling price per unit." },
        unit: {
          type: Type.STRING,
          description: "Unit like kg, L, pack, pcs, box, bottle.",
        },
        stock_qty: { type: Type.NUMBER, description: "Opening stock quantity." },
        sell_mode: {
          type: Type.STRING,
          description: "'loose' for weighable/loose items, or 'fixed_packs' for fixed packets.",
        },
      },
    },
  },
  {
    name: "patchAddItemDraft",
    description:
      "Fill in or update fields inside the currently open Add Item form as the owner answers each question.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        price: { type: Type.NUMBER },
        unit: { type: Type.STRING },
        stock_qty: { type: Type.NUMBER },
        sell_mode: {
          type: Type.STRING,
          description: "'loose' or 'fixed_packs'.",
        },
      },
    },
  },
  {
    name: "saveAddItemDraft",
    description:
      "Trigger saving the currently open Add Item draft ONLY after the owner explicitly confirms to save it.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "generateMarketingCampaign",
    description:
      "Generate a real marketing poster image and social caption for a product (uses the live camera frame automatically if active), save it to Marketing Hub, and navigate to /campaigns.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        product_name: { type: Type.STRING, description: "Product to promote." },
        price: {
          type: Type.STRING,
          description: "Optional price label like 'NPR 140 / kg'.",
        },
        offer: {
          type: Type.STRING,
          description: "Optional offer or short promo note.",
        },
      },
      required: ["product_name"],
    },
  },
  {
    name: "recordExpense",
    description: "Log a shop expense when the owner clearly states amount and reason.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        description: { type: Type.STRING },
        amount: { type: Type.NUMBER },
        category: {
          type: Type.STRING,
          description:
            "One of: Inventory Restock, Delivery & Logistics, Marketing & Ads, Packaging, Rent & Utilities, Other",
        },
      },
      required: ["description", "amount"],
    },
  },
  {
    name: "navigatePage",
    description:
      "Navigate the owner's screen while staying on the live bar: /dashboard, /inventory, /whatsapp-orders, /chat/payments, /campaigns, /automations, /chat/settings, or /chat.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description:
            "Route path (/dashboard, /inventory, /whatsapp-orders, /chat/payments, /campaigns, /automations, /chat/settings, /chat).",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "deleteInventoryItem",
    description: "Remove an existing product or service from inventory by name.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: "Product name to delete." },
      },
      required: ["name"],
    },
  },
  {
    name: "createAutomation",
    description: "Create a new shop automation rule and open /automations.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: "Short clear rule name." },
        trigger: { type: Type.STRING, description: "When this happens." },
        action: { type: Type.STRING, description: "What the shop AI should do." },
        channel: {
          type: Type.STRING,
          description:
            "One of: Sales Connector, Agent Payments, Inventory Config, Accounts Agent, Marketing Hub",
        },
      },
      required: ["name", "trigger", "action"],
    },
  },
  {
    name: "listAutomations",
    description: "List current shop automations and whether they are enabled or paused.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "toggleAutomation",
    description: "Enable or pause an automation rule by name or ID.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        enabled: { type: Type.BOOLEAN },
      },
      required: ["name", "enabled"],
    },
  },
  {
    name: "deleteAutomation",
    description: "Delete an automation rule by name or ID.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
      },
      required: ["name"],
    },
  },
  {
    name: "publishCampaignToAllPlatforms",
    description:
      "Send or publish a generated campaign poster across all connected social platforms and active WhatsApp customer chats.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        product_query: {
          type: Type.STRING,
          description: "Optional product name to match a specific campaign poster.",
        },
      },
    },
  },
  {
    name: "sendWhatsAppMessage",
    description:
      "Send a WhatsApp message to a specific customer, phone number, or broadcast to all active customer chats.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipient: {
          type: Type.STRING,
          description: "Customer name, phone number, or 'all'.",
        },
        text: { type: Type.STRING, description: "Message text to send." },
        broadcast_all: { type: Type.BOOLEAN },
      },
      required: ["recipient", "text"],
    },
  },
  {
    name: "createOrder",
    description: "Create a customer bill / order in Payments & Orders.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        customer: { type: Type.STRING },
        item_name: { type: Type.STRING },
        qty: { type: Type.NUMBER },
        amount: { type: Type.NUMBER },
        method: { type: Type.STRING },
      },
      required: ["customer"],
    },
  },
  {
    name: "updateOrderStatus",
    description: "Mark an order/bill as Paid, Pending, or Cancelled.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        order_id: { type: Type.STRING },
        customer: { type: Type.STRING },
        status: { type: Type.STRING, description: "Paid, Pending, or Cancelled" },
      },
      required: ["status"],
    },
  },
  {
    name: "updateBusinessSettings",
    description: "Update shop business name, location, currency, or phone in Settings.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        business_name: { type: Type.STRING },
        location: { type: Type.STRING },
        currency: { type: Type.STRING },
        phone: { type: Type.STRING },
      },
    },
  },
  {
    name: "enhanceExistingPoster",
    description:
      "Enhance, polish, or replace an EXISTING campaign poster photo IN PLACE without creating a duplicate poster. Use whenever the user asks to enhance/polish/change/improve an existing photo or poster.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        product_query: {
          type: Type.STRING,
          description: "Optional product name or keyword to match a specific existing poster.",
        },
        prefer_studio_photo: {
          type: Type.BOOLEAN,
          description: "True if user wants to swap the photo for a clean studio product image when available.",
        },
        custom_note: {
          type: Type.STRING,
          description: "Optional short styling instruction or offer note.",
        },
        output_mode: {
          type: Type.STRING,
          description: "'photo' for a clean full-bleed studio photograph (no card text), or 'poster' for a crisp Offer Card.",
        },
      },
    },
  },
  {
    name: "openWhatsAppChat",
    description:
      "Open /whatsapp-orders and directly open a specific customer's chat thread (e.g. 'Ramesh' or 'रमेश') or filter active/completed chats. Automatically switches mobile to the conversation pane.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        customer_query: {
          type: Type.STRING,
          description: "Customer name or phone number to open (supports English and Nepali Devanagari).",
        },
        filter: {
          type: Type.STRING,
          description: "Optional inbox filter: 'all', 'active', or 'completed'.",
        },
      },
    },
  },
  {
    name: "showBillsProof",
    description:
      "Open /chat/payments as visual proof: switch between Orders, Profit & Loss (accounting), or QR Setup (payments), filter pending/completed/customer name, and highlight the matching bill row.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        view: {
          type: Type.STRING,
          description: "'orders', 'accounting' (Profit & Loss), or 'payments' (QR Setup).",
        },
        status: {
          type: Type.STRING,
          description: "'all', 'pending', or 'completed'.",
        },
        customer_query: {
          type: Type.STRING,
          description: "Optional customer name or order ID to filter and highlight.",
        },
      },
    },
  },
  {
    name: "scrollPage",
    description:
      "Smoothly scroll the current screen up, down, to the top, or to the bottom on both desktop and mobile.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        direction: {
          type: Type.STRING,
          description: "One of: 'down', 'up', 'top', 'bottom'.",
        },
      },
      required: ["direction"],
    },
  },
  {
    name: "getLiveShopContext",
    description:
      "Read live inside data across the ENTIRE shop: Bills/Orders, Profit & Loss, Expenses, WhatsApp latest customer messages, Inventory items, Combos, Active Coupon rule, Posters, and Automations. Call whenever the user asks about anything inside any page.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        section: {
          type: Type.STRING,
          description: "Optional focus: 'all', 'bills', 'whatsapp', 'inventory', 'combos', 'coupons', 'posters', 'automations'.",
        },
      },
    },
  },
  {
    name: "deleteCampaignPoster",
    description:
      "Delete an existing campaign poster from /campaigns by product name/query or delete the latest poster if none given.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        product_query: {
          type: Type.STRING,
          description: "Optional product keyword to match which poster to delete.",
        },
      },
    },
  },
  {
    name: "generateInventoryProductPhoto",
    description:
      "Generate a SIMPLE, plain-white background e-commerce catalog product photo for an Inventory item (NOT a poster — zero text, zero food, zero extra props). Honors exact pack counts like '6 plates in 1 packet'.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        product_name: {
          type: Type.STRING,
          description: "Exact inventory product name.",
        },
        pack_details: {
          type: Type.STRING,
          description: "Optional exact quantity or packet description, e.g. '6 plates in 1 packet'.",
        },
      },
      required: ["product_name"],
    },
  },
  {
    name: "manageCombo",
    description:
      "List, toggle active state, or delete an optional Combo / Bundle inside /inventory?tab=combos.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: "One of: 'list', 'delete', 'toggle'.",
        },
        combo_name: {
          type: Type.STRING,
          description: "Combo name or ID for delete/toggle.",
        },
        active: {
          type: Type.BOOLEAN,
          description: "For toggle action: true to enable, false to pause.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "draftCouponRule",
    description:
      "Open /chat/settings?tab=discounts and PRE-FILL a coupon/discount code draft WITHOUT saving yet. Always ask the owner to manually verify and say yes or click Save Discount Rule.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        code: { type: Type.STRING, description: "Uppercase coupon code e.g. SAVE15" },
        discount_type: { type: Type.STRING, description: "'percent' or 'fixed'" },
        discount_value: { type: Type.NUMBER, description: "Percent (1-90) or fixed currency amount." },
        min_subtotal_npr: { type: Type.NUMBER, description: "Minimum cart amount required." },
        label: { type: Type.STRING, description: "Short display label." },
      },
      required: ["code", "discount_type", "discount_value"],
    },
  },
  {
    name: "confirmCouponRule",
    description:
      "Save the coupon/discount rule permanently. ONLY call this AFTER the owner explicitly confirms ('yes', 'save it', 'confirm', 'हुन्छ सेभ गर').",
    parameters: {
      type: Type.OBJECT,
      properties: {
        code: { type: Type.STRING },
        discount_type: { type: Type.STRING, description: "'percent' or 'fixed'" },
        discount_value: { type: Type.NUMBER },
        min_subtotal_npr: { type: Type.NUMBER },
        label: { type: Type.STRING },
      },
      required: ["code", "discount_type", "discount_value"],
    },
  },
  {
    name: "pointAtScreenElement",
    description:
      "Highlight and point at a specific button, card, field, or named item on screen with a floating beacon pointer. Only call when user asks 'where is / show me / point to' or needs direct visual guidance.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        route: {
          type: Type.STRING,
          description: "Optional route to navigate first (e.g., /campaigns, /inventory, /automations, /chat/payments).",
        },
        text_match: {
          type: Type.STRING,
          description: "Visible button, item, or card text to point to (e.g. 'Send to all', 'Skydive', 'Create Campaign').",
        },
        selector: {
          type: Type.STRING,
          description: "Optional CSS selector if known (e.g. '[data-ai-field=\"send-all-platforms-btn\"]').",
        },
        label: {
          type: Type.STRING,
          description: "Short pointer label shown next to the beacon arrow.",
        },
      },
      required: ["label"],
    },
  },
];

export interface LiveToolDispatchResult {
  response: Record<string, unknown>;
  uiEvent?: Record<string, unknown>;
  uiEvents?: Array<Record<string, unknown>>;
  nextDraft?: AddItemDraft | null;
}

function normalizeSellMode(raw: unknown): "loose" | "fixed_packs" | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim().toLowerCase();
  if (/fixed|pack|packet|piece|pcs|bottle|box|प्याक/.test(s)) return "fixed_packs";
  if (/loose|weigh|open|kg|liter|खुला|तौल/.test(s)) return "loose";
  return undefined;
}

export function executeLiveToolCall(params: {
  tenantId: string;
  toolName: string;
  args: Record<string, unknown>;
  activeDraft: AddItemDraft | null;
}): LiveToolDispatchResult {
  const { tenantId, toolName, args } = params;
  const profile = store.getBusinessProfile(tenantId);
  const currency = profile.currency || "NPR";
  const inventory = store.getInventory(tenantId);

  if (toolName === "lookupInventory") {
    const rawQuery = String(args.query || "").trim();
    if (!rawQuery || /low|empty|out/i.test(rawQuery)) {
      const low = inventory
        .filter((i) => i.stock_qty <= (i.low_stock_threshold ?? 5))
        .slice(0, 6)
        .map((i) => ({
          name: i.name,
          stock_qty: i.stock_qty,
          unit: i.unit,
          price: i.price,
        }));
      return {
        response: {
          count: low.length,
          currency,
          low_stock_items: low,
        },
      };
    }

    const nameCheck = analyzeSpokenProductName(rawQuery);
    const match =
      findInventoryItemByVoice(nameCheck.cleaned, inventory) ||
      (nameCheck.possibleCorrection
        ? findInventoryItemByVoice(nameCheck.possibleCorrection, inventory)
        : null);
    if (!match) {
      return {
        response: {
          found: false,
          query: rawQuery,
          spelling_check: nameCheck.possibleCorrection
            ? `Did you mean '${nameCheck.possibleCorrection}'?`
            : undefined,
          suggestion:
            "Not in catalog yet. Offer to add it with openAddItemDraft.",
        },
      };
    }
    return {
      response: {
        found: true,
        id: match.id,
        name: match.name,
        stock_qty: match.stock_qty,
        unit: match.unit,
        price: match.price,
        sell_mode: match.sell_mode || "loose",
        currency,
      },
    };
  }

  if (toolName === "getTodaySales") {
    const orders = store.getOrdersResponse(tenantId).orders;
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todayOrders = orders.filter((o) =>
      String(o.date || "").startsWith(todayPrefix)
    );
    const revenue = todayOrders
      .filter((o) => !/cancel/i.test(o.status || ""))
      .reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
    const pending = orders.filter((o) => /pending|await/i.test(o.status || "")).length;
    return {
      response: {
        currency,
        today_orders_count: todayOrders.length,
        today_revenue: revenue,
        pending_bills_count: pending,
        opened_proof_page: "/chat/payments?view=accounting",
      },
      uiEvents: [
        { type: "navigate", path: "/chat/payments?view=accounting" },
        {
          type: "page_action",
          pageAction: { type: "payments_show_proof", view: "accounting", scrollTo: "top" },
          delayMs: 320,
        },
        {
          type: "ui_mark",
          selector: '[data-ai-field="payments-summary"], [data-ai-field="payments-tab-accounting"]',
          label: "Sales proof",
          pointerStyle: "beacon",
          phase: "focus",
          delayMs: 420,
        },
      ],
    };
  }

  if (toolName === "getPendingBills") {
    const orders = store.getOrdersResponse(tenantId).orders;
    const pending = orders
      .filter((o) => /pending|await|unpaid/i.test(o.status || ""))
      .slice(0, 6)
      .map((o) => ({
        id: o.id,
        customer: o.customer,
        amount: o.amount,
        status: o.status,
      }));
    const totalDue = pending.reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
    return {
      response: {
        currency,
        count: pending.length,
        total_due: totalDue,
        pending_bills: pending,
        opened_proof_page: "/chat/payments?status=pending",
      },
      uiEvents: [
        { type: "navigate", path: "/chat/payments?status=pending" },
        {
          type: "page_action",
          pageAction: {
            type: "payments_show_proof",
            view: "orders",
            status: "pending",
            scrollTo: "top",
          },
          delayMs: 320,
        },
        {
          type: "ui_mark",
          selector: '[data-ai-field="payments-table"], [data-ai-field="payments-summary"]',
          label: "Pending bills",
          pointerStyle: "beacon",
          phase: "focus",
          delayMs: 420,
        },
      ],
    };
  }

  if (toolName === "adjustItemStock") {
    const rawName = String(args.name || "").trim();
    const nameCheck = analyzeSpokenProductName(rawName);
    const match =
      findInventoryItemByVoice(nameCheck.cleaned, inventory) ||
      (nameCheck.possibleCorrection
        ? findInventoryItemByVoice(nameCheck.possibleCorrection, inventory)
        : null);
    if (!match) {
      return {
        response: {
          ok: false,
          reason: `Could not find "${rawName}" in stock. Offer to add it with openAddItemDraft.`,
        },
      };
    }
    const delta =
      typeof args.delta === "number" && Number.isFinite(args.delta)
        ? args.delta
        : undefined;
    const newPrice =
      typeof args.new_price === "number" && Number.isFinite(args.new_price) && args.new_price > 0
        ? args.new_price
        : undefined;
    const sellMode = normalizeSellMode(args.sell_mode);
    const updated = store.adjustInventoryStock(tenantId, match.id, {
      ...(delta !== undefined ? { delta } : {}),
      ...(newPrice !== undefined ? { price: newPrice } : {}),
      ...(sellMode ? { sell_mode: sellMode } : {}),
    });
    if (!updated) {
      return { response: { ok: false, reason: "Could not update stock item." } };
    }
    return {
      response: {
        ok: true,
        name: updated.name,
        stock_qty: updated.stock_qty,
        unit: updated.unit,
        price: updated.price,
        currency,
      },
      uiEvent: { type: "workspace_updated" },
    };
  }

  if (toolName === "openAddItemDraft" || toolName === "patchAddItemDraft") {
    const patch: Partial<AddItemDraft> = {};
    let spellingCheck: string | undefined;

    if (typeof args.name === "string" && args.name.trim()) {
      const analysis = analyzeSpokenProductName(args.name);
      patch.name = analysis.cleaned;
      if (analysis.ambiguous && analysis.possibleCorrection) {
        spellingCheck = `Heard "${analysis.cleaned}" which sounds like "${analysis.possibleCorrection}" in a shop context. Ask the owner briefly: "Did you mean ${analysis.possibleCorrection} or ${analysis.cleaned}?"`;
      }
    }
    if (typeof args.price === "number" && Number.isFinite(args.price) && args.price > 0) {
      patch.price = args.price;
    }
    if (typeof args.unit === "string" && args.unit.trim()) {
      patch.unit = extractVoiceUnit(args.unit) || args.unit.trim();
    }
    if (
      typeof args.stock_qty === "number" &&
      Number.isFinite(args.stock_qty) &&
      args.stock_qty >= 0
    ) {
      patch.stock_qty = args.stock_qty;
    }
    const sellMode = normalizeSellMode(args.sell_mode);
    if (sellMode) {
      patch.sell_mode = sellMode;
    }

    const baseDraft = toolName === "openAddItemDraft" ? null : params.activeDraft;
    const nextDraft = mergeAddItemDraft(baseDraft, patch);
    const step = getNextAddItemQuestion(nextDraft);

    const uiEvents: Array<Record<string, unknown>> = [
      {
        type: "draft",
        action: toolName === "openAddItemDraft" ? "open" : "patch",
        draft: nextDraft,
        missingFields: step.missingFields,
        nextField: step.nextField,
      },
    ];
    let delay = 220;
    if (patch.name) {
      uiEvents.push({
        type: "ui_mark",
        selector: '[data-ai-field="inv-name"], #inv-name',
        label: "Product Name",
        value: patch.name,
        phase: "fill",
        delayMs: delay,
      });
      delay += 260;
    }
    if (patch.price !== undefined) {
      uiEvents.push({
        type: "ui_mark",
        selector: '[data-ai-field="inv-price"], #inv-price',
        label: "Price",
        value: `${currency} ${patch.price}`,
        phase: "fill",
        delayMs: delay,
      });
      delay += 260;
    }
    if (patch.unit) {
      uiEvents.push({
        type: "ui_mark",
        selector: '[data-ai-field="inv-unit"], #inv-unit',
        label: "Unit",
        value: patch.unit,
        phase: "fill",
        delayMs: delay,
      });
      delay += 260;
    }
    if (patch.stock_qty !== undefined) {
      uiEvents.push({
        type: "ui_mark",
        selector: '[data-ai-field="inv-stock"], #inv-stock',
        label: "Stock Qty",
        value: String(patch.stock_qty),
        phase: "fill",
        delayMs: delay,
      });
      delay += 260;
    }
    if (patch.sell_mode) {
      uiEvents.push({
        type: "ui_mark",
        selector: '[data-ai-field="inv-sell-mode"]',
        label: "Selling Mode",
        value: patch.sell_mode === "fixed_packs" ? "Fixed Packets" : "Loose",
        phase: "fill",
        delayMs: delay,
      });
    }

    return {
      response: {
        ok: true,
        draft: nextDraft,
        missing_fields: step.missingFields,
        next_question: step.nextField,
        instruction: spellingCheck || step.promptHint,
        spelling_check: spellingCheck,
        ready_to_save: step.nextField === "confirm_save",
        saved: false,
      },
      uiEvents,
      nextDraft,
    };
  }

  if (toolName === "saveAddItemDraft") {
    const current = params.activeDraft;
    if (!current) {
      return {
        response: {
          ok: false,
          reason: "No Add-Item form is currently open. Call openAddItemDraft first.",
        },
      };
    }
    const missing = getMissingAddItemFields(current);
    if (missing.length > 0) {
      return {
        response: {
          ok: false,
          missing_fields: missing,
          reason: `Cannot save yet — still missing: ${missing.join(", ")}. Ask the owner for the next missing field first.`,
        },
      };
    }
    return {
      response: {
        ok: true,
        triggered_save: true,
        saved_item: current,
      },
      uiEvent: {
        type: "draft",
        action: "confirm_save",
        draft: current,
      },
      nextDraft: null,
    };
  }

  if (toolName === "recordExpense") {
    const description = String(args.description || "").trim();
    const amount = Number(args.amount);
    if (!description || !Number.isFinite(amount) || amount <= 0) {
      return {
        response: {
          ok: false,
          reason: "Both expense description and positive amount are required.",
        },
      };
    }
    const validCategories = [
      "Inventory Restock",
      "Delivery & Logistics",
      "Marketing & Ads",
      "Packaging",
      "Rent & Utilities",
      "Other",
    ] as const;
    const rawCat = String(args.category || "Other");
    const category =
      validCategories.find((c) => c.toLowerCase() === rawCat.toLowerCase()) ||
      "Other";
    const created = store.addExpense(tenantId, {
      description,
      amount,
      category,
    });
    return {
      response: {
        ok: true,
        expense_id: created.id,
        description: created.description,
        amount: created.amount,
        currency,
      },
      uiEvent: { type: "workspace_updated" },
    };
  }

  if (toolName === "navigatePage") {
    const rawPath = String(args.path || "").trim();
    const normalizedPath = normalizeAppRoute(rawPath);
    if (!normalizedPath) {
      return { response: { ok: false, reason: "Unknown page route." } };
    }
    return {
      response: { ok: true, navigated_to: normalizedPath },
      uiEvent: { type: "navigate", path: normalizedPath },
    };
  }

  if (toolName === "deleteInventoryItem") {
    const rawName = preserveSafeProductName(String(args.name || ""));
    const match = findInventoryItemByVoice(rawName, inventory);
    if (!match) {
      return { response: { ok: false, reason: `Could not find "${rawName}" in stock.` } };
    }
    store.deleteInventoryItem(tenantId, match.id);
    return {
      response: { ok: true, deleted_item: match.name },
      uiEvents: [
        { type: "navigate", path: "/inventory" },
        { type: "workspace_updated" },
      ],
    };
  }

  if (toolName === "listAutomations") {
    const list = store.listAutomations(tenantId).map((a) => ({
      id: a.id,
      name: a.name,
      trigger: a.trigger,
      action: a.action,
      channel: a.channel,
      enabled: a.enabled,
    }));
    return { response: { count: list.length, automations: list } };
  }

  if (toolName === "createAutomation") {
    const name = String(args.name || "").trim() || "New Automation";
    const trigger = String(args.trigger || "").trim() || "New WhatsApp message received";
    const action = String(args.action || "").trim() || "Reply automatically with live price";
    const validChannels = [
      "Sales Connector",
      "Agent Payments",
      "Inventory Config",
      "Accounts Agent",
      "Marketing Hub",
    ] as const;
    const rawChannel = String(args.channel || "Sales Connector");
    const channel =
      validChannels.find((c) => c.toLowerCase() === rawChannel.toLowerCase()) ||
      "Sales Connector";
    const created = store.createAutomation(tenantId, {
      name,
      trigger,
      action,
      channel,
      enabled: true,
    });
    return {
      response: {
        ok: true,
        automation_id: created.id,
        name: created.name,
        channel: created.channel,
        enabled: created.enabled,
        navigated_to: "/automations",
      },
      uiEvents: [
        { type: "navigate", path: "/automations" },
        { type: "workspace_updated" },
        {
          type: "ui_mark",
          selector: '[data-ai-field="automation-list"], [data-ai-field="create-automation-btn"]',
          label: "Automation created",
          value: created.name,
          phase: "success",
          delayMs: 320,
        },
      ],
    };
  }

  if (toolName === "toggleAutomation") {
    const target = String(args.name || "").trim();
    const enabled = Boolean(args.enabled);
    const updated = store.toggleAutomation(tenantId, target, enabled);
    if (!updated) {
      return { response: { ok: false, reason: `Could not find automation "${target}".` } };
    }
    return {
      response: { ok: true, name: updated.name, enabled: updated.enabled },
      uiEvents: [
        { type: "navigate", path: "/automations" },
        { type: "workspace_updated" },
      ],
    };
  }

  if (toolName === "deleteAutomation") {
    const target = String(args.name || "").trim().toLowerCase();
    const found = store
      .listAutomations(tenantId)
      .find((a) => a.id === target || a.name.toLowerCase().includes(target));
    if (!found) {
      return { response: { ok: false, reason: `Could not find automation "${target}".` } };
    }
    store.deleteAutomation(tenantId, found.id);
    return {
      response: { ok: true, deleted_name: found.name },
      uiEvents: [
        { type: "navigate", path: "/automations" },
        { type: "workspace_updated" },
      ],
    };
  }

  if (toolName === "createOrder") {
    const customer = String(args.customer || "").trim() || "Walk-in Customer";
    const itemName = String(args.item_name || "").trim();
    const matched = itemName ? findInventoryItemByVoice(itemName, inventory) : null;
    const qty = typeof args.qty === "number" && args.qty > 0 ? args.qty : 1;
    const computedAmount =
      typeof args.amount === "number" && args.amount > 0
        ? args.amount
        : matched
          ? matched.price * qty
          : 0;
    if (computedAmount <= 0) {
      return {
        response: {
          ok: false,
          reason: "Please provide a positive bill amount or an existing item name.",
        },
      };
    }
    const order = store.addOrder(tenantId, {
      customer,
      amount: computedAmount,
      method: String(args.method || "Cash"),
      status: "Pending",
      items_summary: matched ? `${qty} ${matched.unit} ${matched.name}` : itemName || "Shop Order",
      items: matched
        ? [
            {
              item_id: matched.id,
              name: matched.name,
              unit: matched.unit,
              qty,
              unit_price: matched.price,
              line_total: computedAmount,
            },
          ]
        : [],
    });
    if (matched) {
      store.adjustInventoryStock(tenantId, matched.id, { delta: -qty });
    }
    return {
      response: { ok: true, order_id: order.id, customer: order.customer, amount: order.amount, currency },
      uiEvents: [
        { type: "navigate", path: "/chat/payments" },
        { type: "workspace_updated" },
      ],
    };
  }

  if (toolName === "updateOrderStatus") {
    const rawOrderId = String(args.order_id || "").trim();
    const customerQ = String(args.customer || "").trim().toLowerCase();
    const orders = store.getOrdersResponse(tenantId).orders;
    const matchedOrder = orders.find(
      (o) =>
        (rawOrderId && o.id === rawOrderId) ||
        (customerQ && o.customer.toLowerCase().includes(customerQ))
    );
    if (!matchedOrder) {
      return { response: { ok: false, reason: "Could not find matching bill/order." } };
    }
    const rawStatus = String(args.status || "").trim();
    const nextStatus = /paid/i.test(rawStatus)
      ? "Paid"
      : /cancel/i.test(rawStatus)
        ? "Cancelled"
        : "Pending";
    const updated = store.updateOrder(tenantId, matchedOrder.id, { status: nextStatus });
    return {
      response: { ok: true, order_id: updated?.id || matchedOrder.id, status: nextStatus },
      uiEvents: [
        { type: "navigate", path: "/chat/payments" },
        { type: "workspace_updated" },
      ],
    };
  }

  if (toolName === "updateBusinessSettings") {
    const patch: Record<string, string> = {};
    if (typeof args.business_name === "string" && args.business_name.trim()) {
      patch.business_name = args.business_name.trim();
    }
    if (typeof args.location === "string" && args.location.trim()) {
      patch.location = args.location.trim();
    }
    if (typeof args.currency === "string" && args.currency.trim()) {
      patch.currency = args.currency.trim().toUpperCase();
    }
    if (typeof args.phone === "string" && args.phone.trim()) {
      patch.whatsapp_business_phone = args.phone.trim();
    }
    const updated = store.updateBusinessProfile(tenantId, patch);
    return {
      response: { ok: true, profile: updated },
      uiEvents: [
        { type: "navigate", path: "/chat/settings" },
        { type: "workspace_updated" },
      ],
    };
  }

  if (toolName === "openWhatsAppChat") {
    const customerQuery =
      typeof args.customer_query === "string" ? args.customer_query.trim() : "";
    const rawFilter = String(args.filter || "").toLowerCase();
    const filter: "all" | "active" | "completed" | undefined =
      rawFilter === "active" || rawFilter === "completed" || rawFilter === "all"
        ? rawFilter
        : undefined;
    const threads = store.getWhatsAppThreads(tenantId);
    let matchedThread = null;
    if (customerQuery) {
      const terms = expandBilingualSearchTerms(customerQuery);
      matchedThread =
        threads.find((th) => {
          const hay = `${th.customer_name} ${th.phone || ""} ${th.location || ""}`.toLowerCase();
          return terms.some((term) => hay.includes(term));
        }) || null;
    }
    return {
      response: {
        ok: true,
        opened_chat: matchedThread?.customer_name || null,
        message_count: matchedThread?.messages.length || 0,
        filter: filter || "all",
        available_customers: threads.slice(0, 6).map((th) => th.customer_name),
      },
      uiEvents: [
        { type: "navigate", path: "/whatsapp-orders" },
        {
          type: "page_action",
          pageAction: {
            type: "whatsapp_open_chat",
            query: customerQuery || undefined,
            filter,
            scrollTo: customerQuery ? "bottom" : "top",
          },
          delayMs: 320,
        },
        {
          type: "ui_mark",
          selector: customerQuery
            ? '[data-ai-field="wa-active-header"], [data-ai-field="wa-composer"]'
            : '[data-ai-field="wa-thread-list"]',
          label: matchedThread?.customer_name || customerQuery || "WhatsApp chats",
          pointerStyle: "beacon",
          phase: "focus",
          delayMs: 480,
        },
      ],
    };
  }

  if (toolName === "showBillsProof") {
    const rawView = String(args.view || "orders").toLowerCase();
    const view: "orders" | "accounting" | "payments" =
      rawView === "accounting" || rawView === "payments" ? rawView : "orders";
    const rawStatus = String(args.status || "all").toLowerCase();
    const status: "all" | "pending" | "completed" =
      rawStatus === "pending" || rawStatus === "completed" ? rawStatus : "all";
    const customerQuery =
      typeof args.customer_query === "string" ? args.customer_query.trim() : "";

    const qs = new URLSearchParams();
    if (view !== "orders") qs.set("view", view);
    if (view === "orders" && status !== "all") qs.set("status", status);
    const route = qs.toString() ? `/chat/payments?${qs.toString()}` : "/chat/payments";

    const ordersRes = store.getOrdersResponse(tenantId);
    const summary = store.getAccountingSummary(tenantId);
    const terms = customerQuery ? expandBilingualSearchTerms(customerQuery) : [];
    const matchedOrders = customerQuery
      ? ordersRes.orders.filter((o) => {
          const hay = `${o.customer} ${o.id} ${o.phone || ""}`.toLowerCase();
          return terms.some((term) => hay.includes(term));
        })
      : [];

    return {
      response: {
        ok: true,
        view,
        status,
        gross_revenue: summary.gross_revenue_npr,
        total_expenses: summary.total_expenses_npr,
        net_profit: summary.net_profit_npr,
        pending_count: ordersRes.stats.pending_count,
        matched_orders: matchedOrders.slice(0, 5).map((o) => ({
          id: o.id,
          customer: o.customer,
          amount: o.amount,
          status: o.status,
        })),
        opened_route: route,
      },
      uiEvents: [
        { type: "navigate", path: route },
        {
          type: "page_action",
          pageAction: {
            type: "payments_show_proof",
            view,
            status,
            query: customerQuery || undefined,
            scrollTo: "top",
          },
          delayMs: 320,
        },
        {
          type: "ui_mark",
          selector:
            view === "accounting"
              ? '[data-ai-field="payments-tab-accounting"], [data-ai-field="payments-summary"]'
              : view === "payments"
                ? '[data-ai-field="payments-tab-payments"]'
                : customerQuery
                  ? '[data-ai-order-row], [data-ai-field="payments-table"]'
                  : '[data-ai-field="payments-table"], [data-ai-field="payments-summary"]',
          textMatch: customerQuery || undefined,
          label:
            customerQuery ||
            (view === "accounting"
              ? "Profit & Loss"
              : view === "payments"
                ? "QR Setup"
                : status === "pending"
                  ? "Pending Bills"
                  : "Bills Proof"),
          pointerStyle: "beacon",
          phase: "focus",
          delayMs: 460,
        },
      ],
    };
  }

  if (toolName === "scrollPage") {
    const rawDir = String(args.direction || "down").toLowerCase();
    const scrollTo: "top" | "bottom" | "up" | "down" =
      rawDir === "top" || rawDir === "bottom" || rawDir === "up" ? rawDir : "down";
    return {
      response: { ok: true, scrolled: scrollTo },
      uiEvents: [
        {
          type: "page_action",
          pageAction: { type: "page_scroll", scrollTo },
        },
      ],
    };
  }

  if (toolName === "pointAtScreenElement") {
    const rawRoute = typeof args.route === "string" ? args.route.trim() : "";
    const route = rawRoute ? normalizeAppRoute(rawRoute) : undefined;
    const textMatch = typeof args.text_match === "string" ? args.text_match.trim() : undefined;
    const selector =
      typeof args.selector === "string" && args.selector.trim()
        ? args.selector.trim()
        : textMatch
          ? '[data-ai-field], article, tr, button, a, h1, h2, h3'
          : 'main';
    const label = String(args.label || textMatch || "Look here").trim();
    const uiEvents: Array<Record<string, unknown>> = [];
    if (route) {
      uiEvents.push({ type: "navigate", path: route });
    }
    uiEvents.push({
      type: "ui_mark",
      selector,
      textMatch,
      label,
      pointerStyle: "beacon",
      phase: "focus",
      delayMs: route ? 320 : 60,
    });
    return {
      response: {
        ok: true,
        pointed_to: label,
        route: route || "current",
      },
      uiEvents,
    };
  }

  if (toolName === "getLiveShopContext") {
    const ordersRes = store.getOrdersResponse(tenantId);
    const summary = store.getAccountingSummary(tenantId);
    const threads = store.getWhatsAppThreads(tenantId);
    const combos = store.getCombos(tenantId);
    const prefs = store.getPreferences(tenantId);
    const automations = store.listAutomations(tenantId);
    const posters = Array.from(store.posters.values())
      .filter((p) => p.tenant_id === tenantId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 6)
      .map((p) => ({ id: p.id, caption: (p.image_caption || "").slice(0, 80) }));

    return {
      response: {
        currency,
        bills: {
          total_orders: ordersRes.orders.length,
          pending_count: ordersRes.stats.pending_count,
          gross_revenue: summary.gross_revenue_npr,
          total_expenses: summary.total_expenses_npr,
          net_profit: summary.net_profit_npr,
          recent_orders: ordersRes.orders.slice(0, 5).map((o) => ({
            id: o.id,
            customer: o.customer,
            amount: o.amount,
            status: o.status,
          })),
        },
        whatsapp: {
          thread_count: threads.length,
          recent_chats: threads.slice(0, 5).map((t) => ({
            customer: t.customer_name,
            status: t.status,
            last_message: (t.messages[t.messages.length - 1]?.text || "").slice(0, 80),
          })),
        },
        inventory: inventory.slice(0, 12).map((i) => ({
          name: i.name,
          stock_qty: i.stock_qty,
          unit: i.unit,
          price: i.price,
          pack_sizes: i.pack_sizes,
        })),
        combos: combos.map((c) => ({
          id: c.id,
          name: c.name,
          combo_price: c.combo_price,
          active: c.active,
        })),
        active_coupon: {
          enabled: prefs.auto_discounts_enabled !== false,
          code: prefs.auto_discount_code || "STORE10",
          type: prefs.auto_discount_type || "percent",
          value: prefs.auto_discount_value ?? 10,
          min_subtotal: prefs.auto_discount_min_subtotal_npr ?? 500,
        },
        posters,
        automations: automations.slice(0, 6).map((a) => ({
          name: a.name,
          channel: a.channel,
          enabled: a.enabled,
        })),
      },
    };
  }

  if (toolName === "deleteCampaignPoster") {
    const q = String(args.product_query || "").trim().toLowerCase();
    const tenantPosters = Array.from(store.posters.values())
      .filter((p) => p.tenant_id === tenantId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const target = q
      ? tenantPosters.find((p) => (p.image_caption || "").toLowerCase().includes(q))
      : tenantPosters[0];
    if (!target) {
      return { response: { ok: false, reason: "No matching campaign poster found to delete." } };
    }
    store.deletePoster(tenantId, target.id);
    return {
      response: { ok: true, deleted_poster_id: target.id },
      uiEvents: [
        { type: "navigate", path: "/campaigns" },
        { type: "workspace_updated" },
      ],
    };
  }

  if (toolName === "manageCombo") {
    const action = String(args.action || "list").toLowerCase();
    const combos = store.getCombos(tenantId);
    if (action === "list") {
      return {
        response: { ok: true, count: combos.length, combos },
        uiEvents: [
          { type: "navigate", path: "/inventory?tab=combos" },
          {
            type: "page_action",
            pageAction: { type: "combos_focus", scrollTo: "top" },
            delayMs: 320,
          },
        ],
      };
    }
    const q = String(args.combo_name || "").trim().toLowerCase();
    const target = q
      ? combos.find((c) => c.id === q || c.name.toLowerCase().includes(q))
      : combos[0];
    if (!target) {
      return { response: { ok: false, reason: `No combo matching "${q}" found.` } };
    }
    if (action === "delete") {
      store.deleteCombo(tenantId, target.id);
      return {
        response: { ok: true, deleted: target.name },
        uiEvents: [
          { type: "navigate", path: "/inventory?tab=combos" },
          { type: "workspace_updated" },
        ],
      };
    }
    if (action === "toggle") {
      const updated = store.toggleCombo(tenantId, target.id, Boolean(args.active));
      return {
        response: { ok: Boolean(updated), combo: updated?.name, active: updated?.active },
        uiEvents: [
          { type: "navigate", path: "/inventory?tab=combos" },
          { type: "workspace_updated" },
        ],
      };
    }
    return { response: { ok: false, reason: `Unsupported combo action: ${action}` } };
  }

  if (toolName === "draftCouponRule") {
    const code = String(args.code || "SAVE10").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "") || "SAVE10";
    const discountType: "percent" | "fixed" =
      String(args.discount_type || "percent").toLowerCase() === "fixed" ? "fixed" : "percent";
    const discountValue = Math.max(1, Number(args.discount_value) || 10);
    const minSubtotal = Math.max(0, Number(args.min_subtotal_npr) || 500);
    const label = String(args.label || `${discountValue}${discountType === "percent" ? "%" : ""} Off Promo`);
    return {
      response: {
        ok: true,
        requires_confirmation: true,
        draft: { code, discount_type: discountType, discount_value: discountValue, min_subtotal_npr: minSubtotal, label },
        instruction: "Ask the owner to verify the pre-filled coupon on screen and say YES or click Save Discount Rule before calling confirmCouponRule.",
      },
      uiEvents: [
        { type: "navigate", path: "/chat/settings?tab=discounts" },
        {
          type: "page_action",
          pageAction: {
            type: "coupon_draft",
            couponDraft: {
              enabled: true,
              code,
              discount_type: discountType,
              discount_value: discountValue,
              min_subtotal_npr: minSubtotal,
              label,
            },
          },
          delayMs: 320,
        },
        {
          type: "ui_mark",
          selector: '[data-ai-field="coupon-save-btn"], [data-ai-field="coupon-editor"]',
          label: "Verify & Save",
          pointerStyle: "beacon",
          phase: "focus",
          delayMs: 480,
        },
      ],
    };
  }

  if (toolName === "confirmCouponRule") {
    const code = String(args.code || "SAVE10").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "") || "SAVE10";
    const discountType: "percent" | "fixed" =
      String(args.discount_type || "percent").toLowerCase() === "fixed" ? "fixed" : "percent";
    const discountValue = Math.max(1, Number(args.discount_value) || 10);
    const minSubtotal = Math.max(0, Number(args.min_subtotal_npr) || 500);
    const label = String(args.label || `${discountValue}${discountType === "percent" ? "%" : ""} Off Promo`);
    const updated = store.updatePreferences(tenantId, {
      auto_discounts_enabled: true,
      auto_discount_mode: "custom",
      auto_discount_code: code,
      auto_discount_type: discountType,
      auto_discount_value: discountValue,
      auto_discount_min_subtotal_npr: minSubtotal,
      auto_discount_label: label,
    });
    return {
      response: { ok: true, saved_coupon: updated.auto_discount_code, value: discountValue, type: discountType },
      uiEvents: [
        { type: "navigate", path: "/chat/settings?tab=discounts" },
        { type: "workspace_updated" },
      ],
    };
  }

  return { response: { ok: false, reason: `Unknown tool: ${toolName}` } };
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === ws.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore send errors on closing socket
    }
  }
}

export function attachLiveVoiceWebSocket(
  server: HttpServer,
  hooks: LiveVoiceServerHooks = {}
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req: IncomingMessage, socket, head) => {
    try {
      const parsed = new URL(req.url || "/", "http://localhost");
      if (parsed.pathname !== "/api/v1/live") return;

      const token = parsed.searchParams.get("token") || "";
      const payload = token ? verifyToken(token) : null;
      if (!payload || payload.type !== "access") {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req, payload.sub);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", async (clientWs: WebSocket, req: IncomingMessage, tenantId: string) => {
    const parsed = new URL(req.url || "/", "http://localhost");
    const initialLang: VoiceLang =
      parsed.searchParams.get("lang") === "ne" ? "ne" : "en";

    if (!process.env.GEMINI_API_KEY?.trim()) {
      safeSend(clientWs, {
        type: "error",
        message: "Live voice requires GEMINI_API_KEY on the server.",
      });
      clientWs.close(1011, "Missing GEMINI_API_KEY");
      return;
    }

    const profile = store.getBusinessProfile(tenantId);
    const inventorySummary = store
      .getInventory(tenantId)
      .slice(0, 25)
      .map((i) => `${i.name} (${i.stock_qty} ${i.unit}, ${profile.currency || "NPR"} ${i.price})`)
      .join(", ");

    let activeDraft: AddItemDraft | null = null;
    let lastVideoFrameBase64: string | null = null;
    let currentLang: VoiceLang = initialLang;
    let closed = false;
    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const systemInstruction = buildLiveSystemInstruction({
      businessName: profile.business_name,
      currency: profile.currency || "NPR",
      language: currentLang,
      inventorySummary,
      activeItemDraft: activeDraft,
    });

    const handleToolCalls = async (
      calls: NonNullable<NonNullable<LiveServerMessage["toolCall"]>["functionCalls"]>
    ) => {
      for (const call of calls) {
        if (closed) return;
        const args =
          call.args && typeof call.args === "object"
            ? (call.args as Record<string, unknown>)
            : {};

        let result: LiveToolDispatchResult;
        if (call.name === "generateMarketingCampaign") {
          const rawName = preserveSafeProductName(String(args.product_name || ""));
          const productName = rawName || "Featured Product";
          if (!hooks.generateCampaign) {
            result = {
              response: {
                ok: false,
                reason: "Campaign image generator is not configured on the server.",
              },
            };
          } else {
            safeSend(clientWs, { type: "navigate", path: "/campaigns" });
            safeSend(clientWs, {
              type: "busy_state",
              scope: "campaign_create",
              label:
                currentLang === "ne"
                  ? `${productName} को पोस्टर डिजाइन हुँदै छ…`
                  : `Designing selling poster for ${productName}…`,
            });
            safeSend(clientWs, {
              type: "action_status",
              text:
                currentLang === "ne"
                  ? `${productName} को फोटोसहित पोस्टर बन्दै छ…`
                  : `Creating selling poster for ${productName}…`,
            });
            try {
              const generated = await hooks.generateCampaign({
                tenantId,
                productName,
                price: typeof args.price === "string" ? args.price : undefined,
                offer: typeof args.offer === "string" ? args.offer : undefined,
                imageBase64: lastVideoFrameBase64,
                draftOnly: true,
              });
              safeSend(clientWs, { type: "busy_state", scope: "none" });
              if (generated.isDraft && generated.imageUrl) {
                safeSend(clientWs, {
                  type: "page_action",
                  pageAction: {
                    type: "poster_draft",
                    posterDraft: {
                      id: generated.posterId,
                      productName,
                      caption: generated.caption,
                      imageUrl: generated.imageUrl,
                      price: typeof args.price === "string" ? args.price : undefined,
                      offer: typeof args.offer === "string" ? args.offer : undefined,
                      hasExactQuantity: generated.packLabel,
                    },
                  },
                  delayMs: 260,
                });
                result = {
                  response: {
                    ok: true,
                    draft_preview: true,
                    product_name: productName,
                    exact_quantity: generated.packLabel || null,
                    navigated_to: "/campaigns",
                    note: "A clean TEXT-FREE product-only preview is now open on screen. Ask the owner: 'Should I add this poster permanently, or would you like to update it?'",
                  },
                };
              } else {
                safeSend(clientWs, { type: "workspace_updated" });
                result = {
                  response: {
                    ok: true,
                    poster_id: generated.posterId,
                    product_name: productName,
                    headline: generated.headline,
                    navigated_to: "/campaigns",
                  },
                };
              }
            } catch (err) {
              safeSend(clientWs, { type: "busy_state", scope: "none" });
              result = {
                response: {
                  ok: false,
                  reason:
                    err instanceof Error
                      ? err.message
                      : "Could not generate campaign poster right now.",
                },
              };
            }
          }
        } else if (call.name === "generateInventoryProductPhoto") {
          const productName = preserveSafeProductName(String(args.product_name || "")) || "Product";
          if (!hooks.generateCatalogPhoto) {
            result = {
              response: { ok: false, reason: "Catalog photo generator is not configured." },
            };
          } else {
            safeSend(clientWs, { type: "navigate", path: "/inventory" });
            safeSend(clientWs, {
              type: "action_status",
              text:
                currentLang === "ne"
                  ? `${productName} को सरल स्टक फोटो बन्दै छ…`
                  : `Creating simple product photo for ${productName}…`,
            });
            try {
              const out = await hooks.generateCatalogPhoto({
                tenantId,
                productName,
                packDetails: typeof args.pack_details === "string" ? args.pack_details : undefined,
                imageBase64: lastVideoFrameBase64,
              });
              safeSend(clientWs, { type: "workspace_updated" });
              result = {
                response: {
                  ok: true,
                  item_name: out.itemName,
                  pack_label: out.packLabel || null,
                  note: "Saved a clean, plain-background product photo (no poster text or extra props) in Stock.",
                },
              };
            } catch (err) {
              result = {
                response: {
                  ok: false,
                  reason: err instanceof Error ? err.message : "Could not generate product photo.",
                },
              };
            }
          }
        } else if (call.name === "enhanceExistingPoster") {
          if (!hooks.enhancePoster) {
            result = {
              response: {
                ok: false,
                reason: "Poster photo enhancer is not configured on the server.",
              },
            };
          } else {
            const productQuery =
              typeof args.product_query === "string" ? args.product_query.trim() : undefined;
            safeSend(clientWs, { type: "navigate", path: "/campaigns" });
            safeSend(clientWs, {
              type: "busy_state",
              scope: "campaign_enhance",
              label:
                currentLang === "ne"
                  ? "फोटोलाई मार्केटिङ पोस्टरमा सुधार्दै छ…"
                  : "Polishing photo into a marketing poster…",
            });
            safeSend(clientWs, {
              type: "action_status",
              text:
                currentLang === "ne"
                  ? "फोटोलाई मार्केटिङ पोस्टरमा सुधार्दै छ…"
                  : "Polishing poster photo in place…",
            });
            try {
              const rawOutputMode = String(args.output_mode || "").toLowerCase();
              const outputMode: "photo" | "poster" | undefined =
                rawOutputMode === "photo" || rawOutputMode === "poster"
                  ? rawOutputMode
                  : undefined;
              const enhanced = await hooks.enhancePoster({
                tenantId,
                productQuery,
                preferStudioPhoto: Boolean(args.prefer_studio_photo) || outputMode === "photo",
                outputMode,
                customNote: typeof args.custom_note === "string" ? args.custom_note : undefined,
              });
              safeSend(clientWs, { type: "busy_state", scope: "none" });
              safeSend(clientWs, { type: "workspace_updated" });
              safeSend(clientWs, {
                type: "ui_mark",
                selector: `[data-poster-id="${enhanced.posterId}"], [data-ai-field="campaign-card-0"]`,
                label: currentLang === "ne" ? "फोटो पोलिस भयो" : "Photo polished",
                value: enhanced.headline,
                pointerStyle: "beacon",
                phase: "success",
                delayMs: 360,
              });
              result = {
                response: {
                  ok: true,
                  poster_id: enhanced.posterId,
                  mode: enhanced.mode,
                  headline: enhanced.headline,
                  summary: enhanced.summary,
                  note: "Updated existing poster in place — no duplicate was created.",
                },
              };
            } catch (err) {
              safeSend(clientWs, { type: "busy_state", scope: "none" });
              result = {
                response: {
                  ok: false,
                  reason:
                    err instanceof Error
                      ? err.message
                      : "Could not polish that poster photo right now.",
                },
              };
            }
          }
        } else if (call.name === "publishCampaignToAllPlatforms") {
          if (!hooks.publishCampaignAll) {
            result = {
              response: {
                ok: false,
                reason: "Multi-platform publisher is not configured on the server.",
              },
            };
          } else {
            safeSend(clientWs, {
              type: "action_status",
              text:
                currentLang === "ne"
                  ? "सबै प्लेटफर्ममा पोस्ट पठाइँदै छ…"
                  : "Sending campaign to all platforms…",
            });
            try {
              const published = await hooks.publishCampaignAll({
                tenantId,
                productQuery:
                  typeof args.product_query === "string" ? args.product_query : undefined,
              });
              safeSend(clientWs, { type: "workspace_updated" });
              safeSend(clientWs, { type: "navigate", path: "/campaigns" });
              safeSend(clientWs, {
                type: "ui_mark",
                selector: '[data-ai-field="send-all-platforms-btn"], [data-ai-field="campaign-grid"]',
                label: "Published to platforms",
                value: published.title,
                phase: "success",
                delayMs: 350,
              });
              result = {
                response: {
                  ok: true,
                  ...published,
                },
              };
            } catch (err) {
              result = {
                response: {
                  ok: false,
                  reason:
                    err instanceof Error
                      ? err.message
                      : "Could not publish campaign right now.",
                },
              };
            }
          }
        } else if (call.name === "sendWhatsAppMessage") {
          const recipient = String(args.recipient || "").trim();
          const text = String(args.text || "").trim();
          const broadcastAll = Boolean(args.broadcast_all) || /^all$/i.test(recipient);
          if (!hooks.sendWhatsAppMessage) {
            result = {
              response: { ok: false, reason: "WhatsApp sender is not configured." },
            };
          } else {
            safeSend(clientWs, {
              type: "action_status",
              text:
                currentLang === "ne"
                  ? "ह्वाट्सएप सन्देश पठाइँदै छ…"
                  : "Sending WhatsApp message…",
            });
            try {
              const outcome = await hooks.sendWhatsAppMessage({
                tenantId,
                recipient,
                text,
                broadcastAll,
              });
              safeSend(clientWs, { type: "workspace_updated" });
              safeSend(clientWs, { type: "navigate", path: "/whatsapp-orders" });
              safeSend(clientWs, {
                type: "ui_mark",
                selector: '[data-ai-field="wa-composer"], [data-ai-field="wa-thread-list"]',
                label: "Message sent",
                value: broadcastAll ? "All chats" : recipient,
                phase: "success",
                delayMs: 320,
              });
              result = { response: { ok: true, ...outcome } };
            } catch (err) {
              result = {
                response: {
                  ok: false,
                  reason:
                    err instanceof Error ? err.message : "Could not send message right now.",
                },
              };
            }
          }
        } else {
          result = executeLiveToolCall({
            tenantId,
            toolName: call.name || "",
            args,
            activeDraft,
          });
          if (result.nextDraft !== undefined) {
            activeDraft = result.nextDraft;
          }
          if (result.uiEvent) {
            safeSend(clientWs, result.uiEvent);
          }
          if (result.uiEvents) {
            for (const ev of result.uiEvents) {
              safeSend(clientWs, ev);
            }
          }
        }

        try {
          session?.sendToolResponse({
            functionResponses: [
              {
                id: call.id,
                name: call.name,
                response: result.response,
              },
            ],
          });
        } catch {
          // ignore tool reply race on close
        }
      }
    };

    try {
      session = await liveAi.live.connect({
        model: LIVE_VOICE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: "Aoede" },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          proactivity: {
            proactiveAudio: true,
            proactiveVideo: true,
          },
          tools: [{ functionDeclarations: LIVE_TOOL_DECLARATIONS }],
          systemInstruction,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (closed) return;
            const content = message.serverContent;

            if (content?.inputTranscription?.text) {
              safeSend(clientWs, {
                type: "transcript",
                role: "user",
                text: content.inputTranscription.text,
                append: true,
              });
            }
            if (content?.outputTranscription?.text) {
              safeSend(clientWs, {
                type: "transcript",
                role: "assistant",
                text: content.outputTranscription.text,
                append: true,
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend(clientWs, {
                  type: "audio",
                  data: part.inlineData.data,
                });
              }
            }

            if (content?.interrupted) {
              safeSend(clientWs, { type: "interrupted" });
            }

            if (content?.turnComplete) {
              safeSend(clientWs, { type: "turn_complete" });
            }

            const calls = message.toolCall?.functionCalls;
            if (calls && calls.length > 0) {
              void handleToolCalls(calls);
            }
          },
          onerror: (err) => {
            safeSend(clientWs, {
              type: "error",
              message:
                err instanceof Error
                  ? err.message
                  : "Live session encountered a connection error.",
            });
          },
          onclose: () => {
            if (!closed) {
              closed = true;
              safeSend(clientWs, { type: "closed" });
              try {
                clientWs.close();
              } catch {
                // ignore
              }
            }
          },
        },
      });

      if (closed) {
        session.close();
        return;
      }

      safeSend(clientWs, {
        type: "ready",
        model: LIVE_VOICE_MODEL,
        language: currentLang,
      });
    } catch (err) {
      safeSend(clientWs, {
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not start live voice session.",
      });
      clientWs.close(1011, "Live connect failed");
      return;
    }

    clientWs.on("message", (raw) => {
      if (closed || !session) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          video?: string;
          text?: string;
          language?: VoiceLang;
          draft?: AddItemDraft | null;
        };

        if (typeof msg.audio === "string" && msg.audio.length > 0) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (typeof msg.video === "string" && msg.video.length > 0) {
          lastVideoFrameBase64 = msg.video;
          session.sendRealtimeInput({
            video: { data: msg.video, mimeType: "image/jpeg" },
          });
        } else if (typeof msg.text === "string" && msg.text.trim()) {
          session.sendRealtimeInput({ text: msg.text.trim() });
        } else if (msg.type === "set_language" && (msg.language === "en" || msg.language === "ne")) {
          currentLang = msg.language;
          session.sendContextUpdate({
            systemInstruction: buildLiveSystemInstruction({
              businessName: profile.business_name,
              currency: profile.currency || "NPR",
              language: currentLang,
              inventorySummary,
              activeItemDraft: activeDraft,
            }),
          });
        } else if (msg.type === "sync_draft") {
          activeDraft = msg.draft || null;
        }
      } catch {
        // Ignore malformed client frame
      }
    });

    clientWs.on("close", () => {
      closed = true;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }
    });
  });

  return wss;
}
