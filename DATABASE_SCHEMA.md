# Database Schema (MongoDB / Mongoose)

1. `User`: `name`, `email`, `passwordHash`, `role` (`admin` | `operator` | `auditor`), `isActive`, `failedLoginAttempts`, `lockUntil`, `lastLoginAt`
2. `RefreshToken`: `userId`, `tokenHash`, `expiresAt` (TTL), `revokedAt`, `ipAddress`, `userAgent`
3. `Customer`: Searchable metadata only (`customerCode`, `fullName`, `email`, `phone`, `company`, `status`, `createdBy`, `updatedBy`, `archivedAt`)
4. `EncryptedCustomerData`: `customerId`, `ciphertext`, `nonce`, `authTag`, `algorithm`, `keyId`, `keyVersion`, `wrappedDek`, `aadContext`
5. `EncryptionKeyMetadata`: `keyId`, `keyVersion`, `provider` (`local` | `aws-kms`), `algorithm`, `status` (`active` | `retired` | `compromised`)
6. `Document`: `customerId`, `fileName`, `encryptionStandard` (`PDF-AES-256-R6`), `encryptionRevision` (`6`), `status`, `passwordPolicyUsed`, `sizeBytes`, `generatedBy`
7. `WhatsAppDelivery`: `documentId`, `customerId`, `recipientPhone`, `messageId`, `mediaId`, `status`, `retryCount`, `webhookEvents`
8. `AuditLog`: `actorId`, `actorEmail`, `actorRole`, `action`, `resourceType`, `resourceId`, `status`, `ipAddress`, `userAgent`, `metadata`
9. `ApplicationSettings`: `key` (`global`), `pdfPasswordPolicy`, `kmsProvider`, `whatsappEnabled`, `retentionDays`, `updatedBy`
