# System Architecture

1. **Customer Data Submission**: React → Express → Auth/RBAC → Zod Validation → Envelope Encryption (AES-256-GCM + KMS Wrap) → MongoDB (`Customer` metadata + `EncryptedCustomerData` ciphertext).
2. **Authorized Retrieval**: Authorized User → Express → RBAC Check (`admin` | `operator`) → KMS Unwrap DEK → AES-256-GCM Decrypt → Backend Memory → Audit Log → Response.
3. **PDF & WhatsApp Delivery**: Authorized User → Decrypt in Memory → `pdfkit` Buffer → `qpdf` AES-256 Rev 6 → Secure Temp Cleanup → Meta WhatsApp Cloud API → Webhook Status Tracking.
4. **Secure PROFILE Delivery (incremental)**: Signed Meta webhook bytes → normalized sender phone HMAC lookup → deduplicated request → one active employee/device-key match → KMS unwrap of the existing employee DEK → HPKE rewrap to the registered device → encrypted profile JSON package embedded in a PDF carrier → existing WhatsApp Cloud API upload/send. This path does not decrypt employee plaintext or generate PDFs on the server; the legacy user-authorized `/api/whatsapp/send` route is unchanged.
