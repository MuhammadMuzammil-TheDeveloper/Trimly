import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, CheckCircle2, ClipboardList, Clock3, FilePen, RefreshCw, Store, UserRound, XCircle, TriangleAlert,
} from "lucide-react";
import dashboardService from "../services/dashboardService.js";
import { useAuth } from "../context/AuthContext.jsx";
import StatCard from "../components/ui/StatCard.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import ErrorState from "../components/ui/ErrorState.jsx";
import EmptyState from "../components/ui/EmptyState.jsx";
import Button from "../components/ui/Button.jsx";
import { getErrorMessage } from "../utils/errors.js";
import { hoursSince, timeAgo } from "../utils/format.js";

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

const SEGMENTS = [
  { key: "approved", label: "Approved", color: "#4d9b73" },
  { key: "pending", label: "Pending review", color: "#c18d4e" },
  { key: "rejected", label: "Rejected", color: "#d64545" },
  { key: "draft", label: "Drafts", color: "#d3c9bb" },
];

function Donut({ counts }) {
  const total = SEGMENTS.reduce((sum, s) => sum + (counts[s.key] || 0), 0);
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-6">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" role="img" aria-label="Applications by status">
          <circle cx="70" cy="70" r={radius} fill="none" stroke="#f1ece4" strokeWidth="16" />
          {total > 0 &&
            SEGMENTS.map((s) => {
              const value = counts[s.key] || 0;
              if (!value) return null;
              const length = (value / total) * circumference;
              const el = (
                <circle key={s.key} cx="70" cy="70" r={radius} fill="none" stroke={s.color} strokeWidth="16"
                  strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} />
              );
              offset += length;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold text-ink-950">{total}</span>
          <span className="text-xs text-ink-500">applications</span>
        </div>
      </div>
      <ul className="w-full space-y-2.5">
        {SEGMENTS.map((s) => {
          const value = counts[s.key] || 0;
          return (
            <li key={s.key} className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-ink-600">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.label}
              </span>
              <span className="font-semibold text-ink-950">
                {value}
                <span className="ml-1.5 font-normal text-ink-400">{total ? `${Math.round((value / total) * 100)}%` : "0%"}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Card({ title, action, children, className = "" }) {
  return (
    <section className={`rounded-2xl border border-sand bg-white shadow-sm ${className}`}>
      <div className="flex items-center justify-between border-b border-sand/70 px-5 py-4">
        <h2 className="text-sm font-semibold text-ink-950">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function DashboardPage() {
  const { admin } = useAuth();
  const [data, setData] = useState({ stats: null, oldest: [], recent: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [stats, oldest, recent] = await Promise.all([
        dashboardService.getStats(),
        dashboardService.getOldestPending(5),
        dashboardService.getRecent(8),
      ]);
      setData({ stats, oldest, recent });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const counts = data.stats?.applications || { draft: 0, pending: 0, approved: 0, rejected: 0 };
  const decided = counts.approved + counts.rejected;
  const approvalRate = decided ? Math.round((counts.approved / decided) * 100) : null;
  const oldestWait = useMemo(() => (data.oldest[0] ? hoursSince(data.oldest[0].submittedAt) : 0), [data.oldest]);
  const urgent = oldestWait >= 24;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-gold-700">
            {new Date().toLocaleDateString("en-PK", { weekday: "long", day: "numeric", month: "long" })}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            {greeting()}, {admin?.name?.split(" ")[0] || "Admin"}
          </h1>
          <p className="mt-1 text-sm text-ink-500">Here is what needs your attention across Trimly salons.</p>
        </div>
        <Button variant="secondary" onClick={load} loading={loading && !!data.stats}>
          <RefreshCw className="h-4 w-4" /> Refresh
        </Button>
      </div>

      {error && !data.stats ? (
        <div className="rounded-2xl border border-sand bg-white"><ErrorState message={error} onRetry={load} /></div>
      ) : (
        <>
          {counts.pending > 0 && (
            <Link
              to="/salon-applications?status=PENDING"
              className={`flex items-center justify-between gap-4 rounded-2xl border p-4 transition-colors sm:p-5 ${
                urgent ? "border-red-200 bg-red-50 hover:bg-red-100/60" : "border-gold-200 bg-gold-50 hover:bg-gold-100/60"
              }`}
            >
              <div className="flex items-center gap-4">
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${urgent ? "bg-red-100 text-red-600" : "bg-gold-100 text-gold-700"}`}>
                  {urgent ? <TriangleAlert className="h-5 w-5" /> : <Clock3 className="h-5 w-5" />}
                </div>
                <div>
                  <p className="font-semibold text-ink-950">
                    {counts.pending} salon {counts.pending === 1 ? "application is" : "applications are"} waiting for review
                  </p>
                  <p className="text-sm text-ink-600">
                    {data.oldest[0]
                      ? `Oldest has been waiting since ${timeAgo(data.oldest[0].submittedAt)}${urgent ? " — please review soon." : "."}`
                      : "Open the queue to start reviewing."}
                  </p>
                </div>
              </div>
              <span className="hidden items-center gap-1 text-sm font-semibold text-ink-950 sm:flex">Review now <ArrowRight className="h-4 w-4" /></span>
            </Link>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Pending review" value={counts.pending} icon={Clock3} tone="gold" loading={loading && !data.stats}
              hint={counts.pending ? "Waiting for a decision" : "Queue is clear"} />
            <StatCard label="Approved salons" value={counts.approved} icon={CheckCircle2} tone="emerald" loading={loading && !data.stats}
              hint={approvalRate === null ? "No decisions yet" : `${approvalRate}% approval rate`} />
            <StatCard label="Rejected" value={counts.rejected} icon={XCircle} tone="red" loading={loading && !data.stats}
              hint="Owners can correct and resubmit" />
            <StatCard label="Drafts in progress" value={counts.draft} icon={FilePen} tone="ink" loading={loading && !data.stats}
              hint={`${data.stats?.notStarted ?? 0} owners have not started a salon`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-5">
            <Card title="Applications by status" className="lg:col-span-2">
              <div className="p-5"><Donut counts={counts} /></div>
            </Card>

            <Card
              title="Waiting longest"
              className="lg:col-span-3"
              action={<Link to="/salon-applications?status=PENDING" className="text-sm font-medium text-gold-700 hover:text-gold-800">Open queue</Link>}
            >
              {data.oldest.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="Nothing is waiting" message="New applications will show up here as owners submit them." />
              ) : (
                <ul className="divide-y divide-sand/70">
                  {data.oldest.map((a) => {
                    const hours = hoursSince(a.submittedAt);
                    return (
                      <li key={a._id}>
                        <Link to={`/salon-applications/${a._id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-cream/70">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-100 text-gold-700"><Store className="h-5 w-5" /></div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-ink-950">{a.name}</p>
                            <p className="truncate text-xs text-ink-500">{[a.area, a.city].filter(Boolean).join(", ")} · {a.owner?.name || "Owner"}</p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${hours >= 24 ? "bg-red-50 text-red-700" : "bg-gold-50 text-gold-800"}`}>
                            {timeAgo(a.submittedAt)}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          <Card
            title="Recent activity"
            action={<Link to="/salon-applications?status=ALL" className="text-sm font-medium text-gold-700 hover:text-gold-800">View all</Link>}
          >
            {data.recent.length === 0 ? (
              <EmptyState icon={ClipboardList} title="No applications yet" message="Submitted salon applications will appear here." />
            ) : (
              <ul className="divide-y divide-sand/70">
                {data.recent.map((a) => (
                  <li key={a._id}>
                    <Link to={`/salon-applications/${a._id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-cream/70">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink-100 text-ink-600"><UserRound className="h-4 w-4" /></div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink-950">{a.name}</p>
                          <p className="truncate text-xs text-ink-500">{a.owner?.name || "Owner"} · {[a.area, a.city].filter(Boolean).join(", ")}</p>
                        </div>
                      </div>
                      <StatusBadge status={a.approvalStatus} />
                      <span className="w-24 text-right text-xs text-ink-400">{timeAgo(a.reviewedAt || a.submittedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
