import { useEffect, useState } from "react";
import { ImageOff, LoaderCircle } from "lucide-react";
import salonApplicationService from "../services/salonApplicationService.js";

// Photos are private: they are loaded with the admin's token and shown from
// a temporary blob address, never from a public URL.
export default function PrivatePhoto({ contentPath, alt, className = "" }) {
  const [state, setState] = useState({ status: "loading", url: null });

  useEffect(() => {
    let revoked = false;
    let objectUrl = null;
    setState({ status: "loading", url: null });
    salonApplicationService
      .photoBlob(contentPath)
      .then((blob) => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ status: "ready", url: objectUrl });
      })
      .catch(() => !revoked && setState({ status: "error", url: null }));
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [contentPath]);

  if (state.status === "ready") return <img src={state.url} alt={alt} className={className} />;
  return (
    <div className={`flex items-center justify-center bg-ink-100 text-ink-400 ${className}`}>
      {state.status === "loading" ? <LoaderCircle className="h-6 w-6 animate-spin" /> : (
        <div className="flex flex-col items-center gap-1 text-xs"><ImageOff className="h-6 w-6" />Photo unavailable</div>
      )}
    </div>
  );
}
