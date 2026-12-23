import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Sparkles } from "lucide-react";
import type { AiMarkDetail } from "@/lib/ai-dom-actions";

interface ActiveBox {
  id: number;
  top: number;
  left: number;
  width: number;
  height: number;
  label: string;
  value?: string;
  phase: "focus" | "fill" | "click" | "success";
  pointerStyle: "ring" | "beacon";
}

const PHASE_COLORS: Record<ActiveBox["phase"], { ring: string; bg: string; text: string; arrow: string }> = {
  focus: {
    ring: "border-sky-500 shadow-[0_0_0_4px_rgba(14,165,233,0.2)]",
    bg: "bg-sky-600",
    text: "text-white",
    arrow: "text-sky-500",
  },
  fill: {
    ring: "border-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.24)]",
    bg: "bg-emerald-600",
    text: "text-white",
    arrow: "text-emerald-500",
  },
  click: {
    ring: "border-teal-500 shadow-[0_0_0_5px_rgba(20,184,166,0.28)]",
    bg: "bg-teal-700",
    text: "text-white",
    arrow: "text-teal-500",
  },
  success: {
    ring: "border-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.3)]",
    bg: "bg-emerald-700",
    text: "text-white",
    arrow: "text-emerald-500",
  },
};

function isVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  return true;
}

function findTargetElement(detail: AiMarkDetail): HTMLElement | null {
  const needle = (detail.textMatch || "").trim().toLowerCase();

  // First try exact selector list if no textMatch filter or matching text
  if (detail.selector) {
    try {
      const candidates = Array.from(document.querySelectorAll(detail.selector)) as HTMLElement[];
      if (needle) {
        // Prefer the smallest visible element containing the text so we point tightly at the control/row
        const matches = candidates
          .filter((el) => isVisible(el) && (el.innerText || el.getAttribute("aria-label") || "").toLowerCase().includes(needle))
          .sort((a, b) => {
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            return ra.width * ra.height - rb.width * rb.height;
          });
        if (matches[0]) return matches[0];
      } else {
        const visible = candidates.find(isVisible);
        if (visible) return visible;
      }
    } catch {
      // Fallback to text search below
    }
  }

  // Fallback text search across visible buttons, links, rows, cards, headings, and inputs
  if (needle) {
    const pool = Array.from(
      document.querySelectorAll("button, a, article, tr, [data-ai-field], h1, h2, h3, label")
    ) as HTMLElement[];
    const matches = pool
      .filter((el) => isVisible(el) && (el.innerText || el.getAttribute("aria-label") || "").toLowerCase().includes(needle))
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return ra.width * ra.height - rb.width * rb.height;
      });
    if (matches[0]) return matches[0];
  }

  return null;
}

export default function AiScreenHighlighter() {
  const [box, setBox] = useState<ActiveBox | null>(null);
  const timerRef = useRef<number | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    const onMark = (ev: Event) => {
      const detail = (ev as CustomEvent<AiMarkDetail>).detail;
      if (!detail?.selector && !detail?.textMatch) return;

      const tryHighlight = (attempt: number) => {
        const el = findTargetElement(detail);
        if (!el) {
          if (attempt < 10) {
            window.setTimeout(() => tryHighlight(attempt + 1), 170);
          }
          return;
        }

        try {
          el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
        } catch {
          // ignore scroll errors
        }

        const measure = () => {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) return;
          const id = ++seqRef.current;
          setBox({
            id,
            top: Math.max(4, rect.top - 5),
            left: Math.max(4, rect.left - 5),
            width: Math.min(window.innerWidth - 8, rect.width + 10),
            height: rect.height + 10,
            label: detail.label,
            value: detail.value,
            phase: detail.phase || "fill",
            pointerStyle: detail.pointerStyle || "ring",
          });

          if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
          }
          timerRef.current = window.setTimeout(() => {
            setBox((prev) => (prev && prev.id === id ? null : prev));
          }, detail.durationMs ?? 3800);
        };

        window.setTimeout(measure, 100);
      };

      tryHighlight(0);
    };

    const clearOnResize = () => setBox(null);

    window.addEventListener("merchanthq:ai-mark", onMark);
    window.addEventListener("resize", clearOnResize);
    return () => {
      window.removeEventListener("merchanthq:ai-mark", onMark);
      window.removeEventListener("resize", clearOnResize);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!box) return null;
  const palette = PHASE_COLORS[box.phase];
  const labelAbove = box.top > 56;
  const isBeacon = box.pointerStyle === "beacon";
  const clampedLabelLeft = Math.min(
    Math.max(0, 0),
    Math.max(0, window.innerWidth - box.left - 240)
  );

  return (
    <div
      aria-live="polite"
      data-testid="ai-screen-marker"
      data-pointer-style={box.pointerStyle}
      className="pointer-events-none fixed inset-0 z-[120] overflow-hidden"
    >
      <div
        style={{
          top: `${box.top}px`,
          left: `${box.left}px`,
          width: `${box.width}px`,
          height: `${box.height}px`,
        }}
        className={`fixed rounded-xl border-2 transition-all duration-200 ${palette.ring}`}
      >
        {isBeacon && (
          <span
            aria-hidden="true"
            className={`absolute -inset-1.5 rounded-2xl border-2 ${palette.ring.split(" ")[0]} opacity-45 animate-ping`}
          />
        )}

        <div
          style={{ left: `${clampedLabelLeft}px` }}
          className={`absolute flex flex-col items-start gap-0.5 ${
            labelAbove ? "bottom-full mb-1.5" : "top-full mt-1.5"
          }`}
        >
          {!labelAbove && isBeacon && (
            <ArrowUp className={`w-4 h-4 ml-2 animate-bounce ${palette.arrow}`} />
          )}
          <div
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold tracking-tight shadow-lg whitespace-nowrap max-w-[260px] truncate ${palette.bg} ${palette.text}`}
          >
            {isBeacon && <Sparkles className="w-3 h-3 shrink-0 opacity-90" />}
            <span className="truncate">{box.label}</span>
            {box.value && (
              <span className="opacity-85 font-normal truncate max-w-[120px]">
                · {box.value}
              </span>
            )}
          </div>
          {labelAbove && isBeacon && (
            <ArrowDown className={`w-4 h-4 ml-2 animate-bounce ${palette.arrow}`} />
          )}
        </div>
      </div>
    </div>
  );
}
