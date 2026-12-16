import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { encryptWithAesGcm, generateDek } from "../src/services/encryption/aesGcmService.js";
import { createEmployeeProfilePdfCarrier } from "../src/services/employees/employeeProfileCarrierService.js";
import { createEmployeeProfilePackageV2 } from "../src/services/employees/employeeProfilePackageService.js";
import { LocalKeyProvider } from "../src/services/key-management/localKeyProvider.js";
import { computeLookupHash } from "../src/utils/lookupHash.js";

const outputDirectory = process.argv[2];
if (!outputDirectory) {
  throw new Error("Usage: node scripts/createEmployeeProfilePackageFixture.js <output-directory>");
}

const suffix = crypto.randomBytes(4).toString("hex");
const designations = [
  "Software Engineer",
  "QA Engineer",
  "Platform Engineer",
  "Product Analyst",
];
const employmentTypes = ["Full-time", "Contract", "Part-time"];
const profile = {
  Employee_ID: `DEV-${suffix.toUpperCase()}`,
  Full_Name: "Sample Development Employee",
  Work_Email: `employee-${suffix}@example.test`,
  Phone_Number: "+12025550100",
  Department: "Development Department",
  Designation: designations[crypto.randomInt(designations.length)],
  Date_of_Joining: new Date(
    Date.UTC(
      2020 + crypto.randomInt(6),
      crypto.randomInt(12),
      1 + crypto.randomInt(28)
    )
  )
    .toISOString()
    .slice(0, 10),
  Employment_Type: employmentTypes[crypto.randomInt(employmentTypes.length)],
  Employment_Status: "Active",
};
const employeeId = crypto.randomBytes(12).toString("hex");
const employeeIdHash = computeLookupHash(profile.Employee_ID);
const aadContext = `employee:${employeeIdHash}`;
const dataDek = generateDek();
const encryptedData = encryptWithAesGcm(
  JSON.stringify(profile),
  dataDek,
  aadContext
);
const localKeyProvider = new LocalKeyProvider("33".repeat(32), "fixture-kek");
const wrapped = await localKeyProvider.wrapDek(dataDek, { aadContext });
dataDek.fill(0);

const employee = {
  _id: employeeId,
  employeeIdHash,
  employmentStatus: "active",
  encryptedData: { ...encryptedData, ...wrapped, aadContext },
};
const recipientKeyPair = await crypto.webcrypto.subtle.generateKey(
  { name: "ECDH", namedCurve: "P-256" },
  true,
  ["deriveBits"]
);
const [spki, pkcs8] = await Promise.all([
  crypto.webcrypto.subtle.exportKey("spki", recipientKeyPair.publicKey),
  crypto.webcrypto.subtle.exportKey("pkcs8", recipientKeyPair.privateKey),
]);
const publicKeyLines = Buffer.from(spki)
  .toString("base64")
  .match(/.{1,64}/gu)
  .join("\n");
const recipient = {
  employeeId,
  deviceId: `interop-${suffix}`,
  keyId: `interop-${suffix}`,
  keyVersion: 1,
  publicKeyPem: `-----BEGIN PUBLIC KEY-----\n${publicKeyLines}\n-----END PUBLIC KEY-----\n`,
};
const securePackage = await createEmployeeProfilePackageV2({
  employee,
  recipient,
  documentId: crypto.randomUUID(),
  createdAt: new Date().toISOString(),
  kmsProvider: localKeyProvider,
});
const carrier = await createEmployeeProfilePdfCarrier(securePackage);

await fs.mkdir(outputDirectory, { recursive: true });
await Promise.all([
  fs.writeFile(path.join(outputDirectory, "employee-profile-carrier.pdf"), carrier),
  fs.writeFile(
    path.join(outputDirectory, "employee-profile-package.json"),
    JSON.stringify(securePackage)
  ),
  fs.writeFile(
    path.join(outputDirectory, "recipient-private-key.pkcs8"),
    Buffer.from(pkcs8)
  ),
]);
