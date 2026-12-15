import {
  DecryptCommand,
  EncryptCommand,
  GenerateDataKeyCommand,
  KMSClient,
} from "@aws-sdk/client-kms";
import { env } from "../../config/env.js";

export class AwsKmsProvider {
  constructor(
    keyId = env.kms.awsKmsKeyId,
    region = env.kms.awsRegion,
    client = null
  ) {
    if (!keyId) {
      throw new Error("AWS_KMS_KEY_ID is required when KMS_PROVIDER=aws-kms");
    }
    this.providerName = "aws-kms";
    this.keyId = keyId;
    this.keyVersion = 1;
    // Uses AWS SDK v3 default credential provider chain (IAM roles, env, etc.)
    this.client = client || new KMSClient({ region });
  }

  async generateDataKey(encryptionContext = {}) {
    const command = new GenerateDataKeyCommand({
      KeyId: this.keyId,
      KeySpec: "AES_256",
      ...(Object.keys(encryptionContext).length > 0 && {
        EncryptionContext: encryptionContext,
      }),
    });
    const response = await this.client.send(command);
    return {
      plaintextDek: Buffer.from(response.Plaintext),
      wrappedDek: Buffer.from(response.CiphertextBlob).toString("base64"),
      keyId: response.KeyId || this.keyId,
      keyVersion: this.keyVersion,
    };
  }

  async wrapDek(dekBuffer, encryptionContext = {}) {
    const command = new EncryptCommand({
      KeyId: this.keyId,
      Plaintext: dekBuffer,
      ...(Object.keys(encryptionContext).length > 0 && {
        EncryptionContext: encryptionContext,
      }),
    });
    const response = await this.client.send(command);
    return {
      wrappedDek: Buffer.from(response.CiphertextBlob).toString("base64"),
      keyId: response.KeyId || this.keyId,
      keyVersion: this.keyVersion,
    };
  }

  async unwrapDek(
    wrappedDekBase64,
    _keyId = this.keyId,
    encryptionContext = {}
  ) {
    const command = new DecryptCommand({
      CiphertextBlob: Buffer.from(wrappedDekBase64, "base64"),
      ...(Object.keys(encryptionContext).length > 0 && {
        EncryptionContext: encryptionContext,
      }),
    });
    const response = await this.client.send(command);
    return Buffer.from(response.Plaintext);
  }
}
