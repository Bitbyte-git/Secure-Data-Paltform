import { Search, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Table } from "../components/ui/Table";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

export function EmployeesPage() {
  const { user } = useAuth();
  const [employees, setEmployees] = useState([]);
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
          <Link to="/employees/import">
            <Button>
              <Upload className="mr-1.5 h-4 w-4" />
              Import Employees (.xlsx)
            </Button>
          </Link>
        )}
      </div>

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
    </div>
  );
}
