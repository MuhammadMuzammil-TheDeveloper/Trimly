import { LoaderCircle } from "lucide-react";

export default function LoadingState({ label = "Loading…", className = "" }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 py-16 text-stone-500 ${className}`}>
      <LoaderCircle className="h-7 w-7 animate-spin text-gold-600" />
      <p className="text-sm">{label}</p>
    </div>
  );
}
