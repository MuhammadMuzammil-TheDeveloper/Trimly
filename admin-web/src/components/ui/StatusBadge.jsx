import { CircleCheck, CircleX, Clock, FilePen } from "lucide-react";

const STATUS = {
  DRAFT: { label: "Draft", icon: FilePen, className: "bg-ink-100 text-ink-600 ring-ink-500/20" },
  PENDING: { label: "Pending review", icon: Clock, className: "bg-gold-50 text-gold-800 ring-gold-500/30" },
  APPROVED: { label: "Approved", icon: CircleCheck, className: "bg-emerald-50 text-emerald-800 ring-emerald-600/20" },
  REJECTED: { label: "Rejected", icon: CircleX, className: "bg-red-50 text-red-700 ring-red-600/20" },
};

export default function StatusBadge({ status, size = "sm" }) {
  const cfg = STATUS[status] || { label: status || "Unknown", icon: Clock, className: "bg-ink-100 text-ink-600 ring-ink-500/20" };
  const Icon = cfg.icon;
  const sizing = size === "lg" ? "px-3 py-1 text-sm" : "px-2.5 py-0.5 text-xs";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-semibold ring-1 ring-inset ${sizing} ${cfg.className}`}>
      <Icon className={size === "lg" ? "h-4 w-4" : "h-3.5 w-3.5"} />
      {cfg.label}
    </span>
  );
}
