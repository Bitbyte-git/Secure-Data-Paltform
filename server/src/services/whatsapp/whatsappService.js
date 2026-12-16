import crypto from "node:crypto";
import axios from "axios";
import FormData from "form-data";
import { env } from "../../config/env.js";

export function verifyWebhookSignature(rawBody, signatureHeader, appSecret = env.whatsapp.appSecret) {
  if (!appSecret || !signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const expected =
    "sha256=" +
    crypto
      .createHmac("sha256", appSecret)
      .update(rawBody)
      .digest("hex");

  const sigBuf = Buffer.from(signatureHeader, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function sendTextMessage({
  recipientPhone,
  text,
  mockMode = env.whatsapp.mockMode,
}) {
  if (mockMode) {
    return {
      messageId: `wamid.mock.${Date.now()}`,
      status: "sent",
      mock: true,
    };
  }

  if (!env.whatsapp.phoneNumberId || !env.whatsapp.accessToken) {
    throw new Error("WhatsApp Cloud API credentials are not configured");
  }

  const url = `https://graph.facebook.com/${env.whatsapp.apiVersion}/${env.whatsapp.phoneNumberId}/messages`;
  const response = await axios.post(
    url,
    {
      messaging_product: "whatsapp",
      to: recipientPhone,
      type: "text",
      text: { body: text },
    },
    {
      headers: {
        Authorization: `Bearer ${env.whatsapp.accessToken}`,
        "Content-Type": "application/json",
      },
      timeout: 15000,
    }
  );

  return {
    messageId: response.data?.messages?.[0]?.id || null,
    status: "sent",
    mock: false,
  };
}

export async function uploadMediaBuffer(pdfBuffer, fileName, mockMode = env.whatsapp.mockMode) {
  if (mockMode) {
    return {
      mediaId: `mock-media-${Date.now()}`,
      mock: true,
    };
  }

  if (!env.whatsapp.phoneNumberId || !env.whatsapp.accessToken) {
    throw new Error("WhatsApp Cloud API credentials are not configured");
  }

  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "application/pdf");
  form.append("file", pdfBuffer, {
    filename: fileName,
    contentType: "application/pdf",
  });

  const url = `https://graph.facebook.com/${env.whatsapp.apiVersion}/${env.whatsapp.phoneNumberId}/media`;
  const response = await axios.post(url, form, {
    headers: {
      Authorization: `Bearer ${env.whatsapp.accessToken}`,
      ...form.getHeaders(),
    },
    timeout: 15000,
  });

  return {
    mediaId: response.data.id,
    mock: false,
  };
}

export async function sendDocumentMessage({
  recipientPhone,
  mediaId,
  fileName,
  caption = "Your encrypted customer document is attached. Use your document password to open it.",
  mockMode = env.whatsapp.mockMode,
}) {
  if (mockMode) {
    return {
      messageId: `wamid.mock.${Date.now()}`,
      status: "sent",
      mock: true,
    };
  }

  if (!env.whatsapp.phoneNumberId || !env.whatsapp.accessToken) {
    throw new Error("WhatsApp Cloud API credentials are not configured");
  }

  const url = `https://graph.facebook.com/${env.whatsapp.apiVersion}/${env.whatsapp.phoneNumberId}/messages`;
  const response = await axios.post(
    url,
    {
      messaging_product: "whatsapp",
      to: recipientPhone,
      type: "document",
      document: {
        id: mediaId,
        filename: fileName,
        caption,
      },
    },
    {
      headers: {
        Authorization: `Bearer ${env.whatsapp.accessToken}`,
        "Content-Type": "application/json",
      },
      timeout: 15000,
    }
  );

  return {
    messageId: response.data?.messages?.[0]?.id || null,
    status: "sent",
    mock: false,
  };
}
