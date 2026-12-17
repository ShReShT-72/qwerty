import { X } from 'lucide-react';
import { useState } from 'react';
import type { AuctionState, FranchiseCode } from '../../shared/types.ts';
import { FRANCHISES, FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { formatLakhs } from '../../engine/rules.ts';
import {
  getSquadCompositionRequirements,
  getSquadRoleCounts
} from '../../engine/squadOptimizer.ts';

interface SquadDrawerModalProps {
  state: AuctionState;
  initialFranchise?: FranchiseCode;
  onClose: () => void;
}

export function SquadDrawerModal({
  state,
  initialFranchise,
  onClose
}: SquadDrawerModalProps) {
  const [selectedCode, setSelectedCode] = useState<FranchiseCode>(
    initialFranchise ?? state.config.userFranchise
  );

  const franchise = state.franchises[selectedCode];
  const info = FRANCHISE_BY_CODE[selectedCode];
  const analysis = franchise.analysis;
  const roleCounts = getSquadRoleCounts(franchise.squad);
  const reqs = getSquadCompositionRequirements(selectedCode, state.config);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0B111E]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <p className="text-xs text-amber-400 font-semibold">
              {franchise.isHuman ? 'Your Franchise Squad' : 'AI Franchise Inspection'} ·{' '}
              {info.strategy.philosophyTitle}
            </p>
            <h2 className="font-display text-2xl font-extrabold text-white">
              {info.name} ({info.code})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close squad inspector"
            className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Team Switcher Tabs */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-white/[0.08] bg-[#050811] px-5 py-2.5">
          {FRANCHISES.map((f) => {
            const active = f.code === selectedCode;
            return (
              <button
                key={f.code}
                type="button"
                onClick={() => setSelectedCode(f.code)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-bold'
                    : 'bg-[#0B111E] text-slate-300 hover:text-white'
                }`}
              >
                {f.code} ({state.franchises[f.code].squad.length})
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Top Metrics (Hairline Divided) */}
          <div className="grid grid-cols-2 divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#050811] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
            <div className="p-3.5">
              <p className="text-[11px] text-slate-400">Purse Remaining</p>
              <p className="mt-1 font-mono text-base font-bold text-amber-400 tabular-nums">
                {formatLakhs(franchise.purseRemainingLakhs)}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-[11px] text-slate-400">Squad Size</p>
              <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                {analysis.totalPlayers} / {state.config.maxSquadSize}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-[11px] text-slate-400">Overseas</p>
              <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                {analysis.overseasCount} / {state.config.maxOverseas}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-[11px] text-slate-400">Indian Core</p>
              <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                {analysis.indianCount}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-[11px] text-slate-400">Balance Index</p>
              <p className="mt-1 font-mono text-base font-bold text-emerald-400 tabular-nums">
                {analysis.balanceScore} / 100
              </p>
            </div>
          </div>

          {/* Role Coverage & Strengths / Weaknesses */}
          <div className="grid grid-cols-1 divide-y divide-white/[0.08] border-y border-white/[0.08] md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="py-4 md:pr-5">
              <h3 className="text-xs font-semibold text-white">Role Coverage</h3>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>Wicketkeepers</span>
                  <span className="font-mono text-white tabular-nums">
                    {roleCounts.wicketkeepers}/{reqs.targetWicketkeepers}
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Batters</span>
                  <span className="font-mono text-white tabular-nums">
                    {roleCounts.batters}/{reqs.minBatters}+
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>All-rounders</span>
                  <span className="font-mono text-white tabular-nums">
                    {roleCounts.allRounders}/{reqs.minAllRounders}+
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Pace Bowlers</span>
                  <span className="font-mono text-white tabular-nums">
                    {roleCounts.purePaceBowlers}/{reqs.minPaceBowlers}+
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Spin Bowlers</span>
                  <span className="font-mono text-white tabular-nums">
                    {roleCounts.pureSpinBowlers}/{reqs.minSpinBowlers}+
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Openers</span>
                  <span className="font-mono text-white tabular-nums">{analysis.openers}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Mid / Finishers</span>
                  <span className="font-mono text-white tabular-nums">
                    {analysis.middleOrder} / {analysis.finishers}
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Death Bowlers</span>
                  <span className="font-mono text-white tabular-nums">{analysis.deathBowlers}</span>
                </div>
              </div>
            </div>

            <div className="py-4 md:pl-5 space-y-3 text-xs">
              <div>
                <h3 className="font-semibold text-emerald-400">Strengths</h3>
                {analysis.strengths.length > 0 ? (
                  <ul className="mt-1 space-y-1 text-slate-300">
                    {analysis.strengths.map((s) => (
                      <li key={s}>· {s}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-slate-400">Squad building in early phase.</p>
                )}
              </div>
              <div>
                <h3 className="font-semibold text-amber-400">Squad Gaps & Alerts</h3>
                {analysis.weaknesses.length > 0 ? (
                  <ul className="mt-1 space-y-1 text-slate-300">
                    {analysis.weaknesses.map((w) => (
                      <li key={w}>· {w}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-emerald-300">All core role targets satisfied.</p>
                )}
              </div>
            </div>
          </div>

          {/* Squad Roster Table */}
          <div className="rounded-xl border border-white/[0.08] bg-[#050811] overflow-hidden">
            <div className="border-b border-white/[0.08] px-4 py-3 text-xs font-semibold text-white">
              Purchased Roster ({franchise.squad.length})
            </div>
            {franchise.squad.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">
                No players purchased by {info.code} yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.08] bg-[#0B111E] text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Player</th>
                      <th className="px-4 py-2.5 font-medium">Role</th>
                      <th className="px-4 py-2.5 font-medium">Origin</th>
                      <th className="px-4 py-2.5 text-right font-medium">Fair Value</th>
                      <th className="px-4 py-2.5 text-right font-medium">Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {franchise.squad.map((p) => (
                      <tr key={p.playerId} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5 font-medium text-white">
                          {p.name}
                          <span className="ml-2 text-[11px] font-normal text-slate-400">
                            {p.isOverseas ? 'OS' : 'IND'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{p.role}</td>
                        <td className="px-4 py-2.5 text-slate-400">
                          {p.dataOrigin === 'VERIFIED_PROFILE'
                            ? 'Verified'
                            : p.dataOrigin === 'CATALOG_ENTRY'
                              ? 'Pool'
                              : 'Demo'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-400 tabular-nums">
                          {formatLakhs(p.fairMarketValueLakhs)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-amber-400 tabular-nums">
                          {formatLakhs(p.purchasePriceLakhs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
