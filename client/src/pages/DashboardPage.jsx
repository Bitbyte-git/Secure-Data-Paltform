import {
  Activity,
  ArrowUpRight,
  FileText,
  KeyRound,
  RefreshCw,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Table } from "../components/ui/Table";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

const shortcuts = [
  {
    to: "/customers/new",
    label: "Add customer",
    description: "Create a secure customer record",
    icon: UserPlus,
    tone: "bg-emerald-50 text-emerald-700",
  },
  {
    to: "/employees/import",
    label: "Import employees",
    description: "Upload an employee spreadsheet",
    icon: Upload,
    tone: "bg-blue-50 text-blue-700",
  },
  {
    to: "/encryption",
    label: "Encryption status",
    description: "Review keys and encrypted records",
    icon: KeyRound,
    tone: "bg-violet-50 text-violet-700",
  },
  {
    to: "/documents",
    label: "PDF documents",
    description: "Prepare a protected document",
    icon: FileText,
    tone: "bg-amber-50 text-amber-700",
  },
];

function formatTimestamp(value) {
  if (!value) return "Time unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Time unavailable"
    : date.toLocaleString();
}

async function requestDashboardData() {
  const response = await api.get("/dashboard");
  const dashboardData = response.data?.data;
  if (!dashboardData?.stats) {
    throw new Error("Dashboard response did not include metrics");
  }
  return dashboardData;
}

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const retryDashboard = useCallback(() => {
    setLoading(true);
    setError("");
    requestDashboardData()
      .then(setData)
      .catch(() => {
        setError(
          "Dashboard data could not be loaded. Check your connection and try again."
        );
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    let active = true;
    requestDashboardData()
      .then((dashboardData) => {
        if (active) {
          setData(dashboardData);
        }
      })
      .catch(() => {
        if (active) {
          setError(
            "Dashboard data could not be loaded. Check your connection and try again."
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-6" aria-label="Loading dashboard">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className="h-32 animate-pulse rounded-2xl bg-white shadow-sm"
            />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl bg-white shadow-sm" />
      </div>
    );
  }

  const stats = data?.stats || {};
  const statCards = [
    {
      label: "Active customers",
      value: stats.totalCustomers ?? 0,
      icon: Users,
      tone: "bg-emerald-50 text-emerald-700",
      note: "Customer records",
    },
    {
      label: "Encrypted records",
      value: stats.encryptedRecords ?? 0,
      icon: ShieldCheck,
      tone: "bg-blue-50 text-blue-700",
      note: "Protected at rest",
    },
    {
      label: "Documents generated",
      value: stats.documentsGenerated ?? 0,
      icon: FileText,
      tone: "bg-violet-50 text-violet-700",
      note: "PDF documents",
    },
    {
      label: "Successful deliveries",
      value: stats.deliveriesSent ?? 0,
      icon: Send,
      tone: "bg-amber-50 text-amber-700",
      note: "WhatsApp messages",
    },
  ];

  const firstName = user?.name?.trim().split(/\s+/)[0] || "there";

  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#102b27] via-emerald-900 to-teal-800 px-6 py-7 text-white shadow-xl shadow-emerald-950/10 sm:px-9 sm:py-9">
        <div className="absolute -right-16 -top-28 h-72 w-72 rounded-full border border-white/10" />
        <div className="absolute -right-2 -top-14 h-52 w-52 rounded-full border border-white/10" />
        <div className="absolute bottom-0 right-24 h-36 w-36 rounded-full bg-emerald-300/10 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-medium text-emerald-100">
              <ShieldCheck className="h-3.5 w-3.5" />
              Secure workspace
            </div>
            <p className="text-sm text-emerald-100/80">
              Your workspace at a glance
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">
              Welcome back, {firstName}
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50/75">
              Here&apos;s your platform activity and a quick view of protected
              data operations.
            </p>
          </div>
          <Link
            to="/audit-logs"
            className="inline-flex w-fit items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/15"
          >
            View audit log
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm text-red-800">{error}</p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={retryDashboard}
            disabled={loading}
          >
            <RefreshCw className="mr-2 h-3.5 w-3.5" />
            Try again
          </Button>
        </div>
      )}

      <section
        aria-label="Platform metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {statCards.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card
              key={stat.label}
              className="rounded-2xl border-slate-200/80 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {stat.label}
                  </p>
                  <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
                    {stat.value.toLocaleString()}
                  </p>
                </div>
                <span
                  className={`flex h-11 w-11 items-center justify-center rounded-2xl ${stat.tone}`}
                >
                  <Icon className="h-5 w-5" />
                </span>
              </div>
              <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                {stat.note}
              </p>
            </Card>
          );
        })}
      </section>

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Quick actions
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Common tasks, one click away
            </p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {shortcuts.map((shortcut) => {
            const Icon = shortcut.icon;
            return (
              <Link
                key={shortcut.to}
                to={shortcut.to}
                className="group flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
              >
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${shortcut.tone}`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-800">
                    {shortcut.label}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-slate-500">
                    {shortcut.description}
                  </span>
                </span>
                <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-emerald-700" />
              </Link>
            );
          })}
        </div>
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,0.8fr)]">
        <Card
          title="Recent activity"
          subtitle="Latest actions recorded across your workspace"
          className="overflow-hidden rounded-2xl border-slate-200/80 shadow-sm"
          action={
            <Link
              to="/audit-logs"
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-900"
            >
              View all
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          <Table
            columns={[
              {
                key: "action",
                label: "Activity",
                render: (row) => (
                  <span className="font-medium text-slate-800">
                    {(row.action || "Activity").replaceAll("_", " ")}
                  </span>
                ),
              },
              {
                key: "actorEmail",
                label: "User",
                render: (row) => row.actorEmail || "System",
              },
              { key: "resourceType", label: "Resource" },
              {
                key: "status",
                label: "Result",
                render: (row) => (
                  <Badge
                    variant={
                      row.status === "success"
                        ? "success"
                        : row.status === "failed"
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {row.status || "logged"}
                  </Badge>
                ),
              },
              {
                key: "createdAt",
                label: "Time",
                render: (row) => formatTimestamp(row.createdAt),
              },
            ]}
            data={data?.recentActivities || []}
            emptyMessage="No recent activity has been recorded."
          />
        </Card>

        <Card
          title="Security events"
          subtitle="Recent events that may need attention"
          className="rounded-2xl border-slate-200/80 shadow-sm"
          action={<Activity className="h-4 w-4 text-slate-400" />}
        >
          {data?.securityEvents?.length ? (
            <ul className="space-y-4">
              {data.securityEvents.slice(0, 5).map((event) => (
                <li
                  key={event._id}
                  className="flex gap-3 border-b border-slate-100 pb-4 last:border-0 last:pb-0"
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                      event.action === "AUTH_LOGIN_FAILED"
                        ? "bg-red-50 text-red-600"
                        : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    <Activity className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800">
                      {(event.action || "Security event").replaceAll("_", " ")}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-slate-500">
                      {event.actorEmail || "System"} ·{" "}
                      {formatTimestamp(event.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl bg-emerald-50/70 px-4 py-5 text-center">
              <ShieldCheck className="mx-auto h-7 w-7 text-emerald-600" />
              <p className="mt-2 text-sm font-medium text-slate-800">
                No recent security events
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Security activity will appear here.
              </p>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
