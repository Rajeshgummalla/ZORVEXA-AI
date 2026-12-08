import { synthesizeSpeechRequest } from '../../services/apiClient.js';

export function detectCodeExtension(lang = '') {
  const clean = lang.toLowerCase().trim();
  const map = {
    js: 'js',
    javascript: 'js',
    jsx: 'jsx',
    ts: 'ts',
    typescript: 'ts',
    tsx: 'tsx',
    py: 'py',
    python: 'py',
    json: 'json',
    md: 'md',
    markdown: 'md',
    html: 'html',
    css: 'css',
    sh: 'sh',
    bash: 'sh',
    sql: 'sql',
    yaml: 'yml',
    yml: 'yml',
  };
  return map[clean] || 'txt';
}

export function stripMarkdownForSpeech(raw = '') {
  return String(raw)
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/[`*_#>~\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 3500);
}

/**
 * Lightweight, XSS-safe token highlighter returning React descriptor segments.
 */
export function tokenizeCodeLine(line) {
  const tokenRegex =
    /(\/\/.*$|#.*$|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|`(?:\\.|[^`])*`|\b(?:const|let|var|function|return|async|await|import|export|from|default|class|extends|if|else|for|while|try|catch|finally|throw|new|def|elif|with|as|pass|raise|yield|lambda|None|True|False|true|false|null|undefined)\b|\b\d+(?:\.\d+)?\b)/g;

  const segments = [];
  let lastIndex = 0;
  let match = tokenRegex.exec(line);

  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: line.slice(lastIndex, match.index), type: 'plain' });
    }
    const token = match[0];
    let type = 'keyword';
    if (token.startsWith('//') || token.startsWith('#')) type = 'comment';
    else if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) type = 'string';
    else if (/^\d/.test(token)) type = 'number';

    segments.push({ text: token, type });
    lastIndex = match.index + token.length;
    match = tokenRegex.exec(line);
  }

  if (lastIndex < line.length) {
    segments.push({ text: line.slice(lastIndex), type: 'plain' });
  }
  return segments;
}

/**
 * Manage backend MP3 audio playback with Web Speech API fallback,
 * speed adjustments, pause/resume, stop, and instant interruption support.
 */
export function unlockBrowserAudio() {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  try {
    const primer = new Audio(
      'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'
    );
    primer.volume = 0.01;
    const p = primer.play();
    if (p && typeof p.then === 'function') {
      p.catch(() => {});
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  } catch {
    // Ignore on headless environments
  }
}

export class AssistantAudioPlayer {
  constructor() {
    this.audioEl = null;
    this.objectUrl = null;
    this.utterance = null;
    this.currentMode = 'none';
    this.cancelled = false;
    this.unlocked = false;
  }

  /**
   * Call synchronously inside any click/submit gesture so Chrome/Edge permit
   * delayed audio playback after streaming finishes without racing main playback.
   */
  unlock() {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    try {
      if (!this.unlocked) {
        const primer = new Audio(
          'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'
        );
        primer.volume = 0.01;
        const p = primer.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            this.unlocked = true;
          }).catch(() => {});
        }
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.getVoices();
      }
    } catch {
      // Ignore unlock failures on headless environments
    }
  }

  stop() {
    this.cancelled = true;
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch {
        // Ignore cleanup errors
      }
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speech errors
      }
    }
    this.utterance = null;
    this.currentMode = 'none';
  }

  pause() {
    if (this.currentMode === 'audio_blob' && this.audioEl) {
      this.audioEl.pause();
    } else if (this.currentMode === 'browser_synthesis' && window.speechSynthesis) {
      window.speechSynthesis.pause();
    }
  }

  resume() {
    if (this.currentMode === 'audio_blob' && this.audioEl) {
      this.audioEl.play().catch(() => {});
    } else if (this.currentMode === 'browser_synthesis' && window.speechSynthesis) {
      window.speechSynthesis.resume();
    }
  }

  setRate(rate) {
    if (this.currentMode === 'audio_blob' && this.audioEl) {
      this.audioEl.playbackRate = rate;
    }
  }

  _detectSpeechLang(text, preferred = 'auto') {
    if (preferred === 'te' || /[\u0C00-\u0C7F]/.test(text)) return 'te-IN';
    if (preferred === 'hi' || /[\u0900-\u097F]/.test(text)) return 'hi-IN';
    return 'en-US';
  }

  _speakWithBrowser(text, speed, onStateChange, language = 'auto') {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      onStateChange?.('error');
      return Promise.reject(new Error('Speech synthesis is unavailable in this browser'));
    }

    this.currentMode = 'browser_synthesis';
    const speakText = stripMarkdownForSpeech(text);
    const targetBcp = this._detectSpeechLang(speakText, language);
    return new Promise((resolve, reject) => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancel errors
      }

      // Brief delay avoids Chrome dropping utterances scheduled right after .cancel()
      setTimeout(() => {
        if (this.cancelled) {
          resolve();
          return;
        }
        const utt = new SpeechSynthesisUtterance(speakText);
        utt.lang = targetBcp;
        const voices = window.speechSynthesis.getVoices?.() || [];
        const langPrefix = targetBcp.slice(0, 2).toLowerCase();
        const matchingVoice =
          voices.find((v) => v.lang?.toLowerCase().startsWith(langPrefix)) ||
          voices.find((v) => /^en/i.test(v.lang)) ||
          voices[0];
        if (matchingVoice) utt.voice = matchingVoice;
        utt.rate = speed;
        this.utterance = utt;

        utt.onstart = () => onStateChange?.('playing');
        utt.onpause = () => {
          if (!this.cancelled) onStateChange?.('paused');
        };
        utt.onresume = () => onStateChange?.('playing');
        utt.onend = () => {
          if (!this.cancelled) onStateChange?.('idle');
          resolve();
        };
        utt.onerror = (ev) => {
          if (this.cancelled || ev.error === 'interrupted' || ev.error === 'canceled') {
            resolve();
            return;
          }
          onStateChange?.('error');
          reject(new Error(`Speech synthesis failed (${ev.error || 'unknown'})`));
        };
        window.speechSynthesis.speak(utt);
      }, 60);
    });
  }

  async speak({ text, voice = 'alloy', speed = 1.0, language = 'auto', onStateChange, onAudioElement }) {
    this.stop();
    this.cancelled = false;
    onStateChange?.('loading');

    try {
      const result = await synthesizeSpeechRequest({ text, voice, speed, language });
      if (this.cancelled) return;

      if (result.mode === 'audio_blob' && result.blob) {
        this.currentMode = 'audio_blob';
        this.objectUrl = URL.createObjectURL(result.blob);
        const audio = new Audio(this.objectUrl);
        audio.playbackRate = speed;
        this.audioEl = audio;
        onAudioElement?.(audio);

        try {
          await new Promise((resolve, reject) => {
            audio.onplay = () => onStateChange?.('playing');
            audio.onpause = () => {
              if (!audio.ended && !this.cancelled) onStateChange?.('paused');
            };
            audio.onended = () => {
              onStateChange?.('idle');
              resolve();
            };
            audio.onerror = () => reject(new Error('Audio playback failed'));
            audio.play().catch(reject);
          });
          return;
        } catch {
          if (this.cancelled) return;
          return await this._speakWithBrowser(text, speed, onStateChange, language);
        }
      }

      return await this._speakWithBrowser(result.text || text, speed, onStateChange, language);
    } catch (err) {
      if (!this.cancelled) {
        try {
          return await this._speakWithBrowser(text, speed, onStateChange, language);
        } catch {
          onStateChange?.('error');
          throw err;
        }
      }
      throw err;
    }
  }
}
