import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { NAVIGATION_MODULES } from '@devcrew/shared-types';
import {
  Bot,
  CreditCard,
  FileBarChart2,
  FolderGit2,
  GitBranch,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquareText,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCircle,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo.jsx';
import { logoutUser } from '../features/auth/authSlice.js';
import { dismissPaywall } from '../features/billing/subscriptionSlice.js';
import { PaywallModal } from '../features/billing/PaywallModal.jsx';

const EMPTY_SUBSCRIPTION = Object.freeze({});

const MODULE_ICONS = {
  assistant: MessageSquareText,
  overview: LayoutDashboard,
  projects: FolderGit2,
  repositories: GitBranch,
  reviews: ShieldCheck,
  agents: Bot,
  builder: Sparkles,
  reports: FileBarChart2,
  settings: Settings,
  billing: CreditCard,
};

export function AppShell() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);
  const { effectiveTier, effectivePlan, paywall } = useSelector(
    (state) => state.subscription || EMPTY_SUBSCRIPTION
  );
  const [quickJump, setQuickJump] = useState('');

  const handleLogout = async () => {
    await dispatch(logoutUser());
    navigate('/login', { replace: true });
  };

  const handleQuickJump = (event) => {
    event.preventDefault();
    const q = quickJump.trim().toLowerCase();
    if (!q) return;
    if (q.includes('proj')) navigate('/projects');
    else if (q.includes('repo')) navigate('/repositories');
    else if (q.includes('agent')) navigate('/agents');
    else if (q.includes('rep')) navigate('/reports');
    else if (q.includes('set')) navigate('/settings');
    else if (q.includes('bill') || q.includes('plan') || q.includes('pric')) navigate('/billing');
    else if (q.includes('prof')) navigate('/profile');
    else navigate('/reviews');
    setQuickJump('');
  };

  return (
    <div className="flex min-h-screen bg-canvas text-slate-100">
      <aside className="hidden w-64 flex-col border-r border-borderSubtle bg-surface md:flex">
        <div className="flex h-16 items-center border-b border-borderSubtle px-5">
          <Link to="/home" title="ZORVEXA AI Homepage">
            <BrandLogo compact showTagline />
          </Link>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAVIGATION_MODULES.map((item) => {
            const Icon = MODULE_ICONS[item.key] || LayoutDashboard;
            const hasAccess = user?.role ? item.allowedRoles.includes(user.role) : false;

            if (!hasAccess) {
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-sm text-slate-500"
                  title={`Allowed roles: ${item.allowedRoles.join(', ')}`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-panel px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                    <Lock className="h-2.5 w-2.5" />
                    Restricted
                  </span>
                </div>
              );
            }

            return (
              <NavLink
                key={item.key}
                to={item.path}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-accentBlue/15 text-accentBlue'
                      : 'text-slate-300 hover:bg-panel hover:text-white'
                  }`
                }
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {!item.implemented && (
                  <span className="rounded bg-panel px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                    {item.phase}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-borderSubtle p-4">
          <div className="rounded-lg border border-borderSubtle bg-panel p-3">
            <p className="text-xs font-medium text-slate-200">RBAC Active</p>
            <p className="mt-1 text-[11px] text-slate-400">
              All sidebar options enforce role permissions for{' '}
              <span className="font-mono text-accentCyan">{user?.role || 'guest'}</span>.
            </p>
          </div>
        </div>
      </aside>

      <div className="flex flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-borderSubtle bg-surface/80 px-6 backdrop-blur">
          <form
            onSubmit={handleQuickJump}
            className="flex items-center gap-2 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs text-slate-300"
          >
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={quickJump}
              onChange={(e) => setQuickJump(e.target.value)}
              placeholder="Jump to projects, repos, reviews, agents..."
              className="w-60 bg-transparent text-xs text-slate-200 placeholder-slate-500 focus:outline-none"
            />
          </form>

          <div className="flex items-center gap-3">
            <Link
              to="/billing"
              title="Manage subscription & usage"
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-panel px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-accentCyan hover:border-accentCyan/50"
            >
              <CreditCard className="h-3.5 w-3.5" />
              {effectivePlan?.name || effectiveTier || 'Free'}
            </Link>

            <Link
              to="/profile"
              className="flex items-center gap-2 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs text-slate-200 hover:border-slate-600"
            >
              <UserCircle className="h-4 w-4 text-accentCyan" />
              <span className="font-medium">{user?.name || 'Profile'}</span>
              {user?.role && (
                <span className="rounded bg-blue-500/15 px-1.5 py-0.5 font-mono text-[10px] text-accentBlue">
                  {user.role}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-rose-500/40 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>

      <PaywallModal paywall={paywall} onClose={() => dispatch(dismissPaywall())} />
    </div>
  );
}
