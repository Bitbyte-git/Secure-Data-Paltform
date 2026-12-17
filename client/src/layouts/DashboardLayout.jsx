import {
  Activity,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Shield,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const navGroups = [
  {
    label: "Workspace",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
      { to: "/customers", label: "Customers", icon: Users },
      { to: "/customers/new", label: "Add customer", icon: UserPlus },
      { to: "/employees", label: "Employees", icon: Users, adminOnly: true },
      { to: "/secure-device/register", label: "Device & Viewer", icon: Shield },
    ],
  },
  {
    label: "Secure operations",
    items: [
      { to: "/encryption", label: "Encryption", icon: KeyRound },
      { to: "/documents", label: "PDF documents", icon: FileText, adminOnly: true },
      { to: "/whatsapp", label: "WhatsApp delivery", icon: MessageSquare, adminOnly: true },
      { to: "/audit-logs", label: "Audit logs", icon: Activity },
    ],
  },
  {
    label: "Administration",
    items: [
      { to: "/users", label: "Users", icon: UserCheck, adminOnly: true },
      { to: "/roles", label: "Roles & permissions", icon: Shield, adminOnly: true },
      { to: "/settings", label: "Settings", icon: Settings, adminOnly: true },
    ],
  },
];

function getPageTitle(pathname) {
  if (pathname === "/") return "Dashboard";
  if (pathname === "/customers/new") return "Add customer";
  if (pathname.startsWith("/customers/")) return "Customer profile";
  if (pathname === "/employees/import") return "Import employees";
  if (pathname.startsWith("/employees/")) return "Employee profile";

  const item = navGroups
    .flatMap((group) => group.items)
    .filter((entry) => entry.to !== "/" && pathname.startsWith(entry.to))
    .sort((left, right) => right.to.length - left.to.length)[0];

  return item?.label || "Workspace";
}

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  async function handleLogout() {
    await logout();
    navigate("/login");
  }

  const initials = (user?.name || "User")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <div className="min-h-screen bg-[#f4f7f6] text-slate-900">
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[280px] flex-col bg-[#101c2e] text-white shadow-2xl shadow-slate-950/10 transition-transform duration-200 lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-[76px] items-center justify-between border-b border-white/10 px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-300">
              <Shield className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold tracking-tight">SecureData</p>
              <p className="mt-0.5 text-[11px] text-slate-400">Data platform</p>
            </div>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav
          aria-label="Main navigation"
          className="flex-1 space-y-7 overflow-y-auto px-4 py-6"
        >
          {navGroups.map((group) => (
            <section key={group.label}>
              <h2 className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
                {group.label}
              </h2>
              <div className="space-y-1">
                {group.items
                  .filter((item) => !item.adminOnly || user?.role === "admin")
                  .map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setSidebarOpen(false)}
                      className={({ isActive }) =>
                        `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                          isActive
                            ? "bg-emerald-400/15 text-emerald-200 shadow-inner shadow-emerald-950/10"
                            : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
                        }`
                      }
                    >
                      <Icon className="h-[17px] w-[17px] shrink-0 opacity-80 group-hover:opacity-100" />
                      {item.label}
                    </NavLink>
                  );
                })}
              </div>
            </section>
          ))}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="mb-4 flex items-center gap-3 rounded-xl bg-white/[0.05] p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-300 text-xs font-bold text-emerald-950">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-white">
                {user?.name || "Signed-in user"}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-slate-400">
                {user?.email}
              </p>
            </div>
            <span className="rounded-full border border-white/10 px-2 py-1 text-[9px] font-semibold uppercase tracking-wide text-emerald-200">
              {user?.role || "User"}
            </span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="min-h-screen lg:pl-[280px]">
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-xl sm:px-7 lg:px-10">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {getPageTitle(pathname)}
              </p>
              <p className="hidden text-[11px] text-slate-500 sm:block">
                Secure employee data platform
              </p>
            </div>
          </div>
          <div className="ml-3 flex shrink-0 items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span className="text-[11px] font-semibold text-emerald-800">
              AES-256-GCM
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] p-4 sm:p-7 lg:p-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
