import fs from "node:fs";
import path from "node:path";

export interface MatchedStudioPhoto {
  key: string;
  fileName: string;
  label: string;
  keywords: RegExp;
}

export const STUDIO_PHOTO_CATALOG: MatchedStudioPhoto[] = [
  {
    key: "tomato",
    fileName: "campaign_tomato_studio_1798022019241.jpg",
    label: "Fresh vine tomatoes studio photo",
    keywords: /\b(tomato|tomatoes|golbheda|golbeda|tamatar|tamater|tamaatar)\b|गोलभेडा|टमाटर/i,
  },
  {
    key: "rice",
    fileName: "campaign_rice_staples_1798022016085.jpg",
    label: "Basmati rice studio photo",
    keywords: /\b(rice|basmati|chamal|chaamal|mansuli|grain|staple|flour|aata|pitho|dal|daal|lentils?)\b|चामल|बासमती|दाल|पिठो/i,
  },
  {
    key: "dairy",
    fileName: "campaign_dairy_fresh_1798022018130.jpg",
    label: "Fresh dairy milk studio photo",
    keywords: /\b(milk|dudh|doodh|dairy|cream|butter|cheese|yogurt|curd|dahi|paneer|ghee)\b|दुध|दूध|दही|पनिर|घिउ/i,
  },
  {
    key: "produce",
    fileName: "campaign_produce_basket_1798022015906.jpg",
    label: "Fresh produce basket studio photo",
    keywords: /\b(veg|vegetable|vegetables|produce|organic|fresh|salad|greens|spinach|saag|onion|pyaj|potato|aalu|carrot|herb|grocery|groceries|tarkari|fruit|fruits|farm)\b|तरकारी|साग|प्याज|आलु|फलफूल/i,
  },
  {
    key: "aloe",
    fileName: "poster_aloe_gel_1796379345021.jpg",
    label: "Aloe gel studio photo",
    keywords: /\b(aloe|gel|soothing|skincare|skin|lotion|moisturizer|cream|cosmetic)\b/i,
  },
  {
    key: "avocado",
    fileName: "poster_avocado_mask_1796379344818.jpg",
    label: "Avocado mask studio photo",
    keywords: /\b(avocado|mask|face\s*mask|beauty|spa|glow|green\s*tea)\b/i,
  },
  {
    key: "serum",
    fileName: "poster_vitamin_serum_1796379345415.jpg",
    label: "Vitamin serum studio photo",
    keywords: /\b(serum|vitamin|oil|essence|dropper|bottle|shampoo|soap|sampu|sabun)\b/i,
  },
  {
    key: "workspace",
    fileName: "hero_commerce_workspace_1796462676513.jpg",
    label: "Shop showcase studio photo",
    keywords: /.+/i,
  },
];

export function matchStudioPhotoEntry(productName: string): MatchedStudioPhoto {
  const clean = (productName || "").trim();
  for (const entry of STUDIO_PHOTO_CATALOG) {
    if (entry.key !== "workspace" && entry.keywords.test(clean)) {
      return entry;
    }
  }
  return STUDIO_PHOTO_CATALOG[STUDIO_PHOTO_CATALOG.length - 1];
}

export function loadMatchedStudioPhotoDataUrl(
  productName: string,
  rootDir: string
): { dataUrl: string; label: string; key: string } | null {
  const entry = matchStudioPhotoEntry(productName);
  const fullPath = path.join(rootDir, "src", "assets", "images", entry.fileName);
  try {
    if (!fs.existsSync(fullPath)) return null;
    const buffer = fs.readFileSync(fullPath);
    if (buffer.length === 0) return null;
    return {
      dataUrl: `data:image/jpeg;base64,${buffer.toString("base64")}`,
      label: entry.label,
      key: entry.key,
    };
  } catch {
    return null;
  }
}
