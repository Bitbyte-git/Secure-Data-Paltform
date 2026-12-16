import { LockKeyhole } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

export function EmployeeDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [employee, setEmployee] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});
  const [loading, setLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingProfilePackage, setDownloadingProfilePackage] = useState(false);
  const [unlockSecret, setUnlockSecret] = useState("");
  const [viewSecret, setViewSecret] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const canDownloadPdf = user?.role === "admin";

  async function handleUnlock(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await api.get(`/employees/${id}`, {
        headers: { "X-Employee-View-Secret": unlockSecret },
      });
      const emp = res.data?.data?.employee;
      if (!emp) {
        throw new Error("Employee details were not returned");
      }
      setEmployee(emp);
      setForm(emp);
      setViewSecret(unlockSecret);
      setUnlockSecret("");
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to unlock this employee record. Check the key and try again."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleUpdate(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    const updatedFields = {
      Department: form.Department,
      Designation: form.Designation,
      Phone_Number: form.Phone_Number,
      Address: form.Address,
    };
    try {
      const res = await api.put(`/employees/${id}`, {
        ...updatedFields,
      }, {
        headers: { "X-Employee-View-Secret": viewSecret },
      });
      setEmployee((current) => ({
        ...current,
        ...updatedFields,
        ...res.data?.data?.employee,
      }));
      setEditing(false);
      setMsg("Employee record re-encrypted and updated.");
    } catch (err) {
      setError(err.response?.data?.message || "Failed to update employee");
    }
  }

  async function handleDownloadPdf() {
    setDownloadingPdf(true);
    setError("");
    setMsg("");
    try {
      const res = await api.post(
        `/documents/download/employee/${id}`,
        {},
        {
          responseType: "blob",
          headers: { "X-Employee-View-Secret": viewSecret },
        }
      );
      const disposition = res.headers["content-disposition"] || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match ? match[1] : `${employee.Employee_ID}.pdf`;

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
    } catch (err) {
      setError(err.response?.data?.message || "Failed to download PDF");
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleDownloadProfilePackage() {
    setDownloadingProfilePackage(true);
    setError("");
    setMsg("");
    try {
      const res = await api.post(
        `/employees/${id}/profile-package`,
        {},
        {
          responseType: "blob",
          headers: { "X-Employee-View-Secret": viewSecret },
        }
      );
      const disposition = res.headers["content-disposition"] || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match ? match[1] : "employee-profile.pdf";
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
      setMsg(
        "Encrypted profile package downloaded. It can only be opened on the employee's registered viewer device."
      );
    } catch (err) {
      let message = err.response?.data?.message;
      if (err.response?.data instanceof Blob) {
        try {
          message = JSON.parse(await err.response.data.text()).message;
        } catch {
          message = "";
        }
      }
      setError(message || "Failed to download profile package");
    } finally {
      setDownloadingProfilePackage(false);
    }
  }

  async function handleArchive() {
    setError("");
    try {
      await api.delete(`/employees/${id}`);
      navigate("/employees");
    } catch (err) {
      setError(err.response?.data?.message || "Failed to archive employee");
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500 shadow-sm">
        Verifying access and loading employee record...
      </div>
    );
  }
  if (!employee) {
    return (
      <div className="mx-auto max-w-xl">
        <Card className="rounded-2xl border-slate-200/80 shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <LockKeyhole className="h-5 w-5" />
          </div>
          <div className="mt-4 text-center">
            <h1 className="text-lg font-semibold text-slate-900">
              Employee record is encrypted
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Enter the employee data access key to decrypt and view this
              record. Access is recorded in the audit log.
            </p>
          </div>
          {error && (
            <div
              role="alert"
              className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {error}
            </div>
          )}
          <form onSubmit={handleUnlock} className="mt-6 space-y-4">
            <Input
              label="Employee data access key"
              type="password"
              autoComplete="off"
              required
              value={unlockSecret}
              onChange={(e) => setUnlockSecret(e.target.value)}
            />
            <Button type="submit" className="w-full">
              Unlock employee record
            </Button>
          </form>
          <Button
            variant="ghost"
            className="mt-3 w-full"
            onClick={() => navigate("/employees")}
          >
            Back to encrypted directory
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900">
              {employee.Full_Name}
            </h1>
            <Badge
              variant={
                employee.employmentStatus === "active" ? "success" : "neutral"
              }
            >
              {employee.employmentStatus}
            </Badge>
          </div>
          <p className="text-xs text-slate-500">
            {employee.Employee_ID} • {employee.Department} —{" "}
            {employee.Designation}
          </p>
        </div>

        <div className="flex gap-2">
          {canDownloadPdf && (
            <Button
              variant="secondary"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
            >
              {downloadingPdf ? "Generating PDF..." : "Generate & Download PDF"}
            </Button>
          )}
          {canDownloadPdf && employee.employmentStatus === "active" && (
            <Button
              variant="secondary"
              onClick={handleDownloadProfilePackage}
              disabled={downloadingProfilePackage}
            >
              {downloadingProfilePackage
                ? "Preparing encrypted package..."
                : "Download app-encrypted package"}
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? "Cancel Edit" : "Edit Details"}
          </Button>
          {user?.role === "admin" && employee.employmentStatus === "active" && (
            <Button variant="danger" onClick={handleArchive}>
              Archive
            </Button>
          )}
          <Button variant="secondary" onClick={() => navigate("/employees")}>
            Back
          </Button>
        </div>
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

      {editing ? (
        <form onSubmit={handleUpdate}>
          <Card title="Update Employee">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Department"
                value={form.Department || ""}
                onChange={(e) =>
                  setForm({ ...form, Department: e.target.value })
                }
              />
              <Input
                label="Designation"
                value={form.Designation || ""}
                onChange={(e) =>
                  setForm({ ...form, Designation: e.target.value })
                }
              />
              <Input
                label="Phone Number"
                value={form.Phone_Number || ""}
                onChange={(e) =>
                  setForm({ ...form, Phone_Number: e.target.value })
                }
              />
              <Input
                label="Address"
                value={form.Address || ""}
                onChange={(e) => setForm({ ...form, Address: e.target.value })}
              />
            </div>
            <div className="mt-4 flex justify-end">
              <Button type="submit">Save & Re-Encrypt</Button>
            </div>
          </Card>
        </form>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <Card title="Employment & Contact">
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Work Email</dt>
                <dd className="font-medium">{employee.Work_Email}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Phone</dt>
                <dd className="font-medium">{employee.Phone_Number || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Date of Joining</dt>
                <dd className="font-medium">{employee.Date_of_Joining}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Employment Type</dt>
                <dd className="font-medium">
                  {employee.Employment_Type || "—"}
                </dd>
              </div>
            </dl>
          </Card>

          <Card title="Personal & Financial">
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Date of Birth</dt>
                <dd className="font-medium">{employee.Date_of_Birth || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Address</dt>
                <dd className="font-medium">
                  {employee.Address || "—"} {employee.City} {employee.State}{" "}
                  {employee.Postal_Code}
                </dd>
              </div>
              {user?.role === "admin" && (
                <>
                  <div>
                    <dt className="text-xs text-slate-500">Salary (INR)</dt>
                    <dd className="font-medium">{employee.Salary_INR || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Bank / IFSC / PAN</dt>
                    <dd className="font-medium">
                      {employee.Bank_Account_Number || "—"} /{" "}
                      {employee.IFSC_Code || "—"} / {employee.PAN_Number || "—"}
                    </dd>
                  </div>
                </>
              )}
            </dl>
          </Card>
        </div>
      )}
    </div>
  );
}
