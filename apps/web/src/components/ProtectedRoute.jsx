import { Navigate, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';

export function ProtectedRoute({ children, allowedRoles = null }) {
  const location = useLocation();
  const { user, accessToken, initializing } = useSelector((state) => state.auth);

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-slate-300">
        <div className="flex items-center gap-3 rounded-xl border border-borderSubtle bg-surface px-5 py-3 text-sm">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accentCyan" />
          Restoring secure session...
        </div>
      </div>
    );
  }

  if (!user || !accessToken) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        <h2 className="text-base font-semibold text-white">Access Restricted</h2>
        <p className="mt-1 text-rose-200/90">
          Your role (<span className="font-mono">{user.role}</span>) does not have permission to
          access this view.
        </p>
      </div>
    );
  }

  return children;
}
