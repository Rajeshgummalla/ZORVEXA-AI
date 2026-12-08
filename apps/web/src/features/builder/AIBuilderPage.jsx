import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  Loader2,
  MessageSquarePlus,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  User,
  XCircle,
} from 'lucide-react';
import { CodeBlockRenderer } from '../assistant/MessageBubble.jsx';
import { extractPaywallPayload, showPaywall } from '../billing/subscriptionSlice.js';
import {
  deleteGeneratedProjectRequest,
  downloadGeneratedProjectZip,
  getGeneratedProjectRequest,
  listGeneratedProjectsRequest,
  reviewGeneratedProjectRequest,
  streamBuilderChatRequest,
  verifyGeneratedProjectRequest,
} from '../../services/apiClient.js';

const STARTER_PROMPTS = [
  {
    label: 'Ask a Programming Question',
    stack: 'auto',
    prompt: 'Explain the event loop in JavaScript with an execution flow example.',
  },
  {
    label: 'Python Task Management CLI',
    stack: 'python_cli',
    prompt: 'Create a Python task management project with SQLite storage and unit tests.',
  },
  {
    label: 'Express + Zod Task API',
    stack: 'node_api',
    prompt:
      'Create a modular Node.js Express REST API for task management with Zod validation, Helmet security, and unit tests.',
  },
  {
    label: 'FastAPI Microservice',
    stack: 'fastapi',
    prompt:
      'Build a Python FastAPI service with Pydantic models, item CRUD endpoints, health check, and Pytest tests.',
  },
];

export function AIBuilderPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const chatEndRef = useRef(null);
  const abortRef = useRef(null);

  const [history, setHistory] = useState([]);
  const [activeProject, setActiveProject] = useState(null);
  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [workbenchTab, setWorkbenchTab] = useState('code');

  const [inputText, setInputText] = useState('');
  const [stack, setStack] = useState('auto');
  const [working, setWorking] = useState(false);
  const [optimisticUserMsg, setOptimisticUserMsg] = useState(null);
  const [streamingText, setStreamingText] = useState('');
  const [liveStage, setLiveStage] = useState('');
  const [liveIntent, setLiveIntent] = useState('');
  const [failedPrompt, setFailedPrompt] = useState(null);

  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState(null);

  const loadHistory = useCallback(async (selectId = null) => {
    try {
      const res = await listGeneratedProjectsRequest();
      const items = res.data || [];
      setHistory(items);

      const targetId = selectId || items[0]?.id;
      if (targetId) {
        const detail = await getGeneratedProjectRequest(targetId);
        const proj = detail.data.project;
        setActiveProject(proj);
        setSelectedFilePath((prev) =>
          proj.files?.some((f) => f.path === prev) ? prev : proj.files?.[0]?.path || ''
        );
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load agent sessions');
    }
  }, []);

  useEffect(() => {
    loadHistory();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadHistory]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeProject?.messages, optimisticUserMsg, streamingText, working]);

  const handleNewChat = () => {
    abortRef.current?.abort();
    setActiveProject(null);
    setSelectedFilePath('');
    setInputText('');
    setStreamingText('');
    setLiveStage('');
    setLiveIntent('');
    setFailedPrompt(null);
    setError(null);
    setWorkbenchTab('code');
  };

  const handleSelectSession = async (id) => {
    if (!id) {
      handleNewChat();
      return;
    }
    abortRef.current?.abort();
    setError(null);
    setFailedPrompt(null);
    setStreamingText('');
    try {
      const res = await getGeneratedProjectRequest(id);
      const proj = res.data.project;
      setActiveProject(proj);
      setSelectedFilePath(proj.files?.[0]?.path || '');
      setWorkbenchTab('code');
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load session');
    }
  };

  const handleStopGeneration = () => {
    abortRef.current?.abort();
  };

  const submitMessage = async (textOverride = null, stackOverride = null) => {
    const message = (textOverride ?? inputText).trim();
    if (!message || working) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setWorking(true);
    setError(null);
    setFailedPrompt(null);
    setStreamingText('');
    setLiveStage('Understanding your request...');
    setLiveIntent('');
    setOptimisticUserMsg(message);
    if (!textOverride) {
      setInputText('');
    }

    try {
      const done = await streamBuilderChatRequest(
        {
          message,
          projectId: activeProject?.id || null,
          stack: stackOverride || stack,
        },
        {
          signal: controller.signal,
          onEvent: (eventName, payload) => {
            if (eventName === 'status') {
              setLiveStage(payload?.detail || 'Processing...');
            } else if (eventName === 'intent') {
              setLiveIntent(payload?.intent || '');
            } else if (eventName === 'delta') {
              setStreamingText((prev) => prev + (payload?.text || ''));
            }
          },
        }
      );

      if (done?.project) {
        const updated = done.project;
        const turn = done.turn || {};
        setActiveProject(updated);
        setHistory((prev) => {
          const exists = prev.some((item) => item.id === updated.id);
          const summaryItem = {
            id: updated.id,
            title: updated.title,
            stack: updated.stack,
            generationMode: updated.generationMode,
            fileCount: updated.files?.length || 0,
          };
          return exists
            ? prev.map((item) => (item.id === updated.id ? { ...item, ...summaryItem } : item))
            : [summaryItem, ...prev];
        });
        if (turn.files_modified && turn.changed_files?.length) {
          setSelectedFilePath(turn.changed_files[0]);
          setWorkbenchTab('code');
        } else if (!selectedFilePath && updated.files?.length) {
          setSelectedFilePath(updated.files[0].path);
        }
      } else if (!controller.signal.aborted) {
        setFailedPrompt(message);
        setError('AI agent did not finish generating a response. Please retry.');
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        setError('Generation stopped by user.');
        setFailedPrompt(message);
      } else {
        const paywall = extractPaywallPayload(err);
        if (paywall) {
          dispatch(showPaywall(paywall));
          if (!textOverride) {
            setInputText(message);
          }
        }
        setFailedPrompt(message);
        setError(err.message || err.response?.data?.error?.message || 'Agent failed to process request');
      }
    } finally {
      setOptimisticUserMsg(null);
      setStreamingText('');
      setLiveStage('');
      setWorking(false);
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitMessage();
    }
  };

  const handleDownloadZip = async () => {
    if (!activeProject || downloading) return;
    setDownloading(true);
    setError(null);
    try {
      const blob = await downloadGeneratedProjectZip(activeProject.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeProject.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to download ZIP archive');
    } finally {
      setDownloading(false);
    }
  };

  const handleVerifyProject = async () => {
    if (!activeProject || verifying) return;
    setVerifying(true);
    setError(null);
    setWorkbenchTab('terminal');
    try {
      const res = await verifyGeneratedProjectRequest(activeProject.id);
      const verification = res.data?.verification || null;
      setActiveProject((prev) =>
        prev
          ? {
              ...prev,
              lastVerification: verification,
              validation: verification?.validation || prev.validation,
            }
          : prev
      );
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Sandbox verification request failed');
    } finally {
      setVerifying(false);
    }
  };

  const handleRunReview = async () => {
    if (!activeProject) return;
    setReviewing(true);
    setError(null);
    try {
      const res = await reviewGeneratedProjectRequest(activeProject.id);
      navigate(`/reviews/${res.data.reviewId}`);
    } catch (err) {
      const paywall = extractPaywallPayload(err);
      if (paywall) {
        dispatch(showPaywall(paywall));
      }
      setError(err.response?.data?.error?.message || 'Unable to start AI code review');
      setReviewing(false);
    }
  };

  const handleDeleteSession = async () => {
    if (!activeProject) return;
    try {
      await deleteGeneratedProjectRequest(activeProject.id);
      const remaining = history.filter((item) => item.id !== activeProject.id);
      setHistory(remaining);
      if (remaining.length > 0) {
        await handleSelectSession(remaining[0].id);
      } else {
        handleNewChat();
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to delete session');
    }
  };

  const files = useMemo(() => activeProject?.files || [], [activeProject]);
  const activeFile = files.find((f) => f.path === selectedFilePath) || files[0] || null;
  const htmlPreviewFile = useMemo(
    () => files.find((f) => f.path.toLowerCase().endsWith('.html')) || null,
    [files]
  );

  const messages = useMemo(() => {
    if (activeProject?.messages?.length) {
      return activeProject.messages;
    }
    if (activeProject) {
      return [
        { role: 'user', content: activeProject.prompt },
        {
          role: 'assistant',
          content: activeProject.architectureSummary,
          changedFiles: files.map((f) => f.path),
        },
      ];
    }
    return [];
  }, [activeProject, files]);

  const handleCopyCode = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError('Clipboard copy was blocked by browser permissions');
    }
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-7.5rem)] min-h-[620px] max-w-[1440px] flex-col gap-3">
      {/* Compact IDE Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-borderSubtle bg-surface px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accentBlue px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New Agent Chat
          </button>

          <select
            aria-label="Select agent session"
            value={activeProject?.id || ''}
            onChange={(e) => handleSelectSession(e.target.value)}
            className="max-w-[240px] rounded-lg border border-borderSubtle bg-panel px-2.5 py-1.5 text-xs text-slate-200"
          >
            <option value="">New Workspace Session</option>
            {history.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title} ({item.stack})
              </option>
            ))}
          </select>

          {activeProject && (
            <>
              <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-accentCyan">
                {activeProject.stack}
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                {activeProject.tokenUsage?.totalTokens || 0} tokens
              </span>
              {files.length > 0 && activeProject.validation && (
                <span
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] ${
                    activeProject.validation.errorsCount > 0
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                      : activeProject.lastVerification?.overallStatus === 'passed'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : activeProject.lastVerification?.overallStatus === 'failed'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  {activeProject.validation.errorsCount > 0
                    ? `${activeProject.validation.errorsCount} static error(s)`
                    : activeProject.lastVerification?.overallStatus
                    ? `Sandbox: ${activeProject.lastVerification.overallStatus}`
                    : 'Static valid · Unverified'}
                </span>
              )}
            </>
          )}
        </div>

        {activeProject && (
          <div className="flex flex-wrap items-center gap-2">
            {files.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleVerifyProject}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-accentCyan hover:bg-cyan-500/20 disabled:opacity-60"
                >
                  {verifying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  {verifying ? 'Verifying...' : 'Verify & Run'}
                </button>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={handleDownloadZip}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5 text-accentCyan" />
                  {downloading ? 'Zipping...' : 'ZIP'}
                </button>
                <button
                  type="button"
                  disabled={reviewing}
                  onClick={handleRunReview}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {reviewing ? 'Auditing...' : 'Audit with 6 Agents'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleDeleteSession}
              title="Delete session"
              className="rounded-lg border border-borderSubtle bg-panel p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <span>{error}</span>
          {failedPrompt && !working && (
            <button
              type="button"
              onClick={() => submitMessage(failedPrompt)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-500/30"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          )}
        </div>
      )}

      {activeProject?.warnings?.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
          <div className="space-y-0.5">
            {activeProject.warnings.slice(0, 4).map((w, idx) => (
              <p key={idx}>{w}</p>
            ))}
          </div>
        </div>
      )}

      {/* Split Agent Chat + IDE Workbench */}
      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-12">
        {/* Left Pane: Conversational AI Agent */}
        <div className="flex min-h-0 flex-col rounded-xl border border-borderSubtle bg-surface lg:col-span-5">
          <div className="flex items-center justify-between border-b border-borderSubtle px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-accentCyan" />
              <span className="text-xs font-semibold text-white">ZORVEXA Coding Agent</span>
            </div>
            <span className="font-mono text-[10px] text-slate-400">
              {activeProject ? activeProject.generationMode : 'interactive'}
            </span>
          </div>

          {/* Chat Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {messages.length === 0 && !optimisticUserMsg && (
              <div className="flex h-full flex-col justify-center space-y-5 px-2">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    What should we build together?
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    Ask me to create any project, then follow up in chat to add features, refactor files, write tests, or fix bugs.
                  </p>
                </div>

                <div className="space-y-2">
                  {STARTER_PROMPTS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => submitMessage(preset.prompt, preset.stack)}
                      className="block w-full rounded-lg border border-borderSubtle bg-panel p-3 text-left transition-colors hover:border-accentBlue"
                    >
                      <p className="text-xs font-medium text-white">{preset.label}</p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">
                        {preset.prompt}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, idx) => (
              <div key={idx} className="space-y-2">
                {msg.role === 'user' ? (
                  <div className="flex items-start justify-end gap-2.5">
                    <div className="max-w-[85%] rounded-xl rounded-tr-sm bg-accentBlue/20 border border-accentBlue/30 px-3.5 py-2.5 text-xs leading-relaxed text-slate-100">
                      {msg.content}
                    </div>
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-borderSubtle bg-panel text-slate-300">
                      <User className="h-3.5 w-3.5" />
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-cyan-500/30 bg-cyan-500/10 text-accentCyan">
                      <Bot className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2.5 rounded-xl rounded-tl-sm border border-borderSubtle bg-panel p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">ZORVEXA AI</span>
                        {msg.intent && (
                          <span className="rounded border border-cyan-500/25 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-accentCyan">
                            {msg.intent}
                          </span>
                        )}
                      </div>

                      {msg.steps?.length > 0 && (
                        <div className="space-y-1 border-b border-borderSubtle pb-2">
                          {msg.steps.map((step, sIdx) => (
                            <div
                              key={sIdx}
                              className="flex items-center gap-1.5 text-[11px] text-emerald-400"
                            >
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              <span>{step}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="prose prose-invert max-w-none text-xs leading-relaxed text-slate-200">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          components={{ code: CodeBlockRenderer }}
                        >
                          {msg.content}
                        </ReactMarkdown>
                      </div>

                      {msg.auditFindings?.length > 0 && (
                        <div className="space-y-1.5 rounded-lg border border-borderSubtle bg-surface p-2.5">
                          <p className="text-[11px] font-semibold text-white">
                            6-Agent Audit Highlights ({msg.auditFindings.length} finding(s))
                          </p>
                          {msg.auditFindings.slice(0, 4).map((f, fIdx) => (
                            <div key={fIdx} className="text-[11px] text-slate-300">
                              <span className="font-mono text-amber-300">
                                [{String(f.severity || '').toUpperCase()}]
                              </span>{' '}
                              {f.title} — <span className="font-mono text-accentCyan">{f.file_path}:{f.start_line}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {msg.changedFiles?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {msg.changedFiles.map((filePath) => (
                            <button
                              key={filePath}
                              type="button"
                              onClick={() => {
                                setSelectedFilePath(filePath);
                                setWorkbenchTab('code');
                              }}
                              className="inline-flex items-center gap-1 rounded border border-borderSubtle bg-surface px-2 py-0.5 font-mono text-[10px] text-accentCyan hover:border-accentCyan"
                            >
                              <FileCode2 className="h-2.5 w-2.5" />
                              {filePath}
                            </button>
                          ))}
                        </div>
                      )}

                      {idx === messages.length - 1 && msg.suggestions?.length > 0 && !working && (
                        <div className="flex flex-wrap gap-1.5 border-t border-borderSubtle pt-2">
                          {msg.suggestions.map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              onClick={() => submitMessage(suggestion)}
                              className="inline-flex items-center gap-1 rounded-full border border-borderSubtle bg-surface px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-accentCyan hover:text-accentCyan"
                            >
                              <Sparkles className="h-2.5 w-2.5 text-accentCyan" />
                              {suggestion}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}

            {optimisticUserMsg && (
              <div className="flex items-start justify-end gap-2.5">
                <div className="max-w-[85%] rounded-xl rounded-tr-sm border border-accentBlue/30 bg-accentBlue/20 px-3.5 py-2.5 text-xs text-slate-100">
                  {optimisticUserMsg}
                </div>
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-borderSubtle bg-panel text-slate-300">
                  <User className="h-3.5 w-3.5" />
                </div>
              </div>
            )}

            {working && (
              <div className="flex items-start gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-cyan-500/30 bg-cyan-500/10 text-accentCyan">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </div>
                <div className="min-w-0 flex-1 space-y-2 rounded-xl border border-borderSubtle bg-panel px-3.5 py-2.5 text-xs text-slate-300">
                  <div className="flex items-center justify-between gap-2">
                    <span>{liveStage || 'Thinking...'}</span>
                    {liveIntent && (
                      <span className="rounded border border-cyan-500/25 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-accentCyan">
                        {liveIntent}
                      </span>
                    )}
                  </div>
                  {streamingText && (
                    <div className="prose prose-invert max-w-none border-t border-borderSubtle pt-2 text-xs leading-relaxed text-slate-200">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{ code: CodeBlockRenderer }}
                      >
                        {streamingText}
                      </ReactMarkdown>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Chat Composer */}
          <div className="border-t border-borderSubtle p-3">
            <div className="rounded-xl border border-borderSubtle bg-panel p-2.5 focus-within:border-accentBlue">
              <textarea
                rows={2}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  files.length > 0
                    ? 'Ask about the code, "Explain auth", "Add tests", "Run 6-agent audit"...'
                    : 'Ask anything (like ChatGPT) or describe a project to build...'
                }
                className="w-full resize-none bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                {files.length === 0 ? (
                  <select
                    aria-label="Stack selector"
                    value={stack}
                    onChange={(e) => setStack(e.target.value)}
                    className="rounded border border-borderSubtle bg-surface px-2 py-1 text-[11px] text-slate-300"
                  >
                    <option value="auto">Auto Stack</option>
                    <option value="node_api">Node Express API</option>
                    <option value="mern">MERN Stack</option>
                    <option value="fastapi">Python FastAPI</option>
                    <option value="react">React + Vite</option>
                    <option value="python_cli">Python CLI</option>
                  </select>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Press Enter to send · Ask questions or request edits
                  </span>
                )}

                {working ? (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
                  >
                    <Square className="h-3 w-3" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!inputText.trim()}
                    onClick={() => submitMessage()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accentBlue px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    <Send className="h-3 w-3" />
                    Send
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right Pane: IDE Workbench */}
        <div className="flex min-h-0 flex-col rounded-xl border border-borderSubtle bg-surface lg:col-span-7">
          {/* Workbench Tabs */}
          <div className="flex items-center justify-between border-b border-borderSubtle px-4 py-2">
            <div className="flex items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => setWorkbenchTab('code')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium ${
                  workbenchTab === 'code'
                    ? 'bg-accentBlue/15 text-accentBlue'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                Code ({files.length})
              </button>
              {htmlPreviewFile && (
                <button
                  type="button"
                  onClick={() => setWorkbenchTab('preview')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium ${
                    workbenchTab === 'preview'
                      ? 'bg-accentBlue/15 text-accentBlue'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Live Preview
                </button>
              )}
              <button
                type="button"
                onClick={() => setWorkbenchTab('terminal')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium ${
                  workbenchTab === 'terminal'
                    ? 'bg-accentBlue/15 text-accentBlue'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                Setup & Run
              </button>
            </div>

            {workbenchTab === 'code' && activeFile && (
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1 rounded border border-borderSubtle bg-panel px-2 py-1 text-[11px] text-slate-300 hover:border-slate-600"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
            )}
          </div>

          {/* Workbench Body */}
          {!activeProject || files.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center space-y-2 p-8 text-center text-xs text-slate-500">
              <Bot className="h-7 w-7 text-accentCyan/70" />
              <p className="font-medium text-slate-300">
                {activeProject
                  ? 'Conversational Mode — No Workspace Files Generated Yet'
                  : 'Ask questions or request a project to generate code here'}
              </p>
              <p className="max-w-md text-[11px] text-slate-500">
                Normal greetings and technical questions are answered in chat without modifying files. Ask ZORVEXA AI to create or build a project whenever you want multi-file code output.
              </p>
            </div>
          ) : workbenchTab === 'preview' && htmlPreviewFile ? (
            <div className="flex-1 bg-white">
              <iframe
                title="Live HTML Preview"
                sandbox="allow-scripts"
                srcDoc={htmlPreviewFile.content}
                className="h-full w-full border-0"
              />
            </div>
          ) : workbenchTab === 'terminal' ? (
            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderSubtle pb-3">
                <div>
                  <h3 className="font-semibold text-white">Isolated Sandbox Verification</h3>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Runs compilation, AST/import checks, tests, and CLI smoke tests in a secret-free, network-blocked workspace.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleVerifyProject}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accentBlue px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60"
                >
                  {verifying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  {verifying ? 'Running Sandbox Checks...' : 'Run Verification Now'}
                </button>
              </div>

              {activeProject.lastVerification && (
                <div className="space-y-2.5 rounded-xl border border-borderSubtle bg-panel p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      Status:{' '}
                      <span
                        className={
                          activeProject.lastVerification.overallStatus === 'passed'
                            ? 'text-emerald-400'
                            : activeProject.lastVerification.overallStatus === 'failed'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                        }
                      >
                        {activeProject.lastVerification.overallStatus.toUpperCase()}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {activeProject.lastVerification.isolationMode}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {(activeProject.lastVerification.checks || []).map((check, cIdx) => (
                      <div
                        key={cIdx}
                        className="rounded-lg border border-borderSubtle bg-canvas p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-medium text-white">
                            {check.status === 'passed' ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                            ) : check.status === 'failed' ? (
                              <XCircle className="h-3.5 w-3.5 text-rose-400" />
                            ) : (
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-300" />
                            )}
                            {check.name}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {check.status}
                            {check.exitCode !== null && check.exitCode !== undefined
                              ? ` · exit ${check.exitCode}`
                              : ''}
                            {check.durationMs > 0 ? ` · ${check.durationMs}ms` : ''}
                          </span>
                        </div>
                        {check.summary && <p className="text-[11px] text-slate-300">{check.summary}</p>}
                        {check.stdout && (
                          <pre className="max-h-36 overflow-auto rounded bg-surface p-2 font-mono text-[11px] text-emerald-300 whitespace-pre-wrap">
                            {check.stdout}
                          </pre>
                        )}
                        {check.stderr && (
                          <pre className="max-h-36 overflow-auto rounded bg-surface p-2 font-mono text-[11px] text-rose-300 whitespace-pre-wrap">
                            {check.stderr}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h3 className="font-semibold text-white">Architecture Summary</h3>
                <p className="mt-1 leading-relaxed text-slate-300">
                  {activeProject.architectureSummary}
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-white">Setup & Run Commands</h3>
                <div className="mt-2 space-y-2">
                  {(activeProject.setupCommands || []).map((cmd, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-borderSubtle bg-canvas px-3 py-2 font-mono text-emerald-300"
                    >
                      $ {cmd}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 md:grid-cols-12">
              {/* File Tree */}
              <div className="overflow-y-auto border-b border-borderSubtle bg-panel/40 p-2.5 md:col-span-4 md:border-b-0 md:border-r">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Explorer
                </p>
                <div className="mt-1 space-y-0.5">
                  {files.map((file) => (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedFilePath(file.path)}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-[11px] ${
                        activeFile?.path === file.path
                          ? 'bg-accentBlue/15 text-accentBlue'
                          : 'text-slate-300 hover:bg-panel'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{file.path}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Code Viewer */}
              <div className="flex min-h-0 flex-col bg-canvas md:col-span-8">
                {activeFile && (
                  <div className="flex items-center justify-between gap-2 border-b border-borderSubtle bg-panel/60 px-3.5 py-2">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs text-white">{activeFile.path}</p>
                      {activeFile.summary && (
                        <p className="truncate text-[11px] text-slate-400">{activeFile.summary}</p>
                      )}
                    </div>
                    <span className="shrink-0 rounded border border-borderSubtle bg-surface px-2 py-0.5 font-mono text-[10px] text-slate-400">
                      {activeFile.language || 'text'}
                    </span>
                  </div>
                )}
                <div className="flex-1 overflow-auto p-3 font-mono text-xs">
                  {(activeFile?.content || '').split('\n').map((lineText, idx) => (
                    <div key={idx} className="flex gap-3 px-1 py-0.5 hover:bg-surface/60">
                      <span className="w-8 shrink-0 select-none text-right text-slate-600">
                        {idx + 1}
                      </span>
                      <span className="whitespace-pre-wrap break-all text-slate-200">
                        {lineText || ' '}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
