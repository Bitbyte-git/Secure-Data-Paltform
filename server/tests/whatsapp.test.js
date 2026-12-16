import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  sendDocumentMessage,
  sendTextMessage,
  uploadMediaBuffer,
  verifyWebhookSignature,
} from "../src/services/whatsapp/whatsappService.js";
import { normalizeWhatsAppPhone } from "../src/services/whatsapp/phoneNumber.js";

describe("WhatsApp Cloud API Service (Mock Mode & Webhook Security)", () => {
  it("uploads encrypted PDF media buffer in mock mode", async () => {
    const res = await uploadMediaBuffer(
      Buffer.from("%PDF-1.7"),
      "CUST-TEST.pdf",
      true
    );
    assert.equal(res.mock, true);
    assert.ok(res.mediaId.startsWith("mock-media-"));
  });

  it("sends document message in mock mode without including any password", async () => {
    const caption =
      "Your encrypted customer document is attached. Use your document password to open it.";
    const res = await sendDocumentMessage({
      recipientPhone: "+15551234567",
      mediaId: "mock-media-1",
      fileName: "CUST-1.pdf",
      caption,
      mockMode: true,
    });
    assert.equal(res.mock, true);
    assert.equal(res.status, "sent");
    assert.ok(res.messageId.startsWith("wamid.mock."));
  });

  it("sends a text reply in mock mode", async () => {
    const res = await sendTextMessage({
      recipientPhone: "14155550199",
      text: "Profile request received.",
      mockMode: true,
    });
    assert.equal(res.mock, true);
    assert.equal(res.status, "sent");
  });

  it("normalizes WhatsApp phone numbers to international digits", () => {
    assert.equal(normalizeWhatsAppPhone("+1 (415) 555-0199"), "14155550199");
    assert.equal(normalizeWhatsAppPhone("14155550199"), "14155550199");
    assert.equal(normalizeWhatsAppPhone("555"), null);
  });

  it("validates X-Hub-Signature-256 against the exact raw webhook bytes", () => {
    const appSecret = "test_meta_app_secret";
    const payload = Buffer.from(JSON.stringify({
      entry: [{ changes: [{ value: { statuses: [{ id: "wamid.1", status: "delivered" }] } }] }],
    }));
    const validSig =
      "sha256=" +
      crypto.createHmac("sha256", appSecret).update(payload).digest("hex");

    assert.equal(verifyWebhookSignature(payload, validSig, appSecret), true);
    assert.equal(
      verifyWebhookSignature(Buffer.from(`${payload.toString()} `), validSig, appSecret),
      false
    );
    assert.equal(
      verifyWebhookSignature(payload, "sha256=deadbeef", appSecret),
      false
    );
    assert.equal(verifyWebhookSignature(payload, "", appSecret), false);
  });
});
