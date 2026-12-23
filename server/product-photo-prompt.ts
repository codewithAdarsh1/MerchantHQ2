/**
 * Builds strict, text-free, exact-quantity prompts for:
 *  - "campaign": elevated editorial commercial studio photo (NO text, NO extra food/props!)
 *  - "catalog": simple plain-background e-commerce product photo (for Stock/Inventory)
 */

export interface PackQuantityInfo {
  count: number;
  unit: string;
  isPacket: boolean;
  label: string;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  dozen: 12,
  pair: 2,
  एक: 1,
  दुई: 2,
  तीन: 3,
  चार: 4,
  पाँच: 5,
  छ: 6,
  सात: 7,
  आठ: 8,
  नौ: 9,
  दस: 10,
  दर्जन: 12,
};

function parseCountToken(raw: string): number | null {
  const clean = raw.trim().toLowerCase();
  if (/^\d{1,3}$/.test(clean)) {
    const n = Number(clean);
    return n >= 1 && n <= 100 ? n : null;
  }
  return WORD_NUMBERS[clean] ?? null;
}

const WEIGHT_OR_VOLUME_UNITS = new Set([
  "kg",
  "kgs",
  "kilo",
  "g",
  "gm",
  "gms",
  "gram",
  "grams",
  "l",
  "ltr",
  "liter",
  "liters",
  "litre",
  "litres",
  "ml",
  "oz",
  "lb",
  "lbs",
]);

const FOOD_OR_PRODUCE_RE =
  /\b(food|fruit|fruits|apple|mango|banana|orange|grape|berry|vegetable|vegetables|tomato|tomatoes|potato|potatoes|onion|onions|carrot|spinach|chili|garlic|ginger|rice|basmati|dal|lentil|flour|atta|wheat|sugar|salt|tea|coffee|milk|curd|paneer|cheese|butter|ghee|oil|bread|biscuit|cookie|noodle|noodles|momo|chowmein|cake|sweet|snack|spice|masala|egg|eggs|meat|chicken|fish|juice|honey|jam|sauce|pickle|achar|टमाटर|आलु|प्याज|चामल|दाल|चिया|दूध|तेल|फलफूल|तरकारी|अण्डा)\b/i;

function isFoodLikeProduct(productName: string): boolean {
  return FOOD_OR_PRODUCE_RE.test(productName);
}

/**
 * Extracts exact item counts from natural text or inventory metadata, e.g.:
 *  - "6 plates in 1 packet" -> { count: 6, unit: "plate", isPacket: true, label: "6 plates in 1 packet" }
 *  - "six plate" -> { count: 6, unit: "plate", isPacket: false, label: "6 plates" }
 *  - "pack of 12 cups" -> { count: 12, unit: "cup", isPacket: true, label: "12 cups in 1 packet" }
 *  - "500g flour" / "1 kg rice" -> null (weight/volume, not countable pieces)
 */
export function extractPackQuantity(
  ...inputs: Array<string | null | undefined>
): PackQuantityInfo | null {
  const combined = inputs.filter(Boolean).join(" ").trim();
  if (!combined) return null;

  const isPacket =
    /\b(pack|packet|bundle|box|bag|set|tray|carton|pouch)\b/i.test(combined) ||
    /(प्याक|प्याकेट|सेट)/.test(combined);

  const countToken =
    "(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|pair|एक|दुई|तीन|चार|पाँच|छ|सात|आठ|नौ|दस|दर्जन)";

  // Pattern 1: "pack of 6 plates" / "packet of six plate"
  const packOfRe = new RegExp(
    `\\b(?:pack|packet|set|box|bundle)\\s+of\\s+${countToken}\\s+([a-zA-Z\\u0900-\\u097F]+)`,
    "i"
  );
  const m1 = combined.match(packOfRe);
  if (m1) {
    const count = parseCountToken(m1[1]);
    const rawUnit = (m1[2] || "").toLowerCase();
    if (count && !WEIGHT_OR_VOLUME_UNITS.has(rawUnit)) {
      const unit = rawUnit.replace(/s$/, "");
      return {
        count,
        unit,
        isPacket: true,
        label: `${count} ${unit}${count > 1 ? "s" : ""} in 1 packet`,
      };
    }
  }

  // Pattern 2: "6 plates in 1 packet" / "six plate" / "12 eggs"
  const qtyRe = new RegExp(
    `(?:^|\\s)${countToken}\\s*(?:x\\s*)?(?:pcs|pieces?|units?)?\\s*([a-zA-Z\\u0900-\\u097F]{2,})?`,
    "i"
  );
  const m2 = combined.match(qtyRe);
  if (m2) {
    const count = parseCountToken(m2[1]);
    if (count) {
      const candidateUnit = (m2[2] || "").toLowerCase();
      // Ignore weight/volume measures ("1 kg", "500 g") and lone "1 packet"
      if (
        WEIGHT_OR_VOLUME_UNITS.has(candidateUnit) ||
        /^(?:packet|pack|box|bundle|in|per|of)$/.test(candidateUnit)
      ) {
        return null;
      }
      // Single item without packet wording is just the standalone product
      if (count === 1 && !isPacket) {
        return null;
      }
      const unit = candidateUnit.replace(/s$/, "") || "item";
      return {
        count,
        unit,
        isPacket,
        label: isPacket
          ? `${count} ${unit}${count > 1 ? "s" : ""} in 1 packet`
          : `${count} ${unit}${count > 1 ? "s" : ""}`,
      };
    }
  }

  return null;
}

/**
 * Strips leading quantity words so we describe the core product cleanly without duplication.
 */
export function cleanCoreProductSubject(productName: string): string {
  return (productName || "retail product")
    .trim()
    .replace(
      /\b(?:pack|packet|set|box|bundle)\s+of\s+\d+\s*/gi,
      ""
    )
    .replace(/\b(?:in\s+(?:1|one)\s+(?:pack|packet|box|set))\b/gi, "")
    .replace(/\s+/g, " ")
    .trim() || "retail product";
}

export function buildStrictNegativePrompt(productName = ""): string {
  const lower = (productName || "").toLowerCase();
  const foodLike = isFoodLikeProduct(lower);
  const tokens: string[] = [];
  if (!foodLike) {
    tokens.push(
      "food",
      "meal",
      "dish",
      "fruit",
      "vegetables",
      "salad",
      "rice",
      "sauce",
      "garnish",
      "herbs"
    );
  } else {
    tokens.push("unrelated extra food", "unrequested toppings", "messy crumbs");
  }
  if (!/\b(flower|bouquet|plant|rose|lotus)\b/i.test(lower)) {
    tokens.push("flowers");
  }
  if (!/\b(cutlery|fork|spoon|knife)\b/i.test(lower)) {
    tokens.push("cutlery", "fork", "spoon");
  }
  if (!/\b(cup|mug|glass)\b/i.test(lower)) {
    tokens.push("cup");
  }
  if (!/\b(napkin|towel|cloth)\b/i.test(lower)) {
    tokens.push("napkin");
  }
  tokens.push(
    "extra items",
    "clutter",
    "lifestyle scene",
    "hands",
    "person",
    "text",
    "words",
    "letters",
    "typography",
    "numbers",
    "logo",
    "brand label",
    "price tag",
    "sticker",
    "badge",
    "ribbon",
    "button",
    "banner",
    "border",
    "white frame",
    "flyer",
    "poster layout",
    "collage",
    "watermark",
    "blurry",
    "dark",
    "low quality"
  );
  return tokens.join(", ");
}

export function buildStrictProductPhotoPrompt(params: {
  productName: string;
  packQuantity?: PackQuantityInfo | null;
  style: "catalog" | "marketing";
  visualNotes?: string;
}): string {
  const core = cleanCoreProductSubject(params.productName);
  const qty = params.packQuantity ?? extractPackQuantity(params.productName, params.visualNotes);
  const foodLike = isFoodLikeProduct(core);

  const subjectPhrase = qty
    ? qty.isPacket
      ? `EXACTLY ${qty.count} identical ${core} (${foodLike ? "clean" : "empty, clean"}, stacked neatly inside or right beside a plain transparent unbranded retail packet — count must clearly show ${qty.count} pieces)`
      : `EXACTLY ${qty.count} identical ${core} (neatly arranged so all ${qty.count} pieces are clearly countable)`
    : `ONLY ${core} (${foodLike ? "fresh, clean" : "clean, empty, unbranded"} standalone retail product)`;

  const notes = params.visualNotes?.trim()
    ? ` Match exact material/color/shape: ${params.visualNotes.trim().slice(0, 120)}.`
    : "";

  const strictNegativeClause = [
    "STRICT PRODUCT ONLY: show ONLY the requested product itself.",
    foodLike
      ? "ZERO unrelated extra items, ZERO extra dishes, ZERO cutlery, ZERO hands, ZERO people."
      : "ZERO food, ZERO meals, ZERO fruit, ZERO vegetables, ZERO garnish, ZERO extra dishes, ZERO cutlery, ZERO unrelated objects, ZERO hands, ZERO people.",
    "ZERO text, ZERO words, ZERO letters, ZERO numbers, ZERO brand names, ZERO logos, ZERO price tags, ZERO stickers, ZERO badges, ZERO buttons, ZERO borders, ZERO frame.",
  ].join(" ");

  if (params.style === "marketing") {
    return [
      `Editorial commercial campaign studio photograph of ${subjectPhrase}.${notes}`,
      "Placed cleanly as the hero centerpiece on a smooth matte warm-toned studio plinth/tabletop,",
      "soft directional golden-hour studio lighting, gentle realistic contact shadow, rich minimal gradient backdrop matched to the product,",
      "crisp commercial photography depth and polish, full-bleed edge-to-edge photograph.",
      strictNegativeClause,
    ].join(" ");
  }

  return [
    `Simple clean e-commerce stock catalog product photo of ${subjectPhrase}.${notes}`,
    "Centered straight-on/slight-angle product shot on a plain solid pure white or very light neutral seamless background,",
    "even soft diffused studio lighting, tiny subtle natural ground shadow, sharp focus end-to-end.",
    "NO lifestyle background, NO colored backdrop, NO decorative staging.",
    strictNegativeClause,
  ].join(" ");
}

export const STRICT_PRODUCT_NEGATIVE_PROMPT = buildStrictNegativePrompt("");
