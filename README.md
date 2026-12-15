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

### 3. PDF AES-256 Revision 6 Requirement
Install `qpdf` on the host OS so `encryptPdfAes256Rev6` can apply genuine PDF 2.0 / AES-256 Revision 6 encryption.
