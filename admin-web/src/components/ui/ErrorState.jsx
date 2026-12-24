import { RefreshCw, TriangleAlert } from "lucide-react";
import Button from "./Button.jsx";

export default function ErrorState({ title = "Could not load data", message, onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
        <TriangleAlert className="h-6 w-6" />
      </div>
      <p className="mt-4 text-sm font-semibold text-ink-900">{title}</p>
      {message && <p className="mt-1 max-w-md text-sm text-stone-500">{message}</p>}
      {onRetry && (
        <Button variant="secondary" className="mt-5" onClick={onRetry}>
          <RefreshCw className="h-4 w-4" /> Try again
        </Button>
      )}
    </div>
  );
}
