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
  const [employees, setEmployees] = useState([]);
  const [open, setOpen] = useState(false);
  const [conversionUser, setConversionUser] = useState(null);
  const [conversionEmployeeId, setConversionEmployeeId] = useState("");
  const [conversionError, setConversionError] = useState("");
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "operator",
    employeeId: "",
  });
  const [error, setError] = useState("");
  const [loadingEmployees, setLoadingEmployees] = useState(false);

  async function load() {
    const res = await api.get("/users");
    setUsers(res.data?.data?.users || []);
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function loadActiveEmployees(setErrorMessage = setError) {
    setLoadingEmployees(true);
    setErrorMessage("");
    try {
      const res = await api.get("/employees", {
        params: { status: "active", limit: 100 },
      });
      setEmployees(res.data?.data?.employees || []);
    } catch (err) {
      setErrorMessage(
        err.response?.data?.message || "Failed to load active employees"
      );
    } finally {
      setLoadingEmployees(false);
    }
  }

  async function openEmployeeConversion(user) {
    setConversionUser(user);
    setConversionEmployeeId("");
    setConversionError("");
    await loadActiveEmployees(setConversionError);
  }

  async function handleEmployeeConversion(e) {
    e.preventDefault();
    if (!conversionUser || !conversionEmployeeId) return;

    setConversionError("");
    try {
      await api.put(
        `/users/${conversionUser._id}/convert-to-employee`,
        { employeeId: conversionEmployeeId }
      );
      setConversionUser(null);
      await load();
    } catch (err) {
      setConversionError(
        err.response?.data?.message || "Failed to convert this account"
      );
    }
  }

  function handleRoleChange(e) {
    const role = e.target.value;
    setForm({ ...form, role, employeeId: "" });
    if (role === "employee") {
      loadActiveEmployees();
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/users", {
        name: form.name,
        email: form.email,
        password: form.password,
        role: form.role,
        ...(form.role === "employee" ? { employeeId: form.employeeId } : {}),
      });
      setOpen(false);
      setForm({
        name: "",
        email: "",
        password: "",
        role: "operator",
        employeeId: "",
      });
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
            Manage platform operators and provision employee viewer accounts.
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
            {
              key: "actions",
              label: "Actions",
              render: (user) =>
                user.role === "operator" && user.isActive ? (
                  <Button
                    variant="secondary"
                    onClick={() => openEmployeeConversion(user)}
                  >
                    Convert to employee viewer
                  </Button>
                ) : null,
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
          <label className="block text-sm font-medium text-slate-700">
            Account type
            <select
              value={form.role}
              onChange={handleRoleChange}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="operator">Operator</option>
              <option value="employee">Employee viewer</option>
            </select>
          </label>
          {form.role === "employee" && (
            <>
              <label className="block text-sm font-medium text-slate-700">
                Employee record
                <select
                  value={form.employeeId}
                  onChange={(e) =>
                    setForm({ ...form, employeeId: e.target.value })
                  }
                  required
                  disabled={loadingEmployees}
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">
                    {loadingEmployees ? "Loading employees..." : "Select employee"}
                  </option>
                  {employees.map((employee) => (
                    <option key={employee._id} value={employee._id}>
                      {employee.Employee_ID}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs text-slate-500">
                Use the employee&apos;s work email above. The initial password
                must be conveyed securely out of band.
              </p>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(conversionUser)}
        title="Convert to Employee Viewer"
        onClose={() => setConversionUser(null)}
      >
        <form onSubmit={handleEmployeeConversion} className="space-y-4">
          {conversionError && (
            <p className="text-xs text-red-600">{conversionError}</p>
          )}
          {conversionUser && (
            <p className="text-sm text-slate-600">
              Convert {conversionUser.email}. Their existing password will be
              kept; they will need to sign in again after conversion.
            </p>
          )}
          <label className="block text-sm font-medium text-slate-700">
            Matching active employee record
            <select
              value={conversionEmployeeId}
              onChange={(e) => setConversionEmployeeId(e.target.value)}
              required
              disabled={loadingEmployees}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">
                {loadingEmployees ? "Loading employees..." : "Select employee"}
              </option>
              {employees.map((employee) => (
                <option key={employee._id} value={employee._id}>
                  {employee.Employee_ID}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-slate-500">
            The backend verifies that the employee record&apos;s work email
            matches this account before linking it.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConversionUser(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={loadingEmployees || !conversionEmployeeId}
            >
              Convert account
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
