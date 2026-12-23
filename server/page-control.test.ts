import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  detectSpokenLanguage,
  expandBilingualSearchTerms,
  extractBillCustomerQuery,
  extractChatCustomerQuery,
  parseCouponDraftIntent,
  parseDeleteComboIntent,
  parseDeletePosterIntent,
  resolvePageControlIntent,
} from "./page-control.ts";

describe("detectSpokenLanguage", () => {
  it("detects Devanagari Nepali automatically", () => {
    assert.equal(detectSpokenLanguage("रमेशको च्याट खोल", "en"), "ne");
    assert.equal(detectSpokenLanguage("बाँकी बिल देखाऊ", "en"), "ne");
  });

  it("detects Nepglish (romanized Nepali) automatically", () => {
    assert.equal(detectSpokenLanguage("Ramesh ko chat khol", "en"), "ne");
    assert.equal(detectSpokenLanguage("baki bill kati cha", "en"), "ne");
  });

  it("detects English even when UI started in Nepali", () => {
    assert.equal(detectSpokenLanguage("show pending bills please", "ne"), "en");
    assert.equal(detectSpokenLanguage("open Ramesh chat", "ne"), "en");
  });
});

describe("expandBilingualSearchTerms", () => {
  it("maps Devanagari customer names to Latin and vice versa", () => {
    const dev = expandBilingualSearchTerms("रमेश");
    assert.ok(dev.includes("ramesh"));
    assert.ok(dev.includes("रमेश"));

    const latin = expandBilingualSearchTerms("Sita");
    assert.ok(latin.includes("सीता") || latin.includes("सिता"));
    assert.ok(latin.includes("sita"));
  });
});

describe("extractChatCustomerQuery", () => {
  it("extracts customer names in English, Nepglish, and Nepali", () => {
    assert.equal(extractChatCustomerQuery("open Ramesh chat"), "Ramesh");
    assert.equal(extractChatCustomerQuery("show Sita's messages"), "Sita");
    assert.equal(extractChatCustomerQuery("Ramesh ko chat khol"), "Ramesh");
    assert.equal(extractChatCustomerQuery("रमेशको च्याट खोल"), "रमेश");
    assert.equal(extractChatCustomerQuery("chat with Hari"), "Hari");
  });
});

describe("extractBillCustomerQuery", () => {
  it("extracts customer names for bill lookup", () => {
    assert.equal(extractBillCustomerQuery("show bill of Ramesh"), "Ramesh");
    assert.equal(extractBillCustomerQuery("रमेशको बिल देखाऊ"), "रमेश");
    assert.equal(extractBillCustomerQuery("show pending bills"), null);
  });
});

describe("resolvePageControlIntent", () => {
  it("opens WhatsApp conversation for English and Nepali chat commands", () => {
    const en = resolvePageControlIntent("open Ramesh chat", "en");
    assert.ok(en?.matched);
    assert.equal(en?.route, "/whatsapp-orders");
    assert.equal(en?.pageAction.type, "whatsapp_open_chat");
    assert.equal(en?.pageAction.query, "Ramesh");

    const ne = resolvePageControlIntent("रमेशको च्याट खोल", "en");
    assert.ok(ne?.matched);
    assert.equal(ne?.language, "ne");
    assert.equal(ne?.route, "/whatsapp-orders");
    assert.equal(ne?.pageAction.query, "रमेश");
  });

  it("opens Bills proof tab for pending bills, profit & loss, and QR setup", () => {
    const pending = resolvePageControlIntent("show pending bills", "en");
    assert.ok(pending?.matched);
    assert.equal(pending?.route, "/chat/payments?status=pending");
    assert.equal(pending?.pageAction.type, "payments_show_proof");
    assert.equal(pending?.pageAction.status, "pending");

    const pnl = resolvePageControlIntent("नाफा नोक्सान देखाऊ", "en");
    assert.ok(pnl?.matched);
    assert.equal(pnl?.route, "/chat/payments?view=accounting");
    assert.equal(pnl?.pageAction.view, "accounting");

    const qr = resolvePageControlIntent("open eSewa QR code", "en");
    assert.ok(qr?.matched);
    assert.equal(qr?.route, "/chat/payments?view=payments");
    assert.equal(qr?.pageAction.view, "payments");
  });

  it("resolves smooth scroll commands in English and Nepali", () => {
    const down = resolvePageControlIntent("scroll down", "en");
    assert.equal(down?.pageAction.type, "page_scroll");
    assert.equal(down?.pageAction.scrollTo, "down");

    const neUp = resolvePageControlIntent("माथि स्क्रोल गर", "en");
    assert.equal(neUp?.pageAction.type, "page_scroll");
    assert.equal(neUp?.pageAction.scrollTo, "up");
  });

  it("opens Inventory combos tab for English and Nepali commands", () => {
    const en = resolvePageControlIntent("show combos", "en");
    assert.ok(en?.matched);
    assert.equal(en?.route, "/inventory?tab=combos");
    assert.equal(en?.pageAction.type, "combos_focus");

    const ne = resolvePageControlIntent("कम्बो देखाऊ", "en");
    assert.ok(ne?.matched);
    assert.equal(ne?.route, "/inventory?tab=combos");
  });
});

describe("delete poster / delete combo / coupon draft intents", () => {
  it("parses delete poster commands in English and Nepali", () => {
    const named = parseDeletePosterIntent("delete tomato poster", "en");
    assert.ok(named);
    assert.equal(named.productQuery, "tomato");

    const latest = parseDeletePosterIntent("पोस्टर डिलिट गर", "en");
    assert.ok(latest);
    assert.equal(latest.language, "ne");
  });

  it("parses delete combo commands in English and Nepali", () => {
    const named = parseDeleteComboIntent("delete tea snack combo", "en");
    assert.ok(named);
    assert.equal(named.comboQuery, "tea snack");

    const ne = parseDeleteComboIntent("कम्बो हटाऊ", "en");
    assert.ok(ne);
    assert.equal(ne.language, "ne");
  });

  it("parses coupon draft commands without auto-saving", () => {
    const pct = parseCouponDraftIntent("add coupon SAVE15 15% off min 800", "en");
    assert.ok(pct);
    assert.equal(pct.draft.code, "SAVE15");
    assert.equal(pct.draft.discount_type, "percent");
    assert.equal(pct.draft.discount_value, 15);
    assert.equal(pct.draft.min_subtotal_npr, 800);

    const fixed = parseCouponDraftIntent("create promo NPR 100 off", "en");
    assert.ok(fixed);
    assert.equal(fixed.draft.discount_type, "fixed");
    assert.equal(fixed.draft.discount_value, 100);
  });
});

