import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  ArrowRight,
  Bot,
  Check,
  Code2,
  Cpu,
  GitBranch,
  Layers,
  Lock,
  Menu,
  Mic,
  Radio,
  ShieldCheck,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo.jsx';
import { fetchSubscriptionPlansRequest } from '../../services/apiClient.js';
import { HeroVisualization } from './HeroVisualization.jsx';
import { InteractiveDemo } from './InteractiveDemo.jsx';

const NAV_LINKS = [
  { label: 'Home', href: '#home' },
  { label: 'Features', href: '#features' },
  { label: 'AI Agents', href: '#agents' },
  { label: 'Voice AI', href: '#voice-ai' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Pricing', href: '#pricing' },
];

const PLATFORM_FEATURES = [
  {
    title: 'Collaborative Multi-Agent AI',
    description:
      'Multiple specialized agents collaborate on complex engineering tasks over stateful LangGraph pipelines.',
    icon: Cpu,
    accent: 'text-[#2563FF] border-[#2563FF]/30 bg-[#2563FF]/10',
  },
  {
    title: 'AI Code Review',
    description:
      'Analyze source code and detect bugs, vulnerabilities, and architectural risks with verified line evidence.',
    icon: ShieldCheck,
    accent: 'text-[#00D9FF] border-[#00D9FF]/30 bg-[#00D9FF]/10',
  },
  {
    title: 'Voice & Multilingual Assistant',
    description:
      'Converse via text, voice chat, or Real-Time WebRTC voice in English, Telugu, and Hindi.',
    icon: Mic,
    accent: 'text-[#963BFF] border-[#963BFF]/30 bg-[#963BFF]/10',
  },
  {
    title: 'Agentic AI Project Builder',
    description:
      'Generate multi-file codebases, iterate conversationally, preview HTML live, and audit with 6 agents.',
    icon: Code2,
    accent: 'text-emerald-300 border-emerald-400/30 bg-emerald-500/10',
  },
  {
    title: 'Repository Intelligence',
    description:
      'Connect GitHub repositories, inspect branches and PRs, and execute async Redis + BullMQ reviews.',
    icon: GitBranch,
    accent: 'text-amber-300 border-amber-400/30 bg-amber-500/10',
  },
  {
    title: 'Zero-Trust Isolation',
    description:
      'AES-256-GCM encrypted repository tokens, strict RBAC, rate limiting, and private AI engine boundaries.',
    icon: Lock,
    accent: 'text-rose-300 border-rose-400/30 bg-rose-500/10',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Connect Repository or Speak',
    description:
      'Link a GitHub repository, upload files or ZIP bundles, or ask ZORVEXA Assistant directly via voice or text.',
    icon: Layers,
  },
  {
    step: '02',
    title: 'LangGraph Routes Specialists',
    description:
      'The Supervisor plans execution and dispatches Security, Bug, Performance, and Code Quality agents in parallel.',
    icon: Bot,
  },
  {
    step: '03',
    title: 'Receive Verified Fixes & Audio',
    description:
      'Inspect line-level findings, stream code patches, listen to spoken summaries, or export PDF audit reports.',
    icon: Sparkles,
  },
];

const PRICING_TIERS = [
  {
    name: 'Starter',
    price: '$0',
    period: '/month',
    description: 'For solo developers exploring multi-agent code reviews and AI project generation.',
    features: [
      'Up to 3 connected repositories',
      '6-agent LangGraph code reviews',
      'Text & Voice AI Assistant',
      'AI Project Builder + ZIP export',
    ],
    cta: 'Start Building Free',
    highlighted: false,
  },
  {
    name: 'Pro Engineering',
    price: '$29',
    period: '/seat',
    description: 'For engineering teams shipping production services with automated AI reviews.',
    features: [
      'Unlimited repositories & branches',
      'Priority BullMQ review queues',
      'OpenAI Realtime WebRTC Voice Mode',
      'PDF & JSON compliance reports',
    ],
    cta: 'Get Started',
    highlighted: true,
  },
  {
    name: 'Enterprise',
    price: 'Custom',
    period: '',
    description: 'Dedicated self-hosted Docker & private LLM deployment with full audit controls.',
    features: [
      'Private VPC / on-prem Docker stack',
      'Custom RBAC & organization isolation',
      'SSO, webhook automation & SLA',
      'Dedicated multi-provider LLM routing',
    ],
    cta: 'Contact Team',
    highlighted: false,
  },
];

export function LandingPage() {
  const { user } = useSelector((state) => state.auth);
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [billingInterval, setBillingInterval] = useState('month');
  const [apiPlans, setApiPlans] = useState([]);

  useEffect(() => {
    fetchSubscriptionPlansRequest()
      .then((res) => {
        if (Array.isArray(res?.data?.plans) && res.data.plans.length > 0) {
          setApiPlans(res.data.plans);
        }
      })
      .catch(() => {
        // Fallback to static summary cards when API is offline
      });
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div id="home" className="min-h-screen bg-[#050816] text-white selection:bg-[#2563FF]/30">
      {/* Sticky Navigation Bar */}
      <header
        className={`sticky top-0 z-50 transition-all duration-300 ${
          scrolled
            ? 'border-b border-white/10 bg-[#050816]/85 shadow-lg shadow-black/40 backdrop-blur-xl'
            : 'border-b border-transparent bg-transparent'
        }`}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link to="/" aria-label="ZORVEXA AI Welcome">
            <BrandLogo />
          </Link>

          <nav className="hidden items-center gap-6 text-xs font-medium text-slate-300 md:flex">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="transition-colors hover:text-[#00D9FF]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            {user ? (
              <>
                <Link
                  to="/assistant"
                  className="rounded-xl border border-white/10 bg-[#080D1B] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-[#00D9FF]/50 hover:text-white"
                >
                  AI Assistant
                </Link>
                <Link
                  to="/overview"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563FF] px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500"
                >
                  Open Workspace
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-xl border border-white/10 bg-[#080D1B]/80 px-4 py-2 text-xs font-medium text-slate-200 transition hover:border-white/25 hover:text-white"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563FF] to-[#00D9FF] px-4 py-2 text-xs font-semibold text-[#050816] transition hover:brightness-110"
                >
                  Get Started
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-[#080D1B] text-slate-200 md:hidden"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-white/10 bg-[#080D1B] px-6 py-4 md:hidden">
            <div className="flex flex-col space-y-3 text-sm text-slate-300">
              {NAV_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-1 hover:text-[#00D9FF]"
                >
                  {item.label}
                </a>
              ))}
              <div className="flex items-center gap-3 pt-2">
                <Link
                  to={user ? '/assistant' : '/login'}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 rounded-xl border border-white/10 px-4 py-2 text-center text-xs font-medium text-white"
                >
                  {user ? 'AI Assistant' : 'Sign In'}
                </Link>
                <Link
                  to={user ? '/overview' : '/register'}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 rounded-xl bg-[#2563FF] px-4 py-2 text-center text-xs font-semibold text-white"
                >
                  {user ? 'Workspace' : 'Get Started'}
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-white/5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-[#2563FF]/15 blur-[120px]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-1/4 top-24 h-80 w-80 rounded-full bg-[#963BFF]/15 blur-[120px]"
          />

          <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 lg:grid-cols-12 lg:py-28">
            <div className="lg:col-span-6">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#2563FF]/40 bg-[#2563FF]/10 px-3.5 py-1 font-mono text-[11px] text-[#00D9FF]">
                <Sparkles className="h-3.5 w-3.5" />
                ZORVEXA AI · Collaborative Multi-Agent Engineering
              </span>

              <h1 className="mt-6 text-4xl font-bold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-6xl">
                Build Smarter.
                <br />
                Develop Faster.
                <br />
                <span className="bg-gradient-to-r from-[#2563FF] via-[#00D9FF] to-[#963BFF] bg-clip-text text-transparent">
                  Think with AI.
                </span>
              </h1>

              <p className="mt-6 max-w-xl text-base leading-relaxed text-slate-300">
                Meet ZORVEXA AI — your intelligent multi-agent software engineering platform. Collaborate with
                specialized AI agents to analyze code, detect vulnerabilities, debug applications, and accelerate
                development.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  to={user ? '/assistant' : '/register'}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563FF] to-[#00D9FF] px-6 py-3 text-sm font-semibold text-[#050816] shadow-lg shadow-[#2563FF]/25 transition hover:brightness-110"
                >
                  Start Building Free
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#agents"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#080D1B] px-6 py-3 text-sm font-medium text-white transition hover:border-[#00D9FF]/50 hover:text-[#00D9FF]"
                >
                  Explore AI Agents
                </a>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/10 pt-6 font-mono text-[11px] text-slate-400">
                <span>LangGraph Agents</span>
                <span className="text-slate-600">·</span>
                <span>OpenAI Realtime Voice</span>
                <span className="text-slate-600">·</span>
                <span>MERN + FastAPI</span>
                <span className="text-slate-600">·</span>
                <span>Docker Ready</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <HeroVisualization />
            </div>
          </div>
        </section>

        {/* Interactive Product Demonstration */}
        <InteractiveDemo />

        {/* Features Section */}
        <section id="features" className="border-t border-white/5 bg-[#080D1B]/60 py-24">
          <div className="mx-auto max-w-6xl px-6">
            <div className="max-w-2xl">
              <p className="font-mono text-xs uppercase tracking-widest text-[#00D9FF]">Platform Capabilities</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                Everything Your Development Workflow Needs
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                Built on modular Express APIs, Python FastAPI + LangGraph orchestration, Redis + BullMQ queues, and real-time voice intelligence.
              </p>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {PLATFORM_FEATURES.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="group rounded-2xl border border-white/10 bg-[#050816] p-6 transition-all duration-300 hover:-translate-y-1 hover:border-[#2563FF]/50 hover:shadow-xl hover:shadow-[#2563FF]/10"
                  >
                    <div className={`flex h-11 w-11 items-center justify-center rounded-xl border ${feat.accent}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-5 text-base font-semibold text-white transition-colors group-hover:text-[#00D9FF]">
                      {feat.title}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-slate-400">{feat.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Voice AI Showcase */}
        <section id="voice-ai" className="mx-auto max-w-6xl px-6 py-24">
          <div className="grid items-center gap-10 rounded-3xl border border-white/10 bg-gradient-to-br from-[#080D1B] via-[#0B1126] to-[#130E29] p-8 shadow-2xl lg:grid-cols-12 lg:p-12">
            <div className="lg:col-span-7">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#963BFF]/40 bg-[#963BFF]/15 px-3 py-1 font-mono text-[11px] text-purple-200">
                <Radio className="h-3.5 w-3.5" />
                Multilingual Voice AI Architecture
              </span>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                Talk to Your Codebase in Natural Voice
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                Switch effortlessly between Text Chat, Voice Chat, and Real-Time WebRTC Voice Mode. Ask technical
                questions or audit repositories in English, Telugu, or Hindi — ZORVEXA triggers backend LangGraph
                tools and responds in natural spoken audio.
              </p>

              <div className="mt-6 flex flex-wrap gap-2.5 text-xs">
                {[
                  'OpenAI Realtime WebRTC + VAD',
                  'English · తెలుగు · हिन्दी',
                  '7 Controlled LangGraph Tools',
                  'Interrupt & Replay Anytime',
                ].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-lg border border-white/10 bg-[#050816]/80 px-3 py-1.5 text-slate-300"
                  >
                    {tag}
                  </span>
                ))}
              </div>

              <div className="mt-7">
                <Link
                  to={user ? '/assistant' : '/register'}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#963BFF] px-5 py-2.5 text-xs font-semibold text-white transition hover:brightness-110"
                >
                  <Volume2 className="h-4 w-4" />
                  Launch ZORVEXA Voice Assistant
                </Link>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#050816]/90 p-5 lg:col-span-5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono text-[#00D9FF]">VOICE SESSION PREVIEW</span>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  MULTILINGUAL
                </span>
              </div>

              <div className="my-5 flex h-14 items-center justify-center gap-1.5">
                {[18, 32, 48, 28, 52, 36, 44, 24, 50, 38, 26, 42, 30, 20].map((h, i) => (
                  <span
                    key={i}
                    className="w-1.5 rounded-full bg-gradient-to-t from-[#2563FF] via-[#00D9FF] to-[#963BFF]"
                    style={{ height: `${h}px` }}
                  />
                ))}
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="rounded-xl border border-[#2563FF]/30 bg-[#2563FF]/10 px-3.5 py-2.5 text-slate-200">
                  &quot;ZORVEXA, check my repository for authentication bugs.&quot;
                </div>
                <div className="rounded-xl border border-white/10 bg-[#080D1B] px-3.5 py-2.5 text-slate-300">
                  <span className="font-mono text-[10px] text-[#00D9FF]">Tool: find_security_issues() · </span>
                  Running Security &amp; Bug Detection agents now...
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="border-t border-white/5 bg-[#080D1B]/60 py-24">
          <div className="mx-auto max-w-6xl px-6">
            <div className="text-center">
              <p className="font-mono text-xs uppercase tracking-widest text-[#2563FF]">Workflow</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                From Prompt or Repository to Verified Code
              </h2>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {WORKFLOW_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="rounded-2xl border border-white/10 bg-[#050816] p-6"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-[#00D9FF]">STEP {item.step}</span>
                      <Icon className="h-4 w-4 text-[#963BFF]" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-white">{item.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-slate-400">{item.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Pricing Section */}
        <section id="pricing" className="mx-auto max-w-6xl px-6 py-24">
          <div className="text-center">
            <p className="font-mono text-xs uppercase tracking-widest text-[#00D9FF]">Pricing</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Simple Plans for Every Engineering Team
            </h2>
            <div className="mt-5 inline-flex items-center rounded-xl border border-white/10 bg-[#080D1B] p-1">
              <button
                type="button"
                onClick={() => setBillingInterval('month')}
                className={`rounded-lg px-4 py-1.5 text-xs font-medium transition ${
                  billingInterval === 'month' ? 'bg-[#2563FF] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingInterval('year')}
                className={`rounded-lg px-4 py-1.5 text-xs font-medium transition ${
                  billingInterval === 'year' ? 'bg-[#2563FF] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Yearly (2 months free)
              </button>
            </div>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {(apiPlans.length > 0
              ? apiPlans
                  .filter((p) => p.tier === 'free' || p.billingInterval === billingInterval)
                  .map((p) => ({
                    name: p.name,
                    price: p.price
                      ? new Intl.NumberFormat('en-IN', {
                          style: 'currency',
                          currency: p.currency || 'INR',
                          maximumFractionDigits: 0,
                        }).format(p.price / 100)
                      : '₹0',
                    period: p.billingInterval === 'year' ? '/year' : '/month',
                    description: p.description,
                    features: p.featureHighlights || [],
                    cta: user ? 'Choose Plan' : p.tier === 'free' ? 'Start Building Free' : 'Get Started',
                    highlighted: Boolean(p.highlighted),
                  }))
              : PRICING_TIERS
            ).map((tier) => (
              <div
                key={tier.name}
                className={`flex flex-col justify-between rounded-3xl border p-7 ${
                  tier.highlighted
                    ? 'border-[#2563FF]/60 bg-[#080D1B] shadow-2xl shadow-[#2563FF]/15'
                    : 'border-white/10 bg-[#080D1B]/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-white">{tier.name}</h3>
                    {tier.highlighted && (
                      <span className="rounded-full bg-[#2563FF]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#00D9FF]">
                        MOST POPULAR
                      </span>
                    )}
                  </div>
                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="text-3xl font-bold text-white">{tier.price}</span>
                    {tier.period && <span className="text-xs text-slate-400">{tier.period}</span>}
                  </div>
                  <p className="mt-2 text-xs text-slate-400">{tier.description}</p>

                  <ul className="mt-6 space-y-2.5 text-xs text-slate-300">
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#00D9FF]" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  to={user ? '/pricing' : '/register'}
                  className={`mt-8 block rounded-xl px-4 py-2.5 text-center text-xs font-semibold transition ${
                    tier.highlighted
                      ? 'bg-gradient-to-r from-[#2563FF] to-[#00D9FF] text-[#050816] hover:brightness-110'
                      : 'border border-white/15 bg-[#050816] text-white hover:border-[#00D9FF]/50'
                  }`}
                >
                  {tier.cta}
                </Link>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#050816] py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-6 sm:flex-row">
          <BrandLogo showTagline />
          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-400">
            <a href="#features" className="hover:text-white">Features</a>
            <a href="#agents" className="hover:text-white">AI Agents</a>
            <a href="#voice-ai" className="hover:text-white">Voice AI</a>
            <a href="#pricing" className="hover:text-white">Pricing</a>
            <Link to="/login" className="hover:text-white">Sign In</Link>
          </div>
          <p className="text-[11px] text-slate-500">
            ZORVEXA AI · Collaborative Multi-Agent Platform
          </p>
        </div>
      </footer>
    </div>
  );
}
