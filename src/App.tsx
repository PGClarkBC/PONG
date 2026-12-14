import { useCallback, useEffect, useRef, useState } from 'react';
import { PongAudio } from './pong/audio';
import {
  DEMO_DURATION_MS,
  PongSimulation,
  type PongSnapshot,
} from './pong/engine';
import { COURT_HEIGHT, COURT_WIDTH, renderPongFrame } from './pong/renderer';

function formatCountdown(ms: number): string {
  const totalSec = Math.ceil(Math.max(0, ms) / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface HudState {
  status: PongSnapshot['status'];
  remainingMs: number;
  leftScore: number;
  rightScore: number;
  leftMatchWins: number;
  rightMatchWins: number;
  matchNumber: number;
  currentRally: number;
  longestRally: number;
  totalRallies: number;
}

const INITIAL_HUD: HudState = {
  status: 'RUNNING',
  remainingMs: DEMO_DURATION_MS,
  leftScore: 0,
  rightScore: 0,
  leftMatchWins: 0,
  rightMatchWins: 0,
  matchNumber: 1,
  currentRally: 0,
  longestRally: 0,
  totalRallies: 0,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<PongAudio | null>(null);
  const simRef = useRef<PongSimulation | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const lastHudSyncRef = useRef<number>(0);

  const [hud, setHud] = useState<HudState>(INITIAL_HUD);
  const [soundOn, setSoundOn] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadNote, setDownloadNote] = useState<string | null>(null);

  const syncHudFromSnapshot = useCallback((snap: PongSnapshot) => {
    setHud({
      status: snap.status,
      remainingMs: snap.remainingMs,
      leftScore: snap.leftScore,
      rightScore: snap.rightScore,
      leftMatchWins: snap.leftMatchWins,
      rightMatchWins: snap.rightMatchWins,
      matchNumber: snap.matchNumber,
      currentRally: snap.currentRally,
      longestRally: snap.longestRally,
      totalRallies: snap.totalRallies,
    });
  }, []);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastFrameRef.current = null;
  }, []);

  const startLoop = useCallback(() => {
    stopLoop();
    const sim = simRef.current;
    const canvas = canvasRef.current;
    if (!sim || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const tick = (timestamp: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = timestamp;
      }
      const dtMs = timestamp - lastFrameRef.current;
      lastFrameRef.current = timestamp;

      const snapshot = sim.step(dtMs);
      renderPongFrame(ctx, snapshot);

      // Update React HUD smoothly ~5 times per second or immediately on state change
      if (
        snapshot.status === 'EXITED' ||
        timestamp - lastHudSyncRef.current >= 180
      ) {
        lastHudSyncRef.current = timestamp;
        syncHudFromSnapshot(snapshot);
      }

      if (snapshot.status === 'EXITED') {
        rafRef.current = null;
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    // Draw initial frame immediately and begin automated playback
    const initial = sim.getSnapshot();
    renderPongFrame(ctx, initial);
    syncHudFromSnapshot(initial);
    rafRef.current = requestAnimationFrame(tick);
  }, [stopLoop, syncHudFromSnapshot]);

  useEffect(() => {
    const audio = new PongAudio();
    const sim = new PongSimulation(audio);
    audioRef.current = audio;
    simRef.current = sim;

    startLoop();

    return () => {
      stopLoop();
      audio.dispose();
    };
  }, [startLoop, stopLoop]);

  const handleToggleSound = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const next = audio.toggle();
    setSoundOn(next);
  };

  const handleRestart = () => {
    const sim = simRef.current;
    if (!sim) return;
    sim.reset();
    lastHudSyncRef.current = 0;
    startLoop();
  };

  const handleDownloadStandalone = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadNote(null);
    try {
      const response = await fetch('/pong-1972-demo.html');
      if (!response.ok) {
        throw new Error('Could not fetch standalone HTML file.');
      }
      const htmlSource = await response.text();
      const blob = new Blob([htmlSource], {
        type: 'text/html;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'pong-1972-demo.html';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloadNote('Saved pong-1972-demo.html');
      window.setTimeout(() => setDownloadNote(null), 3200);
    } catch {
      setDownloadNote('Download failed. Please retry.');
    } finally {
      setDownloading(false);
    }
  };

  const isExited = hud.status === 'EXITED';

  return (
    <div className="min-h-screen bg-[#111110] text-[#F4F5F0] flex flex-col">
      {/* Compact Header Strip */}
      <header className="w-full max-w-[1120px] mx-auto px-6 pt-5 pb-3 flex flex-wrap items-center justify-between gap-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-lg font-bold tracking-[0.06em] text-[#F4F5F0] whitespace-nowrap shrink-0">
            PONG 1972
          </h1>
          <div className="flex items-center gap-2 text-xs text-[#A8A29E] whitespace-nowrap">
            <span>Automated Demonstration</span>
            <span aria-hidden="true">·</span>
            <span>2-Minute Timed Run</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <div
            className="flex items-center gap-2.5 font-mono text-sm tabular-nums whitespace-nowrap shrink-0"
            aria-live="polite"
          >
            <span className="text-xs text-[#A8A29E]">
              {isExited ? 'Exited' : 'Running'}
            </span>
            <span className="text-[#57534E]" aria-hidden="true">
              ·
            </span>
            <span
              className={`font-semibold min-w-[5ch] text-right ${
                isExited ? 'text-[#A8A29E]' : 'text-[#EAB308]'
              }`}
            >
              {formatCountdown(hud.remainingMs)}
            </span>
          </div>

          <button
            type="button"
            onClick={handleToggleSound}
            className="px-4 py-2 text-xs font-semibold rounded-md border border-[#2F2C27] bg-[#1B1A18] text-[#F4F5F0] hover:bg-[#262421] hover:border-[#44403C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {soundOn ? 'Sound On' : 'Sound Off'}
          </button>

          <button
            type="button"
            onClick={handleDownloadStandalone}
            disabled={downloading}
            className="px-4 py-2 text-xs font-semibold rounded-md bg-[#EAB308] text-[#111110] hover:bg-[#FACC15] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {downloading ? 'Preparing...' : 'Download HTML'}
          </button>
        </div>
      </header>

      {/* Main CRT Focal Stage */}
      <main className="flex-1 w-full max-w-[1120px] mx-auto px-6 py-3 pb-7 flex flex-col items-center justify-center">
        <section
          aria-label="1972 Pong Automated CRT Display"
          className="w-full max-w-[880px] bg-[#1B1A18] border border-[#2F2C27] rounded-2xl p-4 sm:p-5 shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
        >
          {/* 4:3 Monochrome CRT Monitor */}
          <div className="relative w-full aspect-[4/3] bg-[#060706] rounded-lg overflow-hidden border border-[#292524]">
            <canvas
              ref={canvasRef}
              width={COURT_WIDTH}
              height={COURT_HEIGHT}
              className="block w-full h-full"
            />
            <div
              className="crt-scanlines pointer-events-none absolute inset-0"
              aria-hidden="true"
            />

            {/* Clean Auto-Exit Overlay at 00:00 */}
            {isExited && (
              <div
                role="status"
                aria-live="polite"
                className="absolute inset-0 bg-[#060706]/90 flex flex-col items-center justify-center text-center px-6 py-8"
              >
                <p className="font-mono text-xs tracking-[0.08em] text-[#EAB308] mb-2.5">
                  02:00 TIMED RUN COMPLETE
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F5F0] mb-2.5 text-balance">
                  Demonstration Ended
                </h2>
                <p className="text-sm sm:text-base text-[#A8A29E] max-w-[44ch] leading-relaxed mb-6">
                  The two-minute automated 1972 Pong session has exited cleanly
                  and halted all animation loops.
                </p>

                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-5 w-full max-w-[540px] py-4 mb-6 border-y border-white/10">
                  <div className="flex flex-col gap-1">
                    <dt className="text-xs text-[#78716C]">Final Score</dt>
                    <dd className="font-mono text-lg font-semibold tabular-nums text-[#F4F5F0]">
                      {hud.leftScore} – {hud.rightScore}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-1">
                    <dt className="text-xs text-[#78716C]">Matches Won</dt>
                    <dd className="font-mono text-lg font-semibold tabular-nums text-[#F4F5F0]">
                      {hud.leftMatchWins} – {hud.rightMatchWins}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-1">
                    <dt className="text-xs text-[#78716C]">Total Hits</dt>
                    <dd className="font-mono text-lg font-semibold tabular-nums text-[#F4F5F0]">
                      {hud.totalRallies}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-1">
                    <dt className="text-xs text-[#78716C]">Longest Rally</dt>
                    <dd className="font-mono text-lg font-semibold tabular-nums text-[#F4F5F0]">
                      {hud.longestRally}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleRestart}
                    className="px-5 py-2.5 text-sm font-semibold rounded-md bg-[#EAB308] text-[#111110] hover:bg-[#FACC15] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Run Again
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadStandalone}
                    disabled={downloading}
                    className="px-5 py-2.5 text-sm font-semibold rounded-md border border-[#44403C] bg-[#1B1A18] text-[#F4F5F0] hover:bg-[#262421] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Download HTML
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Unboxed Cabinet Metadata Footer */}
          <div className="mt-4 pt-3.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-4 text-xs text-[#A8A29E]">
            <div className="flex flex-wrap items-center gap-2.5 font-mono tabular-nums">
              <span>Match {hud.matchNumber}</span>
              <span className="text-[#57534E]" aria-hidden="true">
                ·
              </span>
              <span>
                Series {hud.leftMatchWins} – {hud.rightMatchWins}
              </span>
              <span className="text-[#57534E]" aria-hidden="true">
                ·
              </span>
              <span>Rally {hud.currentRally}</span>
            </div>

            <div className="flex items-center gap-3">
              {downloadNote && (
                <span className="text-[#EAB308] font-medium">
                  {downloadNote}
                </span>
              )}
              <span>Left AI vs Right AI · First to 11</span>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
