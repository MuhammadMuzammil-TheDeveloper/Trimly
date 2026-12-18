import { useCallback, useState } from "react";
import ConfirmDialog from "../components/ui/ConfirmDialog.jsx";
import salonApplicationService from "../services/salonApplicationService.js";
import { useToast } from "../context/ToastContext.jsx";
import { getErrorCode, getErrorMessage } from "../utils/errors.js";

/**
 * Approve / reject with the reviewed `revision`.
 * If the owner changed the application meanwhile the backend answers 409
 * STALE_REVISION; the screen is reloaded so the admin reviews the new version.
 */
export default function useApplicationReview({ application, onChanged, onStale }) {
  const toast = useToast();
  const [dialog, setDialog] = useState(null); // "approve" | "reject" | null
  const [busy, setBusy] = useState(false);
  const close = () => !busy && setDialog(null);

  const confirm = useCallback(
    async (reason) => {
      if (!application) return;
      setBusy(true);
      try {
        const updated =
          dialog === "approve"
            ? await salonApplicationService.approve(application._id, application.revision)
            : await salonApplicationService.reject(application._id, application.revision, reason);
        toast.success(dialog === "approve" ? "Salon approved" : "Application rejected",
          dialog === "approve" ? "The salon is now visible to customers." : "The owner can see the reason and resubmit.");
        setDialog(null);
        onChanged?.(updated);
      } catch (error) {
        const code = getErrorCode(error);
        setDialog(null);
        if (code === "STALE_REVISION" || code === "INVALID_STATE") {
          toast.error("This application changed", "It was updated or already decided. The latest version is loaded.");
          onStale?.();
        } else {
          toast.error("Could not save the decision", getErrorMessage(error));
        }
      } finally {
        setBusy(false);
      }
    },
    [application, dialog, onChanged, onStale, toast],
  );

  const name = application?.name || "this salon";
  const dialogs = (
    <>
      <ConfirmDialog
        open={dialog === "approve"}
        tone="success"
        title="Approve this salon?"
        description={`${name} will become visible to customers and can take bookings.`}
        confirmLabel="Approve salon"
        loading={busy}
        onConfirm={confirm}
        onCancel={close}
      />
      <ConfirmDialog
        open={dialog === "reject"}
        tone="danger"
        title="Reject this application?"
        description={`The owner of ${name} will see your reason, fix the application and send it again.`}
        confirmLabel="Reject application"
        requireReason
        loading={busy}
        onConfirm={confirm}
        onCancel={close}
      />
    </>
  );

  return { openApprove: () => setDialog("approve"), openReject: () => setDialog("reject"), dialogs, busy };
}
