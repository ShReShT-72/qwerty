import { Play, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { AuctionMode, AuctionResultsReport } from '../../shared/types.ts';
import { IPL_VENUES } from '../../data/venues.ts';
import { api } from '../api.ts';
import { ResultsView } from './ResultsView.tsx';

export function SimulatorView() {
  const [mode, setMode] = useState<AuctionMode>('MEGA_AUCTION');
  const [seed, setSeed] = useState<number>(202601);
  const [venueId, setVenueId] = useState<string>('wankhede');
  const [venueImpact, setVenueImpact] = useState<boolean>(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<AuctionResultsReport | null>(null);

  const handleRun = async (customSeed?: number) => {
    const activeSeed = customSeed ?? seed;
    setRunning(true);
    setError(null);
    try {
      const res = await api.runSimulation({
        mode,
        seed: activeSeed,
        activeVenueId: venueId,
        venueImpactEnabled: venueImpact
      });
      setReport(res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-6">
      <header className="border-b border-white/[0.08] pb-6">
        <p className="text-xs font-semibold tracking-widest text-amber-400">
          10-AI Engine Calibration Lab
        </p>
        <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
          Full AI-vs-AI Auction Simulation
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-400">
          Run a deterministic, repeatable auction where all ten franchises are operated by independent AI agents to verify spending balance, squad construction, and market pricing.
        </p>
      </header>

      <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <div>
            <label htmlFor="sim-mode" className="block text-xs font-medium text-slate-300">
              Auction Mode
            </label>
            <select
              id="sim-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as AuctionMode)}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-xs text-white"
            >
              <option value="MEGA_AUCTION">Mega Auction (₹120 Cr / 18–25)</option>
              <option value="MOCK_2026">2026 Mock Auction (₹100 Cr / 16–22)</option>
            </select>
          </div>

          <div>
            <label htmlFor="sim-seed" className="block text-xs font-medium text-slate-300">
              Repeatable Seed
            </label>
            <div className="mt-1.5 flex gap-1.5">
              <input
                id="sim-seed"
                type="number"
                min={1}
                max={9999999}
                value={seed}
                onChange={(e) => setSeed(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 font-mono text-xs text-white tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  const nextSeed = Math.floor(Math.random() * 900000) + 100000;
                  setSeed(nextSeed);
                  void handleRun(nextSeed);
                }}
                title="Randomize seed and run"
                className="rounded-lg border border-white/15 bg-[#101829] px-3 text-slate-300 hover:text-white cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="sim-venue" className="block text-xs font-medium text-slate-300">
              Reference Venue
            </label>
            <select
              id="sim-venue"
              value={venueId}
              onChange={(e) => setVenueId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-xs text-white"
            >
              {IPL_VENUES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.city} — {v.name}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#050811] px-3.5 py-2.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={venueImpact}
              onChange={(e) => setVenueImpact(e.target.checked)}
              className="accent-amber-500"
            />
            Venue impact enabled
          </label>

          <button
            type="button"
            disabled={running}
            onClick={() => void handleRun()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-60 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {running ? 'Simulating...' : 'Run Simulation'}
          </button>
        </div>

        {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
      </section>

      {report ? (
        <ResultsView report={report} />
      ) : (
        <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-14 text-center text-sm text-slate-400">
          Select a mode and seed above, then click <strong className="text-white">Run Simulation</strong> to simulate all 10 AI franchises and inspect full results.
        </div>
      )}
    </div>
  );
}
