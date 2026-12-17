import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useParams,
} from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { DashboardLayout } from "./layouts/DashboardLayout";
import { AddCustomerPage } from "./pages/AddCustomerPage";
import { AuditLogsPage } from "./pages/AuditLogsPage";
import { CustomerDetailsPage } from "./pages/CustomerDetailsPage";
import { CustomerListPage } from "./pages/CustomerListPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { EmployeeDetailsPage } from "./pages/EmployeeDetailsPage";
import { EmployeeImportPage } from "./pages/EmployeeImportPage";
import { EmployeePortalPage } from "./pages/EmployeePortalPage";
import { EmployeesPage } from "./pages/EmployeesPage";
import { EncryptionPage } from "./pages/EncryptionPage";
import { LoginPage } from "./pages/LoginPage";
import { RolesPage } from "./pages/RolesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { UsersPage } from "./pages/UsersPage";
import { WhatsAppPage } from "./pages/WhatsAppPage";

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function EmployeeDetailsRoute() {
  const { id } = useParams();
  return <EmployeeDetailsPage key={id} />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="employee-portal" element={<EmployeePortalPage />} />
            <Route path="secure-device/register" element={<EmployeePortalPage />} />
            <Route path="secure-device/viewer" element={<EmployeePortalPage />} />
            <Route path="customers" element={<CustomerListPage />} />
            <Route path="customers/new" element={<AddCustomerPage />} />
            <Route path="customers/:id" element={<CustomerDetailsPage />} />
            <Route path="employees" element={<EmployeesPage />} />
            <Route path="employees/import" element={<EmployeeImportPage />} />
            <Route path="employees/:id" element={<EmployeeDetailsRoute />} />
            <Route path="encryption" element={<EncryptionPage />} />
            <Route path="documents" element={<DocumentsPage />} />
            <Route path="whatsapp" element={<WhatsAppPage />} />
            <Route path="audit-logs" element={<AuditLogsPage />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="roles" element={<RolesPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
