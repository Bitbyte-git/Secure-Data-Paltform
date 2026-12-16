# Database Schema (MongoDB / Mongoose)

1. `User`: `name`, `email`, `passwordHash`, `role` (`admin` | `operator` | `auditor` | `employee`), optional unique `employeeId` link for employee accounts, `isActive`, `failedLoginAttempts`, `lockUntil`, `lastLoginAt`
2. `RefreshToken`: `userId`, `tokenHash`, `expiresAt` (TTL), `revokedAt`, `ipAddress`, `userAgent`
3. `Customer`: Searchable metadata only (`customerCode`, `fullName`, `email`, `phone`, `company`, `status`, `createdBy`, `updatedBy`, `archivedAt`)
4. `EncryptedCustomerData`: `customerId`, `ciphertext`, `nonce`, `authTag`, `algorithm`, `keyId`, `keyVersion`, `wrappedDek`, `aadContext`
5. `EncryptionKeyMetadata`: `keyId`, `keyVersion`, `provider` (`local` | `aws-kms`), `algorithm`, `status` (`active` | `retired` | `compromised`)
6. `Document`: `customerId`, `fileName`, `encryptionStandard` (`PDF-AES-256-R6`), `encryptionRevision` (`6`), `status`, `passwordPolicyUsed`, `sizeBytes`, `generatedBy`
7. `WhatsAppDelivery`: optional `documentId`, `customerId`, `employeeId`, optional `profileRequestId`, `deliveryType` (`document` | `employee_profile`), keyed `recipientPhoneHash`, `recipientPhoneLast4`, `messageId`, `mediaId`, `status`, `retryCount`, `webhookEvents`, optional `sentBy`
8. `AuditLog`: `actorId`, `actorEmail`, `actorRole`, `action`, `resourceType`, `resourceId`, `status`, `ipAddress`, `userAgent`, `metadata`
9. `ApplicationSettings`: `key` (`global`), `pdfPasswordPolicy`, `kmsProvider`, `whatsappEnabled`, `retentionDays`, `updatedBy`
10. `Employee`: `employeeIdHash`, `workEmailHash`, `phoneNumberHash` (keyed HMAC index, optional until profile phone is present), `departmentHash`, `employmentStatus`, AES-GCM encrypted profile and wrapped DEK metadata
11. `EmployeeDevice`: `employeeId`, unique `deviceId`, `status`, `keyVersions[]` (`keyId`, `keyVersion`, exact P-256 SPKI `publicKeyPem`, unique DER fingerprint, algorithm, curve, key `status`, `createdAt`, `revokedAt`), `createdBy`, `revokedBy`, `revokedAt`
12. `WhatsAppProfileRequest`: unique inbound `messageId`, keyed `senderPhoneHash`, `senderPhoneLast4`, request `status`, matched `employeeId` and `deviceId`, outgoing `deliveryId`, and a non-PII `failureCode`

Employee device records contain only public-key material. The database never stores device private keys or document AES keys. Revoked device/key records are retained for audit and delivery exclusion.
