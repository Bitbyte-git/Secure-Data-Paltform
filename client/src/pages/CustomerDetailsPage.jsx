import { FileText, Lock, Unlock } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

export function CustomerDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canGeneratePdf = ["admin", "operator"].includes(user?.role);
  const [customer, setCustomer] = useState(null);
  const [sensitive, setSensitive] = useState(null);
  const [loading, setLoading] = useState(true);
  const [decrypting, setDecrypting] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const res = await api.get(`/customers/${id}`);
        setCustomer(res.data?.data?.customer || null);
      } catch (err) {
        setError(err.response?.data?.message || "Failed to load customer");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [id]);

  async function handleDecrypt() {
    setDecrypting(true);
    setError("");
    try {
      const res = await api.get(`/customers/${id}`, {
        params: { decrypt: "true" },
      });
      setSensitive(res.data?.data?.sensitive || null);
    } catch (err) {
      setError(err.response?.data?.message || "Decryption not authorized");
    } finally {
      setDecrypting(false);
    }
  }

  async function handleGeneratePdf() {
    if (!canGeneratePdf) {
      setError("You are not authorized to download encrypted customer PDFs.");
      return;
    }
    setGeneratingPdf(true);
    setError("");
    setStatusMsg("");
    try {
      const res = await api.post(
        `/documents/download/${id}`,
        {},
        { responseType: "blob" }
      );
      const disposition = res.headers["content-disposition"] || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match ? match[1] : `customer-${id}.pdf`;

      const url = window.URL.createObjectURL(
        new Blob([res.data], { type: "application/pdf" })
      );
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", fileName);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      setStatusMsg(`Encrypted PDF downloaded: ${fileName}`);
    } catch (err) {
      setError(
        err.response?.data?.message || "Failed to generate and download PDF"
      );
    } finally {
      setGeneratingPdf(false);
    }
  }

  if (loading) {
    return <div className="text-sm text-slate-500">Loading customer...</div>;
  }

  if (!customer) {
    return <div className="text-sm text-red-600">{error || "Not found"}</div>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900">
              {customer.fullName}
            </h1>
            <Badge variant={customer.status === "active" ? "success" : "neutral"}>
              {customer.status}
            </Badge>
          </div>
          <p className="text-xs text-slate-500">{customer.customerCode}</p>
        </div>

        <div className="flex gap-2">
          {canGeneratePdf && (
            <Button
              variant="secondary"
              onClick={handleGeneratePdf}
              disabled={generatingPdf}
            >
              <FileText className="mr-1.5 h-4 w-4" />
              {generatingPdf ? "Generating..." : "Generate & Download PDF"}
            </Button>
          )}
          <Button variant="secondary" onClick={() => navigate("/customers")}>
            Back
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-md border border-green-200 bg-green-50 p-3 text-xs text-green-800">
          {statusMsg}
        </div>
      )}

      <Card title="Customer Metadata">
        <dl className="grid gap-4 sm:grid-cols-2 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Email</dt>
            <dd className="font-medium text-slate-900">{customer.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Phone</dt>
            <dd className="font-medium text-slate-900">{customer.phone}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Company</dt>
            <dd className="font-medium text-slate-900">
              {customer.company || "—"}
            </dd>
          </div>
        </dl>
      </Card>

      <Card
        title="Encrypted Sensitive Data"
        subtitle="Decrypted in backend memory only upon authorized request"
        action={
          !sensitive && (
            <Button size="sm" onClick={handleDecrypt} disabled={decrypting}>
              <Unlock className="mr-1.5 h-3.5 w-3.5" />
              {decrypting ? "Decrypting..." : "Authorize & Decrypt"}
            </Button>
          )
        }
      >
        {!sensitive ? (
          <div className="flex items-center gap-2 py-4 text-sm text-slate-500">
            <Lock className="h-4 w-4 text-slate-400" />
            Sensitive fields are encrypted. Click "Authorize & Decrypt" to view.
          </div>
        ) : (
          <dl className="grid gap-4 sm:grid-cols-2 text-sm">
            <div>
              <dt className="text-xs text-slate-500">National ID / SSN</dt>
              <dd className="font-medium text-slate-900">
                {sensitive.nationalId}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Date of Birth</dt>
              <dd className="font-medium text-slate-900">
                {sensitive.dateOfBirth}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Address</dt>
              <dd className="font-medium text-slate-900">{sensitive.address}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Bank Account</dt>
              <dd className="font-medium text-slate-900">
                {sensitive.bankAccount || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Notes</dt>
              <dd className="font-medium text-slate-900">
                {sensitive.notes || "—"}
              </dd>
            </div>
          </dl>
        )}
      </Card>
    </div>
  );
}
