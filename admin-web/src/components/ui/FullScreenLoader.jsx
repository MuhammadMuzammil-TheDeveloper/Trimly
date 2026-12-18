import { LoaderCircle } from "lucide-react";

export default function FullScreenLoader({ label = "Loading…" }) {
  return (
    <div className="flex min-h-full items-center justify-center bg-stone-50 p-6">
      <div className="flex items-center gap-3 text-ink-700">
        <LoaderCircle className="h-5 w-5 animate-spin" />
        <span className="text-sm font-medium">{label}</span>
      </div>
    </div>
  );
}
