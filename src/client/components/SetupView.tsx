import { ArrowRight, Sliders, Trophy } from 'lucide-react';
import { useState } from 'react';
import type {
  AuctionConfig,
  AuctionSpeed,
  FranchiseCode,
  PoolPreset
} from '../../shared/types.ts';
import { FRANCHISES } from '../../data/franchises.ts';
import { IPL_VENUES } from '../../data/venues.ts';
import { formatLakhs, getDefaultAuctionConfig } from '../../engine/rules.ts';

import type { CatalogSummary } from '../api.ts';

interface SetupViewProps {
  onStartAuction: (config: AuctionConfig) => Promise<void>;
  isSubmitting: boolean;
  catalogSummary?: CatalogSummary | null;
}

export function SetupView({ onStartAuction, isSubmitting, catalogSummary }: SetupViewProps) {
  const [config, setConfig] = useState<AuctionConfig>(() =>
    getDefaultAuctionConfig('MEGA_AUCTION', 'CSK')
  );

  const handleFranchiseSelect = (code: FranchiseCode) => {
    const team = FRANCHISES.find((f) => f.code === code);
    setConfig((prev) => ({
      ...prev,
      userFranchise: code,
      activeVenueId: team?.homeVenueId ?? prev.activeVenueId
    }));
  };

  const selectedFranchise = FRANCHISES.find((f) => f.code === config.userFranchise)!;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-10">
      {/* Broadcast Header */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            Pre-Auction War Room · Mega Auction
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            Configure Your Mega Auction
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Take command of one IPL franchise against nine independent AI agents, tune league rules, and enter the auction hall.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 border-t border-white/[0.08] pt-4 text-xs lg:border-t-0 lg:pt-0">
          <div>
            <span className="text-slate-400">Format</span>
            <p className="mt-0.5 font-semibold text-white">Mega Auction</p>
          </div>
          <div className="h-7 w-px bg-white/10" />
          <div>
            <span className="text-slate-400">Franchise</span>
            <p className="mt-0.5 font-semibold text-amber-400">
              {selectedFranchise.name} ({selectedFranchise.code})
            </p>
          </div>
          <div className="h-7 w-px bg-white/10" />
          <div>
            <span className="text-slate-400">Starting Purse</span>
            <p className="mt-0.5 font-mono font-bold text-white tabular-nums">
              {formatLakhs(config.startingPurseLakhs)}
            </p>
          </div>
        </div>
      </header>

      {/* Mega Auction Format Banner */}
      <section className="rounded-xl border border-amber-400/40 bg-[#101829] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="font-display text-2xl font-extrabold text-white">
            IPL Mega Auction Format
          </span>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            Full marquee rebuild across all {catalogSummary ? `${catalogSummary.totalSets} ` : ''}ordered sets with high-stakes bidding battles for elite Indian and overseas stars. Finalised squads carry straight into the IPL Tournament.
          </p>
        </div>
        <p className="font-mono text-xs font-semibold text-amber-300 tabular-nums shrink-0">
          {formatLakhs(config.startingPurseLakhs)} Purse ·{' '}
          {config.minSquadSize === config.maxSquadSize
            ? config.minSquadSize
            : `${config.minSquadSize}–${config.maxSquadSize}`}{' '}
          Squad · 3+ WK & Balanced Mix · Max {config.maxOverseas} Overseas
        </p>
      </section>

      {/* Step 1: 10-Franchise Command Grid */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-2xl font-bold text-white">
            1. Select Your Franchise
          </h2>
          <span className="text-xs text-slate-400">
            Remaining 9 teams operate as independent AI rivals
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          {FRANCHISES.map((f) => {
            const selected = config.userFranchise === f.code;
            return (
              <button
                key={f.code}
                type="button"
                onClick={() => handleFranchiseSelect(f.code)}
                className={`relative flex flex-col justify-between overflow-hidden rounded-xl border p-4 text-left transition-all cursor-pointer ${
                  selected
                    ? 'border-amber-400 bg-[#101829]'
                    : 'border-white/[0.08] bg-[#0B111E] hover:border-white/25'
                }`}
              >
                <span
                  className="absolute inset-x-0 top-0 h-1"
                  style={{ backgroundColor: f.primaryColor }}
                />
                <div className="pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-2xl font-extrabold text-white">
                      {f.code}
                    </span>
                    <span
                      className={`text-[11px] font-semibold ${
                        selected ? 'text-amber-400' : 'text-slate-500'
                      }`}
                    >
                      {selected ? 'Your Team' : 'AI Rival'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-semibold text-slate-200 truncate">
                    {f.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {f.city} · {f.titles} {f.titles === 1 ? 'Title' : 'Titles'}
                  </p>
                </div>

                <div className="mt-3 border-t border-white/[0.06] pt-2.5">
                  <p className="text-[11px] font-medium text-slate-300 truncate">
                    {f.strategy.philosophyTitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Step 2: Rules, Pool, Venue & Launch */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-amber-400" />
          <h2 className="font-display text-2xl font-bold text-white">
            2. League Rules, Player Pool & Venue
          </h2>
        </div>

        <div className="grid grid-cols-1 divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#0B111E] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left: Purse, Squad Quotas, Pool & Speed */}
          <div className="p-6 space-y-6 lg:col-span-7">
            <div>
              <label htmlFor="auction-name" className="block text-xs font-semibold text-slate-300">
                Auction Room Title
              </label>
              <input
                id="auction-name"
                type="text"
                maxLength={64}
                value={config.auctionName}
                onChange={(e) => setConfig((p) => ({ ...p, auctionName: e.target.value }))}
                className="mt-2 w-full rounded-lg border border-white/15 bg-[#050811] px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <div className="flex justify-between text-xs">
                  <label htmlFor="purse-input" className="font-medium text-slate-300">
                    Starting Purse
                  </label>
                  <span className="font-mono font-bold text-amber-400 tabular-nums">
                    {formatLakhs(config.startingPurseLakhs)}
                  </span>
                </div>
                <input
                  id="purse-input"
                  type="range"
                  min={6000}
                  max={16000}
                  step={500}
                  value={config.startingPurseLakhs}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, startingPurseLakhs: Number(e.target.value) }))
                  }
                  className="mt-2.5 w-full accent-amber-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <label htmlFor="overseas-input" className="font-medium text-slate-300">
                    Max Overseas Slots
                  </label>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {config.maxOverseas}
                  </span>
                </div>
                <input
                  id="overseas-input"
                  type="range"
                  min={4}
                  max={10}
                  step={1}
                  value={config.maxOverseas}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, maxOverseas: Number(e.target.value) }))
                  }
                  className="mt-2.5 w-full accent-amber-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <label htmlFor="min-squad" className="font-medium text-slate-300">
                    Min Squad Size
                  </label>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {config.minSquadSize}
                  </span>
                </div>
                <input
                  id="min-squad"
                  type="range"
                  min={12}
                  max={25}
                  step={1}
                  value={config.minSquadSize}
                  onChange={(e) => {
                    const nextMin = Number(e.target.value);
                    setConfig((p) => ({
                      ...p,
                      minSquadSize: nextMin,
                      maxSquadSize: Math.max(p.maxSquadSize, nextMin)
                    }));
                  }}
                  className="mt-2.5 w-full accent-amber-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <label htmlFor="max-squad" className="font-medium text-slate-300">
                    Max Squad Size
                  </label>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {config.maxSquadSize}
                  </span>
                </div>
                <input
                  id="max-squad"
                  type="range"
                  min={config.minSquadSize}
                  max={25}
                  step={1}
                  value={config.maxSquadSize}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, maxSquadSize: Number(e.target.value) }))
                  }
                  className="mt-2.5 w-full accent-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 border-t border-white/[0.08] pt-5">
              <div>
                <label htmlFor="pool-preset" className="block text-xs font-medium text-slate-300">
                  Base Player Pool
                </label>
                <select
                  id="pool-preset"
                  value={config.poolPreset}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, poolPreset: e.target.value as PoolPreset }))
                  }
                  className="mt-2 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="FULL">
                    {catalogSummary
                      ? `Full Auction Pool (${catalogSummary.presetCounts.FULL} players · ${catalogSummary.totalSets} sets)`
                      : 'Full Auction Pool (All ordered sets)'}
                  </option>
                  <option value="STARTERS">
                    {catalogSummary
                      ? `Starters & Core Sets (${catalogSummary.presetCounts.STARTERS} players)`
                      : 'Starters & Core Sets'}
                  </option>
                  <option value="COMPACT">
                    {catalogSummary
                      ? `Fast Core Sets (${catalogSummary.presetCounts.COMPACT} players)`
                      : 'Fast Core Sets'}
                  </option>
                </select>
              </div>

              <div>
                <label htmlFor="speed-select" className="block text-xs font-medium text-slate-300">
                  Bidding Pace
                </label>
                <select
                  id="speed-select"
                  value={config.speed}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, speed: e.target.value as AuctionSpeed }))
                  }
                  className="mt-2 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="RELAXED">Relaxed (12s timer)</option>
                  <option value="STANDARD">Standard (8s timer)</option>
                  <option value="FAST">Fast (5s timer)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Right: Venue Intelligence + Franchise Brief + Launch CTA */}
          <div className="flex flex-col justify-between p-6 space-y-6 lg:col-span-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="venue-select" className="text-xs font-semibold text-slate-300">
                  Primary Venue Profile
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.venueImpactEnabled}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, venueImpactEnabled: e.target.checked }))
                    }
                    className="accent-amber-500"
                  />
                  Influence valuations
                </label>
              </div>

              <select
                id="venue-select"
                value={config.activeVenueId}
                onChange={(e) => setConfig((p) => ({ ...p, activeVenueId: e.target.value }))}
                className="w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
              >
                {IPL_VENUES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.city})
                  </option>
                ))}
              </select>

              <label className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#050811] px-3.5 py-2.5 text-xs text-slate-300 cursor-pointer">
                <span>Simulated Match Conditions (Dew / Cloud Cover)</span>
                <input
                  type="checkbox"
                  checked={config.simulatedConditions.enabled}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      simulatedConditions: {
                        ...p.simulatedConditions,
                        enabled: e.target.checked
                      }
                    }))
                  }
                  className="accent-amber-500"
                />
              </label>

              {config.simulatedConditions.enabled && (
                <div className="grid grid-cols-3 gap-2.5 border-t border-white/[0.08] pt-3 text-xs">
                  <div>
                    <span className="text-slate-400">Dew Factor</span>
                    <select
                      value={config.simulatedConditions.dewFactor}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          simulatedConditions: {
                            ...p.simulatedConditions,
                            dewFactor: e.target.value as 'Low' | 'Moderate' | 'Heavy'
                          }
                        }))
                      }
                      className="mt-1 w-full rounded border border-white/15 bg-[#050811] px-2 py-1.5 text-white"
                    >
                      <option value="Low">Low</option>
                      <option value="Moderate">Moderate</option>
                      <option value="Heavy">Heavy</option>
                    </select>
                  </div>
                  <div>
                    <span className="text-slate-400">Temp (°C)</span>
                    <input
                      type="number"
                      min={15}
                      max={45}
                      value={config.simulatedConditions.temperatureC}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          simulatedConditions: {
                            ...p.simulatedConditions,
                            temperatureC: Number(e.target.value)
                          }
                        }))
                      }
                      className="mt-1 w-full rounded border border-white/15 bg-[#050811] px-2 py-1.5 font-mono text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <span className="text-slate-400">Cloud (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={config.simulatedConditions.cloudCoverPct}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          simulatedConditions: {
                            ...p.simulatedConditions,
                            cloudCoverPct: Number(e.target.value)
                          }
                        }))
                      }
                      className="mt-1 w-full rounded border border-white/15 bg-[#050811] px-2 py-1.5 font-mono text-white tabular-nums"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-4 border-t border-white/[0.08] pt-5">
              <div className="flex items-start justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-white">
                    {selectedFranchise.name} Strategy Brief
                  </p>
                  <p className="mt-1 text-slate-400 leading-relaxed">
                    {selectedFranchise.strategy.description}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 font-mono text-amber-400 shrink-0 tabular-nums">
                  <Trophy className="h-3.5 w-3.5" />
                  <span>{selectedFranchise.titles}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void onStartAuction(config)}
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-4 text-sm font-extrabold tracking-wide text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-60 transition-all cursor-pointer"
              >
                <span>
                  {isSubmitting ? 'Initializing Auction Room...' : 'Launch Live Auction Room'}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
