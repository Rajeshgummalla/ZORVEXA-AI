export function BrandLogo({ compact = false, showTagline = false }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`${
          compact ? 'h-8 w-8' : 'h-9 w-9'
        } shrink-0 overflow-hidden rounded-lg border border-borderSubtle bg-[#070B1E]`}
      >
        <img
          src="/logo.jpg"
          alt="ZORVEXA AI Logo"
          className="h-full w-full scale-150 object-cover object-[50%_26%]"
        />
      </div>
      <div>
        <span className="text-sm font-semibold tracking-tight text-white">ZORVEXA AI</span>
        {showTagline && (
          <p className="text-[11px] text-slate-400">Multi-Agent Platform</p>
        )}
      </div>
    </div>
  );
}
