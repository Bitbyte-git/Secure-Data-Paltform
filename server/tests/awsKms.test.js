import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { AwsKmsProvider } from "../src/services/key-management/awsKmsProvider.js";

function createMockKmsClient({ failWith = null } = {}) {
  const keyStore = new Map();
  return {
    async send(command) {
      if (failWith) throw failWith;
      const name = command.constructor.name;
      if (name === "GenerateDataKeyCommand") {
        const dek = crypto.randomBytes(32);
        const blob = Buffer.from(
          JSON.stringify({
            dek: dek.toString("base64"),
            keyId: command.input.KeyId,
            ctx: command.input.EncryptionContext || {},
          })
        );
        keyStore.set(blob.toString("base64"), dek);
        return {
          Plaintext: dek,
          CiphertextBlob: blob,
          KeyId: command.input.KeyId,
        };
      }
      if (name === "EncryptCommand") {
        const blob = Buffer.from(
          JSON.stringify({
            dek: Buffer.from(command.input.Plaintext).toString("base64"),
            keyId: command.input.KeyId,
            ctx: command.input.EncryptionContext || {},
          })
        );
        return { CiphertextBlob: blob, KeyId: command.input.KeyId };
      }
      if (name === "DecryptCommand") {
        const parsed = JSON.parse(
          Buffer.from(command.input.CiphertextBlob).toString("utf8")
        );
        const expectedCtx = JSON.stringify(parsed.ctx || {});
        const actualCtx = JSON.stringify(command.input.EncryptionContext || {});
        if (expectedCtx !== actualCtx) {
          throw new Error("InvalidCiphertextException: EncryptionContext mismatch");
        }
        return { Plaintext: Buffer.from(parsed.dek, "base64") };
      }
      throw new Error(`Unexpected command: ${name}`);
    },
  };
}

describe("AWS KMS Provider (Mocked SDK v3)", () => {
  it("generates data key with GenerateDataKey and unwraps with Decrypt", async () => {
    const provider = new AwsKmsProvider(
      "arn:aws:kms:us-east-1:111122223333:key/test-key",
      "us-east-1",
      createMockKmsClient()
    );

    const ctx = { aadContext: "customer:123" };
    const { plaintextDek, wrappedDek, keyId } = await provider.generateDataKey(ctx);
    assert.equal(plaintextDek.length, 32);
    assert.ok(wrappedDek);
    assert.equal(keyId, "arn:aws:kms:us-east-1:111122223333:key/test-key");

    const unwrapped = await provider.unwrapDek(wrappedDek, keyId, ctx);
    assert.deepEqual(unwrapped, plaintextDek);
  });

  it("wraps and unwraps DEK with EncryptionContext", async () => {
    const provider = new AwsKmsProvider("key-1", "us-east-1", createMockKmsClient());
    const dek = crypto.randomBytes(32);
    const ctx = { aadContext: "customer:456" };

    const { wrappedDek } = await provider.wrapDek(dek, ctx);
    const unwrapped = await provider.unwrapDek(wrappedDek, "key-1", ctx);
    assert.deepEqual(unwrapped, dek);
  });

  it("rejects missing AWS_KMS_KEY_ID", () => {
    assert.throws(() => new AwsKmsProvider("", "us-east-1"), /AWS_KMS_KEY_ID/);
  });

  it("rejects invalid EncryptionContext on Decrypt", async () => {
    const provider = new AwsKmsProvider("key-1", "us-east-1", createMockKmsClient());
    const { wrappedDek } = await provider.generateDataKey({ aadContext: "customer:1" });

    await assert.rejects(
      () => provider.unwrapDek(wrappedDek, "key-1", { aadContext: "customer:2" }),
      /EncryptionContext mismatch/
    );
  });

  it("propagates KMS unavailable errors safely", async () => {
    const provider = new AwsKmsProvider(
      "key-1",
      "us-east-1",
      createMockKmsClient({ failWith: new Error("KMSServiceException: Unavailable") })
    );

    await assert.rejects(() => provider.generateDataKey({}), /Unavailable/);
  });
});
