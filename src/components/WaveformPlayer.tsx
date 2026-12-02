import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, Square, Repeat, Volume2, VolumeX, Globe, User, SkipBack, SkipForward } from 'lucide-react';
import { audioService } from '../services/audio-service';
import { AudioJob, FormatItem } from '../types';

interface WaveformPlayerProps {
  currentJob: AudioJob | null;
  activeFormat: FormatItem | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playbackRate: number;
  isLooping: boolean;
}

export const WaveformPlayer: React.FC<WaveformPlayerProps> = ({
  currentJob,
  activeFormat,
  isPlaying,
  currentTime,
  duration,
  volume,
  playbackRate,
  isLooping,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const [loopStart, setLoopStart] = useState<number | null>(null);
  const [loopEnd, setLoopEnd] = useState<number | null>(null);

  // Reset A-B markers whenever a new conversion is loaded
  useEffect(() => {
    setLoopStart(null);
    setLoopEnd(null);
    audioService.setLoopRange(null);
  }, [currentJob?.jobId]);

  // Keyboard shortcuts (ignored while typing in a field)
  useEffect(() => {
    if (!currentJob) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space' && tag !== 'BUTTON') {
        e.preventDefault();
        audioService.togglePlayPause();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        audioService.skip(e.shiftKey ? 10 : 5);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        audioService.skip(e.shiftKey ? -10 : -5);
      } else if (e.key.toLowerCase() === 'm') {
        audioService.setVolume(audioService.volume > 0 ? 0 : 1);
      } else if (e.key.toLowerCase() === 'l') {
        audioService.toggleLoop();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentJob]);

  const markLoopStart = () => {
    const t = audioService.currentTime;
    setLoopStart(t);
    if (loopEnd !== null && loopEnd <= t) setLoopEnd(null);
    audioService.setLoopRange(null);
  };

  const markLoopEnd = () => {
    const t = audioService.currentTime;
    if (loopStart === null || t <= loopStart) return;
    setLoopEnd(t);
    audioService.setLoopRange({ start: loopStart, end: t });
  };

  const clearLoop = () => {
    setLoopStart(null);
    setLoopEnd(null);
    audioService.setLoopRange(null);
  };

  const formatTime = (secs: number) => {
    if (isNaN(secs)) return '0:00';
    const mins = Math.floor(secs / 60);
    const remaining = Math.floor(secs % 60);
    return `${mins}:${remaining < 10 ? '0' : ''}${remaining}`;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let startTime = performance.now();

    const render = (now: number) => {
      const analyser = audioService.getAnalyser();
      const width = canvas.width;
      const height = canvas.height;

      // Read theme colors from computed styles
      const computed = getComputedStyle(canvas);
      const bgInput = computed.getPropertyValue('--bg-input').trim() || '#0d1217';
      const waveGrad1 = computed.getPropertyValue('--wave-gradient-1').trim() || '#6366f1';
      const waveGrad2 = computed.getPropertyValue('--wave-gradient-2').trim() || '#a5b4fc';
      const borderColor = computed.getPropertyValue('--border-color').trim() || '#263238';

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = bgInput;
      ctx.fillRect(0, 0, width, height);

      let hasAnalyserAudio = false;
      let dataArray: Uint8Array | null = null;
      let bufferLength = 64;

      if (analyser && isPlaying) {
        bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);
        (analyser as any).getByteFrequencyData(dataArray);
        for (let i = 0; i < bufferLength; i++) {
          if (dataArray[i] > 0) {
            hasAnalyserAudio = true;
            break;
          }
        }
      }

      if (isPlaying && hasAnalyserAudio && dataArray) {
        const barWidth = (width / bufferLength) * 2.2;
        let x = 0;

        for (let i = 0; i < bufferLength; i++) {
          const barHeight = (dataArray[i] / 255) * (height * 0.85);

          const gradient = ctx.createLinearGradient(0, height, 0, height - barHeight);
          gradient.addColorStop(0, waveGrad1);
          gradient.addColorStop(1, waveGrad2);

          ctx.fillStyle = gradient;
          ctx.fillRect(x, height - barHeight, barWidth - 1, barHeight);

          x += barWidth;
        }
      } else if (isPlaying) {
        // Dynamic voice synthesis rhythm animation
        const elapsed = (now - startTime) * 0.004;
        const barCount = 52;
        const barWidth = width / barCount;

        for (let i = 0; i < barCount; i++) {
          const formant1 = Math.sin(elapsed * 2.5 + i * 0.22);
          const formant2 = Math.cos(elapsed * 1.8 + i * 0.35);
          const vocalMod = (Math.sin(elapsed * 1.2) * 0.3 + 0.7);
          const bellCurve = Math.sin((i / barCount) * Math.PI);
          const barHeight = Math.max(
            5,
            bellCurve * (height * 0.75) * (0.35 + 0.35 * formant1 + 0.3 * formant2) * vocalMod
          );

          const gradient = ctx.createLinearGradient(0, height, 0, height - barHeight);
          gradient.addColorStop(0, waveGrad1);
          gradient.addColorStop(1, waveGrad2);

          ctx.fillStyle = gradient;
          ctx.fillRect(i * barWidth + 1.5, (height - barHeight) / 2, barWidth - 3, barHeight);
        }
      } else {
        // Idle calm waveform preview
        const barCount = 52;
        const barWidth = width / barCount;
        for (let i = 0; i < barCount; i++) {
          const bellCurve = Math.sin((i / barCount) * Math.PI);
          const pseudoHeight = bellCurve * (height * 0.36) + 4;
          ctx.fillStyle = borderColor;
          ctx.fillRect(i * barWidth + 1.5, (height - pseudoHeight) / 2, barWidth - 3, pseudoHeight);
        }
      }

      animationFrameRef.current = requestAnimationFrame(render);
    };

    animationFrameRef.current = requestAnimationFrame(render);

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [isPlaying]);

  if (!currentJob || !activeFormat) {
    return (
      <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 text-center transition-colors">
        <p className="text-xs text-[var(--text-muted)]">
          Enter text above and click Convert to generate and preview speech audio across all formats.
        </p>
      </div>
    );
  }

  const genderLabel = currentJob.gender === 'female' ? 'Female 👩' : 'Male 👨';

  return (
    <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-xl transition-colors">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
              Audio Player:
            </span>
            <span className="text-xs font-mono font-medium text-[var(--accent-primary)] bg-[var(--accent-subtle)] px-2 py-0.5 rounded border border-[var(--border-color)]">
              {activeFormat.fileName}
            </span>
            {/* Language & Gender indicator */}
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] bg-[var(--bg-input)] px-2 py-0.5 rounded border border-[var(--border-color)]">
              <Globe className="h-3 w-3 text-[var(--accent-primary)]" />
              <span>{currentJob.languageName || currentJob.language.toUpperCase()}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] bg-[var(--bg-input)] px-2 py-0.5 rounded border border-[var(--border-color)]">
              <User className="h-3 w-3 text-[var(--accent-primary)]" />
              <span>{genderLabel}</span>
            </span>
            {/* Playback Source Toggle Button */}
            <button
              type="button"
              onClick={() => audioService.togglePlaybackEngine()}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded border border-[var(--border-color)] bg-[var(--bg-input)] hover:border-[var(--accent-primary)] text-[var(--text-primary)] transition-colors cursor-pointer"
              title="Toggle between exact downloadable audio stream and browser native speech synthesis"
            >
              {audioService.playbackEngine === 'audioStream' ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
                  <span>Audio Stream (Exact Download)</span>
                </>
              ) : (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-pulse"></span>
                  <span>Browser Speech API (OS Voice)</span>
                </>
              )}
            </button>
          </div>
          {audioService.formatFallbackNotice && (
            <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded mt-1.5 inline-block">
              ⚠️ {audioService.formatFallbackNotice}
            </p>
          )}
          <p className="text-[11px] text-[var(--text-muted)] mt-1">
            Codec: <span className="text-[var(--text-primary)] font-mono">{activeFormat.codec}</span> · MIME: <span className="font-mono">{activeFormat.mimeType}</span>
          </p>
        </div>

        <div className="text-right">
          <span className="text-xs font-mono tabular-nums text-[var(--text-primary)] font-semibold">
            {formatTime(currentTime)} / {formatTime(duration || currentJob.durationSeconds)}
          </span>
          <div className="text-[10px] text-[var(--accent-primary)] mt-0.5">
            {currentJob.synthesizer} ({currentJob.voice})
          </div>
        </div>
      </div>

      {/* Waveform Canvas */}
      <div className="relative overflow-hidden rounded-lg border border-[var(--border-color)]">
        <canvas
          ref={canvasRef}
          width={700}
          height={80}
          className="h-20 w-full block"
        />

        {/* Scrubber */}
        <input
          type="range"
          min={0}
          max={duration || currentJob.durationSeconds || 10}
          step={0.05}
          value={currentTime}
          onChange={(e) => audioService.seek(parseFloat(e.target.value))}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          aria-label="Audio scrubber"
        />
      </div>

      {/* Playback Controls */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        {/* Play / Pause / Stop */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => audioService.skip(-10)}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-input)] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
            aria-label="Back 10 seconds"
            title="Back 10 seconds (Shift+← also works)"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => audioService.togglePlayPause()}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-primary)] hover:brightness-110 text-white shadow-md shadow-[var(--accent-primary)]/30 transition-all active:scale-95 cursor-pointer"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => audioService.skip(10)}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-input)] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
            aria-label="Forward 10 seconds"
            title="Forward 10 seconds (Shift+→ also works)"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => audioService.stop()}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-input)] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
            aria-label="Stop"
          >
            <Square className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => audioService.toggleLoop()}
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
              isLooping
                ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                : 'border-[var(--border-color)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
            title="Loop playback"
          >
            <Repeat className="h-3.5 w-3.5" />
            <span>Loop Audio</span>
          </button>
        </div>

        {/* Speed Controls */}
        <div className="flex items-center gap-1 bg-[var(--bg-input)] p-1 rounded-lg border border-[var(--border-color)]">
          <span className="text-[11px] text-[var(--text-muted)] px-1.5 font-medium">Speed:</span>
          {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5].map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => audioService.setPlaybackRate(rate)}
              className={`rounded px-2 py-0.5 text-xs font-mono font-medium transition-colors cursor-pointer ${
                playbackRate === rate
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {rate}x
            </button>
          ))}
        </div>

        {/* Volume Slider */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => audioService.setVolume(volume > 0 ? 0 : 1)}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => audioService.setVolume(parseFloat(e.target.value))}
            className="h-1.5 w-20 cursor-pointer appearance-none rounded-lg bg-[var(--border-color)] accent-[var(--accent-primary)]"
            aria-label="Volume slider"
          />
        </div>
      </div>

      {/* A-B loop */}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
        <span className="font-medium">Loop section:</span>
        <button
          type="button"
          onClick={markLoopStart}
          className="rounded-md border border-[var(--border-color)] bg-[var(--bg-input)] px-2 py-1 font-mono text-[var(--text-primary)] hover:border-[var(--accent-primary)] cursor-pointer"
          title="Set the loop start at the current position"
        >
          Set A {loopStart !== null ? `(${formatTime(loopStart)})` : ''}
        </button>
        <button
          type="button"
          onClick={markLoopEnd}
          disabled={loopStart === null}
          className="rounded-md border border-[var(--border-color)] bg-[var(--bg-input)] px-2 py-1 font-mono text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
          title="Set the loop end at the current position"
        >
          Set B {loopEnd !== null ? `(${formatTime(loopEnd)})` : ''}
        </button>
        {(loopStart !== null || loopEnd !== null) && (
          <button
            type="button"
            onClick={clearLoop}
            className="rounded-md px-2 py-1 font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            Clear
          </button>
        )}
        <span className="ml-auto hidden sm:inline">
          Keys: Space play · ←/→ ±5s (Shift ±10s) · M mute · L loop
        </span>
      </div>
    </div>
  );
};
