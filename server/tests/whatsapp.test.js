import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  sendDocumentMessage,
  uploadMediaBuffer,
  verifyWebhookSignature,
} from "../src/services/whatsapp/whatsappService.js";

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

  it("validates X-Hub-Signature-256 webhook signature and rejects invalid signatures", () => {
    const appSecret = "test_meta_app_secret";
    const payload = JSON.stringify({
      entry: [{ changes: [{ value: { statuses: [{ id: "wamid.1", status: "delivered" }] } }] }],
    });
    const validSig =
      "sha256=" +
      crypto.createHmac("sha256", appSecret).update(payload).digest("hex");

    assert.equal(verifyWebhookSignature(payload, validSig, appSecret), true);
    assert.equal(
      verifyWebhookSignature(payload, "sha256=deadbeef", appSecret),
      false
    );
    assert.equal(verifyWebhookSignature(payload, "", appSecret), false);
  });
});
