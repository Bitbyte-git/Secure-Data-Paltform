import { env } from "../../config/env.js";
import { AwsKmsProvider } from "./awsKmsProvider.js";
import { LocalKeyProvider } from "./localKeyProvider.js";

let cachedProvider = null;

export function getKmsProvider(providerOverride = null) {
  const selected = providerOverride || env.kms.provider;

  if (cachedProvider && cachedProvider.providerName === selected) {
    return cachedProvider;
  }

  if (selected === "aws-kms") {
    cachedProvider = new AwsKmsProvider();
  } else if (selected === "local") {
    cachedProvider = new LocalKeyProvider();
  } else {
    throw new Error(`Unsupported KMS provider: ${selected}`);
  }

  return cachedProvider;
}
