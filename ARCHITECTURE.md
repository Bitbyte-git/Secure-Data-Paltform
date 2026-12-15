# System Architecture

1. **Customer Data Submission**: React → Express → Auth/RBAC → Zod Validation → Envelope Encryption (AES-256-GCM + KMS Wrap) → MongoDB (`Customer` metadata + `EncryptedCustomerData` ciphertext).
2. **Authorized Retrieval**: Authorized User → Express → RBAC Check (`admin` | `operator`) → KMS Unwrap DEK → AES-256-GCM Decrypt → Backend Memory → Audit Log → Response.
3. **PDF & WhatsApp Delivery**: Authorized User → Decrypt in Memory → `pdfkit` Buffer → `qpdf` AES-256 Rev 6 → Secure Temp Cleanup → Meta WhatsApp Cloud API → Webhook Status Tracking.
