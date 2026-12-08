import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Github, Lock, LogIn, Mail } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo.jsx';
import {
  getGitHubOAuthConfigRequest,
  getGitHubOAuthLoginUrlRequest,
} from '../../services/apiClient.js';
import { clearAuthError, loginUser } from './authSlice.js';

export function LoginPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user, loading, error } = useSelector((state) => state.auth);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [oauthConfig, setOauthConfig] = useState({ configured: false, callbackUrl: '' });
  const [oauthNotice, setOauthNotice] = useState(searchParams.get('oauth_error') || null);

  const destination = location.state?.from || '/overview';

  useEffect(() => {
    dispatch(clearAuthError());
    getGitHubOAuthConfigRequest()
      .then((res) => setOauthConfig(res.data || {}))
      .catch(() => {});
  }, [dispatch]);

  const handleGitHubOAuthLogin = async () => {
    setOauthNotice(null);
    try {
      const res = await getGitHubOAuthLoginUrlRequest();
      if (res.data?.configured && res.data?.url) {
        window.location.href = res.data.url;
      } else {
        setOauthNotice(
          `GitHub OAuth 2.0 requires GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env (Callback URL: ${
            res.data?.callbackUrl || 'http://localhost:5173/api/v1/github/oauth/callback'
          }).`
        );
      }
    } catch {
      setOauthNotice('Unable to initialize GitHub OAuth 2.0.');
    }
  };

  useEffect(() => {
    if (user) {
      navigate(destination, { replace: true });
    }
  }, [user, navigate, destination]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    await dispatch(loginUser({ email, password }));
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-slate-100">
      <div className="w-full max-w-md rounded-xl border border-borderSubtle bg-surface p-7 shadow-xl">
        <div className="flex items-center justify-between">
          <Link to="/" title="Back to Welcome Page">
            <BrandLogo />
          </Link>
          <Link to="/home" className="text-xs text-slate-400 hover:text-accentCyan">
            Explore Home →
          </Link>
        </div>

        <h1 className="mt-5 text-xl font-semibold text-white">Sign in to your workspace</h1>
        <p className="mt-1 text-xs text-slate-400">
          Authenticate with your engineering account to access repositories and reviews.
        </p>

        {(error || oauthNotice) && (
          <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error || oauthNotice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-medium text-slate-300">
              Work Email
            </label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="engineer@company.com"
                className="w-full rounded-lg border border-borderSubtle bg-panel py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <Link
                to="/forgot-password"
                className="text-xs text-accentCyan hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-borderSubtle bg-panel py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-accentBlue px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
          <span className="h-px flex-1 bg-borderSubtle" />
          <span>OR</span>
          <span className="h-px flex-1 bg-borderSubtle" />
        </div>

        <button
          type="button"
          onClick={handleGitHubOAuthLogin}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-borderSubtle bg-panel px-4 py-2.5 text-sm font-medium text-slate-100 transition-colors hover:border-slate-600"
        >
          <Github className="h-4 w-4" />
          Continue with GitHub (OAuth 2.0)
          {!oauthConfig.configured && (
            <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              Setup
            </span>
          )}
        </button>

        <p className="mt-6 text-center text-xs text-slate-400">
          Need an account?{' '}
          <Link to="/register" className="font-medium text-accentBlue hover:underline">
            Create one
          </Link>
        </p>
      </div>
    </div>
  );
}
