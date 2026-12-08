import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Cpu,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';

const DEMO_STEPS = [
  {
    id: 'supervisor',
    agent: 'Supervisor Agent',
    action: 'Assigning tasks.',
    detail: 'Routing Express auth routes & controllers across specialist LangGraph nodes.',
    icon: Cpu,
    badgeColor: 'text-[#2563FF] bg-[#2563FF]/15 border-[#2563FF]/40',
  },
  {
    id: 'security',
    agent: 'Security Agent',
    action: 'Analyzing authentication.',
    detail: 'Auditing JWT secret handling, CORS credentials, and route rate limiters.',
    icon: ShieldCheck,
    badgeColor: 'text-[#00D9FF] bg-[#00D9FF]/15 border-[#00D9FF]/40',
  },
  {
    id: 'bug',
    agent: 'Bug Detection Agent',
    action: 'Inspecting code.',
    detail: 'Tracing unhandled async rejections and null dereferences in request handlers.',
    icon: Bug,
    badgeColor: 'text-[#963BFF] bg-[#963BFF]/15 border-[#963BFF]/40',
  },
  {
    id: 'performance',
    agent: 'Performance Agent',
    action: 'Checking performance.',
    detail: 'Detecting sequential database roundtrips and unindexed query lookups.',
    icon: Gauge,
    badgeColor: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/40',
  },
  {
    id: 'reviewer',
    agent: 'Reviewer Agent',
    action: 'Validating findings.',
    detail: 'Cross-checking line evidence, deduplicating alerts, and ranking remediation steps.',
    icon: CheckCircle2,
    badgeColor: 'text-amber-300 bg-amber-500/15 border-amber-400/40',
  },
];

const SAMPLE_RESULTS = [
  {
    count: 2,
    label: '2 Security Findings',
    sample: 'Fallback JWT secret in dev config & missing per-route brute-force throttle.',
    icon: ShieldAlert,
    accent: 'border-[#00D9FF]/35 bg-[#00D9FF]/10 text-[#00D9FF]',
  },
  {
    count: 3,
    label: '3 Potential Bugs',
    sample: 'Unhandled promise path in webhook parser & unguarded req.user access.',
    icon: AlertTriangle,
    accent: 'border-[#963BFF]/35 bg-[#963BFF]/10 text-[#963BFF]',
  },
  {
    count: 2,
    label: '2 Performance Recommendations',
    sample: 'Parallelize membership + repo queries and cache GitHub snapshots in Redis.',
    icon: Gauge,
    accent: 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300',
  },
];

export function InteractiveDemo() {
  const [activeStep, setActiveStep] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => {
      setActiveStep((prev) => (prev + 1) % (DEMO_STEPS.length + 1));
    }, 1500);
    return () => clearInterval(id);
  }, [playing]);

  const completedAll = activeStep >= DEMO_STEPS.length;

  return (
    <section id="agents" className="mx-auto max-w-6xl px-6 py-24">
      <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#00D9FF]/30 bg-[#00D9FF]/10 px-3 py-1 font-mono text-[11px] text-[#00D9FF]">
            <Terminal className="h-3.5 w-3.5" />
            Product Demonstration (Simulated Preview)
          </div>
          <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Watch Specialized AI Agents Collaborate
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            This interactive walkthrough illustrates how ZORVEXA AI coordinates LangGraph agents on a sample workflow
            (simulated product demonstration, not a live repository scan).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#080D1B] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-[#2563FF]/50 hover:text-white"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? 'Pause Demo' : 'Resume Demo'}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveStep(0);
              setPlaying(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#080D1B] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-[#00D9FF]/50 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Replay
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#080D1B] shadow-2xl shadow-black/50">
        {/* Prompt Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#050816]/90 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="rounded-lg border border-[#2563FF]/40 bg-[#2563FF]/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#2563FF]">
              USER REQUEST
            </span>
            <p className="font-mono text-xs text-white sm:text-sm">
              &quot;Analyze my Node.js project for security vulnerabilities.&quot;
            </p>
          </div>
          <span className="text-[11px] text-slate-400">
            Sample Simulation · {completedAll ? 'Validated Output Ready' : `Stage ${activeStep + 1} of ${DEMO_STEPS.length}`}
          </span>
        </div>

        <div className="grid gap-6 p-6 lg:grid-cols-12">
          {/* Animated Agent Workflow */}
          <div className="space-y-3 lg:col-span-7">
            {DEMO_STEPS.map((step, idx) => {
              const Icon = step.icon;
              const isCurrent = activeStep === idx;
              const isDone = activeStep > idx;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setActiveStep(idx);
                  }}
                  className={`flex w-full items-start gap-3.5 rounded-2xl border p-4 text-left transition-all duration-300 ${
                    isCurrent
                      ? 'border-[#00D9FF]/60 bg-[#0F172A] shadow-lg shadow-[#2563FF]/10'
                      : isDone
                      ? 'border-emerald-500/25 bg-[#050816]/80'
                      : 'border-white/5 bg-[#050816]/40 opacity-65 hover:opacity-100'
                  }`}
                >
                  <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${step.badgeColor}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">
                        {step.agent} <span className="font-normal text-[#00D9FF]">→ {step.action}</span>
                      </span>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                        {isDone ? 'Completed' : isCurrent ? 'Running...' : 'Queued'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{step.detail}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Sample Consolidated Findings Panel */}
          <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#050816]/85 p-5 lg:col-span-5">
            <div>
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Final Sample Result
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                    completedAll
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-[#2563FF]/20 text-[#2563FF]'
                  }`}
                >
                  {completedAll ? 'VERIFIED' : 'ANALYZING'}
                </span>
              </div>

              <div className="mt-4 space-y-3">
                {SAMPLE_RESULTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className={`rounded-2xl border p-4 transition-all duration-300 ${
                        completedAll
                          ? 'border-white/15 bg-[#080D1B]'
                          : 'border-white/5 bg-[#080D1B]/60 opacity-80'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${item.accent}`}>
                          <Icon className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-white">{item.label}</p>
                          <p className="mt-0.5 text-xs text-slate-400">{item.sample}</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 rounded-xl border border-white/10 bg-[#080D1B] p-3 text-[11px] text-slate-400">
              Demo notice: Sample output shown for workflow preview. Sign in and connect a repository or upload source
              files to run real LangGraph &amp; static analysis audits.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
