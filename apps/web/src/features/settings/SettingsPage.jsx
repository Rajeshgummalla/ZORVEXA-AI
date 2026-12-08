import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { NAVIGATION_MODULES, USER_ROLES } from '@devcrew/shared-types';
import { CheckCircle2, Lock, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { listUsersRequest, updateUserAccessRequest } from '../../services/apiClient.js';

export function SettingsPage() {
  const { user } = useSelector((state) => state.auth);
  const isAdmin = user?.role === USER_ROLES.ADMIN;

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [updatingId, setUpdatingId] = useState(null);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const response = await listUsersRequest({ page: 1, limit: 25 });
      setUsers(response.data || []);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleRoleChange = async (targetUser, newRole) => {
    setUpdatingId(targetUser.id);
    setError(null);
    try {
      const res = await updateUserAccessRequest(targetUser.id, { role: newRole });
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? res.data.user : u)));
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to update role');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleActive = async (targetUser) => {
    setUpdatingId(targetUser.id);
    setError(null);
    try {
      const res = await updateUserAccessRequest(targetUser.id, {
        isActive: !targetUser.isActive,
      });
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? res.data.user : u)));
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to update status');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="border-b border-borderSubtle pb-5">
        <h1 className="text-xl font-semibold text-white">Workspace Settings & Access Control</h1>
        <p className="mt-1 text-sm text-slate-400">
          Session security configuration and role-based user administration.
        </p>
      </div>

      <div className="rounded-xl border border-borderSubtle bg-surface p-5">
        <h2 className="text-sm font-semibold text-white">Current Session Policy</h2>
        <div className="mt-3 grid gap-3 text-xs text-slate-400 sm:grid-cols-3">
          <div className="rounded-lg border border-borderSubtle bg-panel p-3">
            <span className="text-slate-500">Signed in as</span>
            <p className="mt-1 font-medium text-slate-200">{user?.email}</p>
          </div>
          <div className="rounded-lg border border-borderSubtle bg-panel p-3">
            <span className="text-slate-500">RBAC Role</span>
            <p className="mt-1 font-mono text-accentCyan">{user?.role}</p>
          </div>
          <div className="rounded-lg border border-borderSubtle bg-panel p-3">
            <span className="text-slate-500">Refresh Token Rotation</span>
            <p className="mt-1 font-medium text-emerald-400">Active (httpOnly cookie)</p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-borderSubtle bg-surface p-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-accentCyan" />
          <h2 className="text-sm font-semibold text-white">RBAC Role Matrix Across All Options</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Permissions assigned to each role across every navigation module and administrative action.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-borderSubtle text-slate-400">
              <tr>
                <th className="py-2 pr-4 font-medium">Option</th>
                <th className="py-2 pr-4 font-medium">Admin</th>
                <th className="py-2 pr-4 font-medium">Developer</th>
                <th className="py-2 font-medium">Viewer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderSubtle">
              {NAVIGATION_MODULES.map((mod) => (
                <tr key={mod.key} className="text-slate-300">
                  <td className="py-2.5 pr-4 font-medium text-white">{mod.label}</td>
                  {[USER_ROLES.ADMIN, USER_ROLES.DEVELOPER, USER_ROLES.VIEWER].map((role) => {
                    const allowed = mod.allowedRoles.includes(role);
                    return (
                      <td key={role} className="py-2.5 pr-4">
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
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="text-slate-300">
                <td className="py-2.5 pr-4 font-medium text-white">User Role Management</td>
                <td className="py-2.5 pr-4 text-emerald-400">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Allowed
                  </span>
                </td>
                <td className="py-2.5 pr-4 text-rose-400">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="h-3.5 w-3.5" />
                    Restricted
                  </span>
                </td>
                <td className="py-2.5 text-rose-400">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="h-3.5 w-3.5" />
                    Restricted
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {!isAdmin ? (
        <div className="flex items-start gap-3 rounded-xl border border-borderSubtle bg-surface p-5 text-xs text-slate-400">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <p className="font-medium text-slate-200">Administrator RBAC Controls</p>
            <p className="mt-1">
              User directory and role assignment controls are restricted to users with the{' '}
              <code className="font-mono text-accentCyan">admin</code> role.
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-accentBlue" />
              <h2 className="text-sm font-semibold text-white">User Management</h2>
            </div>
            <button
              type="button"
              onClick={loadUsers}
              disabled={loading}
              className="rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs text-slate-300 hover:border-slate-600"
            >
              {loading ? 'Loading...' : 'Refresh'}
            </button>
          </div>

          {error && (
            <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-borderSubtle text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">User</th>
                  <th className="py-2.5 pr-4 font-medium">Role</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderSubtle">
                {users.map((entry) => {
                  const isSelf = entry.id === user?.id;
                  return (
                    <tr key={entry.id} className="text-slate-300">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-white">{entry.name}</p>
                        <p className="text-slate-400">{entry.email}</p>
                      </td>
                      <td className="py-3 pr-4">
                        <select
                          aria-label={`Role for ${entry.email}`}
                          disabled={isSelf || updatingId === entry.id}
                          value={entry.role}
                          onChange={(e) => handleRoleChange(entry, e.target.value)}
                          className="rounded-md border border-borderSubtle bg-panel px-2.5 py-1 font-mono text-xs text-slate-200 disabled:opacity-50"
                        >
                          {Object.values(USER_ROLES).map((roleOption) => (
                            <option key={roleOption} value={roleOption}>
                              {roleOption}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            entry.isActive
                              ? 'bg-emerald-500/10 text-emerald-400'
                              : 'bg-rose-500/10 text-rose-400'
                          }`}
                        >
                          {entry.isActive ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          disabled={isSelf || updatingId === entry.id}
                          onClick={() => handleToggleActive(entry)}
                          className="rounded-md border border-borderSubtle bg-panel px-2.5 py-1 text-xs text-slate-300 hover:border-slate-600 disabled:opacity-40"
                        >
                          {entry.isActive ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!loading && users.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      No user accounts found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
