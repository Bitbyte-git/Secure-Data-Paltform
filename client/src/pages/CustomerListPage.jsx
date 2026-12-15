import { Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Table } from "../components/ui/Table";
import api from "../services/api";

export function CustomerListPage() {
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function fetchCustomers(query = "") {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/customers", {
        params: { search: query, limit: 50 },
      });
      setCustomers(res.data?.data?.customers || []);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load customers");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchCustomers();
  }, []);

  function handleSearch(e) {
    e.preventDefault();
    fetchCustomers(search);
  }

  const columns = [
    { key: "customerCode", label: "Code" },
    { key: "fullName", label: "Full Name" },
    { key: "email", label: "Email" },
    { key: "phone", label: "Phone" },
    { key: "company", label: "Company" },
    {
      key: "status",
      label: "Status",
      render: (row) => (
        <Badge variant={row.status === "active" ? "success" : "neutral"}>
          {row.status}
        </Badge>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      render: (row) => (
        <Link
          to={`/customers/${row._id}`}
          className="text-xs font-medium text-green-700 hover:underline"
        >
          View Details
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Customers</h1>
          <p className="text-sm text-slate-500">
            Searchable metadata only. Sensitive fields are encrypted at rest.
          </p>
        </div>
        <Link to="/customers/new">
          <Button>
            <Plus className="mr-1.5 h-4 w-4" />
            Add Customer
          </Button>
        </Link>
      </div>

      <Card>
        <form onSubmit={handleSearch} className="mb-4 flex gap-2">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, email, code..."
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
            Loading customers...
          </div>
        ) : (
          <Table columns={columns} data={customers} />
        )}
      </Card>
    </div>
  );
}
