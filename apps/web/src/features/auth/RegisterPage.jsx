import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Briefcase, Lock, Mail, User, UserPlus } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo.jsx';
import { clearAuthError, registerUser } from './authSlice.js';

export function RegisterPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, loading, error } = useSelector((state) => state.auth);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    dispatch(clearAuthError());
  }, [dispatch]);

  useEffect(() => {
    if (user) {
      navigate('/overview', { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    await dispatch(registerUser({ name, email, password, jobTitle }));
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

        <h1 className="mt-5 text-xl font-semibold text-white">Create your engineering account</h1>
        <p className="mt-1 text-xs text-slate-400">
          Passwords require at least 8 characters with uppercase, lowercase, and numeric characters.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="register-name" className="block text-xs font-medium text-slate-300">
              Full Name
            </label>
            <div className="relative mt-1.5">
              <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                id="register-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ada Lovelace"
                className="w-full rounded-lg border border-borderSubtle bg-panel py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="register-email" className="block text-xs font-medium text-slate-300">
              Work Email
            </label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                id="register-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ada@company.com"
                className="w-full rounded-lg border border-borderSubtle bg-panel py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="register-title" className="block text-xs font-medium text-slate-300">
              Role / Title (Optional)
            </label>
            <div className="relative mt-1.5">
              <Briefcase className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                id="register-title"
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="Senior Backend Engineer"
                className="w-full rounded-lg border border-borderSubtle bg-panel py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="register-password" className="block text-xs font-medium text-slate-300">
              Password
            </label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                id="register-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars (A-z, 0-9)"
                className="w-full rounded-lg border border-borderSubtle bg-panel py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-accentBlue px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
          >
            <UserPlus className="h-4 w-4" />
            {loading ? 'Creating account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-slate-400">
          Already registered?{' '}
          <Link to="/login" className="font-medium text-accentBlue hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
