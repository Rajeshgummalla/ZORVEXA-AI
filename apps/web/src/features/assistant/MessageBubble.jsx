import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Bot,
  Check,
  Copy,
  Download,
  Edit3,
  FileCode2,
  Mic,
  Paperclip,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Square,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SeverityBadge } from '../../components/SeverityBadge.jsx';
import { detectCodeExtension, tokenizeCodeLine } from './speechUtils.js';

const TOKEN_CLASSES = {
  plain: 'text-slate-200',
  keyword: 'text-purple-300 font-medium',
  string: 'text-emerald-300',
  comment: 'text-slate-500 italic',
  number: 'text-cyan-300',
};

export function CodeBlockRenderer({ className, children }) {
  const [copied, setCopied] = useState(false);
  const rawCode = String(children || '').replace(/\n$/, '');
  const langMatch = /language-([\w-]+)/.exec(className || '');
  const language = langMatch ? langMatch[1] : 'code';

  const handleCopy = async () => {
    await navigator.clipboard?.writeText(rawCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const ext = detectCodeExtension(language);
    const blob = new Blob([rawCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zorvexa-snippet.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-borderSubtle bg-[#060911]">
      <div className="flex items-center justify-between border-b border-borderSubtle bg-panel/90 px-3 py-1.5 text-[11px] text-slate-400">
        <span className="flex items-center gap-1.5 font-mono text-accentCyan">
          <FileCode2 className="h-3.5 w-3.5" />
          {language}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-300 hover:bg-surface hover:text-white"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-300 hover:bg-surface hover:text-white"
          >
            <Download className="h-3 w-3" />
            Download
          </button>
        </div>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed">
        <code>
          {rawCode.split('\n').map((line, lineIdx) => (
            <div key={lineIdx} className="whitespace-pre">
              {tokenizeCodeLine(line).map((seg, segIdx) => (
                <span key={segIdx} className={TOKEN_CLASSES[seg.type] || 'text-slate-200'}>
                  {seg.text}
                </span>
              ))}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}

export function MessageBubble({
  message,
  isLastAssistant,
  voiceResponsesEnabled,
  activeAudioState,
  playbackSpeed,
  onPlaySpeech,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onChangeSpeed,
  onRegenerate,
  onEditUserMessage,
  onConfirmAction,
  isBusy,
}) {
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState(message.content || '');
  const [showFindings, setShowFindings] = useState(false);

  const isUser = message.role === 'user';
  const structured = message.structuredOutput || {};
  const findings = structured.findings || [];
  const activities = structured.agentActivities || [];

  const handleCopyMessage = async () => {
    await navigator.clipboard?.writeText(message.content || '');
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 1800);
  };

  const handleSaveEdit = (e) => {
    e.preventDefault();
    if (!draftText.trim() || draftText.trim() === message.content) {
      setEditing(false);
      return;
    }
    setEditing(false);
    onEditUserMessage?.(message.id || message._id, draftText.trim());
  };

  return (
    <div className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && (
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accentCyan/40 bg-gradient-to-br from-accentBlue/25 to-purple-500/20 text-accentCyan shadow-sm">
          <Bot className="h-4 w-4" />
        </div>
      )}

      <div
        className={`max-w-3xl rounded-2xl border px-4 py-3 text-sm ${
          isUser
            ? 'border-accentBlue/35 bg-accentBlue/12 text-slate-100'
            : 'w-full border-borderSubtle bg-surface/95 text-slate-200 shadow-lg shadow-black/20'
        }`}
      >
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-200">
              {isUser ? 'You' : 'ZORVEXA AI Assistant'}
            </span>
            {message.inputType === 'voice' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/15 px-2 py-0.5 text-[10px] text-purple-300">
                <Mic className="h-2.5 w-2.5" />
                Voice
              </span>
            )}
            {message.intent && !isUser && (
              <span className="rounded-full bg-panel px-2 py-0.5 text-[10px] font-medium text-accentCyan">
                {message.intent.replace(/_/g, ' ')}
              </span>
            )}
            {message.editedAt && <span className="text-[10px] text-slate-500">(edited)</span>}
          </div>

          {!isUser && message.latencyMs > 0 && (
            <span className="font-mono text-[10px] text-slate-500">{message.latencyMs}ms</span>
          )}
        </div>

        {Array.isArray(message.attachments) && message.attachments.length > 0 && (
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {message.attachments.map((att, idx) => (
              <span
                key={`${att.filename}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-panel px-2.5 py-1 text-[11px] text-slate-300"
              >
                <Paperclip className="h-3 w-3 text-accentCyan" />
                {att.filename}
                {att.fileCount > 1 && <span className="text-slate-500">({att.fileCount} files)</span>}
              </span>
            ))}
          </div>
        )}

        {!isUser && (message.agentsInvolved?.length > 0 || activities.length > 0 || structured.toolsExecuted?.length > 0) && (
          <div className="mb-3 rounded-xl border border-borderSubtle/80 bg-panel/70 px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {(message.agentsInvolved?.length > 0 || activities.length > 0) && (
                <>
                  <span className="font-semibold text-slate-300">Agents:</span>
                  {(message.agentsInvolved?.length ? message.agentsInvolved : activities.map((a) => a.agent)).map(
                    (ag, idx) => (
                      <span
                        key={`${ag}-${idx}`}
                        className="rounded-md border border-accentBlue/25 bg-accentBlue/10 px-2 py-0.5 text-[10px] font-medium text-accentBlue"
                      >
                        {ag.replace(/_/g, ' ')}
                      </span>
                    )
                  )}
                </>
              )}
              {structured.toolsExecuted?.length > 0 && (
                <>
                  <span className="ml-1 font-semibold text-slate-300">Tools:</span>
                  {structured.toolsExecuted.map((tl, idx) => (
                    <span
                      key={`${tl}-${idx}`}
                      className="rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 font-mono text-[10px] text-purple-300"
                    >
                      {tl}()
                    </span>
                  ))}
                </>
              )}
              {findings.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowFindings((prev) => !prev)}
                  className="ml-auto inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20"
                >
                  <ShieldAlert className="h-3 w-3" />
                  {findings.length} Finding(s) {showFindings ? '▲' : '▼'}
                </button>
              )}
            </div>

            {showFindings && findings.length > 0 && (
              <div className="mt-2.5 space-y-2 border-t border-borderSubtle pt-2">
                {findings.map((f, idx) => (
                  <div key={idx} className="rounded-lg border border-borderSubtle bg-canvas/80 p-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">{f.title}</span>
                      <SeverityBadge severity={f.severity} />
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-accentCyan">
                      {f.file_path}:{f.start_line}
                    </p>
                    <p className="mt-1 text-slate-300">{f.explanation}</p>
                    {f.suggested_fix && (
                      <p className="mt-1 text-emerald-300/90">
                        <span className="font-semibold">Fix:</span> {f.suggested_fix}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {editing ? (
          <form onSubmit={handleSaveEdit} className="space-y-2">
            <textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              rows={3}
              className="w-full rounded-xl border border-accentBlue/50 bg-canvas p-2.5 text-sm text-white focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setDraftText(message.content || '');
                }}
                className="rounded-lg border border-borderSubtle px-3 py-1 text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="rounded-lg bg-accentBlue px-3 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                Save & Regenerate
              </button>
            </div>
          </form>
        ) : (
          <div className="prose prose-invert max-w-none space-y-2 break-words leading-relaxed">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                code({ inline, className, children, ...props }) {
                  if (inline) {
                    return (
                      <code
                        className="rounded bg-panel px-1.5 py-0.5 font-mono text-xs text-accentCyan"
                        {...props}
                      >
                        {children}
                      </code>
                    );
                  }
                  return <CodeBlockRenderer className={className}>{children}</CodeBlockRenderer>;
                },
                p: ({ children }) => <p className="mb-2 last:mb-0 text-slate-200">{children}</p>,
                ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5">{children}</ul>,
                ol: ({ children }) => <ol className="mb-2 list-decimal space-y-1 pl-5">{children}</ol>,
                h3: ({ children }) => <h3 className="mt-2 mb-1.5 text-base font-semibold text-white">{children}</h3>,
                table: ({ children }) => (
                  <div className="my-2 overflow-x-auto rounded-lg border border-borderSubtle">
                    <table className="w-full text-left text-xs">{children}</table>
                  </div>
                ),
                th: ({ children }) => (
                  <th className="border-b border-borderSubtle bg-panel px-3 py-1.5 font-semibold text-slate-200">
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="border-b border-borderSubtle/60 px-3 py-1.5 text-slate-300">{children}</td>
                ),
              }}
            >
              {message.content || ''}
            </ReactMarkdown>
          </div>
        )}

        {structured.requiresConfirmation && !isUser && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs">
            <span className="text-amber-200">Confirmation required before persistent execution.</span>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onConfirmAction?.(message)}
              className="rounded-lg bg-amber-500 px-3 py-1 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              Confirm & Execute
            </button>
          </div>
        )}

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-borderSubtle/50 pt-2 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyMessage}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-panel hover:text-white"
              title="Copy response"
            >
              {copiedMsg ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copiedMsg ? 'Copied' : 'Copy'}
            </button>

            {isUser && !editing && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-panel hover:text-white disabled:opacity-40"
              >
                <Edit3 className="h-3 w-3" />
                Edit
              </button>
            )}

            {!isUser && isLastAssistant && (
              <button
                type="button"
                disabled={isBusy}
                onClick={onRegenerate}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-panel hover:text-white disabled:opacity-40"
              >
                <RefreshCw className="h-3 w-3" />
                Regenerate
              </button>
            )}
          </div>

          {!isUser && (
            <div className="flex flex-wrap items-center gap-1.5">
              {!voiceResponsesEnabled ? (
                <span className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                  <VolumeX className="h-3 w-3" />
                  Voice off
                </span>
              ) : (
                <>
                  {activeAudioState === 'loading' ? (
                    <span className="rounded-md bg-panel px-2 py-1 text-[10px] text-accentCyan">
                      Generating audio...
                    </span>
                  ) : activeAudioState === 'playing' ? (
                    <>
                      <button
                        type="button"
                        onClick={onPauseSpeech}
                        className="inline-flex items-center gap-1 rounded-md bg-accentBlue/20 px-2 py-1 text-accentBlue hover:bg-accentBlue/30"
                      >
                        <Pause className="h-3 w-3" />
                        Pause
                      </button>
                      <button
                        type="button"
                        onClick={onStopSpeech}
                        className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-1 text-rose-300 hover:bg-rose-500/25"
                      >
                        <Square className="h-3 w-3" />
                        Stop
                      </button>
                    </>
                  ) : activeAudioState === 'paused' ? (
                    <>
                      <button
                        type="button"
                        onClick={onResumeSpeech}
                        className="inline-flex items-center gap-1 rounded-md bg-accentCyan/20 px-2 py-1 text-accentCyan"
                      >
                        <Play className="h-3 w-3" />
                        Resume
                      </button>
                      <button
                        type="button"
                        onClick={onStopSpeech}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-slate-300 hover:bg-panel"
                      >
                        <Square className="h-3 w-3" />
                        Stop
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onPlaySpeech?.(message)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-panel hover:text-accentCyan"
                      title="Listen to response"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      Listen
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onPlaySpeech?.(message)}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-panel hover:text-white"
                    title="Replay"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>

                  <select
                    value={playbackSpeed}
                    onChange={(e) => onChangeSpeed?.(Number(e.target.value))}
                    aria-label="Playback speed"
                    className="rounded border border-borderSubtle bg-canvas px-1.5 py-0.5 text-[10px] text-slate-300 focus:outline-none"
                  >
                    <option value={0.75}>0.75x</option>
                    <option value={1}>1.0x</option>
                    <option value={1.25}>1.25x</option>
                    <option value={1.5}>1.5x</option>
                  </select>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {isUser && (
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accentBlue/40 bg-accentBlue/15 text-accentBlue">
          <User className="h-4 w-4" />
        </div>
      )}
    </div>
  );
}
