import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, ClipboardList, Search, Store, X } from "lucide-react";
import salonApplicationService from "../services/salonApplicationService.js";
import dashboardService from "../services/dashboardService.js";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import Pagination from "../components/ui/Pagination.jsx";
import LoadingState from "../components/ui/LoadingState.jsx";
import ErrorState from "../components/ui/ErrorState.jsx";
import EmptyState from "../components/ui/EmptyState.jsx";
import { getErrorMessage } from "../utils/errors.js";
import { formatDateTime, timeAgo } from "../utils/format.js";

const TABS = [
  { value: "PENDING", label: "Pending", countKey: "pending" },
  { value: "APPROVED", label: "Approved", countKey: "approved" },
  { value: "REJECTED", label: "Rejected", countKey: "rejected" },
  { value: "ALL", label: "All" },
];
const PAGE_SIZE = 10;

export default function SalonApplicationsPage() {
  const [params, setParams] = useSearchParams();
  const status = TABS.some((t) => t.value === params.get("status")) ? params.get("status") : "PENDING";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const search = params.get("search") || "";

  const [searchInput, setSearchInput] = useState(search);
  const [result, setResult] = useState(null);
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const update = useCallback((changes) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput.trim() !== search) update({ search: searchInput.trim(), page: "" });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  useEffect(() => {
    dashboardService.getStats().then((s) => setCounts(s.applications)).catch(() => {});
  }, []);

  // Only the newest request may update the screen; slower, older answers are dropped.
  const latestRequest = useRef(0);
  const load = useCallback(async () => {
    const requestId = ++latestRequest.current;
    setLoading(true);
    setError(null);
    try {
      const data = await salonApplicationService.list({ page, limit: PAGE_SIZE, status, search });
      if (requestId === latestRequest.current) setResult(data);
    } catch (e) {
      if (requestId === latestRequest.current) setError(getErrorMessage(e));
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [page, status, search]);

  useEffect(() => { load(); }, [load]);

  const applications = result?.applications || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-950">Salon applications</h1>
        <p className="mt-1 text-sm text-ink-500">Each salon is reviewed on its own. Approve it to make it visible to customers.</p>
      </div>

      <div className="rounded-2xl border border-sand bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-sand/70 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-1 overflow-x-auto rounded-xl bg-cream p-1" role="tablist">
            {TABS.map((t) => {
              const active = t.value === status;
              const count = t.countKey && counts ? counts[t.countKey] : null;
              return (
                <button key={t.value} type="button" role="tab" aria-selected={active}
                  onClick={() => update({ status: t.value, page: "" })}
                  className={`flex shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                    active ? "bg-ink-950 text-cream shadow-sm" : "text-ink-600 hover:text-ink-950"}`}>
                  {t.label}
                  {count !== null && (
                    <span className={`rounded-full px-1.5 text-xs ${active ? "bg-gold-500 text-ink-950" : "bg-white text-ink-500"}`}>{count}</span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="relative w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search salon, area, owner, phone or CNIC"
              className="h-10 w-full rounded-lg border border-sand bg-white pl-9 pr-9 text-sm outline-none placeholder:text-ink-300 focus:border-gold-500 focus:ring-2 focus:ring-gold-100" />
            {searchInput && (
              <button type="button" onClick={() => setSearchInput("")} aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-400 hover:text-ink-700"><X className="h-4 w-4" /></button>
            )}
          </div>
        </div>

        {loading && !result ? (
          <LoadingState label="Loading applications…" />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : applications.length === 0 ? (
          <EmptyState icon={ClipboardList}
            title={search ? "No applications match your search" : "No applications here"}
            message={search ? "Try a different name, area or phone number." : status === "PENDING" ? "The review queue is clear." : "Nothing to show for this filter."} />
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-sand/70 bg-cream/60 text-xs uppercase tracking-wide text-ink-500">
                  <tr>
                    <th className="px-6 py-3 font-semibold">Salon</th>
                    <th className="px-4 py-3 font-semibold">Owner</th>
                    <th className="px-4 py-3 font-semibold">Submitted</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="w-10 px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand/60">
                  {applications.map((a) => (
                    <tr key={a._id} className="group hover:bg-cream/60">
                      <td className="px-6 py-4">
                        <Link to={`/salon-applications/${a._id}`} className="flex items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-100 text-gold-700"><Store className="h-5 w-5" /></div>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-ink-950 group-hover:text-gold-700">{a.name}</p>
                            <p className="truncate text-xs text-ink-500">{[a.area, a.city].filter(Boolean).join(", ")}</p>
                          </div>
                        </Link>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-medium text-ink-800">{a.owner?.name || "—"}</p>
                        <p className="text-xs text-ink-500">{a.owner?.phone || "—"} · {a.owner?.cnic || "—"}</p>
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-ink-800">{timeAgo(a.submittedAt)}</p>
                        <p className="text-xs text-ink-400">{formatDateTime(a.submittedAt)}</p>
                      </td>
                      <td className="px-4 py-4"><StatusBadge status={a.approvalStatus} /></td>
                      <td className="px-4 py-4 text-ink-300 group-hover:text-gold-600"><ChevronRight className="h-5 w-5" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-sand/60 md:hidden">
              {applications.map((a) => (
                <li key={a._id}>
                  <Link to={`/salon-applications/${a._id}`} className="block space-y-2 p-4 hover:bg-cream/60">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink-950">{a.name}</p>
                        <p className="truncate text-xs text-ink-500">{[a.area, a.city].filter(Boolean).join(", ")}</p>
                      </div>
                      <StatusBadge status={a.approvalStatus} />
                    </div>
                    <p className="text-sm text-ink-600">{a.owner?.name || "—"} · {a.owner?.phone || "—"}</p>
                    <p className="text-xs text-ink-400">Submitted {timeAgo(a.submittedAt)}</p>
                  </Link>
                </li>
              ))}
            </ul>

            <Pagination pagination={result.pagination} disabled={loading} onPageChange={(p) => update({ page: p > 1 ? String(p) : "" })} />
          </div>
        )}
      </div>
    </div>
  );
}
