import { useEffect, useState } from "react";
import { Badge } from "../components/ui/Badge";
import { Card } from "../components/ui/Card";
import { Table } from "../components/ui/Table";
import api from "../services/api";

export function AuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get("/audit-logs")
      .then((res) => setLogs(res.data?.data?.logs || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Audit Logs</h1>
        <p className="text-sm text-slate-500">
          Immutable security and operational event trail
        </p>
      </div>

      <Card>
        {loading ? (
          <div className="py-8 text-center text-sm text-slate-500">
            Loading audit logs...
          </div>
        ) : (
          <Table
            columns={[
              { key: "action", label: "Action" },
              { key: "actorEmail", label: "Actor" },
              { key: "actorRole", label: "Role" },
              { key: "resourceType", label: "Resource" },
              {
                key: "status",
                label: "Status",
                render: (r) => (
                  <Badge variant={r.status === "success" ? "success" : "danger"}>
                    {r.status}
                  </Badge>
                ),
              },
              {
                key: "createdAt",
                label: "Timestamp",
                render: (r) => new Date(r.createdAt).toLocaleString(),
              },
            ]}
            data={logs}
            emptyMessage="No audit logs found."
          />
        )}
      </Card>
    </div>
  );
}
