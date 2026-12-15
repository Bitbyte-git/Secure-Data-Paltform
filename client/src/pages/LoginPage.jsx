import { zodResolver } from "@hookform/resolvers/zod";
import {
  Check,
  Copy,
  Download,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { useAuth } from "../context/AuthContext";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export function LoginPage() {
  const {
    login,
    startMfaSetup,
    verifyMfaSetup,
    verifyMfaLogin,
  } = useAuth();
  const navigate = useNavigate();
  const [flow, setFlow] = useState("login");
  const [challengeToken, setChallengeToken] = useState("");
  const [setupData, setSetupData] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [verificationMethod, setVerificationMethod] = useState("otp");
  const [otp, setOtp] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [codesSaved, setCodesSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [serverError, setServerError] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
  });

  async function onSubmit(values) {
    setServerError("");
    try {
      const result = await login(values.email, values.password);
      if (result.mfaSetupRequired) {
        setChallengeToken(result.challengeToken);
        const enrollment = await startMfaSetup(result.challengeToken);
        setSetupData(enrollment);
        setFlow("setup");
        return;
      }
      if (result.mfaRequired) {
        setChallengeToken(result.challengeToken);
        setFlow("verify");
        return;
      }
      navigate("/");
    } catch (err) {
      setServerError(
        err.response?.data?.message || "Authentication failed. Please try again."
      );
    }
  }

  async function handleVerifyLogin(e) {
    e.preventDefault();
    setIsBusy(true);
    setServerError("");
    try {
      const factor =
        verificationMethod === "otp" ? { otp } : { recoveryCode };
      await verifyMfaLogin(challengeToken, factor);
      navigate("/");
    } catch (err) {
      setServerError(
        err.response?.data?.message || "Verification failed. Please try again."
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleVerifySetup(e) {
    e.preventDefault();
    setIsBusy(true);
    setServerError("");
    try {
      const result = await verifyMfaSetup(challengeToken, otp);
      setRecoveryCodes(result.recoveryCodes);
      setSetupData(null);
      setOtp("");
      setFlow("recovery");
    } catch (err) {
      setServerError(
        err.response?.data?.message || "Verification failed. Please try again."
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function copyRecoveryCodes() {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
      setCopied(true);
    } catch {
      setServerError("Could not copy codes. Use the download option instead.");
    }
  }

  function downloadRecoveryCodes() {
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

  function finishEnrollment() {
    setRecoveryCodes([]);
    navigate("/");
  }

  let formContent;
  if (flow === "setup" && setupData) {
    formContent = (
      <>
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
            Step 1 of 2 · Set up MFA
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
            Protect your account
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Scan this QR code with Google Authenticator, Microsoft
            Authenticator, or Authy. You can also enter the setup key manually.
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center">
          <img
            src={setupData.qrCodeDataUrl}
            alt="Authenticator app setup QR code"
            className="mx-auto h-52 w-52 rounded-xl bg-white p-2"
          />
          <p className="mt-4 text-xs font-medium text-slate-500">
            Manual setup key
          </p>
          <code className="mt-1 inline-block break-all rounded-lg bg-white px-3 py-2 font-mono text-sm font-semibold tracking-wider text-slate-800">
            {setupData.secret}
          </code>
          <p className="mt-2 text-[11px] text-slate-500">
            This key is shown only during setup. Do not share it.
          </p>
        </div>
        <form onSubmit={handleVerifySetup} className="mt-6 space-y-4">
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
            placeholder="000000"
            className="rounded-xl py-3 text-center font-mono text-lg tracking-[0.4em]"
          />
          <Button
            type="submit"
            size="lg"
            className="w-full rounded-xl"
            disabled={isBusy}
          >
            {isBusy ? "Verifying..." : "Verify and enable MFA"}
          </Button>
        </form>
      </>
    );
  } else if (flow === "verify") {
    formContent = (
      <>
        <div className="mb-7">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
            Multi-factor authentication
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
            Verify it&apos;s you
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            {verificationMethod === "otp"
              ? "Enter the current 6-digit code from your authenticator app."
              : "Enter one unused recovery code."}
          </p>
        </div>
        <form onSubmit={handleVerifyLogin} className="space-y-5">
          {verificationMethod === "otp" ? (
            <Input
              label="Authenticator code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              placeholder="000000"
              className="rounded-xl py-3 text-center font-mono text-lg tracking-[0.4em]"
            />
          ) : (
            <Input
              label="Recovery code"
              type="text"
              autoComplete="off"
              required
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              placeholder="XXXXXX-XXXXXX-XXXXXX-XXXXXX"
              className="rounded-xl py-3 font-mono"
            />
          )}
          <Button
            type="submit"
            size="lg"
            className="w-full rounded-xl"
            disabled={isBusy}
          >
            {isBusy ? "Verifying..." : "Verify and sign in"}
          </Button>
        </form>
        <button
          type="button"
          className="mt-4 w-full text-center text-sm font-medium text-emerald-700 hover:text-emerald-900"
          onClick={() => {
            setVerificationMethod((method) =>
              method === "otp" ? "recovery" : "otp"
            );
            setOtp("");
            setRecoveryCode("");
            setServerError("");
          }}
        >
          {verificationMethod === "otp"
            ? "Use a recovery code instead"
            : "Use an authenticator code"}
        </button>
      </>
    );
  } else if (flow === "recovery") {
    formContent = (
      <>
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
            Step 2 of 2 · Save recovery codes
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
            Keep these codes safe
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Each code works once if you lose access to your authenticator.
            They will not be shown again.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          {recoveryCodes.map((code) => (
            <code
              key={code}
              className="rounded-lg bg-white px-2 py-2 text-center font-mono text-xs font-semibold text-slate-800"
            >
              {code}
            </code>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={copyRecoveryCodes}
          >
            {copied ? (
              <Check className="mr-2 h-4 w-4" />
            ) : (
              <Copy className="mr-2 h-4 w-4" />
            )}
            {copied ? "Copied" : "Copy codes"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={downloadRecoveryCodes}
          >
            <Download className="mr-2 h-4 w-4" />
            Download
          </Button>
        </div>
        <label className="mt-5 flex items-start gap-3 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={codesSaved}
            onChange={(e) => setCodesSaved(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-emerald-700"
          />
          <span>I have saved these recovery codes in a secure place.</span>
        </label>
        <Button
          type="button"
          size="lg"
          className="mt-5 w-full rounded-xl"
          disabled={!codesSaved}
          onClick={finishEnrollment}
        >
          Continue to platform
        </Button>
      </>
    );
  } else {
    formContent = (
      <>
        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
            Secure sign in
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
            Welcome back
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Sign in with your authorized account to continue.
          </p>
        </div>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <Input
            label="Email address"
            type="email"
            placeholder="name@company.com"
            autoComplete="username"
            required
            error={errors.email?.message}
            className="rounded-xl py-3"
            {...register("email")}
          />
          <Input
            label="Password"
            type="password"
            placeholder="Enter your password"
            autoComplete="current-password"
            required
            error={errors.password?.message}
            className="rounded-xl py-3"
            {...register("password")}
          />
          <Button
            type="submit"
            size="lg"
            className="mt-2 w-full rounded-xl shadow-lg shadow-green-900/10"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Signing in..." : "Sign in securely"}
          </Button>
        </form>
      </>
    );
  }

  return (
    <main className="min-h-screen bg-white lg:grid lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden min-h-screen overflow-hidden bg-[#101c2e] px-12 py-10 text-white lg:flex lg:flex-col lg:justify-between xl:px-20">
        <div className="absolute -right-36 -top-32 h-[440px] w-[440px] rounded-full border border-emerald-300/10" />
        <div className="absolute -right-16 -top-12 h-[280px] w-[280px] rounded-full border border-emerald-300/10" />
        <div className="absolute bottom-16 right-20 h-64 w-64 rounded-full bg-emerald-400/10 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-400/15 text-emerald-300">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <div>
            <p className="text-sm font-bold tracking-tight">SecureData</p>
            <p className="mt-0.5 text-xs text-slate-400">Data platform</p>
          </div>
        </div>

        <div className="relative max-w-xl py-12">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs text-emerald-100">
            <LockKeyhole className="h-3.5 w-3.5" />
            Security-first data management
          </div>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">
            Protect sensitive data.
            <span className="mt-1 block text-emerald-300">
              Work with confidence.
            </span>
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-7 text-slate-300">
            A secure workspace for managing employee and customer records,
            encryption, documents, and audit activity.
          </p>
          <div className="mt-10 flex flex-wrap gap-3 text-xs text-slate-300">
            <span className="rounded-full border border-white/10 px-3 py-2">
              AES-256-GCM encryption
            </span>
            <span className="rounded-full border border-white/10 px-3 py-2">
              Role-based access
            </span>
            <span className="rounded-full border border-white/10 px-3 py-2">
              Authenticator MFA
            </span>
          </div>
        </div>

        <p className="relative text-xs text-slate-500">
          Secure employee data platform
        </p>
      </section>

      <section className="flex min-h-screen items-center justify-center bg-[#f7faf9] px-5 py-10 sm:px-8 lg:bg-white">
        <div className="w-full max-w-[440px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900">SecureData</p>
              <p className="text-xs text-slate-500">Data platform</p>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-slate-900/[0.04] sm:p-9 lg:border-0 lg:p-0 lg:shadow-none">
            {serverError && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {serverError}
              </div>
            )}
            {formContent}
            <div className="mt-7 flex items-center justify-center gap-2 text-xs text-slate-400">
              <LockKeyhole className="h-3.5 w-3.5" />
              Authorized personnel only
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
