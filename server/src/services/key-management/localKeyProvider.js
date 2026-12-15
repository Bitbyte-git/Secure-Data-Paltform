import { env } from "../../config/env.js";
import {
  decryptWithAesGcm,
  encryptWithAesGcm,
} from "../encryption/aesGcmService.js";

export class LocalKeyProvider {
  constructor(kekHex = env.kms.localKekHex, keyId = env.kms.localKekId) {
    this.providerName = "local";
    this.keyId = keyId;
    this.keyVersion = 1;
    this.kek = Buffer.from(kekHex, "hex");
    if (this.kek.length !== 32) {
      throw new Error("LOCAL_KEK_HEX must be a 64-character hex string (32 bytes)");
    }
  }

  async wrapDek(dekBuffer) {
    const wrapped = encryptWithAesGcm(
      dekBuffer.toString("base64"),
      this.kek,
      `kek:${this.keyId}`
    );
    return {
      wrappedDek: JSON.stringify(wrapped),
      keyId: this.keyId,
      keyVersion: this.keyVersion,
    };
  }

  async unwrapDek(wrappedDekString, keyId = this.keyId) {
    const parsed = JSON.parse(wrappedDekString);
    const dekBase64 = decryptWithAesGcm(parsed, this.kek, `kek:${keyId}`);
    return Buffer.from(dekBase64, "base64");
  }
}
