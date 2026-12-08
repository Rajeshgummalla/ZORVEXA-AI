import { useCallback, useEffect, useRef, useState } from 'react';
import { VOICE_STATES } from '@devcrew/shared-types';
import {
  AlertTriangle,
  Bot,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Send,
  Sparkles,
  Square,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  chatAssistantRequest,
  createRealtimeSessionRequest,
  executeAssistantToolRequest,
  manageVoiceSessionRequest,
  streamAssistantRequest,
  transcribeAudioRequest,
} from '../../services/apiClient.js';
import { AssistantAudioPlayer } from './speechUtils.js';
import { PcmWavRecorder } from './pcmRecorder.js';

const STATE_BADGE_MAP = {
  [VOICE_STATES.IDLE]: { label: 'IDLE', color: 'border-slate-600 bg-slate-800 text-slate-300' },
  [VOICE_STATES.LISTENING]: { label: 'LISTENING', color: 'border-accentCyan/50 bg-accentCyan/15 text-accentCyan' },
  [VOICE_STATES.TRANSCRIBING]: { label: 'TRANSCRIBING', color: 'border-blue-400/50 bg-blue-500/15 text-blue-300' },
  [VOICE_STATES.THINKING]: { label: 'THINKING', color: 'border-purple-400/50 bg-purple-500/15 text-purple-300' },
  [VOICE_STATES.EXECUTING_AGENTS]: { label: 'EXECUTING_AGENTS', color: 'border-amber-400/50 bg-amber-500/15 text-amber-300' },
  [VOICE_STATES.SPEAKING]: { label: 'SPEAKING', color: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300' },
  [VOICE_STATES.ERROR]: { label: 'ERROR', color: 'border-rose-500/50 bg-rose-500/15 text-rose-300' },
};

export function VoiceModeOverlay({
  isOpen,
  conversationId,
  repositoryId,
  language = 'auto',
  voice = 'alloy',
  onClose,
  onConversationUpdate,
}) {
  const [voiceState, setVoiceState] = useState(VOICE_STATES.IDLE);
  const [transportMode, setTransportMode] = useState('voice_vad_fallback');
  const [muted, setMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [audioWarning, setAudioWarning] = useState('');
  const [transcriptFeed, setTranscriptFeed] = useState([]);
  const [fallbackInput, setFallbackInput] = useState('');
  const [activeAgents, setActiveAgents] = useState([]);
  const [streamingVoicePreview, setStreamingVoicePreview] = useState('');
  const [voiceDetected, setVoiceDetected] = useState(false);
  const [bars, setBars] = useState(() => Array(28).fill(8));

  // Keep latest props in refs so updating conversationId never resets or kills active audio!
  const convIdRef = useRef(conversationId);
  const repoIdRef = useRef(repositoryId);
  const langRef = useRef(language);
  const voiceRef = useRef(voice);
  const onUpdateRef = useRef(onConversationUpdate);

  useEffect(() => {
    convIdRef.current = conversationId;
  }, [conversationId]);
  useEffect(() => {
    repoIdRef.current = repositoryId;
  }, [repositoryId]);
  useEffect(() => {
    langRef.current = language;
  }, [language]);
  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);
  useEffect(() => {
    onUpdateRef.current = onConversationUpdate;
  }, [onConversationUpdate]);

  const sessionIdRef = useRef(null);
  const recorderRef = useRef(new PcmWavRecorder());
  const abortControllerRef = useRef(null);
  const audioPlayerRef = useRef(new AssistantAudioPlayer());
  const isMountedRef = useRef(false);
  const mutedRef = useRef(false);
  const voiceStateRef = useRef(VOICE_STATES.IDLE);
  const startListeningRef = useRef(null);
  const finalizingTurnRef = useRef(false);

  const pcRef = useRef(null);
  const dcRef = useRef(null);
  const rtcStreamRef = useRef(null);
  const rtcAudioElRef = useRef(null);
  const transportModeRef = useRef('voice_vad_fallback');

  const setSyncedState = (next) => {
    voiceStateRef.current = next;
    setVoiceState(next);
  };

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const stopWebRtcSession = useCallback(() => {
    if (dcRef.current) {
      try {
        dcRef.current.close();
      } catch {
        // Ignore close error
      }
      dcRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // Ignore close error
      }
      pcRef.current = null;
    }
    if (rtcStreamRef.current) {
      rtcStreamRef.current.getTracks().forEach((t) => t.stop());
      rtcStreamRef.current = null;
    }
    if (rtcAudioElRef.current) {
      try {
        rtcAudioElRef.current.pause();
        rtcAudioElRef.current.srcObject = null;
      } catch {
        // Ignore audio cleanup
      }
      rtcAudioElRef.current = null;
    }
  }, []);

  const stopRecordingHardware = useCallback((extractBlob = false) => {
    return recorderRef.current.stop(extractBlob);
  }, []);

  const cleanupAll = useCallback(async () => {
    stopWebRtcSession();
    stopRecordingHardware(false);
    abortControllerRef.current?.abort();
    audioPlayerRef.current.stop();
    if (sessionIdRef.current) {
      try {
        await manageVoiceSessionRequest({
          action: 'end',
          sessionId: sessionIdRef.current,
        });
      } catch {
        // Ignore end errors on unmount
      }
      sessionIdRef.current = null;
    }
    setSyncedState(VOICE_STATES.IDLE);
  }, [stopRecordingHardware, stopWebRtcSession]);

  const speakAssistantReply = useCallback(async (text) => {
    if (!text || !isMountedRef.current) return;
    setAudioWarning('');
    setSyncedState(VOICE_STATES.SPEAKING);
    try {
      await audioPlayerRef.current.speak({
        text,
        voice: voiceRef.current,
        speed: 1.04,
        language: langRef.current,
        onStateChange: (s) => {
          if (!isMountedRef.current) return;
          if (s === 'playing') setSyncedState(VOICE_STATES.SPEAKING);
        },
      });
    } catch (err) {
      setAudioWarning(
        `Tap Play Voice on the message if browser blocked playback (${err?.message || 'blocked'}).`
      );
    }
  }, []);

  const processUserTextTurn = useCallback(
    async (spokenText) => {
      if (!spokenText || !isMountedRef.current) return;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setErrorMsg('');
      setSyncedState(VOICE_STATES.THINKING);
      setActiveAgents([]);
      setStreamingVoicePreview('');
      setAudioWarning('');
      setTranscriptFeed((prev) => [...prev, { role: 'user', text: spokenText }]);

      if (sessionIdRef.current) {
        manageVoiceSessionRequest({
          action: 'start_turn',
          sessionId: sessionIdRef.current,
        }).catch(() => {});
      }

      let assistantText = '';
      try {
        const reqBody = {
          conversationId: convIdRef.current || undefined,
          message: spokenText,
          inputType: 'voice',
          repositoryId: repoIdRef.current || null,
          voiceMode: true,
          language: langRef.current,
        };

        let done = await streamAssistantRequest(reqBody, {
          signal: controller.signal,
          onEvent: (evName, payload) => {
            if (!isMountedRef.current) return;
            if (evName === 'session' && payload?.conversation?.id) {
              convIdRef.current = payload.conversation.id;
            } else if (evName === 'status') {
              if (payload?.stage === 'executing_agents') {
                setSyncedState(VOICE_STATES.EXECUTING_AGENTS);
              } else if (payload?.stage === 'thinking') {
                setSyncedState(VOICE_STATES.THINKING);
              }
            } else if (evName === 'agent_activity' && payload?.agent) {
              setActiveAgents((prev) =>
                prev.includes(payload.agent) ? prev : [...prev, payload.agent]
              );
            } else if (evName === 'delta' && payload?.text) {
              setStreamingVoicePreview((prev) => prev + payload.text);
            }
          },
        });

        if (!done?.assistantMessage && !controller.signal.aborted) {
          const fallbackRes = await chatAssistantRequest(reqBody, { signal: controller.signal });
          done = fallbackRes?.data || null;
        }

        if (controller.signal.aborted || !isMountedRef.current) return;

        setStreamingVoicePreview('');
        if (done?.conversation?.id) {
          convIdRef.current = done.conversation.id;
        }
        assistantText = done?.assistantMessage?.content || '';
        if (done) {
          onUpdateRef.current?.(done);
        }

        if (!assistantText) {
          setSyncedState(VOICE_STATES.IDLE);
          return;
        }

        setTranscriptFeed((prev) => [...prev, { role: 'assistant', text: assistantText }]);
        await speakAssistantReply(assistantText);

        if (sessionIdRef.current) {
          manageVoiceSessionRequest({
            action: 'complete_turn',
            sessionId: sessionIdRef.current,
          }).catch(() => {});
        }

        if (isMountedRef.current && !controller.signal.aborted && transportModeRef.current !== 'webrtc_realtime') {
          if (!mutedRef.current && typeof startListeningRef.current === 'function') {
            await startListeningRef.current();
          } else {
            setSyncedState(VOICE_STATES.IDLE);
          }
        }
      } catch (err) {
        setStreamingVoicePreview('');
        if (err.name === 'AbortError') return;
        setErrorMsg(err.message || 'Voice conversation request failed');
        setSyncedState(VOICE_STATES.ERROR);
      }
    },
    [speakAssistantReply]
  );

  const startWebRtcRealtime = useCallback(
    async (rtSession) => {
      if (typeof RTCPeerConnection === 'undefined' || !navigator?.mediaDevices?.getUserMedia) {
        return false;
      }

      try {
        const pc = new RTCPeerConnection();
        pcRef.current = pc;

        const audioEl = new Audio();
        audioEl.autoplay = true;
        rtcAudioElRef.current = audioEl;
        pc.ontrack = (ev) => {
          audioEl.srcObject = ev.streams[0];
          audioEl.play().catch(() => {});
        };

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        rtcStreamRef.current = stream;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const dc = pc.createDataChannel('oai-events');
        dcRef.current = dc;

        dc.onmessage = async (event) => {
          if (!isMountedRef.current) return;
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === 'input_audio_buffer.speech_started') {
              setVoiceDetected(true);
              setSyncedState(VOICE_STATES.LISTENING);
            } else if (msg.type === 'conversation.item.input_audio_transcription.completed' && msg.transcript) {
              setTranscriptFeed((prev) => [...prev, { role: 'user', text: msg.transcript.trim() }]);
              setSyncedState(VOICE_STATES.THINKING);
            } else if (msg.type === 'response.audio_transcript.delta' && msg.delta) {
              setSyncedState(VOICE_STATES.SPEAKING);
              setStreamingVoicePreview((prev) => prev + msg.delta);
            } else if (msg.type === 'response.audio_transcript.done' && msg.transcript) {
              setStreamingVoicePreview('');
              setTranscriptFeed((prev) => [...prev, { role: 'assistant', text: msg.transcript.trim() }]);
            } else if (msg.type === 'response.done') {
              setStreamingVoicePreview('');
              setSyncedState(VOICE_STATES.LISTENING);
            } else if (msg.type === 'response.function_call_arguments.done') {
              setSyncedState(VOICE_STATES.EXECUTING_AGENTS);
              setActiveAgents([msg.name]);
              try {
                const parsedArgs = msg.arguments ? JSON.parse(msg.arguments) : {};
                const toolRes = await executeAssistantToolRequest({
                  toolName: msg.name,
                  arguments: parsedArgs,
                  conversationId: convIdRef.current || null,
                  repositoryId: repoIdRef.current || null,
                  language: langRef.current,
                });
                const payload = toolRes?.data || toolRes;
                dc.send(
                  JSON.stringify({
                    type: 'conversation.item.create',
                    item: {
                      type: 'function_call_output',
                      call_id: msg.call_id,
                      output: JSON.stringify(payload),
                    },
                  })
                );
                dc.send(JSON.stringify({ type: 'response.create' }));
              } catch (toolErr) {
                dc.send(
                  JSON.stringify({
                    type: 'conversation.item.create',
                    item: {
                      type: 'function_call_output',
                      call_id: msg.call_id,
                      output: JSON.stringify({ error: toolErr.message }),
                    },
                  })
                );
                dc.send(JSON.stringify({ type: 'response.create' }));
              }
            }
          } catch {
            // Ignore non-JSON frames
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        const sdpRes = await fetch(
          `${rtSession.webrtc_url}?model=${encodeURIComponent(rtSession.model)}`,
          {
            method: 'POST',
            body: offer.sdp,
            headers: {
              Authorization: `Bearer ${rtSession.client_secret}`,
              'Content-Type': 'application/sdp',
            },
          }
        );

        if (!sdpRes.ok) {
          throw new Error(`WebRTC SDP negotiation failed (${sdpRes.status})`);
        }

        const answerSdp = await sdpRes.text();
        await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });

        transportModeRef.current = 'webrtc_realtime';
        setTransportMode('webrtc_realtime');
        setSyncedState(VOICE_STATES.LISTENING);
        return true;
      } catch (err) {
        stopWebRtcSession();
        setAudioWarning(`WebRTC fallback activated: ${err.message}`);
        return false;
      }
    },
    [stopWebRtcSession]
  );

  const finalizeListeningTurn = useCallback(async () => {
    if (finalizingTurnRef.current || voiceStateRef.current !== VOICE_STATES.LISTENING) return;
    finalizingTurnRef.current = true;

    const { blob, peakRms } = stopRecordingHardware(true);
    setBars(Array(28).fill(8));

    if (!isMountedRef.current) {
      finalizingTurnRef.current = false;
      return;
    }

    if (!blob || blob.size < 256 || peakRms < 0.0002) {
      setAudioWarning('No audio captured — tap "Tap to Speak" or type your message below.');
      setSyncedState(VOICE_STATES.IDLE);
      finalizingTurnRef.current = false;
      return;
    }

    setSyncedState(VOICE_STATES.TRANSCRIBING);
    try {
      const res = await transcribeAudioRequest(blob, 'voice-turn.wav', langRef.current);
      const text = res?.data?.text?.trim() || '';

      if (!text) {
        setAudioWarning('Did not catch clear words — tap "Tap to Speak" and speak clearly.');
        setSyncedState(VOICE_STATES.IDLE);
        finalizingTurnRef.current = false;
        return;
      }

      finalizingTurnRef.current = false;
      await processUserTextTurn(text);
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err.message || 'Transcription failed';
      if (msg.toLowerCase().includes('no speech')) {
        setAudioWarning('No speech detected — tap "Tap to Speak" or type your question below.');
        setSyncedState(VOICE_STATES.IDLE);
      } else {
        setErrorMsg(msg);
        setSyncedState(VOICE_STATES.ERROR);
      }
      finalizingTurnRef.current = false;
    }
  }, [processUserTextTurn, stopRecordingHardware]);

  const startListeningTurn = useCallback(async () => {
    setErrorMsg('');
    setAudioWarning('');
    setActiveAgents([]);
    setStreamingVoicePreview('');
    setVoiceDetected(false);
    finalizingTurnRef.current = false;
    audioPlayerRef.current.stop();
    abortControllerRef.current?.abort();

    if (!navigator?.mediaDevices?.getUserMedia || (!window.AudioContext && !window.webkitAudioContext)) {
      setErrorMsg('Microphone capture unavailable in this browser. Type below — ZORVEXA answers aloud.');
      setSyncedState(VOICE_STATES.ERROR);
      return;
    }

    try {
      await recorderRef.current.start({
        autoStopOnSilence: true,
        onSilenceTimeout: () => {
          finalizeListeningTurn();
        },
        onLevel: ({ rms, freqBins, voiceDetected: detected }) => {
          if (voiceStateRef.current !== VOICE_STATES.LISTENING) return;
          if (detected) setVoiceDetected(true);
          const levelBoost = Math.min(54, Math.round(rms * 900));
          const nextBars = Array.from({ length: 28 }, (_, i) => {
            const val = mutedRef.current ? 4 : freqBins[i % freqBins.length] || 0;
            return Math.max(6, Math.max(levelBoost, Math.round((val / 255) * 58)));
          });
          setBars(nextBars);
        },
      });

      setSyncedState(VOICE_STATES.LISTENING);
    } catch (err) {
      stopRecordingHardware(false);
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg('Microphone permission denied. Enable mic permission or type below.');
      } else {
        setErrorMsg(`Microphone error: ${err.message || 'Unavailable'}`);
      }
      setSyncedState(VOICE_STATES.ERROR);
    }
  }, [finalizeListeningTurn, stopRecordingHardware]);

  useEffect(() => {
    startListeningRef.current = startListeningTurn;
  }, [startListeningTurn]);

  // Lifecycle runs ONLY on modal open/close!
  useEffect(() => {
    if (!isOpen) {
      isMountedRef.current = false;
      cleanupAll();
      return undefined;
    }
    audioPlayerRef.current.unlock();
    isMountedRef.current = true;
    setTranscriptFeed([]);
    setErrorMsg('');
    setAudioWarning('');

    (async () => {
      manageVoiceSessionRequest({
        action: 'start',
        conversationId: convIdRef.current || null,
        language: langRef.current,
        voice: voiceRef.current,
      })
        .then((res) => {
          sessionIdRef.current = res?.data?.session?.sessionId || null;
        })
        .catch(() => {});

      try {
        const rtRes = await createRealtimeSessionRequest({
          conversationId: convIdRef.current || null,
          repositoryId: repoIdRef.current || null,
          language: langRef.current,
          voice: voiceRef.current,
        });
        const rt = rtRes?.data?.realtime;
        if (rt?.mode === 'webrtc_realtime' && rt.client_secret) {
          const ok = await startWebRtcRealtime(rt);
          if (ok) return;
        }
      } catch {
        // Non-fatal: fall through to live Web Audio VAD loop
      }

      transportModeRef.current = 'voice_vad_fallback';
      setTransportMode('voice_vad_fallback');
      await startListeningTurn();
    })();

    return () => {
      isMountedRef.current = false;
      cleanupAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (
      voiceState !== VOICE_STATES.SPEAKING &&
      voiceState !== VOICE_STATES.THINKING &&
      voiceState !== VOICE_STATES.EXECUTING_AGENTS
    ) {
      return undefined;
    }
    const id = setInterval(() => {
      setBars(
        Array.from({ length: 28 }, (_, i) =>
          10 +
          Math.round(
            Math.abs(Math.sin(Date.now() / 180 + i * 0.4)) *
              (voiceState === VOICE_STATES.SPEAKING ? 44 : 22)
          )
        )
      );
    }, 90);
    return () => clearInterval(id);
  }, [voiceState]);

  const handleInterruptAndSpeak = async () => {
    audioPlayerRef.current.unlock();
    if (transportModeRef.current === 'webrtc_realtime' && dcRef.current?.readyState === 'open') {
      try {
        dcRef.current.send(JSON.stringify({ type: 'response.cancel' }));
        setSyncedState(VOICE_STATES.LISTENING);
      } catch {
        // Ignore data channel cancel error
      }
      return;
    }

    audioPlayerRef.current.stop();
    abortControllerRef.current?.abort();
    if (sessionIdRef.current) {
      manageVoiceSessionRequest({
        action: 'interrupt',
        sessionId: sessionIdRef.current,
      }).catch(() => {});
    }
    await startListeningTurn();
  };

  const handleFinishSpeaking = () => {
    audioPlayerRef.current.unlock();
    finalizeListeningTurn();
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    recorderRef.current.setMuted(next);
    if (rtcStreamRef.current) {
      rtcStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
    if (sessionIdRef.current) {
      manageVoiceSessionRequest({
        action: 'update',
        sessionId: sessionIdRef.current,
        muted: next,
      }).catch(() => {});
    }
  };

  const handleFallbackSubmit = async (e) => {
    e.preventDefault();
    const text = fallbackInput.trim();
    if (!text) return;
    audioPlayerRef.current.unlock();
    setFallbackInput('');

    if (transportModeRef.current === 'webrtc_realtime' && dcRef.current?.readyState === 'open') {
      setTranscriptFeed((prev) => [...prev, { role: 'user', text }]);
      dcRef.current.send(
        JSON.stringify({
          type: 'conversation.item.create',
          item: {
            type: 'message',
            role: 'user',
            content: [{ type: 'input_text', text }],
          },
        })
      );
      dcRef.current.send(JSON.stringify({ type: 'response.create' }));
      return;
    }

    stopRecordingHardware(false);
    await processUserTextTurn(text);
  };

  if (!isOpen) return null;

  const badge = STATE_BADGE_MAP[voiceState] || STATE_BADGE_MAP[VOICE_STATES.IDLE];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/95 p-4 backdrop-blur-md">
      <div className="flex h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-borderSubtle bg-surface shadow-2xl shadow-black/60">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderSubtle px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-accentBlue/30 to-purple-500/30 text-accentCyan">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">ZORVEXA Real-Time Voice Mode</h2>
              <p className="text-xs text-slate-400">
                Lang: <span className="font-mono text-accentCyan">{language}</span> · Voice:{' '}
                <span className="font-mono text-purple-300">{voice}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-accentBlue/30 bg-accentBlue/10 px-2.5 py-1 text-[10px] font-semibold text-accentBlue">
              <Zap className="h-3 w-3" />
              {transportMode === 'webrtc_realtime' ? 'WEBRTC REALTIME' : 'VOICE VAD LIVE'}
            </span>
            <span className={`rounded-full border px-3 py-1 font-mono text-[11px] font-semibold ${badge.color}`}>
              {badge.label}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center border-b border-borderSubtle/80 bg-[#070B14] px-6 py-7">
          <div className="relative flex h-24 items-center justify-center gap-1.5">
            {bars.map((height, idx) => (
              <div
                key={idx}
                className={`w-1.5 rounded-full transition-all duration-75 ${
                  voiceState === VOICE_STATES.SPEAKING
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]'
                    : voiceState === VOICE_STATES.EXECUTING_AGENTS
                    ? 'bg-amber-400'
                    : voiceState === VOICE_STATES.ERROR
                    ? 'bg-rose-500'
                    : 'bg-gradient-to-t from-accentBlue to-accentCyan'
                }`}
                style={{ height: `${height}px` }}
              />
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
            {voiceState === VOICE_STATES.IDLE && (
              <span>Ready — tap &quot;Tap to Speak&quot; or type your question below.</span>
            )}
            {voiceState === VOICE_STATES.LISTENING && (
              <span className={voiceDetected ? 'font-medium text-accentCyan' : ''}>
                {muted
                  ? 'Microphone muted — unmute to speak'
                  : voiceDetected
                  ? 'Voice detected — pause ~1s to auto-send to ZORVEXA AI...'
                  : 'Listening for your voice... speak naturally in English, Telugu, or Hindi'}
              </span>
            )}
            {voiceState === VOICE_STATES.TRANSCRIBING && (
              <span className="flex items-center gap-1.5 text-blue-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Transcribing your speech...
              </span>
            )}
            {voiceState === VOICE_STATES.THINKING && (
              <span className="flex items-center gap-1.5 text-purple-300">
                <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                ZORVEXA AI is generating response...
              </span>
            )}
            {voiceState === VOICE_STATES.EXECUTING_AGENTS && (
              <span className="flex items-center gap-1.5 text-amber-300">
                <Bot className="h-3.5 w-3.5 animate-bounce" />
                Executing LangGraph tool/agents: {activeAgents.join(', ') || 'Supervisor'}
              </span>
            )}
            {voiceState === VOICE_STATES.SPEAKING && (
              <span className="flex items-center gap-1.5 text-emerald-300">
                <Volume2 className="h-3.5 w-3.5 animate-pulse" />
                Speaking voice answer aloud — tap Interrupt &amp; Speak anytime
              </span>
            )}
            {voiceState === VOICE_STATES.ERROR && (
              <span className="flex items-center gap-1.5 text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                {errorMsg}
              </span>
            )}
          </div>

          {audioWarning && <p className="mt-2 text-[11px] text-amber-300">{audioWarning}</p>}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
          {transcriptFeed.length === 0 && !streamingVoicePreview ? (
            <p className="py-10 text-center text-xs text-slate-500">
              Speak naturally in English, Telugu (తెలుగు), or Hindi (हिन्दी) — ZORVEXA routes LangGraph agents and answers aloud.
            </p>
          ) : (
            <>
              {transcriptFeed.map((item, idx) => (
                <div
                  key={idx}
                  className={`rounded-2xl border px-4 py-2.5 text-xs leading-relaxed ${
                    item.role === 'user'
                      ? 'ml-12 border-accentBlue/30 bg-accentBlue/10 text-slate-100'
                      : 'mr-12 border-borderSubtle bg-panel text-slate-200'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      {item.role === 'user' ? 'You' : 'ZORVEXA AI Voice Reply'}
                    </span>
                    {item.role === 'assistant' && transportMode !== 'webrtc_realtime' && (
                      <button
                        type="button"
                        onClick={() => {
                          audioPlayerRef.current.unlock();
                          speakAssistantReply(item.text);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <Volume2 className="h-3 w-3" />
                        Play Voice
                      </button>
                    )}
                  </div>
                  {item.text}
                </div>
              ))}
              {streamingVoicePreview && (
                <div className="mr-12 rounded-2xl border border-purple-500/30 bg-panel/80 px-4 py-2.5 text-xs text-slate-200">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-purple-300">
                    ZORVEXA AI Streaming...
                  </span>
                  {streamingVoicePreview}
                </div>
              )}
            </>
          )}
        </div>

        <div className="space-y-3 border-t border-borderSubtle bg-panel/70 px-6 py-4">
          <div className="flex flex-wrap items-center justify-center gap-3">
            {voiceState === VOICE_STATES.LISTENING && transportMode !== 'webrtc_realtime' ? (
              <button
                type="button"
                onClick={handleFinishSpeaking}
                className="inline-flex items-center gap-2 rounded-xl bg-accentBlue px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                <Square className="h-3.5 w-3.5" />
                Finish &amp; Get Voice Reply
              </button>
            ) : voiceState === VOICE_STATES.SPEAKING ||
              voiceState === VOICE_STATES.THINKING ||
              voiceState === VOICE_STATES.EXECUTING_AGENTS ? (
              <button
                type="button"
                onClick={handleInterruptAndSpeak}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                <Mic className="h-3.5 w-3.5" />
                Interrupt &amp; Speak
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  audioPlayerRef.current.unlock();
                  startListeningTurn();
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-accentCyan px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                <Mic className="h-3.5 w-3.5" />
                Tap to Speak
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleMute}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                muted
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                  : 'border-borderSubtle bg-surface text-slate-300 hover:text-white'
              }`}
            >
              {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              {muted ? 'Unmute' : 'Mute'}
            </button>

            <button
              type="button"
              onClick={async () => {
                await cleanupAll();
                onClose?.();
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-600/20 px-4 py-2.5 text-xs font-semibold text-rose-200 hover:bg-rose-600/35"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              End Voice Session
            </button>
          </div>

          <form onSubmit={handleFallbackSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={fallbackInput}
              onChange={(e) => setFallbackInput(e.target.value)}
              placeholder="Or type here (English / తెలుగు / हिन्दी) — ZORVEXA replies aloud..."
              className="flex-1 rounded-xl border border-borderSubtle bg-canvas px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-accentCyan focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-xl border border-borderSubtle bg-surface px-3 py-2 text-xs font-semibold text-slate-200 hover:border-accentCyan/50 hover:text-accentCyan"
            >
              <Send className="h-3.5 w-3.5" />
              Ask
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
