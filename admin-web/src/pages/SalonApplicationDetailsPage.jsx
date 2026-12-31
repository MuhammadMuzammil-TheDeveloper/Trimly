import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft, BadgeCheck, CheckCircle2, Clock3, ExternalLink, IdCard, Mail, MapPin, Phone, ShieldAlert, Store, UserRound, XCircle,
} from "lucide-react";
import salonApplicationService from "../services/salonApplicationService.js";
import useApplicationReview from "../hooks/useApplicationReview.jsx";
import PrivatePhoto from "../components/PrivatePhoto.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import Button from "../components/ui/Button.jsx";
import LoadingState from "../components/ui/LoadingState.jsx";
import ErrorState from "../components/ui/ErrorState.jsx";
import { getErrorCode, getErrorMessage } from "../utils/errors.js";
import { DAY_ORDER, formatDateTime, timeAgo, titleCase } from "../utils/format.js";

function Section({ title, icon: Icon, children, className = "" }) {
  return (
    <section className={`rounded-2xl border border-sand bg-white shadow-sm ${className}`}>
      <div className="flex items-center gap-2 border-b border-sand/70 px-5 py-4">
        <Icon className="h-4 w-4 text-gold-600" />
        <h2 className="text-sm font-semibold text-ink-950">{title}</h2>
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

// "storefrontPhoto" -> "storefront photo"
const fieldLabel = (name) => name.replace(/([A-Z])/g, " $1").toLowerCase();

const Field = ({ label, value, mono }) => (
  <div>
    <dt className="text-xs font-medium uppercase tracking-wide text-ink-400">{label}</dt>
    <dd className={`mt-1 text-sm text-ink-900 ${mono ? "font-mono tracking-wide" : ""}`}>{value || <span className="text-ink-300">Not provided</span>}</dd>
  </div>
);

export default function SalonApplicationDetailsPage() {
  const { id } = useParams();
  const [application, setApplication] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setApplication(await salonApplicationService.getById(id));
    } catch (e) {
      if (getErrorCode(e) === "APPLICATION_NOT_FOUND" || e.response?.status === 404) setNotFound(true);
      else setError(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const review = useApplicationReview({ application, onChanged: setApplication, onStale: load });

  if (loading && !application) return <LoadingState label="Loading application…" />;
  if (notFound) {
    return (
      <div className="rounded-2xl border border-sand bg-white">
        <ErrorState title="Application not found" message="It may have been removed, or it is still a draft the owner has not submitted." />
        <div className="pb-10 text-center"><Link to="/salon-applications" className="text-sm font-semibold text-gold-700">Back to applications</Link></div>
      </div>
    );
  }
  if (error && !application) return <div className="rounded-2xl border border-sand bg-white"><ErrorState message={error} onRetry={load} /></div>;
  if (!application) return null;

  const a = application;
  const isPending = a.approvalStatus === "PENDING";
  const storefront = a.photos.find((p) => p.purpose === "STOREFRONT");
  const cover = a.photos.find((p) => p.purpose === "COVER");
  const gallery = a.photos.filter((p) => p.purpose === "GALLERY");
  const hours = DAY_ORDER.map((d) => a.openingHours.find((h) => h.dayOfWeek === d) || { dayOfWeek: d, isClosed: true });
  const mapLink = a.coordinates
    ? `https://www.openstreetmap.org/?mlat=${a.coordinates.latitude}&mlon=${a.coordinates.longitude}#map=17/${a.coordinates.latitude}/${a.coordinates.longitude}`
    : null;
  const lastDecision = a.reviewHistory.at(-1);

  return (
    <div className="space-y-6 pb-24">
      <Link to="/salon-applications" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-500 hover:text-ink-900">
        <ArrowLeft className="h-4 w-4" /> Back to applications
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-ink-950 text-gold-400"><Store className="h-7 w-7" /></div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink-950">{a.name}</h1>
            <p className="mt-1 text-sm text-ink-500">{[a.area, a.city].filter(Boolean).join(", ")}</p>
            <p className="mt-1 text-xs text-ink-400">
              Submitted {formatDateTime(a.submittedAt)}{a.submittedAt ? ` (${timeAgo(a.submittedAt)})` : ""} · Version {a.revision}
            </p>
          </div>
        </div>
        <StatusBadge status={a.approvalStatus} size="lg" />
      </div>

      {a.approvalStatus === "REJECTED" && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">Rejected {a.reviewedBy ? `by ${a.reviewedBy.name}` : ""} {a.reviewedAt ? `· ${formatDateTime(a.reviewedAt)}` : ""}</p>
          <p className="mt-1"><span className="font-medium">Reason:</span> {a.rejectionReason}</p>
          <p className="mt-1 text-red-700/80">The owner can correct this application and submit it again for a new review.</p>
        </div>
      )}
      {a.approvalStatus === "APPROVED" && (
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0" />
          <p>Approved {a.reviewedBy ? `by ${a.reviewedBy.name}` : ""} {a.reviewedAt ? `on ${formatDateTime(a.reviewedAt)}` : ""}. This salon is live for customers.</p>
        </div>
      )}
      {isPending && a.missingFields.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-gold-200 bg-gold-50 p-4 text-sm text-gold-900">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
          <p>Some details are missing: {a.missingFields.map(fieldLabel).join(", ")}. Consider rejecting with a clear reason.</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Section title="Storefront photo (private)" icon={Store}>
            {storefront ? (
              <PrivatePhoto contentPath={storefront.contentPath} alt={`${a.name} storefront`} className="max-h-[26rem] w-full rounded-xl bg-ink-100 object-contain" />
            ) : (
              <p className="rounded-xl bg-cream p-6 text-center text-sm text-ink-500">No storefront photo was uploaded.</p>
            )}
            <p className="mt-3 text-xs text-ink-400">Only you and the owner can see this photo. It is never shown to customers.</p>
            {(cover || gallery.length > 0) && (
              <div className="mt-5">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-400">Public photos (shown after approval)</p>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                  {[cover, ...gallery].filter(Boolean).map((p) => (
                    <PrivatePhoto key={p.assetId} contentPath={p.contentPath} alt={`${p.purpose.toLowerCase()} photo`} className="aspect-square w-full rounded-lg object-cover" />
                  ))}
                </div>
              </div>
            )}
          </Section>

          <Section title="Salon details" icon={Store}>
            <dl className="grid gap-5 sm:grid-cols-2">
              <Field label="Salon name" value={a.name} />
              <Field label="Type" value={a.salonType ? titleCase(a.salonType) : null} />
              <div className="sm:col-span-2"><Field label="Address" value={a.address} /></div>
              <Field label="Area" value={a.area} />
              <Field label="City" value={a.city} />
              <Field label="Business phone" value={a.businessPhone} mono />
              <Field label="Amenities" value={a.amenities?.length ? a.amenities.join(", ") : null} />
              <div className="sm:col-span-2"><Field label="Description" value={a.description} /></div>
            </dl>
          </Section>

          <Section title="Location" icon={MapPin}>
            {a.coordinates ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-sm text-ink-900">{a.coordinates.latitude.toFixed(5)}, {a.coordinates.longitude.toFixed(5)}</p>
                  <p className="mt-1 text-xs text-ink-500">Latitude, longitude of the pin the owner placed.</p>
                </div>
                <a href={mapLink} target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-sand px-3 text-sm font-semibold text-ink-800 hover:bg-cream">
                  <ExternalLink className="h-4 w-4" /> Open in map
                </a>
              </div>
            ) : <p className="text-sm text-ink-500">No map pin was set.</p>}
          </Section>

          <Section title="Opening hours" icon={Clock3}>
            <ul className="divide-y divide-sand/60 text-sm">
              {hours.map((h) => (
                <li key={h.dayOfWeek} className="flex justify-between py-2">
                  <span className="font-medium text-ink-800">{titleCase(h.dayOfWeek)}</span>
                  <span className={h.isClosed ? "text-ink-400" : "text-ink-700"}>{h.isClosed ? "Closed" : `${h.openTime} – ${h.closeTime}`}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Section title="Owner" icon={UserRound}>
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gold-100 text-lg font-bold text-gold-700">{(a.owner.name || "?")[0]}</div>
              <div>
                <p className="font-semibold text-ink-950">{a.owner.name}</p>
                <p className="text-xs text-ink-500">Registered {formatDateTime(a.owner.registeredAt)}</p>
              </div>
            </div>
            <dl className="space-y-4">
              <div className="flex items-start gap-3"><IdCard className="mt-0.5 h-4 w-4 text-ink-400" /><Field label="CNIC (for verification)" value={a.owner.cnic} mono /></div>
              <div className="flex items-start gap-3"><Phone className="mt-0.5 h-4 w-4 text-ink-400" />
                <div><Field label="Phone" value={a.owner.phone} mono />
                  <p className={`mt-1 text-xs font-medium ${a.owner.isPhoneVerified ? "text-emerald-700" : "text-red-600"}`}>{a.owner.isPhoneVerified ? "Verified by OTP" : "Not verified"}</p></div></div>
              <div className="flex items-start gap-3"><Mail className="mt-0.5 h-4 w-4 text-ink-400" /><Field label="Email" value={a.owner.email} /></div>
            </dl>
          </Section>

          <Section title="Review history" icon={CheckCircle2}>
            {a.reviewHistory.length === 0 ? (
              <p className="text-sm text-ink-500">This is the first review of this salon.</p>
            ) : (
              <ol className="space-y-4">
                {[...a.reviewHistory].reverse().map((h, i) => (
                  <li key={i} className="flex gap-3">
                    <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${h.decision === "APPROVED" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"}`}>
                      {h.decision === "APPROVED" ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                    </div>
                    <div className="text-sm">
                      <p className="font-semibold text-ink-900">{titleCase(h.decision)} · version {h.revision}</p>
                      {h.reason && <p className="text-ink-600">{h.reason}</p>}
                      <p className="text-xs text-ink-400">{h.reviewedBy?.name ? `${h.reviewedBy.name} · ` : ""}{formatDateTime(h.reviewedAt)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>
      </div>

      {isPending && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-sand bg-white/95 backdrop-blur lg:left-64">
          <div className="mx-auto flex max-w-7xl flex-col items-stretch justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-6 lg:px-8">
            <p className="text-sm text-ink-600">Check the photo, pin and CNIC details, then decide. {lastDecision ? "This is a resubmission." : ""}</p>
            <div className="flex gap-3">
              <Button variant="danger-outline" onClick={review.openReject} disabled={review.busy} className="flex-1 sm:flex-none"><XCircle className="h-4 w-4" /> Reject</Button>
              <Button variant="success" onClick={review.openApprove} disabled={review.busy} className="flex-1 sm:flex-none"><CheckCircle2 className="h-4 w-4" /> Approve salon</Button>
            </div>
          </div>
        </div>
      )}
      {review.dialogs}
    </div>
  );
}
