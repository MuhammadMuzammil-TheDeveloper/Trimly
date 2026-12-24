import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import EmptyState from "../components/ui/EmptyState.jsx";

export default function NotFoundPage() {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white shadow-sm">
      <EmptyState
        icon={Compass}
        title="Page not found"
        message="The page you are looking for does not exist."
        action={
          <Link to="/dashboard" className="text-sm font-semibold text-gold-600 hover:text-gold-700">
            Go to dashboard
          </Link>
        }
      />
    </div>
  );
}
