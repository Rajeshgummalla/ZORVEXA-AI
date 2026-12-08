import { useEffect, useState } from 'react';
import { Bug, Cpu, Gauge, Mic, ShieldCheck } from 'lucide-react';

const HERO_NODES = [
  {
    id: 'supervisor',
    label: 'Supervisor',
    sub: 'LangGraph Router',
    icon: Cpu,
    posClass: 'top-3 left-4 sm:left-6',
    accent: 'text-[#2563FF] border-[#2563FF]/40 bg-[#2563FF]/10',
  },
  {
    id: 'security',
    label: 'Security Agent',
    sub: 'OWASP & JWT',
    icon: ShieldCheck,
    posClass: 'top-3 right-4 sm:right-6',
    accent: 'text-[#00D9FF] border-[#00D9FF]/40 bg-[#00D9FF]/10',
  },
  {
    id: 'bug',
    label: 'Bug Detection',
    sub: 'AST & Logic',
    icon: Bug,
    posClass: 'bottom-28 left-4 sm:left-6',
    accent: 'text-[#963BFF] border-[#963BFF]/40 bg-[#963BFF]/10',
  },
  {
    id: 'perf',
    label: 'Performance',
    sub: 'Latency & I/O',
    icon: Gauge,
    posClass: 'bottom-28 right-4 sm:right-6',
    accent: 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10',
  },
];

export function HeroVisualization() {
  const [pulseIndex, setPulseIndex] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setPulseIndex((prev) => (prev + 1) % HERO_NODES.length);
    }, 1800);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#080D1B]/95 p-5 shadow-2xl shadow-black/60 backdrop-blur-xl">
      {/* Subtle radial atmospheric mesh */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-[#2563FF]/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 h-52 w-52 rounded-full bg-[#963BFF]/15 blur-3xl"
      />

      {/* Top telemetry bar */}
      <div className="relative z-10 flex items-center justify-between border-b border-white/10 pb-3 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-2 font-mono text-[#00D9FF]">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#00D9FF]" />
          LANGGRAPH MESH ACTIVE
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#050816] px-2.5 py-0.5 text-[10px] text-slate-300">
          <Mic className="h-3 w-3 text-[#963BFF]" />
          Voice + Multi-Agent Ready
        </span>
      </div>

      {/* Neural Graph Canvas */}
      <div className="relative my-4 h-72 w-full">
        {/* Animated SVG connection lines radiating from center */}
        <svg
          viewBox="0 0 400 260"
          className="pointer-events-none absolute inset-0 h-full w-full"
          fill="none"
        >
          <defs>
            <linearGradient id="zorvexaLineGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#2563FF" />
              <stop offset="50%" stopColor="#00D9FF" />
              <stop offset="100%" stopColor="#963BFF" />
            </linearGradient>
          </defs>
          <path
            d="M 85 45 Q 150 95 200 120"
            stroke="url(#zorvexaLineGrad)"
            strokeWidth={pulseIndex === 0 ? '2.4' : '1.4'}
            strokeOpacity={pulseIndex === 0 ? '0.95' : '0.45'}
            className="animate-zorvexa-beam"
          />
          <path
            d="M 315 45 Q 250 95 200 120"
            stroke="url(#zorvexaLineGrad)"
            strokeWidth={pulseIndex === 1 ? '2.4' : '1.4'}
            strokeOpacity={pulseIndex === 1 ? '0.95' : '0.45'}
            className="animate-zorvexa-beam"
          />
          <path
            d="M 85 185 Q 150 150 200 120"
            stroke="url(#zorvexaLineGrad)"
            strokeWidth={pulseIndex === 2 ? '2.4' : '1.4'}
            strokeOpacity={pulseIndex === 2 ? '0.95' : '0.45'}
            className="animate-zorvexa-beam"
          />
          <path
            d="M 315 185 Q 250 150 200 120"
            stroke="url(#zorvexaLineGrad)"
            strokeWidth={pulseIndex === 3 ? '2.4' : '1.4'}
            strokeOpacity={pulseIndex === 3 ? '0.95' : '0.45'}
            className="animate-zorvexa-beam"
          />
        </svg>

        {/* Central ZORVEXA Core */}
        <div className="animate-zorvexa-float absolute left-1/2 top-[44%] z-10 -translate-x-1/2 -translate-y-1/2">
          <div className="flex flex-col items-center">
            <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-[#00D9FF]/50 bg-[#050816] p-1.5 shadow-[0_0_32px_rgba(37,99,255,0.45)]">
              <img
                src="/logo.jpg"
                alt="ZORVEXA AI Core"
                className="h-full w-full rounded-xl object-cover"
              />
            </div>
            <span className="mt-2 rounded-full border border-white/10 bg-[#050816]/90 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-white">
              ZORVEXA CORE
            </span>
          </div>
        </div>

        {/* Agent Nodes */}
        {HERO_NODES.map((node, idx) => {
          const Icon = node.icon;
          const active = pulseIndex === idx;
          return (
            <div
              key={node.id}
              className={`absolute z-10 flex items-center gap-2 rounded-xl border px-3 py-2 backdrop-blur-md transition-all duration-300 ${
                node.posClass
              } ${
                active
                  ? 'scale-105 border-[#00D9FF]/60 bg-[#0F172A] shadow-lg shadow-[#2563FF]/20'
                  : 'border-white/10 bg-[#050816]/85'
              }`}
            >
              <div className={`flex h-7 w-7 items-center justify-center rounded-lg border ${node.accent}`}>
                <Icon className="h-3.5 w-3.5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold leading-tight text-white">{node.label}</p>
                <p className="text-[10px] text-slate-400">{node.sub}</p>
              </div>
            </div>
          );
        })}

        {/* Floating Code Snippet Preview at bottom */}
        <div className="absolute bottom-0 left-0 right-0 z-10 rounded-xl border border-white/10 bg-[#050816]/95 px-3.5 py-2.5 font-mono text-[11px]">
          <div className="flex items-center justify-between text-[10px] text-slate-500">
            <span>src/middleware/auth.js</span>
            <span className="text-[#00D9FF]">
              {HERO_NODES[pulseIndex].label}: Scanning...
            </span>
          </div>
          <p className="mt-1 truncate text-slate-300">
            <span className="text-[#963BFF]">const</span> token ={' '}
            <span className="text-[#00D9FF]">verifyJwt</span>(req.headers.authorization,{' '}
            <span className="text-emerald-300">process.env.JWT_SECRET</span>);
          </p>
        </div>
      </div>
    </div>
  );
}
