export default function StatCard({ label, value, icon: Icon, tone = "gold", loading, hint, to }) {
  const tones = {
    gold: "bg-gold-100 text-gold-700",
    amber: "bg-gold-100 text-gold-700",
    emerald: "bg-emerald-50 text-emerald-700",
    red: "bg-red-50 text-red-600",
    ink: "bg-ink-100 text-ink-700",
    navy: "bg-ink-100 text-ink-700",
  };
  return (
    <div className="rounded-2xl border border-sand bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-ink-500">{label}</p>
          {loading ? (
            <div className="mt-3 h-9 w-16 animate-pulse rounded-md bg-ink-100" />
          ) : (
            <p className="mt-2 text-3xl font-bold tracking-tight text-ink-950">{value ?? "—"}</p>
          )}
        </div>
        <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${tones[tone] || tones.gold}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
      {hint && <p className="mt-3 text-xs text-ink-500">{hint}</p>}
    </div>
  );
}
