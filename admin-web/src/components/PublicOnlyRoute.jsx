import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import FullScreenLoader from "./ui/FullScreenLoader.jsx";

export default function PublicOnlyRoute() {
  const { status } = useAuth();
  if (status === "checking") return <FullScreenLoader label="Checking your session…" />;
  if (status === "authenticated") return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
