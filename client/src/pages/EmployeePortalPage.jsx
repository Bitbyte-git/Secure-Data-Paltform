import { KeyRound, ShieldCheck, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import {
  clearStoredDevice,
  decryptProfilePackageV2,
  extractPackageFromPdf,
  generateAndStoreDeviceKeyPair,
  generateReadableProfilePdf,
  getStoredDevice,
} from "../utils/deviceCrypto";

export function EmployeePortalPage() {
  const { user } = useAuth();
  const employeeId = user?.id || user?._id || "self";
  const [device, setDevice] = useState(null);
  const [registering, setRegistering] = useState(false);
  const [pdfUrl, setPdfUrl] = useState("");
  const [decrypting, setDecrypting] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    getStoredDevice(employeeId)
      .then(setDevice)
      .catch(() => {});
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [employeeId]);

  async function handleRegisterDevice() {
    setRegistering(true);
    setError("");
    setMsg("");
    try {
      const deviceId = `web-${crypto.randomUUID()}`;
      const record = await generateAndStoreDeviceKeyPair(employeeId, deviceId);
      await api.post("/devices/register", {
        deviceId,
        publicKeyPem: record.publicKeyPem,
      });
      setDevice(record);
      setMsg("Browser device registered. Private key is stored locally in IndexedDB.");
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Device registration failed");
    } finally {
      setRegistering(false);
    }
  }

  async function handleClearDevice() {
    await clearStoredDevice(employeeId);
    setDevice(null);
    if (pdfUrl) {
      URL.revokeObjectURL(pdfUrl);
      setPdfUrl("");
    }
    setMsg("Local device keys cleared from IndexedDB.");
  }

  async function handlePdfImport(file) {
    if (!file || !device?.privateKey) return;
    setDecrypting(true);
    setError("");
    setMsg("");
    try {
      const buf = await file.arrayBuffer();
      const pkg = await extractPackageFromPdf(buf);
      const profile = await decryptProfilePackageV2(pkg, device.privateKey);
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      const url = await generateReadableProfilePdf(profile);
      setPdfUrl(url);
      setMsg("Encrypted PDF decrypted locally in your browser.");
    } catch (err) {
      setError(err.message || "Failed to decrypt PDF package");
    } finally {
      setDecrypting(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Employee Secure Device & Document Viewer
        </h1>
        <p className="text-sm text-slate-500">
          Browser-based HPKE (P-256) device registration and local PDF decryption
        </p>
      </div>

      {msg && (
        <div className="rounded-md border border-green-200 bg-green-50 p-3 text-xs text-green-800">
          {msg}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <Card
        title="1. Browser Device Registration"
        subtitle="Generates a non-extractable P-256 key pair in IndexedDB; only the public key is sent to the backend."
        action={
          <Badge variant={device ? "success" : "neutral"}>
            {device ? "Registered" : "Not Registered"}
          </Badge>
        }
      >
        {device ? (
          <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
            <div className="flex items-center gap-2 text-green-800">
              <ShieldCheck className="h-5 w-5" />
              <span>Device ID: {device.deviceId}</span>
            </div>
            <Button variant="secondary" size="sm" onClick={handleClearDevice}>
              Clear Local Keys
            </Button>
          </div>
        ) : (
          <Button onClick={handleRegisterDevice} disabled={registering}>
            <KeyRound className="mr-1.5 h-4 w-4" />
            {registering ? "Registering..." : "Register This Browser"}
          </Button>
        )}
      </Card>

      <Card
        title="2. Secure Document Viewer"
        subtitle="Import the encrypted PDF carrier received via WhatsApp to decrypt locally."
      >
        {!device ? (
          <p className="text-sm text-slate-500">
            Register this browser first to decrypt employee PDFs.
          </p>
        ) : (
          <div className="space-y-4">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 p-6 text-center hover:bg-slate-50">
              <Upload className="mb-2 h-6 w-6 text-slate-400" />
              <span className="text-sm font-medium text-slate-700">
                {decrypting
                  ? "Decrypting locally..."
                  : "Select encrypted PDF carrier (.pdf)"}
              </span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => handlePdfImport(e.target.files?.[0])}
              />
            </label>

            {pdfUrl && (
              <iframe
                title="Decrypted Employee Profile"
                src={pdfUrl}
                className="h-[520px] w-full rounded-md border border-slate-200"
              />
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
