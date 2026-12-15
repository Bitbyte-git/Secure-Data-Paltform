import { CheckCircle2, FileSpreadsheet, Upload } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Table } from "../components/ui/Table";
import api from "../services/api";

export function EmployeeImportPage() {
  const navigate = useNavigate();
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  function handleFileSelect(selected) {
    setError("");
    setPreview(null);
    setResult(null);
    if (!selected) return;
    if (!selected.name.toLowerCase().endsWith(".xlsx")) {
      setError("Only .xlsx Excel files are supported.");
      return;
    }
    setFile(selected);
  }

  async function handleUploadPreview() {
    if (!file) return;
    setUploading(true);
    setProgress(0);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await api.post("/employees/import/preview", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        },
      });
      setPreview(res.data?.data);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to parse Excel file");
    } finally {
      setUploading(false);
    }
  }

  async function handleConfirm() {
    if (!preview?.batchId) return;
    setConfirming(true);
    setError("");
    try {
      const res = await api.post("/employees/import/confirm", {
        batchId: preview.batchId,
      });
      setResult(res.data?.data);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to confirm import");
    } finally {
      setConfirming(false);
    }
  }

  if (result) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <Card title="Import Complete">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-green-700">
              <CheckCircle2 className="h-5 w-5" />
              <span className="font-semibold">
                Batch {result.batchId} processed
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Total Processed</p>
                <p className="text-lg font-bold">{result.totalProcessed}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Imported</p>
                <p className="text-lg font-bold text-green-700">
                  {result.importedCount}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Duplicates Skipped</p>
                <p className="text-lg font-bold">{result.skippedCount}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Failed</p>
                <p className="text-lg font-bold text-red-600">
                  {result.failedCount}
                </p>
              </div>
            </div>
            <div className="pt-2">
              <Button onClick={() => navigate("/employees")}>
                Return to Employee Management
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Import Employees (.xlsx)
          </h1>
          <p className="text-sm text-slate-500">
            Upload, validate, and encrypt employee records with AWS KMS
          </p>
        </div>
        <Button variant="secondary" onClick={() => navigate("/employees")}>
          Back
        </Button>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {!preview && (
        <Card title="1. Upload Excel File">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFileSelect(e.dataTransfer.files[0]);
            }}
            className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 p-8 text-center"
          >
            <FileSpreadsheet className="mb-2 h-8 w-8 text-slate-400" />
            <p className="text-sm font-medium text-slate-700">
              Drag and drop your .xlsx file here, or click to browse
            </p>
            <input
              type="file"
              accept=".xlsx"
              onChange={(e) => handleFileSelect(e.target.files[0])}
              className="mt-3 text-xs text-slate-600"
            />
          </div>

          {file && (
            <div className="mt-4 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
              <div>
                <p className="font-medium text-slate-900">{file.name}</p>
                <p className="text-xs text-slate-500">
                  {(file.size / 1024).toFixed(1)} KB
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setFile(null)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleUploadPreview}
                  disabled={uploading}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  {uploading ? `Uploading ${progress}%...` : "Upload & Preview"}
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {preview && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <Card>
              <p className="text-xs text-slate-500">Total Rows</p>
              <p className="text-xl font-bold">{preview.totalRows}</p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">Valid Rows</p>
              <p className="text-xl font-bold text-green-700">
                {preview.validRows}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">Invalid Rows</p>
              <p className="text-xl font-bold text-red-600">
                {preview.invalidRows}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">Duplicates</p>
              <p className="text-xl font-bold text-amber-600">
                {preview.duplicateRows}
              </p>
            </Card>
          </div>

          {preview.errors?.length > 0 && (
            <Card title="Validation Errors">
              <Table
                columns={[
                  { key: "row", label: "Row #" },
                  { key: "employeeId", label: "Employee ID" },
                  { key: "error", label: "Error Description" },
                ]}
                data={preview.errors}
              />
            </Card>
          )}

          <Card title="Valid Records Preview">
            <Table
              columns={[
                { key: "row", label: "Row #" },
                { key: "Employee_ID", label: "Employee ID" },
                { key: "Full_Name", label: "Full Name" },
                { key: "Department", label: "Department" },
                { key: "Designation", label: "Designation" },
                {
                  key: "status",
                  label: "Status",
                  render: () => <Badge variant="success">Valid</Badge>,
                },
              ]}
              data={preview.preview || []}
              emptyMessage="No valid rows to preview."
            />
          </Card>

          <div className="flex justify-end gap-3">
            <Button
              variant="secondary"
              onClick={() => {
                setPreview(null);
                setFile(null);
              }}
            >
              Cancel Import
            </Button>
            <Button
              onClick={handleConfirm}
              disabled={!preview.readyToImport || confirming}
            >
              {confirming ? "Encrypting & Importing..." : "Confirm Import"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
