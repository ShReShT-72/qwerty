import { useState } from 'react';
import type { SimulatedMatchConditions } from '../../shared/types.ts';
import { DEFAULT_SIMULATED_CONDITIONS, IPL_VENUES } from '../../data/venues.ts';

export function VenueIntelView() {
  const [selectedId, setSelectedId] = useState(IPL_VENUES[0].id);
  const [sim, setSim] = useState<SimulatedMatchConditions>({
    ...DEFAULT_SIMULATED_CONDITIONS,
    enabled: true
  });

  const active = IPL_VENUES.find((v) => v.id === selectedId) ?? IPL_VENUES[0];

  const projectedShift =
    (sim.dewFactor === 'Heavy' ? 9 : sim.dewFactor === 'Moderate' ? 4 : -2) -
    Math.round(sim.rainProbabilityPct * 0.12);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      <header className="border-b border-white/[0.08] pb-6">
        <p className="text-xs font-semibold tracking-widest text-amber-400">
          10 IPL Venues & Match Intelligence
        </p>
        <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
          Stadium Pitch & Simulated Conditions
        </h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Inspect historical ground behaviour, spin vs pace bias, boundary dimensions, and simulated weather scenarios.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Venue Selector List */}
        <div className="lg:col-span-5 divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden h-fit">
          {IPL_VENUES.map((v) => {
            const isSelected = v.id === active.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelectedId(v.id)}
                className={`w-full p-4 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-amber-500/10'
                    : 'hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-amber-400">{v.homeFranchise} Home</span>
                  <span className="font-mono text-slate-300 tabular-nums">
                    Avg 1st Inn: {v.avgFirstInningsScore}
                  </span>
                </div>
                <p className="mt-1 font-display text-xl font-bold text-white">{v.name}</p>
                <p className="text-xs text-slate-400">
                  {v.city} · Boundaries: {v.boundarySize}
                </p>
              </button>
            );
          })}
        </div>

        {/* Selected Venue Profile + Simulated Conditions Sandbox */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-xl border border-white/[0.1] bg-[#0B111E] p-6 space-y-6">
            <div>
              <p className="text-xs text-amber-400 font-semibold">
                {active.city} · Home of {active.homeFranchise}
              </p>
              <h2 className="mt-1 font-display text-3xl font-extrabold text-white sm:text-4xl">
                {active.name}
              </h2>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">{active.pitchBehaviour}</p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
              <div>
                <div className="flex justify-between text-slate-300">
                  <span>Batting Friendliness</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {active.battingFriendliness}
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-[#050811] overflow-hidden">
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${active.battingFriendliness}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-slate-300">
                  <span>Spin Assistance</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {active.spinAssistance}
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-[#050811] overflow-hidden">
                  <div
                    className="h-full bg-emerald-400"
                    style={{ width: `${active.spinAssistance}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-slate-300">
                  <span>Pace Assistance</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {active.paceAssistance}
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-[#050811] overflow-hidden">
                  <div
                    className="h-full bg-sky-400"
                    style={{ width: `${active.paceAssistance}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 border-t border-white/[0.08] pt-5 text-xs">
              <div>
                <p className="text-slate-400">Boundary Dimensions</p>
                <p className="mt-0.5 font-semibold text-white">{active.boundarySize}</p>
              </div>
              <div>
                <p className="text-slate-400">Historical 1st Innings Avg</p>
                <p className="mt-0.5 font-mono font-bold text-white tabular-nums">
                  {active.avgFirstInningsScore} runs
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-slate-400">Historical Scoring Pattern</p>
                <p className="mt-0.5 text-slate-200">{active.historicalPattern}</p>
              </div>
            </div>
          </div>

          {/* Interactive Simulated Weather Conditions */}
          <div className="rounded-xl border border-amber-500/25 bg-[#0B111E] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">
                Simulated Match-Condition Sandbox
              </h3>
              <span className="text-[11px] font-medium text-amber-300">
                Simulated parameters only — not real weather observations
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 text-xs">
              <div>
                <span className="text-slate-400">Temperature ({sim.temperatureC}°C)</span>
                <input
                  type="range"
                  min={18}
                  max={44}
                  value={sim.temperatureC}
                  onChange={(e) => setSim((p) => ({ ...p, temperatureC: Number(e.target.value) }))}
                  className="mt-2 w-full accent-amber-500"
                />
              </div>
              <div>
                <span className="text-slate-400">Humidity ({sim.humidityPct}%)</span>
                <input
                  type="range"
                  min={20}
                  max={95}
                  value={sim.humidityPct}
                  onChange={(e) => setSim((p) => ({ ...p, humidityPct: Number(e.target.value) }))}
                  className="mt-2 w-full accent-amber-500"
                />
              </div>
              <div>
                <span className="text-slate-400">Rain Prob ({sim.rainProbabilityPct}%)</span>
                <input
                  type="range"
                  min={0}
                  max={90}
                  value={sim.rainProbabilityPct}
                  onChange={(e) =>
                    setSim((p) => ({ ...p, rainProbabilityPct: Number(e.target.value) }))
                  }
                  className="mt-2 w-full accent-amber-500"
                />
              </div>
              <div>
                <span className="text-slate-400">Wind ({sim.windKph} km/h)</span>
                <input
                  type="range"
                  min={0}
                  max={45}
                  value={sim.windKph}
                  onChange={(e) => setSim((p) => ({ ...p, windKph: Number(e.target.value) }))}
                  className="mt-2 w-full accent-amber-500"
                />
              </div>
              <div>
                <span className="text-slate-400">Cloud Cover ({sim.cloudCoverPct}%)</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={sim.cloudCoverPct}
                  onChange={(e) => setSim((p) => ({ ...p, cloudCoverPct: Number(e.target.value) }))}
                  className="mt-2 w-full accent-amber-500"
                />
              </div>
              <div>
                <span className="text-slate-400">Dew Factor</span>
                <select
                  value={sim.dewFactor}
                  onChange={(e) =>
                    setSim((p) => ({
                      ...p,
                      dewFactor: e.target.value as 'Low' | 'Moderate' | 'Heavy'
                    }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-2.5 py-2 text-white"
                >
                  <option value="Low">Low</option>
                  <option value="Moderate">Moderate</option>
                  <option value="Heavy">Heavy</option>
                </select>
              </div>
            </div>

            <div className="border-t border-white/[0.08] pt-4 text-xs text-slate-300">
              <span className="font-semibold text-white">Simulated Strategy Impact: </span>
              Projected par score shifts by{' '}
              <span className="font-mono font-bold text-amber-400 tabular-nums">
                {projectedShift >= 0 ? `+${projectedShift}` : projectedShift} runs
              </span>
              .{' '}
              {sim.dewFactor === 'Heavy'
                ? 'Heavy dew reduces wrist-spinner grip in chases and elevates power finishers.'
                : sim.cloudCoverPct >= 60
                  ? 'Overcast cover increases new-ball swing value in powerplay overs.'
                  : 'Balanced evening conditions preserve standard role valuations.'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
