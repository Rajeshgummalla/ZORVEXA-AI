import { useSelector } from 'react-redux';
import { getRolePermissions, NAVIGATION_MODULES, USER_ROLES } from '@devcrew/shared-types';
import { CheckCircle2, Lock, Shield } from 'lucide-react';

export function ModuleStatusPage({ moduleKey }) {
  const { user } = useSelector((state) => state.auth);
  const moduleMeta = NAVIGATION_MODULES.find((item) => item.key === moduleKey);

  if (!moduleMeta) {
    return null;
  }

  const userPermissions = getRolePermissions(user?.role);
  const modulePrefix = `${moduleKey}:`;
  const relevantPermissions = userPermissions.filter((perm) => perm.startsWith(modulePrefix));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-borderSubtle pb-5 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-white">{moduleMeta.label}</h1>
            <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-xs text-accentCyan">
              {moduleMeta.phase}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">{moduleMeta.description}</p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface px-3 py-1.5 font-mono text-xs text-slate-300">
          <Shield className="h-3.5 w-3.5 text-accentBlue" />
          Role: {user?.role}
        </span>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <h2 className="text-sm font-semibold text-white">Your Role Permissions</h2>
          <p className="mt-1 text-xs text-slate-400">
            Active RBAC capabilities granted to <span className="font-mono text-slate-200">{user?.role}</span> for{' '}
            {moduleMeta.label}.
          </p>

          <div className="mt-4 space-y-2">
            {relevantPermissions.length > 0 ? (
              relevantPermissions.map((permission) => (
                <div
                  key={permission}
                  className="flex items-center gap-2 rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-xs text-emerald-300"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="font-mono">{permission}</span>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-500">No module permissions granted.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <h2 className="text-sm font-semibold text-white">Role Access Policy</h2>
          <p className="mt-1 text-xs text-slate-400">
            Access rules configured across platform roles for this navigation option.
          </p>

          <div className="mt-4 space-y-2">
            {Object.values(USER_ROLES).map((role) => {
              const allowed = moduleMeta.allowedRoles.includes(role);
              return (
                <div
                  key={role}
                  className="flex items-center justify-between rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-xs"
                >
                  <span className="font-mono text-slate-200">{role}</span>
                  {allowed ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Allowed
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-400">
                      <Lock className="h-3.5 w-3.5" />
                      Restricted
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-borderSubtle bg-surface p-5 text-xs text-slate-400">
        This module route and RBAC guard are active. Full domain workflows for{' '}
        <span className="text-slate-200">{moduleMeta.label}</span> will be implemented in{' '}
        <span className="font-mono text-accentCyan">{moduleMeta.phase}</span>.
      </div>
    </div>
  );
}
