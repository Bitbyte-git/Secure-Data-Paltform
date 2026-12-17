import {
  Aes256Gcm,
  CipherSuite,
  DhkemP256HkdfSha256,
  HkdfSha256,
} from "@hpke/core";
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
  rgb,
} from "pdf-lib";

const DB_NAME = "sdp-device-keystore";
const STORE_NAME = "devices";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "employeeId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getStoredDevice(employeeId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(employeeId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function clearStoredDevice(employeeId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const req = tx.objectStore(STORE_NAME).delete(employeeId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function spkiToPem(spkiBuffer) {
  const b64 = arrayBufferToBase64(spkiBuffer);
  const lines = b64.match(/.{1,64}/g)?.join("\n") || b64;
  return `-----BEGIN PUBLIC KEY-----\n${lines}\n-----END PUBLIC KEY-----`;
}

export async function generateAndStoreDeviceKeyPair(employeeId, deviceId) {
  if (!window.crypto?.subtle || !window.indexedDB) {
    throw new Error("Web Crypto API or IndexedDB is not supported in this browser.");
  }

  const keyPair = await window.crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits", "deriveKey"]
  );

  const spki = await window.crypto.subtle.exportKey("spki", keyPair.publicKey);
  const publicKeyPem = spkiToPem(spki);

  const record = {
    employeeId,
    deviceId,
    privateKey: keyPair.privateKey,
    publicKeyPem,
    createdAt: new Date().toISOString(),
  };

  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const req = tx.objectStore(STORE_NAME).put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

  return record;
}

export async function extractPackageFromPdf(pdfArrayBuffer) {
  const pdfDoc = await PDFDocument.load(pdfArrayBuffer);
  const names = pdfDoc.catalog.lookupMaybe(PDFName.of("Names"), PDFDict);
  const embeddedFiles = names?.lookupMaybe(PDFName.of("EmbeddedFiles"), PDFDict);
  const efNames = embeddedFiles?.lookupMaybe(PDFName.of("Names"), PDFArray);

  if (efNames) {
    for (let i = 0; i < efNames.size(); i += 2) {
      const fileSpec = efNames.lookupMaybe(i + 1, PDFDict);
      const efDict = fileSpec?.lookupMaybe(PDFName.of("EF"), PDFDict);
      const stream = efDict?.lookupMaybe(PDFName.of("F"), PDFRawStream);
      if (stream) {
        const decoded = decodePDFRawStream(stream).decode();
        const text = new TextDecoder("utf-8").decode(decoded);
        if (text.trim().startsWith("{")) {
          return JSON.parse(text);
        }
      }
    }
  }

  throw new Error("No encrypted employee profile package v2 found in this PDF.");
}

export async function decryptProfilePackageV2(pkg, privateKey) {
  const suite = new CipherSuite({
    kem: new DhkemP256HkdfSha256(),
    kdf: new HkdfSha256(),
    aead: new Aes256Gcm(),
  });

  const { version, encryption, keyEnvelope, integrity, ...metadata } = pkg;
  const enc = base64ToUint8Array(keyEnvelope.enc);
  const wrappedDek = base64ToUint8Array(keyEnvelope.ciphertext);
  const aad = new TextEncoder().encode(JSON.stringify(metadata));
  const info = new Uint8Array(
    await window.crypto.subtle.digest("SHA-256", aad)
  );

  const recipient = await suite.createRecipientContext({
    recipientKey: privateKey,
    enc,
    info,
  });
  const dekBytes = await recipient.open(wrappedDek, aad);

  const aesKey = await window.crypto.subtle.importKey(
    "raw",
    dekBytes,
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );

  const nonce = base64ToUint8Array(encryption.nonce);
  const ciphertext = base64ToUint8Array(encryption.ciphertext);
  const authTag = base64ToUint8Array(encryption.tag);
  const payloadAad = new TextEncoder().encode(encryption.aadContext);

  const combined = new Uint8Array(ciphertext.length + authTag.length);
  combined.set(ciphertext, 0);
  combined.set(authTag, ciphertext.length);

  const decryptedBuf = await window.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, additionalData: payloadAad },
    aesKey,
    combined
  );

  return JSON.parse(new TextDecoder().decode(decryptedBuf));
}

export async function generateReadableProfilePdf(profileData) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let y = 780;
  page.drawText("Secure Employee Profile (Decrypted Locally)", {
    x: 50,
    y,
    size: 16,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  y -= 30;

  const entries = Object.entries(profileData || {});
  for (const [key, val] of entries) {
    if (y < 60) break;
    page.drawText(`${key}: ${val ?? "—"}`, {
      x: 50,
      y,
      size: 10,
      font,
      color: rgb(0.15, 0.2, 0.25),
    });
    y -= 18;
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes], { type: "application/pdf" });
  return URL.createObjectURL(blob);
}
