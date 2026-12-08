import { useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, Mail } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo.jsx';
import { forgotPasswordRequest, resetPasswordRequest } from '../../services/apiClient.js';

export function ForgotPasswordPage() {
  const [mode, setMode] = useState('request');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [error, setError] = useState(null);

  const handleRequestReset = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await forgotPasswordRequest({ email });
      setFeedback(res.message);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to process request');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await resetPasswordRequest({ token, newPassword });
      setFeedback(res.message);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Password reset failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-slate-100">
      <div className="w-full max-w-md rounded-xl border border-borderSubtle bg-surface p-7 shadow-xl">
        <BrandLogo />

        <h1 className="mt-5 text-xl font-semibold text-white">Password Recovery</h1>
        <div className="mt-4 flex gap-2 rounded-lg border border-borderSubtle bg-panel p-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setMode('request');
              setError(null);
              setFeedback(null);
            }}
            className={`flex-1 rounded-md py-1.5 font-medium ${
              mode === 'request' ? 'bg-accentBlue text-white' : 'text-slate-400'
            }`}
          >
            Request Reset
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('reset');
              setError(null);
              setFeedback(null);
            }}
            className={`flex-1 rounded-md py-1.5 font-medium ${
              mode === 'reset' ? 'bg-accentBlue text-white' : 'text-slate-400'
            }`}
          >
            Apply Token
          </button>
        </div>

        {feedback && (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            {feedback}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {mode === 'request' ? (
          <form onSubmit={handleRequestReset} className="mt-5 space-y-4">
            <div>
              <label htmlFor="recover-email" className="block text-xs font-medium text-slate-300">
                Account Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  id="recover-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="engineer@company.com"
                  className="w-full rounded-lg border border-borderSubtle bg-panel py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-accentBlue px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60"
            >
              {loading ? 'Submitting...' : 'Request Reset Token'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} className="mt-5 space-y-4">
            <div>
              <label htmlFor="reset-token" className="block text-xs font-medium text-slate-300">
                Reset Token
              </label>
              <div className="relative mt-1.5">
                <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  id="reset-token"
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste reset token"
                  className="w-full rounded-lg border border-borderSubtle bg-panel py-2 pl-9 pr-3 font-mono text-xs text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label htmlFor="reset-password" className="block text-xs font-medium text-slate-300">
                New Password
              </label>
              <input
                id="reset-password"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 chars (A-z, 0-9)"
                className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-accentBlue px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60"
            >
              {loading ? 'Resetting...' : 'Reset Password'}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-xs text-slate-400">
          <Link to="/login" className="font-medium text-accentBlue hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
