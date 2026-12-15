# API Documentation

Base URL: `/api`

## Authentication
- `POST /api/auth/login` — Authenticate with email/password. Admin accounts receive a short-lived MFA or enrollment challenge; access and refresh tokens are issued only after MFA verification.
- `POST /api/auth/refresh` — Rotate refresh token and issue new access token
- `POST /api/auth/logout` — Revoke refresh token
- `GET /api/auth/me` — Get current authenticated user
- `POST /api/auth/mfa/setup` — Start admin TOTP enrollment with a QR code and manual secret (enrollment challenge required)
- `POST /api/auth/mfa/verify-setup` — Verify enrollment OTP, enable MFA, issue session, and return one-time recovery codes
- `POST /api/auth/mfa/verify-login` — Verify a login challenge with an OTP or one-time recovery code
- `GET /api/auth/mfa/status` — Get admin MFA status and remaining recovery-code count
- `POST /api/auth/mfa/disable` — Disable MFA after current password and OTP/recovery-code verification; next admin sign-in must enroll again
- `POST /api/auth/mfa/regenerate-recovery-codes` — Replace recovery codes after current password and OTP/recovery-code verification

Admin login challenge tokens expire after 10 minutes, are single-use, and cannot authorize application APIs. OTP verification accepts RFC 6238 6-digit, 30-second TOTP values with a one-step clock-skew window and rejects already-used steps. Configure `MFA_CHALLENGE_SECRET` as a random secret of at least 32 characters through the deployment environment or secret manager; do not commit it.

Authenticated access tokens are bound to an active, unrevoked refresh-session record. Logging out, rotating a refresh token, disabling MFA, or revoking a session invalidates access tokens for that session. Existing access tokens without a session identifier must be replaced by signing in again after deployment.

### Admin MFA request details
- Login sends `{ "email": "...", "password": "..." }`. Admin login responds with `mfaRequired` or `mfaSetupRequired` and a `challengeToken`, not an authenticated session.
- Setup requires `Authorization: Bearer <challengeToken>`. Its response contains the enrollment secret, provisioning URI, QR data URL, and expiry; show these only during enrollment.
- Verify setup requires the same bearer challenge and `{ "otp": "123456" }`. On success it enables MFA, issues an authenticated session, and returns recovery codes once.
- Verify login sends `{ "challengeToken": "...", "otp": "123456" }` or `{ "challengeToken": "...", "recoveryCode": "..." }`. Supply exactly one factor.
- Status requires an authenticated admin bearer token. Disable and recovery-code regeneration also require an authenticated admin bearer token and `{ "password": "...", "otp": "123456" }` or `{ "password": "...", "recoveryCode": "..." }`.
- Recovery codes are one-time use. Store the returned enrollment/regeneration codes securely; they cannot be retrieved later.

## Employee APIs and data access
- `GET /api/employees` — List employees (`admin` with completed MFA); returns employee ID and non-sensitive metadata only.
- `GET /api/employees/:id` — Decrypt employee details (`admin` with completed MFA and `X-Employee-View-Secret`).
- `PUT /api/employees/:id` — Re-encrypt approved employee fields (`admin` with completed MFA and `X-Employee-View-Secret`).
- `DELETE /api/employees/:id` — Archive an employee (`admin` with completed MFA).
- `POST /api/employees/import/preview` and `/api/employees/import/confirm` — Import employee records (`admin` with completed MFA).
- `POST /api/documents/download/employee/:employeeId` — Generate a protected employee PDF (`admin` with completed MFA and `X-Employee-View-Secret`).

Employee record identifiers are validated before database access. Employee decryption attempts are audited before KMS is called; an audit-write failure blocks the operation. Unauthenticated and non-admin requests are rejected before employee lookup or decryption.

## Rate limiting and deployment
All limits return HTTP `429` with `Retry-After` and the generic message `Too many requests. Please try again later.` Defaults are per 15-minute window: authentication APIs 60/IP, login 10/IP and 5/account, MFA verification 5/IP (with per-account MFA lockout), general API 300/IP, employee reads 30/IP and 30/admin, employee writes 20/IP and 20/admin, imports 5/IP and 5/admin, employee decryption 10/IP and 10/admin, PDFs 5/IP and 5/admin, and WhatsApp operations 10/IP and 10/admin. Configure the `*_RATE_LIMIT_*` variables in `server/.env.example` for the deployment.

In-memory counters are process-local. Set `REDIS_URL` to a shared Redis-compatible service when running multiple backend instances; the server connects to it before accepting requests. `TRUST_PROXY_HOPS` defaults to `0`. Set it only to the actual trusted ingress hop count (for example, the Render proxy or AWS load balancer topology), and prevent direct public access to the application port so clients cannot supply trusted forwarding headers.

## Customers
- `POST /api/customers` — Create customer & encrypt sensitive fields (`admin`, `operator`)
- `GET /api/customers` — List/search customer metadata (`admin`, `operator`, `auditor`)
- `GET /api/customers/:id?decrypt=true` — Get customer; `decrypt=true` requires `admin` or `operator`
- `PUT /api/customers/:id` — Update metadata and/or re-encrypt sensitive fields (`admin`, `operator`)
- `DELETE /api/customers/:id` — Archive customer (`admin`)

## Encryption
- `GET /api/encryption/status` — Key provider & algorithm status
- `POST /api/encryption/verify` — Run AES-256-GCM envelope self-test (`admin`)
- `POST /api/encryption/rotate` — Rotate KEK version metadata (`admin`)

## Documents & WhatsApp
- `POST /api/documents/generate/:customerId` — Generate AES-256 Rev 6 PDF (`admin` with completed MFA)
- `POST /api/documents/download/:customerId` — Generate and download protected customer PDF (`admin` with completed MFA)
- `POST /api/documents/download/employee/:employeeId` — Generate and download protected employee PDF (`admin` with completed MFA and employee view secret)
- `GET /api/documents` — List generated documents (`admin`)
- `GET /api/documents/:id` — Get document metadata (`admin`)
- `GET /api/whatsapp/status` — Integration status
- `POST /api/whatsapp/send` — Generate an encrypted PDF, then send it through WhatsApp (`admin` with completed MFA). Employee documents require a valid international `recipientPhone`; employee recipient numbers are stored as a keyed hash and last four digits.
- `GET /api/whatsapp/deliveries` — Delivery history (`admin`)
- `GET|POST /api/whatsapp/webhook` — Meta webhook verification & status updates

## Dashboard, Audit & Settings
- `GET /api/dashboard` — Counts & recent activity
- `GET /api/audit-logs` — Paginated audit trail (`admin`, `auditor`)
- `GET|PUT /api/settings` — Application settings (`PUT` requires `admin`)
- `GET|POST /api/users` — User management (`admin`)

Admins can change `pdfPasswordPolicy` through `PUT /api/settings`. Examples: `customer_dob_phone` produces `19910822-4567` from DOB `1991-08-22` and a phone ending in `4567`; `phone5_name5` produces `34567-JANED` from phone `+1 555 123 4567` and name `Jane Doe`; `per_document_random` creates a new 16-character random value for each customer PDF; and `admin_template` uses the customer PDF request's `password` value (minimum 8 characters). `phone5_name5` applies to customer and employee PDFs; the other two customer-specific policies do not change the employee DOB/last-four rule. `undecided` blocks PDF generation. Previously downloaded PDFs keep their existing passwords.
