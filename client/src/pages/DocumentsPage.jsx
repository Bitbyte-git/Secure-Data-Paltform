import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Table } from "../components/ui/Table";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

function getActivePdfPasswordDescription(policy) {
  if (policy === "phone5_name5") {
    return "Active for customer and employee PDFs: last 5 phone digits + hyphen + first 5 name characters (spaces removed, uppercase), e.g. 34567-JANED.";
  }
  if (policy === "customer_dob_phone") {
    return "Active for customer and employee PDFs: DOB as YYYYMMDD + hyphen + last 4 phone digits, e.g. 19910822-4567.";
  }
  if (policy === "per_document_random") {
    return "Customer PDFs use a new random password each time. Employee PDFs use DOB as YYYYMMDD + hyphen + last 4 phone digits.";
  }
  if (policy === "admin_template") {
    return "Customer PDFs use the password supplied in the PDF request. Employee PDFs use DOB as YYYYMMDD + hyphen + last 4 phone digits.";
  }
  return "Customer PDF downloads are blocked until an Admin saves a password policy. Employee PDFs currently use DOB + last 4 phone digits.";
}

export function DocumentsPage() {
  const { user } = useAuth();
  const [docs, setDocs] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [pdfPasswordPolicy, setPdfPasswordPolicy] = useState("undecided");
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const canDownload = user?.role === "admin";

  async function load() {
    setLoading(true);
    if (!canDownload) {
      setDocs([]);
      setEmployees([]);
      setLoading(false);
      return;
    }

    try {
      const [docsRes, empRes, settingsRes] = await Promise.all([
        api.get("/documents"),
        api.get("/employees", { params: { status: "active", limit: 50 } }),
        api.get("/settings"),
      ]);
      setDocs(docsRes.data?.data?.documents || []);
      setEmployees(empRes.data?.data?.employees || []);
      setPdfPasswordPolicy(
        settingsRes.data?.data?.settings?.pdfPasswordPolicy || "undecided"
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch((err) => {
      setError(err.response?.data?.message || "Failed to load documents");
    });
  }, []);

  async function handleDownloadEmployeePdf(emp) {
    setDownloadingId(emp._id);
    setMsg("");
    setError("");
    const employeeViewSecret = window.prompt(
      "Enter the employee data access key to generate this PDF"
    );
    if (!employeeViewSecret) {
      setDownloadingId(null);
      return;
    }
    try {
      const res = await api.post(
        `/documents/download/employee/${emp._id}`,
        {},
        {
          responseType: "blob",
          headers: { "X-Employee-View-Secret": employeeViewSecret },
        }
      );
      const disposition = res.headers["content-disposition"] || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match ? match[1] : `${emp.Employee_ID}.pdf`;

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

      setMsg(`Encrypted PDF downloaded: ${fileName}`);
      await load();
    } catch (err) {
      setError(
        err.response?.data?.message || "Failed to generate encrypted PDF"
      );
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleSendWhatsApp(doc) {
    setMsg("");
    setError("");
    const recipientPhone = doc.employeeId
      ? window.prompt("Enter the recipient phone number in international format")
      : undefined;
    if (doc.employeeId && !recipientPhone) return;
    try {
      await api.post("/whatsapp/send", {
        documentId: doc._id,
        ...(recipientPhone ? { recipientPhone } : {}),
      });
      setMsg("Document queued/sent via WhatsApp Cloud API.");
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to send document");
    }
  }

  if (!canDownload) {
    return (
      <Card title="Administrator access required">
        <p className="text-sm text-slate-600">
          Document history and employee PDFs are available to administrators
          with completed MFA.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">PDF Documents</h1>
        <p className="text-sm text-slate-500">
          Generate and download AES-256 Revision 6 encrypted PDFs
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

      {canDownload && (
        <Card
          title="Employee Encrypted PDFs"
          subtitle={getActivePdfPasswordDescription(pdfPasswordPolicy)}
        >
          {loading ? (
            <div className="py-6 text-center text-sm text-slate-500">
              Loading employees...
            </div>
          ) : (
            <Table
              columns={[
                { key: "Employee_ID", label: "Employee ID" },
                { key: "Full_Name", label: "Full Name" },
                { key: "Department", label: "Department" },
                { key: "Designation", label: "Designation" },
                {
                  key: "actions",
                  label: "PDF",
                  render: (emp) => (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={downloadingId === emp._id}
                      onClick={() => handleDownloadEmployeePdf(emp)}
                    >
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      {downloadingId === emp._id
                        ? "Generating..."
                        : "Download Encrypted PDF"}
                    </Button>
                  ),
                },
              ]}
              data={employees}
              emptyMessage="No active employees available."
            />
          )}
        </Card>
      )}

      <Card title="Document History">
        {loading ? (
          <div className="py-8 text-center text-sm text-slate-500">
            Loading documents...
          </div>
        ) : (
          <Table
            columns={[
              { key: "fileName", label: "File Name" },
              {
                key: "record",
                label: "Record",
                render: (r) =>
                  r.customerId?.fullName ||
                  (r.employeeId ? "Employee Record" : "—"),
              },
              { key: "encryptionStandard", label: "Standard" },
              {
                key: "status",
                label: "Status",
                render: (r) => (
                  <Badge variant={r.status === "sent" ? "success" : "neutral"}>
                    {r.status}
                  </Badge>
                ),
              },
              {
                key: "actions",
                label: "Actions",
                render: (r) => (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleSendWhatsApp(r)}
                  >
                    Send via WhatsApp
                  </Button>
                ),
              },
            ]}
            data={docs}
            emptyMessage="No encrypted PDFs generated yet."
          />
        )}
      </Card>
    </div>
  );
}
