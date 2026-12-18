import { useEffect, useState } from "react";
import { AdminMfaSettings } from "../components/AdminMfaSettings";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

function getPolicyDescription(policy) {
  const descriptions = {
    undecided: "PDF generation is blocked until a policy is saved.",
    customer_dob_phone:
      "Customer and employee PDFs use DOB as YYYYMMDD, a hyphen, then the last 4 phone digits. Example: 19910822-4567.",
    phone5_name5:
      "Customer and employee PDFs use the last 5 phone digits, a hyphen, then the first 5 name characters with spaces removed and letters uppercased. Example: 34567-JANED.",
    per_document_random:
      "Each customer PDF gets a new 16-character random password. Employee PDFs continue using DOB plus the last 4 phone digits.",
    admin_template:
      "Customer PDF requests use the supplied password (minimum 8 characters). Employee PDFs continue using DOB plus the last 4 phone digits.",
  };
  return descriptions[policy] || "No recognized PDF password policy is active.";
}

export function SettingsPage() {
  const { user } = useAuth();
  const [settings, setSettings] = useState(null);
  const [activePolicy, setActivePolicy] = useState("undecided");
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/settings")
      .then((res) => {
        const loadedSettings = res.data?.data?.settings;
        setSettings(loadedSettings);
        setActivePolicy(loadedSettings?.pdfPasswordPolicy || "undecided");
      })
      .catch(() => {});
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setSaved("");
    setError("");
    try {
      const res = await api.put("/settings", settings);
      setSettings(res.data?.data?.settings);
      setActivePolicy(
        res.data?.data?.settings?.pdfPasswordPolicy || "undecided"
      );
      setSaved("Settings saved successfully.");
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save settings");
    }
  }

  if (!settings) {
    return <div className="text-sm text-slate-500">Loading settings...</div>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Application Settings
        </h1>
        <p className="text-sm text-slate-500">
          Configure PDF password policy, KMS provider, and retention
        </p>
      </div>

      {saved && (
        <div className="rounded-md border border-green-200 bg-green-50 p-3 text-xs text-green-800">
          {saved}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={handleSave}>
        <Card title="Security & Integration Policy">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                PDF Password Policy
              </label>
              <select
                value={settings.pdfPasswordPolicy}
                onChange={(e) =>
                  setSettings({ ...settings, pdfPasswordPolicy: e.target.value })
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="undecided">Undecided (PDF Generation Blocked)</option>
                <option value="customer_dob_phone">Customer DOB + Last 4 Phone</option>
                <option value="phone5_name5">
                  Last 5 Phone Digits + First 5 Name Characters (Uppercase)
                </option>
                <option value="per_document_random">Per-Document Random Password</option>
                <option value="admin_template">Admin-Provided Password</option>
              </select>
              <p className="mt-2 text-sm text-slate-700">
                <strong>Saved and active:</strong>{" "}
                {getPolicyDescription(activePolicy)}
              </p>
              {settings.pdfPasswordPolicy !== activePolicy && (
                <p className="mt-1 text-xs font-medium text-amber-700">
                  Your selection is not active yet. Click Save Settings before
                  downloading another PDF.
                </p>
              )}
              <p className="mt-1 text-xs text-slate-500">
                The phone/name pattern applies to both customer and employee
                PDFs. It uses the last 5 phone digits, a hyphen, then the first
                5 name characters with spaces removed and letters uppercased.
                Save a new policy for the next PDF download; existing files are
                unchanged.
              </p>
              <div className="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-700">
                <p className="mb-2 font-semibold">Examples for each policy</p>
                <ul className="list-disc space-y-1.5 pl-4">
                  <li>
                    <strong>Undecided:</strong> no password sequence; PDF
                    generation is blocked.
                  </li>
                  <li>
                    <strong>DOB + last 4 phone:</strong> DOB{" "}
                    <code>1991-08-22</code>, phone ending in <code>4567</code>{" "}
                    gives <code>19910822-4567</code>.
                  </li>
                  <li>
                    <strong>Last 5 phone + first 5 name:</strong> phone{" "}
                    <code>+1 555 123 4567</code>, name <code>Jane Doe</code>{" "}
                    gives <code>34567-JANED</code>.
                  </li>
                  <li>
                    <strong>Per-document random:</strong> a new random value for
                    each customer PDF, for example <code>N7k2vP4aLm9Xq3Rs</code>;
                    this is an example only.
                  </li>
                  <li>
                    <strong>Admin-provided:</strong> the customer PDF request
                    supplies a password of at least 8 characters, for example{" "}
                    <code>AdminExample!2026</code>.
                  </li>
                </ul>
                <p className="mt-2">
                  Employee PDFs use DOB + last 4 phone digits unless the
                  phone/name policy is selected; random and Admin-provided
                  policies currently apply to customer PDFs.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                KMS Provider
              </label>
              <select
                value={settings.kmsProvider}
                onChange={(e) =>
                  setSettings({ ...settings, kmsProvider: e.target.value })
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="local">Local Development KEK</option>
                <option value="aws-kms">AWS KMS</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                WhatsApp Employee Delivery Mode
              </label>
              <select
                value={settings.whatsappDeliveryMode || "hpke_carrier"}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    whatsappDeliveryMode: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="hpke_carrier">
                  HPKE Encrypted Carrier (Decrypt in Web Viewer)
                </option>
                <option value="password_pdf">
                  Password-Protected PDF (AES-256 Rev 6, Open in Any PDF Reader)
                </option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                Data Retention (Days)
              </label>
              <input
                type="number"
                value={settings.retentionDays}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    retentionDays: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit">Save Settings</Button>
            </div>
          </div>
        </Card>
      </form>

      {user?.role === "admin" && <AdminMfaSettings />}
    </div>
  );
}
