import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { NAVIGATION_MODULES } from '@devcrew/shared-types';
import {
  Bot,
  Check,
  CreditCard,
  Edit2,
  FileBarChart2,
  FolderGit2,
  GitBranch,
  LayoutDashboard,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Radio,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo.jsx';
import {
  chatAssistantRequest,
  createConversationRequest,
  deleteConversationRequest,
  editAssistantMessageRequest,
  getConversationRequest,
  listConversationsRequest,
  listRepositoriesRequest,
  regenerateAssistantResponseRequest,
  streamAssistantRequest,
  updateConversationRequest,
  uploadAssistantAttachmentsRequest,
} from '../../services/apiClient.js';
import { MessageBubble } from './MessageBubble.jsx';
import { VoiceRecorderBar } from './VoiceRecorderBar.jsx';
import { VoiceModeOverlay } from './VoiceModeOverlay.jsx';
import { AssistantAudioPlayer } from './speechUtils.js';
import {
  dismissPaywall,
  extractPaywallPayload,
  showPaywall,
} from '../billing/subscriptionSlice.js';
import { PaywallModal } from '../billing/PaywallModal.jsx';

const SUGGESTED_PROMPTS = [
  {
    title: 'Security & Auth Audit',
    prompt: 'Analyze my authentication code and identify security vulnerabilities.',
  },
  {
    title: 'Full Multi-Agent Code Review',
    prompt: 'Review my backend repository for bugs, security risks, and performance bottlenecks.',
  },
  {
    title: 'Code Generation',
    prompt: 'Generate a production-ready Express rate-limiting middleware using Redis.',
  },
  {
    title: 'Architecture Advice',
    prompt: 'Compare event-driven job queues vs synchronous REST calls for multi-agent AI execution.',
  },
  {
    title: 'తెలుగు / Multilingual Debug',
    prompt: 'నా ప్రాజెక్ట్లో ఉన్న బగ్స్ చెక్ చేయి.',
  },
];

const EMPTY_SUBSCRIPTION = Object.freeze({});

const NAV_ICONS = {
  assistant: Bot,
  overview: LayoutDashboard,
  projects: FolderGit2,
  repositories: GitBranch,
  reviews: ShieldCheck,
  agents: Sparkles,
  builder: Sparkles,
  reports: FileBarChart2,
  settings: Settings,
  billing: CreditCard,
};

export function AssistantPage() {
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const { paywall } = useSelector((state) => state.subscription || EMPTY_SUBSCRIPTION);
  const [conversations, setConversations] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeConversation, setActiveConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [repositories, setRepositories] = useState([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [liveStage, setLiveStage] = useState('');
  const [liveAgents, setLiveAgents] = useState([]);
  const [errorBanner, setErrorBanner] = useState('');

  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [interactionMode, setInteractionMode] = useState('voice'); // text | voice | realtime
  const [preferredLanguage, setPreferredLanguage] = useState('auto'); // auto | en | te | hi
  const [preferredVoice, setPreferredVoice] = useState('alloy');
  const [voiceResponsesEnabled, setVoiceResponsesEnabled] = useState(true);
  const [autoSpeakReplies, setAutoSpeakReplies] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const [audioState, setAudioState] = useState('idle');
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);

  const fileInputRef = useRef(null);
  const bottomRef = useRef(null);
  const abortRef = useRef(null);
  const audioPlayerRef = useRef(new AssistantAudioPlayer());

  const loadConversations = useCallback(async (q = '') => {
    try {
      const res = await listConversationsRequest(q ? { q } : {});
      setConversations(res?.data?.conversations || []);
    } catch {
      // Non-fatal on initial load
    }
  }, []);

  useEffect(() => {
    loadConversations();
    listRepositoriesRequest()
      .then((res) => {
        setRepositories(res?.data?.items || res?.data || []);
      })
      .catch(() => {});

    return () => {
      abortRef.current?.abort();
      audioPlayerRef.current.stop();
    };
  }, [loadConversations]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadConversations(searchQuery);
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery, loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingReply]);

  const handleSelectConversation = async (convId) => {
    setErrorBanner('');
    audioPlayerRef.current.stop();
    setSpeakingMsgId(null);
    setAudioState('idle');
    try {
      const res = await getConversationRequest(convId);
      const conv = res?.data?.conversation;
      setActiveConversation(conv);
      setMessages(res?.data?.messages || []);
      setSelectedRepoId(conv?.repositoryId?._id || conv?.repositoryId || '');
      if (conv?.preferredLanguage) setPreferredLanguage(conv.preferredLanguage);
      if (conv?.preferredVoice) setPreferredVoice(conv.preferredVoice);
      if (conv?.mode === 'text' || conv?.mode === 'voice' || conv?.mode === 'realtime') {
        setInteractionMode(conv.mode);
      }
    } catch (err) {
      setErrorBanner(err?.response?.data?.error?.message || 'Failed to load conversation');
    }
  };

  const handleNewChat = async () => {
    abortRef.current?.abort();
    audioPlayerRef.current.stop();
    setActiveConversation(null);
    setMessages([]);
    setPendingAttachments([]);
    setStreamingReply('');
    setLiveAgents([]);
    setErrorBanner('');
  };

  const handleDeleteConversation = async (e, id) => {
    e.stopPropagation();
    try {
      await deleteConversationRequest(id);
      setConversations((prev) => prev.filter((c) => (c.id || c._id) !== id));
      if ((activeConversation?.id || activeConversation?._id) === id) {
        setActiveConversation(null);
        setMessages([]);
      }
    } catch (err) {
      setErrorBanner(err?.response?.data?.error?.message || 'Unable to delete conversation');
    }
  };

  const handleRenameSubmit = async (e, id) => {
    e.preventDefault();
    if (!renameDraft.trim()) {
      setRenamingId(null);
      return;
    }
    try {
      const res = await updateConversationRequest(id, { title: renameDraft.trim() });
      const updated = res?.data?.conversation;
      setConversations((prev) => prev.map((c) => ((c.id || c._id) === id ? updated : c)));
      if ((activeConversation?.id || activeConversation?._id) === id) {
        setActiveConversation(updated);
      }
    } catch {
      // Ignore transient rename errors
    } finally {
      setRenamingId(null);
    }
  };

  const handleFileUpload = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    setUploadingFiles(true);
    setErrorBanner('');
    try {
      const convId = activeConversation?.id || activeConversation?._id || null;
      const res = await uploadAssistantAttachmentsRequest(files, convId);
      const uploaded = res?.data?.attachments || [];
      setPendingAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setErrorBanner(err?.response?.data?.error?.message || 'File upload failed');
    } finally {
      setUploadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const playAssistantMessageSpeech = async (msg) => {
    if (!voiceResponsesEnabled || !msg?.content) return;
    audioPlayerRef.current.unlock();
    const msgId = msg.id || msg._id;
    setSpeakingMsgId(msgId);
    try {
      await audioPlayerRef.current.speak({
        text: msg.content,
        voice: preferredVoice,
        speed: playbackSpeed,
        language: msg?.structuredOutput?.detectedLanguage || preferredLanguage,
        onStateChange: (s) => setAudioState(s),
      });
    } catch (err) {
      setErrorBanner(err.message || 'Audio playback failed — click Listen to replay.');
      setAudioState('idle');
    }
  };

  const sendMessage = async (
    rawText,
    { inputType = 'text', confirmAction = false } = {}
  ) => {
    const cleanText = String(rawText || '').trim();
    if (!cleanText || isStreaming) return;

    if (voiceResponsesEnabled) {
      audioPlayerRef.current.unlock();
    }

    setErrorBanner('');
    setInputText('');
    setIsStreaming(true);
    setStreamingReply('');
    setLiveStage('Routing intent...');
    setLiveAgents([]);

    const attachmentsSnapshot = [...pendingAttachments];
    setPendingAttachments([]);

    const optimisticUserMsg = {
      id: `temp-user-${Date.now()}`,
      role: 'user',
      content: cleanText,
      inputType: attachmentsSnapshot.length > 0 && inputType === 'text' ? 'attachment' : inputType,
      attachments: attachmentsSnapshot.map((a) => ({
        attachmentId: a.id || a._id,
        filename: a.filename,
        size: a.size,
        fileCount: a.extractedFiles?.length || 1,
      })),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let convId = activeConversation?.id || activeConversation?._id;
      if (!convId) {
        const created = await createConversationRequest({
          repositoryId: selectedRepoId || null,
          mode: inputType === 'voice' ? 'voice' : interactionMode,
          preferredLanguage,
          preferredVoice,
        });
        convId = created?.data?.conversation?.id;
        setActiveConversation(created?.data?.conversation);
      }

      const requestPayload = {
        conversationId: convId,
        message: cleanText,
        inputType,
        attachmentIds: attachmentsSnapshot.map((a) => a.id || a._id),
        repositoryId: selectedRepoId || null,
        confirmAction,
        voiceMode: interactionMode === 'voice' || inputType === 'voice',
        language: preferredLanguage,
      };

      let done = await streamAssistantRequest(requestPayload, {
        signal: controller.signal,
        onEvent: (eventName, payload) => {
          if (eventName === 'session' && payload?.userMessage) {
            setActiveConversation(payload.conversation);
            setMessages((prev) =>
              prev.map((m) => (m.id === optimisticUserMsg.id ? payload.userMessage : m))
            );
          } else if (eventName === 'status') {
            setLiveStage(payload?.detail || payload?.stage || 'Thinking...');
          } else if (eventName === 'agent_activity') {
            setLiveAgents((prev) => [...prev, payload]);
          } else if (eventName === 'delta' && payload?.text) {
            setStreamingReply((prev) => prev + payload.text);
          }
        },
      });

      if (!done?.assistantMessage && !controller.signal.aborted) {
        const fallbackRes = await chatAssistantRequest(requestPayload, { signal: controller.signal });
        done = fallbackRes?.data || null;
      }

      if (done?.assistantMessage) {
        setActiveConversation(done.conversation);
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => m.id !== optimisticUserMsg.id);
          const alreadyHasUser =
            done.userMessage && withoutTemp.some((m) => (m.id || m._id) === (done.userMessage.id || done.userMessage._id));
          return [
            ...withoutTemp,
            ...(done.userMessage && !alreadyHasUser ? [done.userMessage] : []),
            done.assistantMessage,
          ];
        });
        loadConversations(searchQuery);

        if (voiceResponsesEnabled && (autoSpeakReplies || inputType === 'voice')) {
          playAssistantMessageSpeech(done.assistantMessage);
        }
      } else if (!controller.signal.aborted) {
        setErrorBanner('Assistant did not return a response. Please try again.');
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        setErrorBanner('Generation stopped.');
      } else {
        const paywallPayload = extractPaywallPayload(err);
        if (paywallPayload) {
          dispatch(showPaywall(paywallPayload));
          setInputText(cleanText);
          setPendingAttachments(attachmentsSnapshot);
          setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
        }
        setErrorBanner(err.message || 'Assistant failed to respond');
      }
    } finally {
      setIsStreaming(false);
      setStreamingReply('');
      setLiveStage('');
    }
  };

  const handleRegenerate = async () => {
    const convId = activeConversation?.id || activeConversation?._id;
    if (!convId || isStreaming) return;
    setIsStreaming(true);
    setLiveStage('Regenerating response...');
    setErrorBanner('');
    try {
      const res = await regenerateAssistantResponseRequest(convId);
      const data = res?.data;
      if (data?.assistantMessage) {
        setMessages((prev) => {
          const withoutLastAssistant =
            prev[prev.length - 1]?.role === 'assistant' ? prev.slice(0, -1) : prev;
          return [...withoutLastAssistant, data.assistantMessage];
        });
        setActiveConversation(data.conversation);
      }
    } catch (err) {
      const paywallPayload = extractPaywallPayload(err);
      if (paywallPayload) {
        dispatch(showPaywall(paywallPayload));
      }
      setErrorBanner(err?.response?.data?.error?.message || 'Regeneration failed');
    } finally {
      setIsStreaming(false);
      setLiveStage('');
    }
  };

  const handleEditUserMessage = async (messageId, updatedText) => {
    if (!messageId || String(messageId).startsWith('temp-') || isStreaming) return;
    setIsStreaming(true);
    setLiveStage('Re-evaluating edited message...');
    setErrorBanner('');
    try {
      const res = await editAssistantMessageRequest(messageId, updatedText);
      const refreshed = await getConversationRequest(res?.data?.conversation?.id);
      setActiveConversation(refreshed?.data?.conversation);
      setMessages(refreshed?.data?.messages || []);
    } catch (err) {
      setErrorBanner(err?.response?.data?.error?.message || 'Failed to update message');
    } finally {
      setIsStreaming(false);
      setLiveStage('');
    }
  };

  const handleComposerKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(inputText);
    }
  };

  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;

  return (
    <div className="flex h-screen overflow-hidden bg-canvas text-slate-100">
      {/* ZORVEXA Left Sidebar */}
      <aside className="hidden w-72 shrink-0 flex-col border-r border-borderSubtle bg-surface lg:flex">
        <div className="flex h-16 items-center justify-between border-b border-borderSubtle px-4">
          <BrandLogo compact showTagline />
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-accentBlue to-accentCyan px-3 py-2.5 text-xs font-semibold text-slate-950 shadow-lg shadow-accentBlue/20 transition hover:brightness-110"
          >
            <MessageSquarePlus className="h-4 w-4" />
            New Chat
          </button>

          <div className="mt-3 flex items-center gap-2 rounded-xl border border-borderSubtle bg-panel px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search conversations..."
              className="w-full bg-transparent text-xs text-slate-200 placeholder-slate-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-3">
          <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Recent Conversations
          </p>
          <div className="space-y-1">
            {conversations.length === 0 ? (
              <p className="px-2 py-3 text-xs text-slate-500">No conversations yet.</p>
            ) : (
              conversations.map((conv) => {
                const cid = conv.id || conv._id;
                const isActive = (activeConversation?.id || activeConversation?._id) === cid;
                return (
                  <div
                    key={cid}
                    onClick={() => handleSelectConversation(cid)}
                    className={`group flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs transition ${
                      isActive
                        ? 'bg-accentBlue/15 text-white'
                        : 'text-slate-300 hover:bg-panel hover:text-white'
                    }`}
                  >
                    {renamingId === cid ? (
                      <form
                        onSubmit={(e) => handleRenameSubmit(e, cid)}
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-1 items-center gap-1"
                      >
                        <input
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          autoFocus
                          className="w-full rounded border border-accentCyan bg-canvas px-1.5 py-0.5 text-xs text-white focus:outline-none"
                        />
                        <button type="submit" className="text-emerald-400">
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <span className="truncate pr-2 font-medium">{conv.title}</span>
                        <div className="hidden shrink-0 items-center gap-1 group-hover:flex">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingId(cid);
                              setRenameDraft(conv.title || '');
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-canvas hover:text-white"
                            title="Rename"
                          >
                            <Edit2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteConversation(e, cid)}
                            className="rounded p-1 text-slate-400 hover:bg-canvas hover:text-rose-400"
                            title="Delete"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="border-t border-borderSubtle p-3">
          <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            ZORVEXA Workspace
          </p>
          <div className="grid grid-cols-2 gap-1">
            {NAVIGATION_MODULES.filter(
              (m) => m.key !== 'assistant' && (!user?.role || m.allowedRoles.includes(user.role))
            ).map((mod) => {
              const Icon = NAV_ICONS[mod.key] || LayoutDashboard;
              return (
                <NavLink
                  key={mod.key}
                  to={mod.path}
                  className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] text-slate-300 hover:bg-panel hover:text-accentCyan"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{mod.label}</span>
                </NavLink>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Main Conversational Canvas */}
      <main className="flex flex-1 flex-col overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-borderSubtle bg-surface/80 px-5 py-3 backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-accentCyan" />
              <h1 className="text-sm font-semibold text-white">
                {activeConversation?.title || 'ZORVEXA AI Assistant'}
              </h1>
            </div>

            <select
              value={selectedRepoId}
              onChange={(e) => {
                const nextRepo = e.target.value;
                setSelectedRepoId(nextRepo);
                const cid = activeConversation?.id || activeConversation?._id;
                if (cid) {
                  updateConversationRequest(cid, { repositoryId: nextRepo || null }).catch(() => {});
                }
              }}
              aria-label="Target repository context"
              className="max-w-[230px] rounded-lg border border-borderSubtle bg-panel px-2.5 py-1.5 text-xs text-slate-200 focus:border-accentCyan focus:outline-none"
            >
              <option value="">No Repository Selected (General AI)</option>
              {repositories.map((repo) => (
                <option key={repo.id || repo._id} value={repo.id || repo._id}>
                  {repo.fullName} ({repo.defaultBranch || 'main'})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 3 Interaction Modes Switcher */}
            <div className="inline-flex rounded-lg border border-borderSubtle bg-panel p-0.5 text-[11px]">
              {[
                { key: 'text', label: 'Text Chat' },
                { key: 'voice', label: 'Voice Chat' },
                { key: 'realtime', label: 'Real-Time Voice' },
              ].map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => {
                    setInteractionMode(m.key);
                    const cid = activeConversation?.id || activeConversation?._id;
                    if (cid) {
                      updateConversationRequest(cid, { mode: m.key }).catch(() => {});
                    }
                    if (m.key === 'text') {
                      setAutoSpeakReplies(false);
                    } else if (m.key === 'voice') {
                      setVoiceResponsesEnabled(true);
                      setAutoSpeakReplies(true);
                    } else if (m.key === 'realtime') {
                      audioPlayerRef.current.unlock();
                      setVoiceModeOpen(true);
                    }
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    interactionMode === m.key
                      ? 'bg-accentBlue text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <select
              value={preferredLanguage}
              onChange={(e) => {
                const nextLang = e.target.value;
                setPreferredLanguage(nextLang);
                const cid = activeConversation?.id || activeConversation?._id;
                if (cid) {
                  updateConversationRequest(cid, { preferredLanguage: nextLang }).catch(() => {});
                }
              }}
              aria-label="Assistant response language"
              className="rounded-lg border border-borderSubtle bg-panel px-2 py-1.5 text-xs text-slate-200 focus:border-accentCyan focus:outline-none"
            >
              <option value="auto">Lang: Auto</option>
              <option value="en">English</option>
              <option value="te">తెలుగు (Telugu)</option>
              <option value="hi">हिन्दी (Hindi)</option>
            </select>

            <select
              value={preferredVoice}
              onChange={(e) => {
                const nextVoice = e.target.value;
                setPreferredVoice(nextVoice);
                const cid = activeConversation?.id || activeConversation?._id;
                if (cid) {
                  updateConversationRequest(cid, { preferredVoice: nextVoice }).catch(() => {});
                }
              }}
              aria-label="Assistant voice preset"
              className="hidden rounded-lg border border-borderSubtle bg-panel px-2 py-1.5 text-xs text-slate-200 focus:border-accentCyan focus:outline-none sm:block"
            >
              <option value="alloy">Voice: Alloy</option>
              <option value="nova">Voice: Nova</option>
              <option value="echo">Voice: Echo</option>
              <option value="onyx">Voice: Onyx</option>
              <option value="shimmer">Voice: Shimmer</option>
              <option value="fable">Voice: Fable</option>
            </select>

            <button
              type="button"
              onClick={() => {
                const next = !voiceResponsesEnabled;
                setVoiceResponsesEnabled(next);
                if (!next) {
                  audioPlayerRef.current.stop();
                  setAudioState('idle');
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                voiceResponsesEnabled
                  ? 'border-accentCyan/40 bg-accentCyan/10 text-accentCyan'
                  : 'border-borderSubtle bg-panel text-slate-400'
              }`}
              title="Enable or disable AI speech responses"
            >
              {voiceResponsesEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              {voiceResponsesEnabled ? 'Voice On' : 'Voice Off'}
            </button>

            <button
              type="button"
              onClick={() => {
                audioPlayerRef.current.unlock();
                setVoiceModeOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-purple-500/80 to-accentCyan/80 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:brightness-110"
            >
              <Radio className="h-3.5 w-3.5" />
              Voice Conversation Mode
            </button>
          </div>
        </header>

        {/* Scrollable Chat History */}
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          {messages.length === 0 && !isStreaming ? (
            <div className="mx-auto flex max-w-3xl flex-col items-center justify-center py-10 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-accentCyan/40 bg-gradient-to-br from-accentBlue/25 via-accentCyan/15 to-purple-500/25 text-accentCyan shadow-xl">
                <Bot className="h-8 w-8" />
              </div>
              <h2 className="text-2xl font-bold text-white">ZORVEXA AI ASSISTANT</h2>
              <p className="mt-2 max-w-xl text-sm text-slate-400">
                Ask technical questions, speak naturally via voice, attach source files or archives, or trigger scoped
                LangGraph security, bug, and performance agents.
              </p>

              <div className="mt-8 grid w-full gap-3 sm:grid-cols-2">
                {SUGGESTED_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => sendMessage(item.prompt)}
                    className="rounded-2xl border border-borderSubtle bg-surface p-4 text-left transition hover:border-accentCyan/50 hover:bg-panel"
                  >
                    <p className="text-xs font-semibold text-accentCyan">{item.title}</p>
                    <p className="mt-1 text-xs text-slate-300">{item.prompt}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-4xl space-y-5">
              {messages.map((msg) => {
                const mid = msg.id || msg._id;
                return (
                  <MessageBubble
                    key={mid}
                    message={msg}
                    isLastAssistant={mid === lastAssistantId}
                    voiceResponsesEnabled={voiceResponsesEnabled}
                    activeAudioState={speakingMsgId === mid ? audioState : 'idle'}
                    playbackSpeed={playbackSpeed}
                    onPlaySpeech={playAssistantMessageSpeech}
                    onPauseSpeech={() => {
                      audioPlayerRef.current.pause();
                      setAudioState('paused');
                    }}
                    onResumeSpeech={() => {
                      audioPlayerRef.current.resume();
                      setAudioState('playing');
                    }}
                    onStopSpeech={() => {
                      audioPlayerRef.current.stop();
                      setAudioState('idle');
                    }}
                    onChangeSpeed={(rate) => {
                      setPlaybackSpeed(rate);
                      audioPlayerRef.current.setRate(rate);
                    }}
                    onRegenerate={handleRegenerate}
                    onEditUserMessage={handleEditUserMessage}
                    onConfirmAction={() =>
                      sendMessage('Confirm and execute the previous repository action.', {
                        confirmAction: true,
                      })
                    }
                    isBusy={isStreaming}
                  />
                );
              })}

              {isStreaming && (
                <div className="flex gap-3">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accentCyan/40 bg-accentBlue/20 text-accentCyan">
                    <Loader2 className="h-4 w-4 animate-spin" />
                  </div>
                  <div className="w-full max-w-3xl rounded-2xl border border-accentCyan/35 bg-surface/90 px-4 py-3 text-sm">
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-accentCyan">
                      <span className="font-semibold">{liveStage || 'Thinking...'}</span>
                      {liveAgents.map((ag, idx) => (
                        <span
                          key={idx}
                          className="rounded-md bg-panel px-2 py-0.5 text-[10px] text-slate-300"
                        >
                          {ag.agent}: {ag.detail}
                        </span>
                      ))}
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-slate-200">
                      {streamingReply || 'Orchestrating response...'}
                      <span className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-accentCyan align-middle" />
                    </p>
                  </div>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* Bottom Input Area */}
        <footer className="border-t border-borderSubtle bg-surface/90 px-4 py-3 sm:px-8">
          <div className="mx-auto max-w-4xl space-y-2.5">
            {errorBanner && (
              <div className="flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <span>{errorBanner}</span>
                <button type="button" onClick={() => setErrorBanner('')} className="text-rose-300 hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {pendingAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {pendingAttachments.map((att) => {
                  const aid = att.id || att._id;
                  return (
                    <span
                      key={aid}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-accentCyan/40 bg-panel px-2.5 py-1 text-xs text-slate-200"
                    >
                      <Paperclip className="h-3 w-3 text-accentCyan" />
                      {att.filename}
                      <span className="text-[10px] text-slate-400">
                        ({att.extractedFiles?.length || 1} file(s))
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) => prev.filter((item) => (item.id || item._id) !== aid))
                        }
                        className="text-slate-400 hover:text-rose-400"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col gap-2 rounded-2xl border border-borderSubtle bg-panel/90 p-2.5 shadow-lg">
              <div className="flex items-end gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".js,.jsx,.mjs,.cjs,.ts,.tsx,.py,.json,.md,.markdown,.pdf,.zip"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files)}
                />
                <button
                  type="button"
                  disabled={uploadingFiles || isStreaming}
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach .js, .ts, .py, .json, .md, .pdf, or .zip"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-canvas text-slate-300 hover:border-accentCyan/50 hover:text-accentCyan disabled:opacity-40"
                >
                  {uploadingFiles ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
                </button>

                <textarea
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  rows={2}
                  placeholder="Ask ZORVEXA AI anything, request a multi-agent security review, or attach files... (Enter to send, Shift+Enter newline)"
                  className="max-h-40 flex-1 resize-none bg-transparent py-2 text-sm text-white placeholder-slate-500 focus:outline-none"
                />

                <VoiceRecorderBar
                  disabled={isStreaming}
                  selectedLanguage={preferredLanguage}
                  onLanguageChange={(nextLang) => setPreferredLanguage(nextLang)}
                  onUseInInput={(text) => setInputText((prev) => (prev ? `${prev} ${text}` : text))}
                  onSendTranscript={(text) => sendMessage(text, { inputType: 'voice' })}
                />

                <button
                  type="button"
                  onClick={() => {
                    audioPlayerRef.current.unlock();
                    setVoiceModeOpen(true);
                  }}
                  title="Open Real-Time Voice Conversation Mode"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-purple-500/40 bg-purple-500/15 text-purple-300 hover:bg-purple-500/25"
                >
                  <Radio className="h-4 w-4" />
                </button>

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-500"
                  >
                    <Square className="h-3.5 w-3.5" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!inputText.trim() && pendingAttachments.length === 0}
                    onClick={() => sendMessage(inputText || 'Analyze the attached files.')}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-accentBlue to-accentCyan px-4 text-xs font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                )}
              </div>
            </div>
          </div>
        </footer>
      </main>

      <VoiceModeOverlay
        isOpen={voiceModeOpen}
        conversationId={activeConversation?.id || activeConversation?._id || null}
        repositoryId={selectedRepoId || null}
        language={preferredLanguage}
        voice={preferredVoice}
        onClose={() => setVoiceModeOpen(false)}
        onConversationUpdate={(done) => {
          if (done?.conversation) setActiveConversation(done.conversation);
          if (done?.userMessage && done?.assistantMessage) {
            setMessages((prev) => [...prev, done.userMessage, done.assistantMessage]);
          }
          loadConversations(searchQuery);
        }}
      />

      <PaywallModal paywall={paywall} onClose={() => dispatch(dismissPaywall())} />
    </div>
  );
}
