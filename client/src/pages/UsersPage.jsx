import { useEffect, useState } from "react";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
import { Table } from "../components/ui/Table";
import api from "../services/api";

export function UsersPage() {
  const [users, setUsers] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");

  async function load() {
    const res = await api.get("/users");
    setUsers(res.data?.data?.users || []);
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/users", form);
      setOpen(false);
      setForm({ name: "", email: "", password: "" });
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to create user");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">User Management</h1>
          <p className="text-sm text-slate-500">
            Manage authorized platform operators and administrators. New accounts are created as operators.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>Add User</Button>
      </div>

      <Card>
        <Table
          columns={[
            { key: "name", label: "Name" },
            { key: "email", label: "Email" },
            {
              key: "role",
              label: "Role",
              render: (r) => <Badge>{r.role}</Badge>,
            },
            {
              key: "isActive",
              label: "Status",
              render: (r) => (
                <Badge variant={r.isActive ? "success" : "danger"}>
                  {r.isActive ? "Active" : "Inactive"}
                </Badge>
              ),
            },
          ]}
          data={users}
          emptyMessage="No users found."
        />
      </Card>

      <Modal open={open} title="Create User" onClose={() => setOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          {error && <p className="text-xs text-red-600">{error}</p>}
          <Input
            label="Full Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
          <Input
            label="Email"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            required
          />
          <Input
            label="Password"
            type="password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
