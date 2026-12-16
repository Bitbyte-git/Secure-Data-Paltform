# Secure Data Platform

Production-oriented Secure Customer Data Management and Encrypted PDF Delivery Application.

## Stack
- **Frontend**: React 19, Vite, Tailwind CSS, React Router, React Hook Form, Zod, Axios
- **Backend**: Node.js (ES Modules), Express 5, Mongoose, Helmet, CORS, Express Rate Limit, JWT, bcryptjs
- **Encryption**: AES-256-GCM with Envelope Encryption (`LocalKeyProvider` for dev, `AwsKmsProvider` for production), PDF AES-256 Revision 6 via `qpdf`
- **External**: Meta WhatsApp Cloud API (with `WHATSAPP_MOCK_MODE=true` for testing)

## Quick Start

### 1. Backend
```bash
cd server
cp .env.example .env
npm install
npm test
npm run dev
```

### 2. Frontend
```bash
cd client
npm install
npm run dev
```

For a deployed frontend, set `VITE_API_BASE_URL` in the frontend host's build environment to `https://<your-backend>.onrender.com/api`, then rebuild/redeploy. Set the backend's `CLIENT_URL` to the exact deployed frontend origin (for example, `https://<your-frontend>.onrender.com`) so credentialed API requests are allowed. For local Vite development against the Render backend, copy `client/.env.example` to `client/.env` and set `VITE_API_PROXY_TARGET=https://<your-backend>.onrender.com`; restart Vite after changing environment variables. Do not put credentials or tokens in `VITE_` variables because they are exposed in frontend bundles.

The root `vercel.json` builds the Vite frontend from `client` and rewrites SPA routes to `index.html`. If the Vercel project Root Directory is set to `client`, use `client/vercel.json` instead; it builds from that directory. Set `VITE_API_BASE_URL` to the Render API URL including `/api`, and set the Render backend's `CLIENT_URL` to the Vercel site's exact origin.

### 3. PDF AES-256 Revision 6 Requirement
Install `qpdf` on the host OS so `encryptPdfAes256Rev6` can apply genuine PDF 2.0 / AES-256 Revision 6 encryption.

## MAUI Employee Profile Viewer

The Android MAUI app in `secure-data-viewer` signs in with an employee account, registers this device's public key, and keeps its private key in OS-protected secure storage. Employees can download and open their encrypted PROFILE package directly in the app, or choose the encrypted PDF received from WhatsApp. Administrators can also download a device-encrypted package from an unlocked employee record in the admin panel. Packages are bound to the employee's single active registered device. The app displays a limited employee profile and can open a locally generated PDF; salary and banking identifiers are excluded from that rendered view.

To publish a standalone Android APK, install the .NET 8 SDK and MAUI workload, Android SDK platform 34, Build Tools 34.0.0, platform-tools, NDK 26.3.11579264, and JDK 21. Configure `ANDROID_SDK_ROOT` and `JAVA_HOME`, then run from the repository root:

```powershell
dotnet publish .\secure-data-viewer\SecureDataProfileViewer.csproj -f net8.0-android -p:PublishProfile=Android-Standalone
```

At sign-in, enter the HTTPS backend base URL and use an active employee account linked to an employee record. Use the in-app download button or import the PDF using the device's file picker. iOS builds require a Mac host. Production AWS KMS and live WhatsApp delivery still need separate testing.

## Secure Document PDF Transport Proof of Concept

The proof of concept embeds a synthetic version 2 employee-profile package in a PDF, uses PdfPig to compare the extracted bytes, and verifies that the .NET 8 decryptor can recover the encrypted profile using the same HPKE/AES-GCM suite as the server. It uses no real employee data. The harness is not a MAUI app, and live WhatsApp delivery has not been tested.

Run these commands in PowerShell from the repository root:

```powershell
$fixture = Join-Path $env:TEMP ("secure-document-profile-" + [guid]::NewGuid().ToString("N"))
Push-Location .\server
node .\scripts\createEmployeeProfilePackageFixture.js $fixture
Pop-Location
dotnet run --project .\secure-document-pdf-poc\SecureDocumentPdfPoc.csproj -- "$fixture\employee-profile-carrier.pdf" "$fixture\employee-profile-package.json" "$fixture\recipient-private-key.pkcs8"
Remove-Item -LiteralPath $fixture -Recurse -Force
```

The fixture generator creates a temporary P-256 key pair and a synthetic encrypted profile with a placeholder identity, a fictional phone number, the Development Department, and randomized work details. It is not suitable for live WhatsApp routing. The private key is written only to the temporary fixture directory for local decryption testing; delete that directory after use. The harness confirms byte-for-byte package extraction, successful .NET v2 decryption, and local PDF generation without financial fields. Production AWS KMS integration, on-device validation, and Meta's acceptance of the PDF carrier still require separate testing.
