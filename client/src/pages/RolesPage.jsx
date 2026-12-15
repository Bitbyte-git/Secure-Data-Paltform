import { Card } from "../components/ui/Card";
import { Table } from "../components/ui/Table";

const roles = [
  {
    role: "admin",
    description: "Full system access including key rotation, user management, and settings.",
    permissions: "Customers (R/W/Archive), Decrypt, PDF, WhatsApp, Audit Logs, Users, Settings",
  },
  {
    role: "operator",
    description: "Day-to-day customer management, authorized decryption, PDF generation, and delivery.",
    permissions: "Customers (R/W), Decrypt, PDF Generate, WhatsApp Send",
  },
  {
    role: "auditor",
    description: "Read-only compliance access to metadata, delivery logs, and audit trails.",
    permissions: "Customers (Metadata Only), Documents (Read), WhatsApp (Read), Audit Logs",
  },
];

export function RolesPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Roles & Permissions
        </h1>
        <p className="text-sm text-slate-500">
          Role-Based Access Control (RBAC) matrix
        </p>
      </div>

      <Card>
        <Table
          columns={[
            { key: "role", label: "Role" },
            { key: "description", label: "Description" },
            { key: "permissions", label: "Granted Permissions" },
          ]}
          data={roles}
        />
      </Card>
    </div>
  );
}
