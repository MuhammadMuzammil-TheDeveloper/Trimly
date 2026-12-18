import { useEffect, useId, useRef, useState } from "react";
import { CircleCheck, CircleX } from "lucide-react";
import Button from "./Button.jsx";

const MAX_REASON = 500;

/**
 * Confirmation dialog for approve / reject.
 * When `requireReason` is true a reason (3-500 chars) must be entered.
 */
export default function ConfirmDialog({
  open,
  tone = "success",
  title,
  description,
  confirmLabel,
  requireReason = false,
  loading = false,
  onConfirm,
  onCancel,
}) {
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const textareaRef = useRef(null);
  const confirmRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return undefined;
    setReason("");
    setTouched(false);
    const focusTimer = setTimeout(() => (requireReason ? textareaRef.current : confirmRef.current)?.focus(), 30);
    const onKey = (e) => {
      if (e.key === "Escape" && !loading) onCancel();
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const trimmed = reason.trim();
  const reasonError =
    requireReason && touched && trimmed.length < 3 ? "Please enter a reason (at least 3 characters)." : null;
  const canConfirm = !requireReason || (trimmed.length >= 3 && trimmed.length <= MAX_REASON);

  const submit = (e) => {
    e.preventDefault();
    setTouched(true);
    if (!canConfirm || loading) return;
    onConfirm(requireReason ? trimmed : undefined);
  };

  const Icon = tone === "danger" ? CircleX : CircleCheck;
  const iconTone = tone === "danger" ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-600";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center" role="presentation">
      <div className="absolute inset-0 bg-ink-950/50 backdrop-blur-[2px]" onClick={() => !loading && onCancel()} />
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="animate-dialog-in relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start gap-4">
          <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${iconTone}`}>
            <Icon className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold text-ink-900">
              {title}
            </h2>
            {description && <p className="mt-1 text-sm text-stone-600">{description}</p>}
          </div>
        </div>

        {requireReason && (
          <div className="mt-5">
            <label htmlFor={`${titleId}-reason`} className="text-sm font-medium text-ink-900">
              Rejection reason <span className="text-red-600">*</span>
            </label>
            <textarea
              id={`${titleId}-reason`}
              ref={textareaRef}
              rows={4}
              maxLength={MAX_REASON}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onBlur={() => setTouched(true)}
              placeholder="e.g. CNIC details could not be verified."
              className={`mt-1.5 block w-full resize-none rounded-lg border px-3 py-2 text-sm text-ink-900 shadow-sm outline-none placeholder:text-stone-400 focus:ring-2 ${
                reasonError ? "border-red-300 focus:ring-red-200" : "border-stone-300 focus:border-gold-500 focus:ring-gold-100"
              }`}
            />
            <div className="mt-1 flex justify-between text-xs">
              <span className="text-red-600">{reasonError}</span>
              <span className="text-stone-400">
                {reason.length}/{MAX_REASON}
              </span>
            </div>
            <p className="mt-1 text-xs text-stone-500">This reason is saved with the request.</p>
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button
            ref={confirmRef}
            type="submit"
            variant={tone === "danger" ? "danger" : "success"}
            loading={loading}
            disabled={requireReason && touched && !canConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
