import { Search, Upload, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
import { Table } from "../components/ui/Table";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

export function EmployeesPage() {
  const { user } = useAuth();
  const emptyManualEmployee = {
    Employee_ID: "",
    Full_Name: "",
    Work_Email: "",
    Phone_Number: "",
    Department: "",
    Designation: "",
    Date_of_Joining: "",
    Employment_Type: "",
    Date_of_Birth: "",
    Gender: "",
    Address: "",
    City: "",
    State: "",
    Postal_Code: "",
    Emergency_Contact_Name: "",
    Emergency_Contact_Phone: "",
    Salary_INR: "",
    Bank_Account_Number: "",
    IFSC_Code: "",
    PAN_Number: "",
  };
  const [employees, setEmployees] = useState([]);
  const [manualEmployee, setManualEmployee] = useState(emptyManualEmployee);
  const [manualEntryOpen, setManualEntryOpen] = useState(false);
  const [savingManualEmployee, setSavingManualEmployee] = useState(false);
  const [manualEntryError, setManualEntryError] = useState("");
  const [success, setSuccess] = useState("");
  const [stats, setStats] = useState({
    totalEmployees: 0,
    activeEmployees: 0,
    archivedEmployees: 0,
  });
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadEmployees(query = "") {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/employees", {
        params: { search: query, limit: 50 },
      });
      setEmployees(res.data?.data?.employees || []);
      if (res.data?.data?.stats) {
        setStats(res.data.data.stats);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load employees");
    } finally {
      setLoading(false);
    }
  }

  async function handleManualEntrySubmit(e) {
    e.preventDefault();
    setSavingManualEmployee(true);
    setManualEntryError("");
    setSuccess("");
    try {
      await api.post("/employees", manualEmployee);
      setManualEntryOpen(false);
      setManualEmployee(emptyManualEmployee);
      setSuccess("Employee added and encrypted successfully.");
      await loadEmployees(search);
    } catch (err) {
      const fieldErrors = err.response?.data?.errors;
      const details = fieldErrors
        ? Object.entries(fieldErrors)
            .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
            .join(" | ")
        : "";
      setManualEntryError(
        details || err.response?.data?.message || "Failed to add employee"
      );
    } finally {
      setSavingManualEmployee(false);
    }
  }

  useEffect(() => {
    loadEmployees();
  }, []);

  function handleSearch(e) {
    e.preventDefault();
    loadEmployees(search);
  }

  const columns = [
    {
      key: "Employee_ID",
      label: "Employee ID",
      render: (r) => (
        <span className="font-mono text-sm font-semibold tracking-wide text-slate-800">
          {r.Employee_ID}
        </span>
      ),
    },
    {
      key: "employmentStatus",
      label: "Status",
      render: (r) => (
        <Badge variant={r.employmentStatus === "active" ? "success" : "neutral"}>
          {r.employmentStatus}
        </Badge>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      render: (r) => (
        <Link
          to={`/employees/${r._id}`}
          className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 hover:underline"
        >
          Unlock to view
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Employee Management
          </h1>
          <p className="text-sm text-slate-500">
            Employee records stay encrypted until you unlock an individual record.
          </p>
        </div>
        {user?.role === "admin" && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setManualEntryError("");
                setManualEntryOpen(true);
              }}
            >
              <UserPlus className="mr-1.5 h-4 w-4" />
              Add Employee
            </Button>
            <Link to="/employees/import">
              <Button>
                <Upload className="mr-1.5 h-4 w-4" />
                Import Employees (.xlsx)
              </Button>
            </Link>
          </div>
        )}
      </div>

      {success && (
        <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          {success}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs font-medium text-slate-500">Total Employees</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {stats.totalEmployees}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">Active Employees</p>
          <p className="mt-1 text-2xl font-bold text-green-700">
            {stats.activeEmployees}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">
            Archived Employees
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-700">
            {stats.archivedEmployees}
          </p>
        </Card>
      </div>

      <Card>
        <form onSubmit={handleSearch} className="mb-4 flex gap-2">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="              Exact Employee ID, email, or department..."
              className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700"
            />
          </div>
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>

        {error && (
          <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Loading encrypted employee records...
          </div>
        ) : (
          <Table
            columns={columns}
            data={employees}
            emptyMessage="No employees found."
          />
        )}
      </Card>

      <Modal
        open={manualEntryOpen}
        title="Add Employee"
        onClose={() => setManualEntryOpen(false)}
      >
        <form
          onSubmit={handleManualEntrySubmit}
          className="max-h-[70vh] space-y-4 overflow-y-auto pr-1"
        >
          {manualEntryError && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {manualEntryError}
            </div>
          )}
          <Input
            label="Employee ID"
            value={manualEmployee.Employee_ID}
            onChange={(e) =>
              setManualEmployee({
                ...manualEmployee,
                Employee_ID: e.target.value,
              })
            }
            required
          />
          <Input
            label="Full Name"
            value={manualEmployee.Full_Name}
            onChange={(e) =>
              setManualEmployee({
                ...manualEmployee,
                Full_Name: e.target.value,
              })
            }
            required
          />
          <Input
            label="Work Email"
            type="email"
            value={manualEmployee.Work_Email}
            onChange={(e) =>
              setManualEmployee({
                ...manualEmployee,
                Work_Email: e.target.value,
              })
            }
            required
          />
          <Input
            label="Phone Number (include country code for WhatsApp)"
            type="tel"
            value={manualEmployee.Phone_Number}
            onChange={(e) =>
              setManualEmployee({
                ...manualEmployee,
                Phone_Number: e.target.value,
              })
            }
          />
          <Input
            label="Department"
            value={manualEmployee.Department}
            onChange={(e) =>
              setManualEmployee({
                ...manualEmployee,
                Department: e.target.value,
              })
            }
            required
          />
          <Input
            label="Designation"
            value={manualEmployee.Designation}
            onChange={(e) =>
              setManualEmployee({
                ...manualEmployee,
                Designation: e.target.value,
              })
            }
            required
          />
          <Input
            label="Date of Joining"
            type="date"
            value={manualEmployee.Date_of_Joining}
            onChange={(e) =>
              setManualEmployee({
                ...manualEmployee,
                Date_of_Joining: e.target.value,
              })
            }
            required
          />
          <Input
            label="Employment Type (optional)"
            value={manualEmployee.Employment_Type}
            onChange={(e) =>
              setManualEmployee({
                ...manualEmployee,
                Employment_Type: e.target.value,
              })
            }
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Date of Birth"
              type="date"
              value={manualEmployee.Date_of_Birth}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  Date_of_Birth: e.target.value,
                })
              }
            />
            <Input
              label="Gender"
              value={manualEmployee.Gender}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  Gender: e.target.value,
                })
              }
            />
            <Input
              label="Postal Code"
              value={manualEmployee.Postal_Code}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  Postal_Code: e.target.value,
                })
              }
            />
            <Input
              label="City"
              value={manualEmployee.City}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  City: e.target.value,
                })
              }
            />
            <Input
              label="State"
              value={manualEmployee.State}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  State: e.target.value,
                })
              }
            />
          </div>
          <Input
            label="Address"
            value={manualEmployee.Address}
            onChange={(e) =>
              setManualEmployee({
                ...manualEmployee,
                Address: e.target.value,
              })
            }
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Emergency Contact Name"
              value={manualEmployee.Emergency_Contact_Name}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  Emergency_Contact_Name: e.target.value,
                })
              }
            />
            <Input
              label="Emergency Contact Phone"
              value={manualEmployee.Emergency_Contact_Phone}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  Emergency_Contact_Phone: e.target.value,
                })
              }
            />
            <Input
              label="Salary (INR)"
              type="number"
              value={manualEmployee.Salary_INR}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  Salary_INR: e.target.value,
                })
              }
            />
            <Input
              label="Bank Account Number"
              value={manualEmployee.Bank_Account_Number}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  Bank_Account_Number: e.target.value,
                })
              }
            />
            <Input
              label="IFSC Code"
              value={manualEmployee.IFSC_Code}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  IFSC_Code: e.target.value,
                })
              }
            />
            <Input
              label="PAN Number"
              value={manualEmployee.PAN_Number}
              onChange={(e) =>
                setManualEmployee({
                  ...manualEmployee,
                  PAN_Number: e.target.value,
                })
              }
            />
          </div>
          <p className="text-xs text-slate-500">
            New records are created as active and encrypted at rest. The phone
            number is needed for WhatsApp PROFILE delivery.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setManualEntryOpen(false)}
              disabled={savingManualEmployee}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={savingManualEmployee}>
              {savingManualEmployee ? "Encrypting and saving..." : "Add Employee"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
