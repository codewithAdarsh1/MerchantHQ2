import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildStrictNegativePrompt,
  buildStrictProductPhotoPrompt,
  cleanCoreProductSubject,
  extractPackQuantity,
} from "./product-photo-prompt.ts";

describe("extractPackQuantity", () => {
  it("extracts exact item counts from packet descriptions", () => {
    const res = extractPackQuantity("6 plates in 1 packet");
    assert.ok(res);
    assert.equal(res.count, 6);
    assert.equal(res.unit, "plate");
    assert.equal(res.isPacket, true);
    assert.equal(res.label, "6 plates in 1 packet");
  });

  it("extracts English and Nepali word counts", () => {
    const en = extractPackQuantity("six plate");
    assert.ok(en);
    assert.equal(en.count, 6);
    assert.equal(en.unit, "plate");
    assert.equal(en.isPacket, false);

    const ne = extractPackQuantity("छ प्लेट प्याकेट");
    assert.ok(ne);
    assert.equal(ne.count, 6);
    assert.equal(ne.isPacket, true);
  });

  it("extracts pack-of counts", () => {
    const res = extractPackQuantity("pack of 12 cups");
    assert.ok(res);
    assert.equal(res.count, 12);
    assert.equal(res.unit, "cup");
    assert.equal(res.isPacket, true);
    assert.equal(res.label, "12 cups in 1 packet");
  });

  it("ignores weight/volume units and single non-packet counts", () => {
    assert.equal(extractPackQuantity("1 kg rice"), null);
    assert.equal(extractPackQuantity("500g flour"), null);
    assert.equal(extractPackQuantity("1 plate"), null);
    assert.equal(extractPackQuantity("Fresh Tomatoes"), null);
  });
});

describe("buildStrictProductPhotoPrompt", () => {
  it("differentiates campaign marketing style from plain-white catalog style", () => {
    const pack = extractPackQuantity("6 plates in 1 packet");
    const marketing = buildStrictProductPhotoPrompt({
      productName: "white paper plates",
      packQuantity: pack,
      style: "marketing",
    });
    const catalog = buildStrictProductPhotoPrompt({
      productName: "white paper plates",
      packQuantity: pack,
      style: "catalog",
    });

    assert.match(marketing, /EXACTLY 6 identical white paper plates/i);
    assert.match(marketing, /editorial commercial campaign studio photograph/i);
    assert.match(marketing, /ZERO food/i);
    assert.match(marketing, /ZERO text/i);

    assert.match(catalog, /EXACTLY 6 identical white paper plates/i);
    assert.match(catalog, /plain solid pure white/i);
    assert.match(catalog, /NO lifestyle background/i);
    assert.match(catalog, /ZERO food/i);
    assert.match(catalog, /ZERO text/i);
  });

  it("does not contradict food or cup products in negative prompts", () => {
    const plateNeg = buildStrictNegativePrompt("steel plate");
    assert.ok(plateNeg.includes("food"));
    assert.ok(plateNeg.includes("text"));
    assert.ok(plateNeg.includes("cutlery"));

    const tomatoNeg = buildStrictNegativePrompt("Fresh Tomatoes");
    assert.ok(!tomatoNeg.includes("vegetables"));
    assert.ok(!tomatoNeg.includes("fruit"));
    assert.ok(tomatoNeg.includes("unrelated extra food"));
    assert.ok(tomatoNeg.includes("text"));

    const cupNeg = buildStrictNegativePrompt("Ceramic Coffee Cup");
    assert.ok(!/\bcup\b/.test(cupNeg));
    assert.ok(cupNeg.includes("food"));
  });

  it("cleans redundant pack-of prefixes from core subject", () => {
    assert.equal(cleanCoreProductSubject("pack of 6 steel plates"), "steel plates");
    assert.equal(cleanCoreProductSubject("steel plates in 1 packet"), "steel plates");
  });
});
