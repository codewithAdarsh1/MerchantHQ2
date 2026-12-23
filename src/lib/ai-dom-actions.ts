export interface AiMarkDetail {
  selector: string;
  label: string;
  value?: string;
  phase?: "focus" | "fill" | "click" | "success";
  durationMs?: number;
  textMatch?: string;
  pointerStyle?: "ring" | "beacon";
}

export type AiBusyScope =
  | "none"
  | "campaign_create"
  | "campaign_enhance"
  | "automation_create"
  | "inventory_save";

export interface AiBusyDetail {
  scope: AiBusyScope;
  label?: string;
  targetPosterId?: string;
}

export interface AiCouponDraft {
  enabled: boolean;
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  min_subtotal_npr: number;
  label?: string;
}

export interface AiPosterDraft {
  id: string;
  productName: string;
  caption: string;
  imageUrl: string;
  price?: string;
  offer?: string;
  hasExactQuantity?: string;
}

export interface AiPageActionDetail {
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
  posterDraft?: AiPosterDraft;
}

export function emitAiMark(detail: AiMarkDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<AiMarkDetail>("merchanthq:ai-mark", { detail }));
}

export function emitAiMarkSequence(steps: AiMarkDetail[], stepGapMs = 260): void {
  if (typeof window === "undefined") return;
  steps.forEach((step, idx) => {
    window.setTimeout(() => emitAiMark(step), idx * stepGapMs);
  });
}

export function emitWorkspaceRefresh(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("merchanthq:workspace-updated"));
}

export function emitAiBusy(detail: AiBusyDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<AiBusyDetail>("merchanthq:ai-busy", { detail }));
}

export function emitAiPageAction(detail: AiPageActionDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<AiPageActionDetail>("merchanthq:ai-page-action", { detail }));
}

export function performSmartPageScroll(direction: "top" | "bottom" | "up" | "down"): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const candidates = [
    document.querySelector("main"),
    document.querySelector('[data-scroll-container="true"]'),
    document.scrollingElement as HTMLElement | null,
  ].filter((el): el is HTMLElement => Boolean(el));

  const target =
    candidates.find((el) => el.scrollHeight > el.clientHeight + 24) ||
    (document.scrollingElement as HTMLElement | null);

  const delta = Math.max(280, Math.round(window.innerHeight * 0.65));

  if (target && target !== document.scrollingElement && target.scrollHeight > target.clientHeight + 24) {
    if (direction === "top") target.scrollTo({ top: 0, behavior: "smooth" });
    else if (direction === "bottom") target.scrollTo({ top: target.scrollHeight, behavior: "smooth" });
    else if (direction === "up") target.scrollBy({ top: -delta, behavior: "smooth" });
    else target.scrollBy({ top: delta, behavior: "smooth" });
    return;
  }

  if (direction === "top") window.scrollTo({ top: 0, behavior: "smooth" });
  else if (direction === "bottom") window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
  else if (direction === "up") window.scrollBy({ top: -delta, behavior: "smooth" });
  else window.scrollBy({ top: delta, behavior: "smooth" });
}

const CLIENT_NAME_MAP: Record<string, string[]> = {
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

export function expandClientBilingualTerms(query: string): string[] {
  const clean = (query || "").trim().toLowerCase();
  if (!clean) return [];
  const terms = new Set<string>([clean]);
  for (const [dev, romans] of Object.entries(CLIENT_NAME_MAP)) {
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

