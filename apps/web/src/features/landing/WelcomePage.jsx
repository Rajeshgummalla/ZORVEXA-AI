import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { ArrowRight, Code2, Cpu, LogIn, Mic, ShieldCheck, Sparkles, UserPlus } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo.jsx';

const HIGHLIGHTS = [
  {
    icon: Cpu,
    label: '6-Agent LangGraph Mesh',
    accent: 'text-[#2563FF] border-[#2563FF]/35 bg-[#2563FF]/10',
  },
  {
    icon: Mic,
    label: 'Voice & Multilingual AI',
    accent: 'text-[#00D9FF] border-[#00D9FF]/35 bg-[#00D9FF]/10',
  },
  {
    icon: ShieldCheck,
    label: 'Security & Bug Audits',
    accent: 'text-[#963BFF] border-[#963BFF]/35 bg-[#963BFF]/10',
  },
  {
    icon: Code2,
    label: 'Agentic Code Builder',
    accent: 'text-emerald-300 border-emerald-400/35 bg-emerald-500/10',
  },
];

export function WelcomePage() {
  const { user } = useSelector((state) => state.auth);

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[#050816] text-white selection:bg-[#2563FF]/30">
      {/* Ambient architectural glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-36 left-1/2 h-[420px] w-[420px] -translate-x-1/2 rounded-full bg-[#2563FF]/20 blur-[140px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-1/4 h-72 w-72 rounded-full bg-[#00D9FF]/10 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-10 right-1/4 h-72 w-72 rounded-full bg-[#963BFF]/15 blur-[130px]"
      />

      {/* Minimal Pre-Home Top Bar */}
      <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-6">
        <BrandLogo showTagline />
        <div className="flex items-center gap-2.5 sm:gap-3">
          {user ? (
            <>
              <Link
                to="/home"
                className="hidden rounded-xl border border-white/10 bg-[#080D1B]/80 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-white/25 hover:text-white sm:inline-flex"
              >
                Home
              </Link>
              <Link
                to="/overview"
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#080D1B] px-4 py-2 text-xs font-medium text-slate-200 transition hover:border-[#00D9FF]/50 hover:text-white"
              >
                Open Workspace
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#080D1B]/90 px-3.5 py-2 text-xs font-medium text-slate-100 transition hover:border-[#00D9FF]/50 hover:text-white sm:px-4"
              >
                <LogIn className="h-3.5 w-3.5 text-[#00D9FF]" />
                Login
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#2563FF]/50 bg-[#2563FF]/15 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#2563FF]/30 sm:px-4"
              >
                <UserPlus className="h-3.5 w-3.5 text-[#00D9FF]" />
                Sign Up
              </Link>
            </>
          )}
        </div>
      </header>

      {/* Centered Welcome Experience */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
        <div className="animate-zorvexa-float mb-7 flex h-24 w-24 items-center justify-center rounded-3xl border border-[#00D9FF]/45 bg-[#080D1B] p-1.5 shadow-[0_0_50px_rgba(37,99,255,0.35)]">
          <img
            src="/logo.jpg"
            alt="ZORVEXA AI"
            className="h-full w-full rounded-2xl object-cover"
          />
        </div>

        <span className="inline-flex items-center gap-2 rounded-full border border-[#00D9FF]/30 bg-[#00D9FF]/10 px-3.5 py-1 font-mono text-[11px] text-[#00D9FF]">
          <Sparkles className="h-3.5 w-3.5" />
          WELCOME EXPERIENCE · PRE-HOME GATEWAY
        </span>

        <h1 className="mt-6 max-w-3xl text-4xl font-bold tracking-tight text-white sm:text-6xl">
          Welcome to{' '}
          <span className="bg-gradient-to-r from-[#2563FF] via-[#00D9FF] to-[#963BFF] bg-clip-text text-transparent">
            ZORVEXA AI
          </span>
        </h1>

        <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
          Your Collaborative Multi-Agent Software Development, Code Review, and Voice Intelligence Platform.
          Inspect architecture, talk to your codebase, and build faster with specialized AI agents.
        </p>

        {/* Capability Pills */}
        <div className="mt-8 flex max-w-2xl flex-wrap items-center justify-center gap-3">
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <span
                key={item.label}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#080D1B]/90 px-3.5 py-2 text-xs font-medium text-slate-200 backdrop-blur"
              >
                <span className={`flex h-6 w-6 items-center justify-center rounded-lg border ${item.accent}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                {item.label}
              </span>
            );
          })}
        </div>

        {/* Primary Entry Actions */}
        <div className="mt-10 flex flex-wrap items-center justify-center gap-3.5 sm:gap-4">
          <Link
            to="/home"
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#2563FF] to-[#00D9FF] px-7 py-3.5 text-sm font-semibold text-[#050816] shadow-xl shadow-[#2563FF]/30 transition hover:scale-[1.02] hover:brightness-110"
          >
            Enter ZORVEXA AI
            <ArrowRight className="h-4 w-4" />
          </Link>

          {user ? (
            <Link
              to="/assistant"
              className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-[#080D1B] px-6 py-3.5 text-sm font-medium text-white transition hover:border-[#00D9FF]/50 hover:text-[#00D9FF]"
            >
              Launch AI Assistant
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-[#080D1B] px-6 py-3.5 text-sm font-medium text-white transition hover:border-[#00D9FF]/50 hover:text-[#00D9FF]"
              >
                <LogIn className="h-4 w-4 text-[#00D9FF]" />
                Login
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-2xl border border-[#963BFF]/45 bg-[#963BFF]/15 px-6 py-3.5 text-sm font-medium text-white transition hover:border-[#963BFF] hover:bg-[#963BFF]/25"
              >
                <UserPlus className="h-4 w-4 text-[#00D9FF]" />
                Sign Up
              </Link>
            </>
          )}
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/5 py-5 text-center font-mono text-[11px] text-slate-500">
        ZORVEXA AI · React + Vite · Express + MongoDB + Redis · Python FastAPI + LangGraph
      </footer>
    </div>
  );
}
