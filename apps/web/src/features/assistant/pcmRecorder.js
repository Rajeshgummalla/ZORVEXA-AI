/**
 * Pure Web Audio API 16kHz Mono PCM WAV recorder with adaptive gain normalization
 * and ambient-calibrated voice activity detection.
 */
export function encodeWavFromFloat32(samples, inputSampleRate = 48000, targetSampleRate = 16000) {
  let resampled = samples;
  if (inputSampleRate !== targetSampleRate && inputSampleRate > targetSampleRate) {
    const ratio = inputSampleRate / targetSampleRate;
    const newLength = Math.max(1, Math.round(samples.length / ratio));
    resampled = new Float32Array(newLength);
    for (let i = 0; i < newLength; i += 1) {
      const idx = Math.min(samples.length - 1, Math.floor(i * ratio));
      resampled[i] = samples[idx];
    }
  }

  // Gentle gain boost for quiet laptop microphones without blasting background fan noise
  let peak = 0;
  for (let i = 0; i < resampled.length; i += 1) {
    const abs = Math.abs(resampled[i]);
    if (abs > peak) peak = abs;
  }
  const gain = peak > 0.002 && peak < 0.5 ? Math.min(6, 0.5 / peak) : 1;

  const buffer = new ArrayBuffer(44 + resampled.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + resampled.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, resampled.length * 2, true);

  let offset = 44;
  for (let i = 0; i < resampled.length; i += 1) {
    const s = Math.max(-1, Math.min(1, resampled[i] * gain));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([view], { type: 'audio/wav' });
}

export class PcmWavRecorder {
  constructor() {
    this.stream = null;
    this.audioCtx = null;
    this.source = null;
    this.processor = null;
    this.analyser = null;
    this.chunks = [];
    this.sampleRate = 16000;
    this.peakRms = 0;
    this.recording = false;
  }

  async start({ onLevel, onSilenceTimeout, autoStopOnSilence = false } = {}) {
    this.stop(false);
    this.chunks = [];
    this.peakRms = 0;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.stream = stream;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    this.audioCtx = ctx;
    this.sampleRate = ctx.sampleRate || 48000;

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    const processor = ctx.createScriptProcessor(4096, 1, 1);

    const zeroGain = ctx.createGain();
    zeroGain.gain.value = 0;

    source.connect(analyser);
    source.connect(processor);
    processor.connect(zeroGain);
    zeroGain.connect(ctx.destination);

    this.source = source;
    this.analyser = analyser;
    this.processor = processor;
    this.recording = true;

    let hadSpeech = false;
    let consecutiveSpeechFrames = 0;
    let silenceSince = null;
    let noiseFloor = 0.002;
    let silenceTriggered = false;
    const startedAt = Date.now();
    const freqBins = new Uint8Array(analyser.frequencyBinCount);

    processor.onaudioprocess = (ev) => {
      if (!this.recording) return;
      const input = ev.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(input));

      let sum = 0;
      for (let i = 0; i < input.length; i += 1) {
        sum += input[i] * input[i];
      }
      const rms = Math.sqrt(sum / input.length);
      if (rms > this.peakRms) {
        this.peakRms = rms;
      }

      // Skip first 150ms button-click transient; update bounded ambient noise floor on quiet frames
      const elapsed = Date.now() - startedAt;
      if (elapsed > 150 && rms < Math.max(0.012, noiseFloor * 1.8)) {
        noiseFloor = Math.max(0.0008, Math.min(0.012, noiseFloor * 0.9 + rms * 0.1));
      }

      const speechThreshold = Math.max(0.005, noiseFloor * 2.2);
      if (elapsed > 150 && rms > speechThreshold) {
        consecutiveSpeechFrames += 1;
        if (consecutiveSpeechFrames >= 2) {
          hadSpeech = true;
        }
        silenceSince = null;
      } else {
        consecutiveSpeechFrames = 0;
        if (autoStopOnSilence && hadSpeech && !silenceTriggered && elapsed > 800) {
          if (!silenceSince) silenceSince = Date.now();
          if (Date.now() - silenceSince > 1100) {
            silenceTriggered = true;
            onSilenceTimeout?.();
          }
        }
      }

      analyser.getByteFrequencyData(freqBins);
      onLevel?.({ rms, freqBins, voiceDetected: hadSpeech });
    };
  }

  setMuted(muted) {
    if (this.stream) {
      this.stream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
    }
  }

  stop(returnBlob = true) {
    this.recording = false;
    const sampleRate = this.sampleRate;
    const chunks = this.chunks;
    const peakRms = this.peakRms;

    if (this.processor) {
      try {
        this.processor.disconnect();
        this.processor.onaudioprocess = null;
      } catch {
        // Ignore disconnect error
      }
      this.processor = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.chunks = [];

    if (!returnBlob || chunks.length === 0) {
      return { blob: null, peakRms };
    }

    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const blob = encodeWavFromFloat32(merged, sampleRate, 16000);
    return { blob, peakRms };
  }
}
