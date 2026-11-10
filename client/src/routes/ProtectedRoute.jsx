import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import {
  getPatientSetupPath,
  getRoleDashboardPath,
  getUserHomePath,
  patientSetupPaths,
  personnelMfaEnrollmentPath,
  personnelPasswordSetupPath,
} from "../utils/auth.js";

export function ProtectedRoute({ allowedRoles }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center">Loading e-OPD{"\u2026"}</div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.personnelPasswordSetupRequired && user.role !== "PATIENT") {
    return <Navigate to={personnelPasswordSetupPath} replace />;
  }

  if (user.role !== "PATIENT" && user.mfa?.accessBlocked) {
    return <Navigate to={personnelMfaEnrollmentPath} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getRoleDashboardPath(user.role)} replace />;
  }

  if (
    user.role === "PATIENT" &&
    !user.profileComplete &&
    !patientSetupPaths.includes(location.pathname)
  ) {
    return <Navigate to={getPatientSetupPath(user)} replace />;
  }

  return <Outlet />;
}

export function RoleRedirect() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center">Loading e-OPD{"\u2026"}</div>
    );
  }

  return <Navigate to={user ? getUserHomePath(user) : "/login"} replace />;
}
