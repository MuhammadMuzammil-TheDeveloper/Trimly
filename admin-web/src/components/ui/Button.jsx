import { LoaderCircle } from "lucide-react";

const VARIANTS = {
  primary: "bg-gold-500 text-ink-950 hover:bg-gold-400 focus-visible:outline-gold-500 shadow-sm",
  navy: "bg-ink-950 text-cream hover:bg-ink-800 focus-visible:outline-ink-950 shadow-sm",
  secondary: "border border-sand bg-white text-ink-800 hover:bg-cream focus-visible:outline-gold-500",
  success: "bg-brand-success text-white hover:brightness-95 focus-visible:outline-brand-success shadow-sm",
  danger: "bg-brand-error text-white hover:brightness-95 focus-visible:outline-brand-error shadow-sm",
  "danger-outline": "border border-red-200 bg-white text-red-700 hover:bg-red-50 focus-visible:outline-red-600",
  ghost: "text-ink-600 hover:bg-ink-100 focus-visible:outline-gold-500",
};

const SIZES = {
  sm: "h-8 px-3 text-xs gap-1.5",
  md: "h-10 px-4 text-sm gap-2",
  lg: "h-11 px-5 text-sm gap-2",
};

export default function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...props}
    >
      {loading && <LoaderCircle className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}
