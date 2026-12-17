import { useState } from 'react';
import type { AuctionResultsReport, FranchiseCode } from '../../shared/types.ts';
import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { formatLakhs } from '../../engine/rules.ts';
import { getSquadRoleCounts } from '../../engine/squadOptimizer.ts';

interface ResultsViewProps {
  report: AuctionResultsReport;
  userFranchise?: FranchiseCode;
  onStartNew?: () => void;
  onContinueToSquadReview?: () => void;
}

export function ResultsView({
  report,
  userFranchise,
  onStartNew,
  onContinueToSquadReview
}: ResultsViewProps) {
  const [selectedTeam, setSelectedTeam] = useState<FranchiseCode>(
    userFranchise ?? report.franchiseSummaries[0]?.code ?? 'CSK'
  );
  const [activeTab, setActiveTab] = useState<'SQUADS' | 'LEADERS' | 'UNSOLD'>('SQUADS');

  const activeSummary =
    report.franchiseSummaries.find((f) => f.code === selectedTeam) ??
    report.franchiseSummaries[0];
  const activeCounts = activeSummary ? getSquadRoleCounts(activeSummary.squad) : null;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            Mega Auction · Seed{' '}
            <span className="font-mono tabular-nums">{report.seed}</span>
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            {report.auctionName} — Final Results
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {onStartNew && (
            <button
              type="button"
              onClick={onStartNew}
              className="rounded-lg border border-white/15 bg-[#0B111E] px-5 py-3 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap cursor-pointer shrink-0"
            >
              Start New Auction
            </button>
          )}
          {onContinueToSquadReview && (
            <button
              type="button"
              onClick={onContinueToSquadReview}
              className="rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 whitespace-nowrap cursor-pointer shrink-0"
            >
              Finalize Squads & Start Tournament
            </button>
          )}
        </div>
      </header>

      {/* Hairline-Divided League Summary Strip */}
      <section className="grid grid-cols-2 divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#0B111E] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="p-5">
          <p className="text-xs text-slate-400">Players Sold</p>
          <p className="mt-1 font-mono text-3xl font-bold text-white tabular-nums">
            {report.totalSold}{' '}
            <span className="text-sm font-normal text-slate-400">
              / {report.totalPlayersAuctioned}
            </span>
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">Total League Spend</p>
          <p className="mt-1 font-mono text-3xl font-bold text-amber-400 tabular-nums">
            {formatLakhs(report.totalMoneySpentLakhs)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">Highest Acquisition</p>
          <p className="mt-1 font-mono text-3xl font-bold text-emerald-400 tabular-nums">
            {report.highestPricedPlayers[0]
              ? formatLakhs(report.highestPricedPlayers[0].priceLakhs)
              : '—'}
          </p>
          <p className="mt-0.5 truncate text-xs text-slate-400">
            {report.highestPricedPlayers[0]
              ? `${report.highestPricedPlayers[0].playerName} (${report.highestPricedPlayers[0].franchiseCode})`
              : 'None'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">Unsold Pool</p>
          <p className="mt-1 font-mono text-3xl font-bold text-white tabular-nums">
            {report.totalUnsold}
          </p>
        </div>
      </section>

      {/* League Comparison Table across all 10 Franchises */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
        <div className="border-b border-white/[0.08] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-white">
            All 10 Franchises — Spend, Purse & Squad Balance Comparison
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Franchise</th>
                <th className="px-4 py-3 text-right font-medium">Squad</th>
                <th className="px-4 py-3 text-right font-medium">IND / OS</th>
                <th className="px-4 py-3 text-right font-medium">WK / Bat / AR / Pace / Spin</th>
                <th className="px-4 py-3 text-right font-medium">Total Spent</th>
                <th className="px-4 py-3 text-right font-medium">Purse Left</th>
                <th className="px-4 py-3 text-right font-medium">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {report.franchiseSummaries.map((f) => {
                const isUser = userFranchise === f.code;
                const isSelected = selectedTeam === f.code;
                const rc = getSquadRoleCounts(f.squad);
                return (
                  <tr
                    key={f.code}
                    onClick={() => {
                      setSelectedTeam(f.code);
                      setActiveTab('SQUADS');
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-amber-500/10' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <td className="px-4 py-3 font-semibold text-white">
                      <span
                        className="mr-2 inline-block h-2.5 w-2.5 rounded-xs"
                        style={{ backgroundColor: FRANCHISE_BY_CODE[f.code].primaryColor }}
                      />
                      {f.name} ({f.code})
                      {isUser && (
                        <span className="ml-2 text-[11px] font-bold text-amber-400">YOU</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-white tabular-nums">
                      {f.squadCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {f.indianCount} / {f.overseasCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {rc.wicketkeepers} / {rc.batters} / {rc.allRounders} /{' '}
                      {rc.purePaceBowlers} / {rc.pureSpinBowlers}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-white tabular-nums">
                      {formatLakhs(f.totalSpentLakhs)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {formatLakhs(f.purseRemainingLakhs)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-400 tabular-nums">
                      {f.analysis.balanceScore}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Segmented Inspection Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0B111E] p-1 w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('SQUADS')}
          className={`rounded-md px-4 py-2 text-xs font-semibold cursor-pointer ${
            activeTab === 'SQUADS'
              ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-bold'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          Inspect Franchise Squads
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('LEADERS')}
          className={`rounded-md px-4 py-2 text-xs font-semibold cursor-pointer ${
            activeTab === 'LEADERS'
              ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-bold'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          Top Buys & Best Value
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('UNSOLD')}
          className={`rounded-md px-4 py-2 text-xs font-semibold cursor-pointer ${
            activeTab === 'UNSOLD'
              ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-bold'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          Unsold Players ({report.totalUnsold})
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'SQUADS' && activeSummary && (
        <section className="space-y-4">
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {report.franchiseSummaries.map((f) => (
              <button
                key={f.code}
                type="button"
                onClick={() => setSelectedTeam(f.code)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedTeam === f.code
                    ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                    : 'border-white/[0.08] bg-[#0B111E] text-slate-300 hover:text-white'
                }`}
              >
                {f.code} ({f.squadCount})
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-4 rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-4 text-xs">
              <div>
                <p className="text-amber-400 font-semibold">
                  {FRANCHISE_BY_CODE[activeSummary.code].strategy.philosophyTitle}
                </p>
                <h3 className="mt-1 font-display text-3xl font-extrabold text-white">
                  {activeSummary.name}
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3 border-y border-white/[0.08] py-3.5">
                <div>
                  <p className="text-slate-400">Spent</p>
                  <p className="font-mono text-base font-bold text-white tabular-nums">
                    {formatLakhs(activeSummary.totalSpentLakhs)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Remaining</p>
                  <p className="font-mono text-base font-bold text-amber-400 tabular-nums">
                    {formatLakhs(activeSummary.purseRemainingLakhs)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Openers / Mid / Fin</p>
                  <p className="font-mono text-sm font-semibold text-white tabular-nums">
                    {activeSummary.analysis.openers} / {activeSummary.analysis.middleOrder} /{' '}
                    {activeSummary.analysis.finishers}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">WK / Bat / AR / Bowl</p>
                  <p className="font-mono text-sm font-semibold text-white tabular-nums">
                    {activeCounts?.wicketkeepers ?? activeSummary.analysis.wicketkeepers} /{' '}
                    {activeCounts?.batters ?? 0} /{' '}
                    {activeCounts?.allRounders ?? activeSummary.analysis.allRounders} /{' '}
                    {activeCounts?.specialistBowlers ??
                      activeSummary.analysis.paceBowlers + activeSummary.analysis.spinBowlers}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Balance Index</p>
                  <p className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                    {activeSummary.analysis.balanceScore} / 100
                  </p>
                </div>
              </div>

              <div>
                <p className="font-semibold text-emerald-400">Strengths</p>
                <ul className="mt-1.5 space-y-1 text-slate-300">
                  {activeSummary.analysis.strengths.map((s) => (
                    <li key={s}>· {s}</li>
                  ))}
                </ul>
              </div>

              {activeSummary.analysis.weaknesses.length > 0 && (
                <div>
                  <p className="font-semibold text-amber-400">Gaps</p>
                  <ul className="mt-1.5 space-y-1 text-slate-400">
                    {activeSummary.analysis.weaknesses.map((w) => (
                      <li key={w}>· {w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="lg:col-span-8 rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
              <div className="border-b border-white/[0.08] px-5 py-3.5 text-xs font-semibold text-white">
                Final Squad Roster ({activeSummary.squadCount} Players)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Player</th>
                      <th className="px-4 py-2.5 font-medium">Role</th>
                      <th className="px-4 py-2.5 font-medium">Tags</th>
                      <th className="px-4 py-2.5 text-right font-medium">Fair Value</th>
                      <th className="px-4 py-2.5 text-right font-medium">Bought For</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {activeSummary.squad.map((p) => (
                      <tr key={p.playerId}>
                        <td className="px-4 py-2.5 font-medium text-white">
                          {p.name}
                          <span className="ml-2 text-[11px] font-normal text-slate-400">
                            {p.isOverseas ? 'OS' : 'IND'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{p.role}</td>
                        <td className="px-4 py-2.5 text-slate-400">
                          {p.tacticalTags.slice(0, 2).join(' · ')}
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
            </div>
          </div>
        </section>
      )}

      {activeTab === 'LEADERS' && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
            <div className="border-b border-white/[0.08] px-5 py-3.5 text-xs font-semibold text-white">
              Highest-Priced Purchases
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Player</th>
                  <th className="px-4 py-2.5 font-medium">Team</th>
                  <th className="px-4 py-2.5 font-medium">Role</th>
                  <th className="px-4 py-2.5 text-right font-medium">Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {report.highestPricedPlayers.map((p) => (
                  <tr key={`${p.playerName}-${p.franchiseCode}`}>
                    <td className="px-4 py-2.5 font-medium text-white">{p.playerName}</td>
                    <td className="px-4 py-2.5 font-semibold text-amber-400">{p.franchiseCode}</td>
                    <td className="px-4 py-2.5 text-slate-300">{p.role}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-white tabular-nums">
                      {formatLakhs(p.priceLakhs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
            <div className="border-b border-white/[0.08] px-5 py-3.5 text-xs font-semibold text-white">
              Best-Value Purchases (Price Below Fair Market Value)
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Player</th>
                  <th className="px-4 py-2.5 font-medium">Team</th>
                  <th className="px-4 py-2.5 text-right font-medium">Paid</th>
                  <th className="px-4 py-2.5 text-right font-medium">Value Surplus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {report.bestValuePurchases.map((p) => (
                  <tr key={`${p.playerName}-${p.franchiseCode}`}>
                    <td className="px-4 py-2.5 font-medium text-white">{p.playerName}</td>
                    <td className="px-4 py-2.5 font-semibold text-amber-400">{p.franchiseCode}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {formatLakhs(p.priceLakhs)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-400 tabular-nums">
                      +{formatLakhs(p.surplusLakhs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'UNSOLD' && (
        <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
          <div className="grid grid-cols-1 divide-y divide-white/[0.05] sm:grid-cols-2 sm:divide-x lg:grid-cols-3 text-xs">
            {report.unsoldPlayers.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between px-4 py-3"
              >
                <div>
                  <p className="font-medium text-white">{p.name}</p>
                  <p className="text-slate-400">
                    {p.role} · {p.nationality}
                  </p>
                </div>
                <span className="font-mono text-slate-300 tabular-nums">
                  {formatLakhs(p.eligibility.basePriceLakhs)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
