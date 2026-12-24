import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Lock, Mail, Scissors, ShieldCheck, TriangleAlert } from "lucide-react";
import Button from "../components/ui/Button.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { getErrorMessage } from "../utils/errors.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const validate = () => {
    const errors = {};
    if (!email.trim()) errors.email = "Email is required";
    else if (!EMAIL_RE.test(email.trim())) errors.email = "Enter a valid email address";
    if (!password) errors.password = "Password is required";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!validate()) return;

    setSubmitting(true);
    try {
      const admin = await login(email.trim(), password);
      toast.success("Welcome back", `Signed in as ${admin.name}.`);
      const target = location.state?.from && location.state.from !== "/login" ? location.state.from : "/dashboard";
      navigate(target, { replace: true });
    } catch (err) {
      setError(getErrorMessage(err, "Login failed. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-full">
      {/* Brand panel */}
      <div className="relative hidden w-1/2 overflow-hidden bg-ink-900 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-gold-600/20 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-gold-400/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gold-600 text-white">
            <Scissors className="h-6 w-6" />
          </div>
          <span className="text-xl font-bold tracking-wide text-white">TRIMLY</span>
        </div>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-bold leading-tight text-white">Keep every salon on TRIMLY verified.</h1>
          <p className="mt-4 text-base leading-relaxed text-ink-200">
            Review each salon application, check the storefront photo, location and owner details, then approve or
            reject it from one place.
          </p>
        </div>
        <div className="relative flex items-center gap-2 text-sm text-ink-300">
          <ShieldCheck className="h-4 w-4" /> Restricted to TRIMLY Super Admins
        </div>
      </div>

      {/* Form */}
      <div className="flex w-full items-center justify-center bg-white px-6 py-12 lg:w-1/2">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink-900 text-white">
              <Scissors className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-wide text-ink-900">TRIMLY</span>
          </div>

          <h2 className="text-2xl font-bold text-ink-900">Super Admin sign in</h2>
          <p className="mt-1.5 text-sm text-stone-500">Use your TRIMLY admin account to continue.</p>

          {error && (
            <div role="alert" className="mt-6 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
            <div>
              <label htmlFor="email" className="text-sm font-medium text-ink-900">
                Email address
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -transtone-y-1/2 text-stone-400" />
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@trimly.com"
                  className={`block h-11 w-full rounded-lg border pl-10 pr-3 text-sm text-ink-900 shadow-sm outline-none placeholder:text-stone-400 focus:ring-2 ${
                    fieldErrors.email ? "border-red-300 focus:ring-red-100" : "border-stone-300 focus:border-gold-500 focus:ring-gold-100"
                  }`}
                />
              </div>
              {fieldErrors.email && <p className="mt-1 text-xs text-red-600">{fieldErrors.email}</p>}
            </div>

            <div>
              <label htmlFor="password" className="text-sm font-medium text-ink-900">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -transtone-y-1/2 text-stone-400" />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`block h-11 w-full rounded-lg border pl-10 pr-11 text-sm text-ink-900 shadow-sm outline-none placeholder:text-stone-400 focus:ring-2 ${
                    fieldErrors.password ? "border-red-300 focus:ring-red-100" : "border-stone-300 focus:border-gold-500 focus:ring-gold-100"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -transtone-y-1/2 rounded-md p-1.5 text-stone-400 hover:text-stone-600"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {fieldErrors.password && <p className="mt-1 text-xs text-red-600">{fieldErrors.password}</p>}
            </div>

            <Button type="submit" variant="navy" size="lg" loading={submitting} className="w-full">
              {submitting ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
