import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseEnhancePosterIntent,
  resolveScreenPointer,
} from "./screen-pointer.ts";
import { buildCommercialAdPosterSvg } from "./poster-builder.ts";

describe("resolveScreenPointer (smart marking rules)", () => {
  it("stays quiet on pure informational questions", () => {
    assert.equal(resolveScreenPointer("How much rice is left?").shouldPoint, false);
    assert.equal(resolveScreenPointer("What are today's sales?").shouldPoint, false);
    assert.equal(resolveScreenPointer("आजको बिक्री कति भयो?").shouldPoint, false);
    assert.equal(resolveScreenPointer("Tell me about my pending bills").shouldPoint, false);
  });

  it("points with a beacon to Send to all when asked where it is", () => {
    const res = resolveScreenPointer("Where is the Send to all button?", "/dashboard");
    assert.equal(res.shouldPoint, true);
    assert.equal(res.route, "/campaigns");
    assert.equal(res.selector, '[data-ai-field="send-all-platforms-btn"]');
    assert.equal(res.pointerStyle, "beacon");
  });

  it("points dynamically to named items like Skydive", () => {
    const res = resolveScreenPointer("Where is Skydive?", "/inventory");
    assert.equal(res.shouldPoint, true);
    assert.equal(res.textMatch, "Skydive");
    assert.equal(res.pointerStyle, "beacon");
  });

  it("handles Nepali pointer questions cleanly", () => {
    const res = resolveScreenPointer("सबैमा पठाउ बटन कहाँ छ?", "/campaigns", "ne");
    assert.equal(res.shouldPoint, true);
    assert.equal(res.route, "/campaigns");
    assert.equal(res.label, "सबैमा पठाउ");
  });
});

describe("parseEnhancePosterIntent (in-place photo polish)", () => {
  it("matches requests to polish/change an existing poster photo", () => {
    const a = parseEnhancePosterIntent(
      "Change that photo from this poster to an enhanced marketing photo"
    );
    assert.ok(a?.matched);
    assert.equal(a?.target, "latest");

    const b = parseEnhancePosterIntent("Polish the photo for tomato poster");
    assert.ok(b?.matched);
    assert.equal(b?.productQuery, "tomato");

    const c = parseEnhancePosterIntent("यो फोटोलाई राम्रो मार्केटिङ पोस्टर बनाउ", "ne");
    assert.ok(c?.matched);
  });

  it("does not steal explicit create-new-campaign requests", () => {
    const res = parseEnhancePosterIntent("Create a new campaign for tomato with photo");
    assert.equal(res, null);
  });
});

describe("buildCommercialAdPosterSvg (camera-to-selling-poster polish)", () => {
  it("includes studio lighting filter when polishPhoto is enabled", () => {
    const sampleDataUrl =
      "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a";
    const svg = buildCommercialAdPosterSvg({
      productName: "Fresh Tomatoes",
      price: "NPR 120/kg",
      headline: "Farm Fresh Tomatoes",
      subheadline: "Picked this morning",
      badge: "FRESH PICK",
      bullets: ["Crisp & juicy", "Fast delivery", "Best value"],
      cta: "Order Now",
      theme: "forest",
      productImageDataUrl: sampleDataUrl,
      polishPhoto: true,
    });
    assert.match(svg, /id="studioPolish"/);
    assert.match(svg, /filter="url\(#studioPolish\)"/);
    assert.match(svg, /Farm Fresh Tomatoes/);
    assert.match(svg, /NPR 120\/kg/);
  });
});
