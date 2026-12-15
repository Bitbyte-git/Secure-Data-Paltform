import { Check, Copy, Download, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Input } from "./ui/Input";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

export function AdminMfaSettings() {
  const { clearLocalSession } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [action, setAction] = useState("");
  const [factorMethod, setFactorMethod] = useState("otp");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [codesSaved, setCodesSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    api
      .get("/auth/mfa/status")
      .then((response) => {
        if (active) setStatus(response.data?.data || null);
      })
      .catch((err) => {
        if (active) {
          setError(
            err.response?.data?.message || "Could not load MFA status."
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  function resetForm() {
    setPassword("");
    setOtp("");
    setRecoveryCode("");
    setError("");
    setNotice("");
  }

  function getFactorPayload() {
    return factorMethod === "otp" ? { otp } : { recoveryCode };
  }

  async function handleRegenerate(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await api.post("/auth/mfa/regenerate-recovery-codes", {
        password,
        ...getFactorPayload(),
      });
      const newCodes = response.data?.data?.recoveryCodes || [];
      setRecoveryCodes(newCodes);
      setStatus((current) => ({
        ...current,
        recoveryCodesRemaining: newCodes.length,
      }));
      setCodesSaved(false);
      setCopied(false);
      setAction("");
      resetForm();
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Could not regenerate recovery codes. Verify your credentials."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.post("/auth/mfa/disable", {
        password,
        ...getFactorPayload(),
      });
      clearLocalSession();
      navigate("/login", { replace: true });
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Could not disable MFA. Verify your credentials."
      );
    } finally {
      setBusy(false);
    }
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
      setCopied(true);
    } catch {
      setError("Could not copy codes. Use the download option instead.");
    }
  }

  function downloadCodes() {
    const blob = new Blob([recoveryCodes.join("\r\n")], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "securedata-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  function finishSavingCodes() {
    setRecoveryCodes([]);
    setNotice("Recovery codes dismissed. They cannot be displayed again.");
  }

  const actionHandler =
    action === "disable" ? handleDisable : handleRegenerate;

  return (
    <Card
      title="Administrator multi-factor authentication"
      subtitle="Authenticator-based verification for admin accounts"
      className="rounded-2xl border-slate-200/80 shadow-sm"
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="flex flex-col gap-4 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-slate-900">
                Authenticator app
              </p>
              <Badge variant={status?.mfaEnabled ? "success" : "warning"}>
                {status?.mfaEnabled ? "Enabled" : "Not enabled"}
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              MFA is required for every administrator sign-in.
            </p>
          </div>
        </div>
        {status?.mfaEnabled && (
          <div className="text-xs text-slate-500 sm:text-right">
            <p>{status.recoveryCodesRemaining} recovery codes remaining</p>
            <p className="mt-1">
              Last verified:{" "}
              {status.lastUsedAt
                ? new Date(status.lastUsedAt).toLocaleString()
                : "Not available"}
            </p>
          </div>
        )}
      </div>

      {recoveryCodes.length > 0 ? (
        <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Save your new recovery codes
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            These are shown once. Regenerating them invalidated your previous
            codes.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {recoveryCodes.map((code) => (
              <code
                key={code}
                className="rounded-lg border border-amber-100 bg-white px-2 py-2 text-center font-mono text-xs font-semibold"
              >
                {code}
              </code>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={copyCodes}>
              {copied ? (
                <Check className="mr-2 h-4 w-4" />
              ) : (
                <Copy className="mr-2 h-4 w-4" />
              )}
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={downloadCodes}
            >
              <Download className="mr-2 h-4 w-4" />
              Download
            </Button>
            <label className="ml-auto flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={codesSaved}
                onChange={(e) => setCodesSaved(e.target.checked)}
                className="h-4 w-4 accent-emerald-700"
              />
              I saved these codes
            </label>
            <Button
              type="button"
              size="sm"
              disabled={!codesSaved}
              onClick={finishSavingCodes}
            >
              Done
            </Button>
          </div>
        </div>
      ) : (
        status?.mfaEnabled && (
          <div className="mt-5 flex flex-wrap gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                resetForm();
                setAction("regenerate");
              }}
            >
              Regenerate recovery codes
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                resetForm();
                setAction("disable");
              }}
            >
              Disable MFA
            </Button>
          </div>
        )
      )}

      {action && (
        <form onSubmit={actionHandler} className="mt-5 space-y-4 rounded-xl border border-slate-200 p-4">
          <h3 className="text-sm font-semibold text-slate-900">
            {action === "disable" ? "Disable MFA" : "Regenerate recovery codes"}
          </h3>
          <p className="text-xs leading-5 text-slate-500">
            Confirm your password and verify with your authenticator or one
            unused recovery code.
          </p>
          <Input
            label="Current password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div>
            <label className="block text-sm font-medium text-slate-700">
              Verification method
            </label>
            <select
              value={factorMethod}
              onChange={(e) => setFactorMethod(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="otp">Authenticator code</option>
              <option value="recovery">Recovery code</option>
            </select>
          </div>
          {factorMethod === "otp" ? (
            <Input
              label="6-digit authenticator code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
            />
          ) : (
            <Input
              label="Unused recovery code"
              type="text"
              autoComplete="off"
              required
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setAction("");
                resetForm();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant={action === "disable" ? "danger" : "primary"} disabled={busy}>
              {busy
                ? "Verifying..."
                : action === "disable"
                  ? "Verify and disable"
                  : "Verify and regenerate"}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
