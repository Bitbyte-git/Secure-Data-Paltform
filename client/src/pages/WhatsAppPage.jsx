import { useEffect, useState } from "react";
import { Badge } from "../components/ui/Badge";
import { Card } from "../components/ui/Card";
import { Table } from "../components/ui/Table";
import api from "../services/api";

export function WhatsAppPage() {
  const [status, setStatus] = useState(null);
  const [deliveries, setDeliveries] = useState([]);

  useEffect(() => {
    Promise.all([api.get("/whatsapp/status"), api.get("/whatsapp/deliveries")])
      .then(([st, del]) => {
        setStatus(st.data?.data);
        setDeliveries(del.data?.data?.deliveries || []);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">WhatsApp Delivery</h1>
        <p className="text-sm text-slate-500">
          Meta WhatsApp Cloud API integration and delivery tracking
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs text-slate-500">Integration Status</p>
          <p className="mt-1 text-base font-semibold text-slate-900">
            {status?.configured ? "Configured" : "Not Configured"}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Mode</p>
          <p className="mt-1 text-base font-semibold text-slate-900">
            {status?.mockMode ? "Mock / Testing" : "Live Cloud API"}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">API Version</p>
          <p className="mt-1 text-base font-semibold text-slate-900">
            {status?.apiVersion || "v21.0"}
          </p>
        </Card>
      </div>

      <Card title="Delivery History">
        <Table
          columns={[
            {
              key: "customer",
              label: "Customer",
              render: (r) => r.customerId?.fullName || "—",
            },
            {
              key: "recipientPhone",
              label: "Recipient Phone",
              render: (r) =>
                r.recipientPhone ||
                (r.recipientPhoneLast4
                  ? `****${r.recipientPhoneLast4}`
                  : "—"),
            },
            {
              key: "document",
              label: "Document",
              render: (r) => r.documentId?.fileName || "—",
            },
            {
              key: "status",
              label: "Status",
              render: (r) => (
                <Badge
                  variant={
                    r.status === "delivered" || r.status === "read"
                      ? "success"
                      : r.status === "failed"
                      ? "danger"
                      : "neutral"
                  }
                >
                  {r.status}
                </Badge>
              ),
            },
            {
              key: "createdAt",
              label: "Sent At",
              render: (r) => new Date(r.createdAt).toLocaleString(),
            },
          ]}
          data={deliveries}
          emptyMessage="No WhatsApp deliveries recorded."
        />
      </Card>
    </div>
  );
}
