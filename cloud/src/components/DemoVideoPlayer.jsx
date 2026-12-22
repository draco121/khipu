import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';

const DURATION = 24;

const CHAPTERS = [
  { id: 'problem', time: 0.1, end: 4.5, label: '1. The Problem', timeLabel: '0:00' },
  { id: 'claude', time: 4.6, end: 11.0, label: '2. Fix Once in Claude', timeLabel: '0:05' },
  { id: 'cursor', time: 11.1, end: 17.0, label: '3. Switch to Cursor', timeLabel: '0:11' },
  { id: 'sync', time: 17.1, end: 24.0, label: '4. Private Sync', timeLabel: '0:17' },
];

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export default function DemoVideoPlayer() {
  const videoRef = useRef(null);
  const wrapRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(DURATION);

  useEffect(() => {
    const video = videoRef.current;
    const container = wrapRef.current;
    if (!video || !container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      },
      { threshold: 0.35 }
    );

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }

  function replay() {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    video.play().catch(() => {});
  }

  function seekTo(sec) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = sec;
    setCurrentTime(sec);
    if (video.paused) {
      video.play().catch(() => {});
    }
  }

  function handleFullscreen() {
    const video = videoRef.current;
    if (!video) return;
    if (video.requestFullscreen) {
      video.requestFullscreen().catch(() => {});
    } else if (video.webkitEnterFullscreen) {
      video.webkitEnterFullscreen();
    }
  }

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const activeChapter =
    CHAPTERS.find((c) => currentTime >= c.time - 0.15 && currentTime < c.end) || CHAPTERS[0];

  return (
    <section id="demo" className="sales-section" aria-label="Product demo video" ref={wrapRef}>
      <div className="sales-section-head">
        <h2>Watch Khipu in action (24 seconds).</h2>
        <p>
          See how fixing one bug in Claude carries automatically into Cursor and syncs privately
          across your laptops without writing a single note.
        </p>
      </div>

      <div className="surface demo-player">
        <div className="demo-viewport" onClick={togglePlay}>
          <video
            ref={videoRef}
            className="demo-video"
            src="/demo/khipu-demo.mp4"
            poster="/demo/khipu-demo-poster.png"
            muted
            loop
            playsInline
            preload="metadata"
            aria-label="24-second product demo showing Khipu sharing memory between Claude, Cursor, and multiple laptops"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(e) => {
              if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
                setDuration(e.currentTarget.duration);
              }
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          />

          {!playing && (
            <button
              type="button"
              className="demo-play-overlay"
              aria-label="Play product demo video"
              onClick={(e) => {
                e.stopPropagation();
                togglePlay();
              }}
            >
              <Play size={26} strokeWidth={2} fill="currentColor" aria-hidden="true" />
              <span>Play 24s demo</span>
            </button>
          )}
        </div>

        <div className="demo-controls">
          <div className="demo-controls-left">
            <button
              type="button"
              className="btn btn--sm"
              aria-label={playing ? 'Pause demo video' : 'Play demo video'}
              onClick={togglePlay}
            >
              {playing ? (
                <>
                  <Pause size={13} strokeWidth={1.8} aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play size={13} strokeWidth={1.8} aria-hidden="true" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              className="btn btn--sm"
              aria-label="Replay demo from start"
              onClick={replay}
            >
              <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Replay</span>
            </button>

            <span className="measured-sm muted demo-time">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>

          <div className="demo-scrubber-wrap">
            <input
              type="range"
              className="demo-scrubber"
              aria-label="Seek demo timeline"
              min={0}
              max={duration}
              step={0.1}
              value={Math.min(duration, currentTime)}
              style={{ '--demo-progress': `${progressPct.toFixed(2)}%` }}
              onChange={(e) => seekTo(Number(e.target.value))}
            />
          </div>

          <div className="demo-controls-right">
            <button
              type="button"
              className="btn btn--sm"
              aria-label="Open video fullscreen"
              onClick={handleFullscreen}
            >
              <Maximize2 size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Fullscreen</span>
            </button>
            <a
              className="btn btn--sm"
              href="/demo/khipu-demo.mp4"
              download="khipu-demo.mp4"
            >
              <Download size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>MP4</span>
            </a>
          </div>
        </div>

        <div className="demo-chapters" role="group" aria-label="Jump to demo chapter">
          {CHAPTERS.map((ch) => {
            const isActive = activeChapter.id === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                className={`demo-chapter-btn ${isActive ? 'is-active' : ''}`}
                aria-pressed={isActive}
                onClick={() => seekTo(ch.time)}
              >
                <span className="measured-sm muted">{ch.timeLabel}</span>
                <span>{ch.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
