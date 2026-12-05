import { ArrowRight, Sliders, Trophy } from 'lucide-react';
import { useState } from 'react';
import type {
  AuctionConfig,
  AuctionMode,
  AuctionSpeed,
  FranchiseCode,
  PoolPreset
} from '../../shared/types.ts';
import { FRANCHISES } from '../../data/franchises.ts';
import { IPL_VENUES } from '../../data/venues.ts';
import { formatLakhs, getDefaultAuctionConfig } from '../../engine/rules.ts';

interface SetupViewProps {
  onStartAuction: (config: AuctionConfig) => Promise<void>;
  isSubmitting: boolean;
}

export function SetupView({ onStartAuction, isSubmitting }: SetupViewProps) {
  const [config, setConfig] = useState<AuctionConfig>(() =>
    getDefaultAuctionConfig('MEGA_AUCTION', 'CSK')
  );

  const handleModeChange = (mode: AuctionMode) => {
    const defaults = getDefaultAuctionConfig(mode, config.userFranchise);
    setConfig({
      ...defaults,
      activeVenueId: config.activeVenueId,
      venueImpactEnabled: config.venueImpactEnabled,
      simulatedConditions: config.simulatedConditions
    });
  };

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
            Pre-Auction War Room
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            Configure Your Auction
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Select your auction format, take command of one franchise, and tune league rules before entering the hall.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 border-t border-white/[0.08] pt-4 text-xs lg:border-t-0 lg:pt-0">
          <div>
            <span className="text-slate-400">Format</span>
            <p className="mt-0.5 font-semibold text-white">
              {config.mode === 'MEGA_AUCTION' ? 'Mega Auction' : '2026 Mock Auction'}
            </p>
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

      {/* Step 1: Auction Format */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-2xl font-bold text-white">
            1. Choose Auction Format
          </h2>
          <span className="text-xs text-slate-400">Sets default purse & squad limits</span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[
            {
              mode: 'MEGA_AUCTION' as AuctionMode,
              title: 'Mega Auction',
              kpis: '₹120.00 Cr Purse · 18–25 Squad · Max 8 Overseas',
              desc: 'Full marquee rebuild across all 48 ordered sets with high-stakes bidding battles for elite Indian and overseas stars.'
            },
            {
              mode: 'MOCK_2026' as AuctionMode,
              title: '2026 Mock Auction',
              kpis: '₹100.00 Cr Purse · 16–22 Squad · Max 8 Overseas',
              desc: 'Targeted tactical auction tuned around tighter purses, sharper role gaps, and dynamic ICC T20I salary caps.'
            }
          ].map((item) => {
            const active = config.mode === item.mode;
            return (
              <button
                key={item.mode}
                type="button"
                onClick={() => handleModeChange(item.mode)}
                className={`rounded-xl border p-5 text-left transition-all cursor-pointer ${
                  active
                    ? 'border-amber-400 bg-[#101829]'
                    : 'border-white/[0.08] bg-[#0B111E] hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-display text-2xl font-extrabold text-white">
                    {item.title}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      active ? 'text-amber-400' : 'text-slate-500'
                    }`}
                  >
                    {active ? 'Selected Format' : 'Select Format'}
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-xs font-semibold text-amber-300/90 tabular-nums">
                  {item.kpis}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">{item.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Step 2: 10-Franchise Command Grid */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-2xl font-bold text-white">
            2. Select Your Franchise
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

      {/* Step 3: Rules, Pool, Venue & Launch */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-amber-400" />
          <h2 className="font-display text-2xl font-bold text-white">
            3. League Rules, Player Pool & Venue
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
                  max={20}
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
                  <option value="FULL">Full Auction Pool (519 players · 48 sets)</option>
                  <option value="STARTERS">Starters & Core Sets (~248 players)</option>
                  <option value="COMPACT">Fast Core Sets (~203 players)</option>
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
