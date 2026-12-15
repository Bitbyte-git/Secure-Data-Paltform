import { useEffect, useState } from "react";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Table } from "../components/ui/Table";
import api from "../services/api";

export function EncryptionPage() {
  const [status, setStatus] = useState(null);
  const [verifyResult, setVerifyResult] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await api.get("/encryption/status");
      setStatus(res.data?.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleVerify() {
    const res = await api.post("/encryption/verify");
    const d = res.data?.data;
    setVerifyResult(
      d?.passed
        ? `Self-test passed (${d.algorithm}, keyId: ${d.keyId})`
        : "Self-test failed"
    );
  }

  async function handleRotate() {
    await api.post("/encryption/rotate");
    await load();
  }

  if (loading) return <div className="text-sm text-slate-500">Loading...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Encryption Management
          </h1>
          <p className="text-sm text-slate-500">
            AES-256-GCM Envelope Encryption & Key Rotation
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={handleVerify}>
            Run Verification Test
          </Button>
          <Button onClick={handleRotate}>Rotate KEK Version</Button>
        </div>
      </div>

      {verifyResult && (
        <div className="rounded-md border border-green-200 bg-green-50 p-3 text-xs text-green-800">
          {verifyResult}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs text-slate-500">Algorithm</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">
            {status?.algorithm}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Key Provider</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">
            {status?.provider}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Active Key ID</p>
          <p className="mt-1 text-sm font-mono font-semibold text-slate-900">
            {status?.activeKeyId}
          </p>
        </Card>
      </div>

      <Card title="Key Version History">
        <Table
          columns={[
            { key: "keyId", label: "Key ID" },
            { key: "keyVersion", label: "Version" },
            { key: "provider", label: "Provider" },
            {
              key: "status",
              label: "Status",
              render: (r) => (
                <Badge variant={r.status === "active" ? "success" : "neutral"}>
                  {r.status}
                </Badge>
              ),
            },
          ]}
          data={status?.keys || []}
          emptyMessage="No key rotation history yet."
        />
      </Card>
    </div>
  );
}
