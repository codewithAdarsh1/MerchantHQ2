import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeAppRoute,
  parseExtendedAgentIntent,
  preserveSafeProductName,
} from "./agent-actions.ts";
import { matchStudioPhotoEntry } from "./campaign-photo-matcher.ts";

test("normalizeAppRoute maps aliases to valid App routes and rejects unknown paths", () => {
  assert.equal(normalizeAppRoute("/payments"), "/chat/payments");
  assert.equal(normalizeAppRoute("/settings"), "/chat/settings");
  assert.equal(normalizeAppRoute("/orders"), "/chat/payments");
  assert.equal(normalizeAppRoute("/stock"), "/inventory");
  assert.equal(normalizeAppRoute("/campaigns/"), "/campaigns");
  assert.equal(normalizeAppRoute("/automations"), "/automations");
  assert.equal(normalizeAppRoute("/whatsapp"), "/whatsapp-orders");
  assert.equal(normalizeAppRoute("/non-existent-page"), null);
});

test("parseExtendedAgentIntent detects tomato campaign creation with photo", () => {
  const intent = parseExtendedAgentIntent("Create a campaign for tomato with photo");
  assert.equal(intent.kind, "create_campaign");
  if (intent.kind === "create_campaign") {
    assert.match(intent.productName, /tomato/i);
    assert.equal(intent.autoPublishAll, false);
  }

  const combo = parseExtendedAgentIntent(
    "Create a campaign for tomato NPR 140 and send to all platforms"
  );
  assert.equal(combo.kind, "create_campaign");
  if (combo.kind === "create_campaign") {
    assert.match(combo.productName, /tomato/i);
    assert.equal(combo.price, "NPR 140");
    assert.equal(combo.autoPublishAll, true);
  }
});

test("parseExtendedAgentIntent detects publish campaign to all platforms", () => {
  const intent = parseExtendedAgentIntent("Send campaign to all platforms");
  assert.equal(intent.kind, "publish_campaign_all");
});

test("parseExtendedAgentIntent detects automation creation and toggle", () => {
  const created = parseExtendedAgentIntent("Create automation for low stock alert");
  assert.equal(created.kind, "create_automation");
  if (created.kind === "create_automation") {
    assert.equal(created.channel, "Inventory Config");
  }

  const paused = parseExtendedAgentIntent("Pause automation Auto-Reply");
  assert.equal(paused.kind, "toggle_automation");
  if (paused.kind === "toggle_automation") {
    assert.equal(paused.enabled, false);
    assert.match(paused.name, /auto-reply/i);
  }
});

test("parseExtendedAgentIntent detects WhatsApp customer message and broadcast", () => {
  const single = parseExtendedAgentIntent(
    "Send WhatsApp message to Ramesh saying Your order is ready"
  );
  assert.equal(single.kind, "send_whatsapp_message");
  if (single.kind === "send_whatsapp_message") {
    assert.equal(single.recipient, "Ramesh");
    assert.equal(single.text, "Your order is ready");
    assert.equal(Boolean(single.broadcastAll), false);
  }

  const broadcast = parseExtendedAgentIntent(
    "Send message to all customers saying Fresh tomatoes arrived today"
  );
  assert.equal(broadcast.kind, "send_whatsapp_message");
  if (broadcast.kind === "send_whatsapp_message") {
    assert.equal(broadcast.broadcastAll, true);
    assert.match(broadcast.text, /Fresh tomatoes/i);
  }
});

test("preserveSafeProductName preserves unusual brand/service names verbatim", () => {
  assert.equal(preserveSafeProductName('  "Skydive"  '), "Skydive");
  assert.equal(preserveSafeProductName("OpenAI"), "OpenAI");
  assert.equal(preserveSafeProductName("  iPhone  16  Pro "), "iPhone 16 Pro");
});

test("matchStudioPhotoEntry matches tomato, Nepali aliases, rice, dairy, and fallback", () => {
  assert.equal(matchStudioPhotoEntry("Fresh Tomato").key, "tomato");
  assert.equal(matchStudioPhotoEntry("golbheda").key, "tomato");
  assert.equal(matchStudioPhotoEntry("गोलभेडा").key, "tomato");
  assert.equal(matchStudioPhotoEntry("Basmati Rice").key, "rice");
  assert.equal(matchStudioPhotoEntry("Fresh Milk").key, "dairy");
  assert.equal(matchStudioPhotoEntry("Skydive").key, "workspace");
});
