import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, Mic, RefreshCw, Send, Square, X } from 'lucide-react';
import { transcribeAudioRequest } from '../../services/apiClient.js';
import { PcmWavRecorder } from './pcmRecorder.js';
import { unlockBrowserAudio } from './speechUtils.js';

const LANGUAGE_OPTIONS = [
  { code: 'auto', label: 'Auto Detect' },
  { code: 'en', label: 'English' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
];

export function VoiceRecorderBar({ onSendTranscript, onUseInInput, selectedLanguage = 'auto', onLanguageChange, disabled }) {
  const [status, setStatus] = useState('idle'); // idle | recording | transcribing | preview | error
  const [errorMsg, setErrorMsg] = useState('');
  const [transcript, setTranscript] = useState('');
  const [language, setLanguage] = useState(selectedLanguage);
  const [autoSendVoice, setAutoSendVoice] = useState(true);
  const [voiceDetected, setVoiceDetected] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);

  const recorderRef = useRef(new PcmWavRecorder());
  const lastBlobRef = useRef(null);
  const timerRef = useRef(null);
  const autoStopRef = useRef(null);
  const stoppingRef = useRef(false);

  const cleanupMedia = () => {
    clearInterval(timerRef.current);
    recorderRef.current.stop(false);
    setAudioLevel(0);
  };

  useEffect(() => {
    setLanguage(selectedLanguage);
  }, [selectedLanguage]);

  useEffect(() => cleanupMedia, []);

  const runTranscription = async (blob, peakRms = 1) => {
    if (!blob || blob.size < 256 || peakRms < 0.0002) {
      setStatus('error');
      setErrorMsg('No audio detected from microphone. Check mic input & retry.');
      return;
    }

    setStatus('transcribing');
    setErrorMsg('');
    try {
      const res = await transcribeAudioRequest(blob, 'voice-message.wav', language);
      const text = res?.data?.text?.trim();
      if (!text) {
        setStatus('error');
        setErrorMsg('No speech detected in recording. Please speak clearly and retry.');
        return;
      }
      if (autoSendVoice) {
        setStatus('idle');
        setTranscript('');
        onSendTranscript?.(text);
        return;
      }
      setTranscript(text);
      setStatus('preview');
    } catch (err) {
      const apiErr = err?.response?.data?.error?.message || err.message || 'Transcription failed';
      setStatus('error');
      setErrorMsg(
        apiErr.toLowerCase().includes('no speech')
          ? 'No speech detected. Retry or check your microphone.'
          : `Transcription failed: ${apiErr}`
      );
    }
  };

  const startRecording = async () => {
    unlockBrowserAudio();
    setErrorMsg('');
    setTranscript('');
    setElapsedSec(0);
    setVoiceDetected(false);
    stoppingRef.current = false;
    lastBlobRef.current = null;

    if (!navigator?.mediaDevices?.getUserMedia || (!window.AudioContext && !window.webkitAudioContext)) {
      setStatus('error');
      setErrorMsg('Microphone unavailable in this browser or context (requires HTTPS or localhost).');
      return;
    }

    try {
      await recorderRef.current.start({
        autoStopOnSilence: true,
        onSilenceTimeout: () => {
          autoStopRef.current?.();
        },
        onLevel: ({ rms, voiceDetected: detected }) => {
          setAudioLevel(Math.min(100, Math.round(rms * 650)));
          if (detected) setVoiceDetected(true);
        },
      });

      setStatus('recording');
      timerRef.current = setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);
    } catch (err) {
      cleanupMedia();
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg('Permission denied: please enable microphone access in your browser.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg('Microphone unavailable: no audio input device detected.');
      } else {
        setErrorMsg(`Recording failed: ${err.message || 'Unable to access microphone'}`);
      }
      setStatus('error');
    }
  };

  const stopRecording = async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    unlockBrowserAudio();
    clearInterval(timerRef.current);
    const { blob, peakRms } = recorderRef.current.stop(true);
    setAudioLevel(0);
    setVoiceDetected(false);
    lastBlobRef.current = blob;
    await runTranscription(blob, peakRms);
    stoppingRef.current = false;
  };

  autoStopRef.current = stopRecording;

  const cancelRecording = () => {
    cleanupMedia();
    setTranscript('');
    setErrorMsg('');
    setStatus('idle');
  };

  if (status === 'idle') {
    return (
      <div className="flex items-center gap-1">
        <select
          value={language}
          onChange={(e) => {
            setLanguage(e.target.value);
            onLanguageChange?.(e.target.value);
          }}
          aria-label="Speech language"
          className="hidden rounded-lg border border-borderSubtle bg-canvas px-1.5 py-2 text-[11px] text-slate-400 focus:outline-none sm:block"
        >
          {LANGUAGE_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code}>
              {opt.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={disabled}
          onClick={startRecording}
          title="Speak message — automatically asks AI and plays voice reply"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-borderSubtle bg-panel text-slate-300 transition hover:border-accentCyan/50 hover:text-accentCyan disabled:opacity-40"
        >
          <Mic className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="w-full rounded-xl border border-borderSubtle bg-panel/95 p-3 text-xs">
      {status === 'recording' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className={`h-2.5 w-2.5 animate-pulse rounded-full ${voiceDetected ? 'bg-emerald-400' : 'bg-rose-500'}`} />
            <span className="font-semibold text-white">
              {voiceDetected ? `Voice detected — auto-sending on pause (${elapsedSec}s)` : `Listening for voice... (${elapsedSec}s)`}
            </span>
            <div className="flex h-5 items-center gap-0.5">
              {[18, 34, 52, 70, 46, 28, 60].map((factor, idx) => (
                <span
                  key={idx}
                  className="w-1 rounded-full bg-accentCyan transition-all duration-75"
                  style={{ height: `${Math.max(4, Math.min(20, (audioLevel * factor) / 90))}px` }}
                />
              ))}
            </div>
            <label className="ml-2 flex cursor-pointer items-center gap-1 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={autoSendVoice}
                onChange={(e) => setAutoSendVoice(e.target.checked)}
                className="accent-cyan-400"
              />
              Auto-send & Speak Reply
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cancelRecording}
              className="inline-flex items-center gap-1 rounded-lg border border-borderSubtle px-2.5 py-1.5 text-slate-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500"
            >
              <Square className="h-3 w-3" />
              {autoSendVoice ? 'Send & Speak Answer' : 'Stop & Preview'}
            </button>
          </div>
        </div>
      )}

      {status === 'transcribing' && (
        <div className="flex items-center gap-2 text-accentCyan">
          <Loader2 className="h-4 w-4 animate-spin" />
          Transcribing voice and sending to ZORVEXA AI...
        </div>
      )}

      {status === 'error' && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-rose-300">
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <div className="flex items-center gap-2">
            {lastBlobRef.current && (
              <button
                type="button"
                onClick={() => runTranscription(lastBlobRef.current, 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 px-2.5 py-1 text-rose-200 hover:bg-rose-500/20"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setStatus('idle');
              }}
              className="rounded-lg border border-borderSubtle px-2.5 py-1 text-slate-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {status === 'preview' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-semibold text-accentCyan">Transcription Preview (Edit before sending)</span>
            <button type="button" onClick={cancelRecording} className="text-slate-400 hover:text-white">
              Discard
            </button>
          </div>
          <textarea
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-borderSubtle bg-canvas p-2 text-sm text-white focus:border-accentCyan focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                onUseInInput?.(transcript);
                setStatus('idle');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-borderSubtle px-3 py-1.5 text-slate-300 hover:text-white"
            >
              <Check className="h-3.5 w-3.5" />
              Insert into Box
            </button>
            <button
              type="button"
              onClick={() => {
                const clean = transcript.trim();
                if (!clean) return;
                onSendTranscript?.(clean);
                setStatus('idle');
                setTranscript('');
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-accentBlue px-3 py-1.5 font-semibold text-white hover:bg-blue-500"
            >
              <Send className="h-3.5 w-3.5" />
              Send Voice Message
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
