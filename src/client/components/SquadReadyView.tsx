import { AlertTriangle, ArrowRight, CheckCircle2, ShieldCheck, Users } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FranchiseCode, SeasonSnapshot } from '../../shared/types.ts';
import { FRANCHISES } from '../../data/franchises.ts';
import { formatLakhs } from '../../engine/rules.ts';
import {
  getSquadCompositionRequirements,
  getSquadRoleCounts
} from '../../engine/squadOptimizer.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';

interface SquadReadyViewProps {
  season: SeasonSnapshot;
  onSeasonChange: (next: SeasonSnapshot) => void;
  onResolveCompliance: (franchiseCode?: FranchiseCode) => Promise<void>;
  onStartTournament: () => void;
  onViewDetailedResults: () => void;
  resolvingCompliance: boolean;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  savingPortable?: boolean;
}

export function SquadReadyView({
  season,
  onResolveCompliance,
  onStartTournament,
  onViewDetailedResults,
  resolvingCompliance,
  onSaveGame,
  savingPortable = false
}: SquadReadyViewProps) {
  const [selectedCode, setSelectedCode] = useState<FranchiseCode>(season.userFranchise);
  const gridRef = useRef<HTMLElement | null>(null);

  const selectedTeam = season.franchises[selectedCode] ?? season.franchises[season.userFranchise];
  const selectedCounts = getSquadRoleCounts(selectedTeam.squad);
  const selectedReqs = getSquadCompositionRequirements(selectedTeam.code, season.auctionConfig);
  const errorIssues = season.complianceIssues.filter((i) => i.severity === 'ERROR');
  const warningIssues = season.complianceIssues.filter((i) => i.severity === 'WARNING');

  const scrollToSquads = () => {
    gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      {/* Confirmation Header */}
      <header className="flex flex-col gap-5 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-emerald-400">
            Mega Auction Finalized · Season Snapshot Locked
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl [text-wrap:balance]">
            YOUR IPL SQUADS ARE READY!
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-300 leading-relaxed">
            All ten franchises carry their exact Mega Auction squads, purchase prices, remaining purses, and player attributes directly into the upcoming IPL season.
          </p>
        </div>

        {/* Primary Actions */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}
          <button
            type="button"
            onClick={scrollToSquads}
            className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#0B111E] px-5 py-3 text-xs font-bold text-white hover:bg-[#141E33] whitespace-nowrap cursor-pointer"
          >
            <Users className="h-4 w-4 text-amber-400" />
            Review All Squads
          </button>

          <button
            type="button"
            onClick={onStartTournament}
            disabled={errorIssues.length > 0}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
          >
            <span>Start IPL Tournament</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Auction Continuity & Rule Validation Strip */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            {errorIssues.length === 0 ? (
              <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="text-xs space-y-1">
              <p className="font-semibold text-white">
                {errorIssues.length === 0 && warningIssues.length === 0
                  ? 'All 10 franchise squads satisfy IPL tournament readiness rules.'
                  : errorIssues.length > 0
                    ? `${errorIssues.length} squad compliance issue(s) require resolution before starting the tournament.`
                    : `${warningIssues.length} advisory squad balance note(s) flagged — squads remain eligible.`}
              </p>
              <p className="text-slate-400">
                Your Franchise: <strong className="text-amber-400">{season.userFranchise}</strong> · Total League Spend{' '}
                <span className="font-mono text-white tabular-nums">
                  {formatLakhs(season.auctionSummary.totalMoneySpentLakhs)}
                </span>{' '}
                · {season.auctionSummary.totalSold} Sold Players · {season.unsoldPoolIds.length} Unsold Available
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {(errorIssues.length > 0 || warningIssues.length > 0) && season.unsoldPoolIds.length > 0 && (
              <button
                type="button"
                disabled={resolvingCompliance}
                onClick={() => void onResolveCompliance()}
                className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {resolvingCompliance ? 'Resolving...' : 'Auto-Resolve Shortfalls from Unsold Pool'}
              </button>
            )}
            <button
              type="button"
              onClick={onViewDetailedResults}
              className="rounded-lg border border-white/15 bg-[#050811] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5 whitespace-nowrap cursor-pointer"
            >
              Auction Leaders & Unsold List
            </button>
          </div>
        </div>

        {(errorIssues.length > 0 || warningIssues.length > 0) && (
          <div className="mt-4 grid grid-cols-1 gap-2 border-t border-white/[0.08] pt-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            {season.complianceIssues.map((issue, idx) => (
              <div
                key={`${issue.franchiseCode}-${issue.code}-${idx}`}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                  issue.severity === 'ERROR'
                    ? 'border-red-500/35 bg-red-500/10 text-red-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                }`}
              >
                <span>{issue.message}</span>
                {season.unsoldPoolIds.length > 0 && (
                  <button
                    type="button"
                    disabled={resolvingCompliance}
                    onClick={() => void onResolveCompliance(issue.franchiseCode)}
                    className="font-bold underline hover:text-white shrink-0 cursor-pointer"
                  >
                    Fix
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* All 10 Franchises Overview Grid */}
      <section ref={gridRef} className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-2xl font-bold text-white">
            All 10 Franchise Squads
          </h2>
          <span className="text-xs text-slate-400">
            Select any franchise to inspect its complete roster, role distribution, and balance notes
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
          {FRANCHISES.map((info) => {
            const team = season.franchises[info.code];
            const rc = getSquadRoleCounts(team.squad);
            const reqs = getSquadCompositionRequirements(info.code, season.auctionConfig);
            const active = selectedCode === info.code;
            const hasErr = season.complianceIssues.some(
              (i) => i.franchiseCode === info.code && i.severity === 'ERROR'
            );

            return (
              <button
                key={info.code}
                type="button"
                onClick={() => setSelectedCode(info.code)}
                className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-400 bg-[#101829]'
                    : 'border-white/[0.08] bg-[#0B111E] hover:border-white/25'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FranchiseEmblem code={info.code} size="sm" />
                      <div className="min-w-0">
                        <p className="font-display text-lg font-extrabold text-white truncate">
                          {info.code}
                          {team.isHuman && (
                            <span className="ml-1.5 text-[11px] font-bold text-amber-400">YOU</span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">{team.name}</p>
                      </div>
                    </div>
                    {!hasErr && <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />}
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 border-y border-white/[0.06] py-2.5 text-[11px]">
                    <div>
                      <p className="text-slate-400">Squad</p>
                      <p className="font-mono font-bold text-white tabular-nums">
                        {team.squad.length}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">OS</p>
                      <p className="font-mono font-bold text-white tabular-nums">
                        {team.analysis.overseasCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Purse</p>
                      <p className="font-mono font-bold text-amber-400 tabular-nums">
                        {formatLakhs(team.purseRemainingLakhs)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 space-y-1 text-[11px] text-slate-400">
                  <p className="font-mono tabular-nums text-slate-300">
                    WK {rc.wicketkeepers}/{reqs.minWicketkeepers}+ · Bat {rc.batters} · AR{' '}
                    {rc.allRounders} · Pace {rc.purePaceBowlers} · Spin {rc.pureSpinBowlers}
                  </p>
                  <p className="truncate text-emerald-400/90">
                    {team.analysis.strengths[0] ?? `Balance ${team.analysis.balanceScore}/100`}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Selected Franchise Deep Inspection */}
      {selectedTeam && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-5">
            <div className="flex items-center gap-3.5 border-b border-white/[0.08] pb-4">
              <FranchiseEmblem code={selectedTeam.code} size="lg" />
              <div>
                <p className="text-xs font-semibold text-amber-400">
                  {selectedTeam.isHuman ? 'User-Controlled Franchise' : 'AI Franchise'} ·{' '}
                  {selectedTeam.strategy.philosophyTitle}
                </p>
                <h3 className="font-display text-3xl font-extrabold text-white">
                  {selectedTeam.name}
                </h3>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs border-b border-white/[0.08] pb-4">
              <div>
                <p className="text-slate-400">Total Players</p>
                <p className="font-mono text-lg font-bold text-white tabular-nums">
                  {selectedTeam.squad.length} ({selectedTeam.analysis.indianCount} IND /{' '}
                  {selectedTeam.analysis.overseasCount} OS)
                </p>
              </div>
              <div>
                <p className="text-slate-400">Remaining Purse</p>
                <p className="font-mono text-lg font-bold text-amber-400 tabular-nums">
                  {formatLakhs(selectedTeam.purseRemainingLakhs)}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Total Spent</p>
                <p className="font-mono text-sm font-semibold text-white tabular-nums">
                  {formatLakhs(selectedTeam.totalSpentLakhs)}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Balance Index</p>
                <p className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                  {selectedTeam.analysis.balanceScore} / 100
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs border-b border-white/[0.08] pb-4">
              <p className="font-semibold text-white">Role Distribution</p>
              <div className="grid grid-cols-2 gap-2 text-slate-300">
                <div className="flex justify-between">
                  <span>Wicketkeepers</span>
                  <span className="font-mono text-white tabular-nums">
                    {selectedCounts.wicketkeepers}/{selectedReqs.minWicketkeepers}+
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Batters</span>
                  <span className="font-mono text-white tabular-nums">
                    {selectedCounts.batters}/{selectedReqs.minBatters}+
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>All-rounders</span>
                  <span className="font-mono text-white tabular-nums">
                    {selectedCounts.allRounders}/{selectedReqs.minAllRounders}+
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Pace Bowlers</span>
                  <span className="font-mono text-white tabular-nums">
                    {selectedCounts.purePaceBowlers}/{selectedReqs.minPaceBowlers}+
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Spinners</span>
                  <span className="font-mono text-white tabular-nums">
                    {selectedCounts.pureSpinBowlers}/{selectedReqs.minSpinBowlers}+
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Openers</span>
                  <span className="font-mono text-white tabular-nums">{selectedTeam.analysis.openers}</span>
                </div>
                <div className="flex justify-between">
                  <span>Mid / Finishers</span>
                  <span className="font-mono text-white tabular-nums">
                    {selectedTeam.analysis.middleOrder} / {selectedTeam.analysis.finishers}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Death Bowlers</span>
                  <span className="font-mono text-white tabular-nums">{selectedTeam.analysis.deathBowlers}</span>
                </div>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <p className="font-semibold text-emerald-400">Strengths</p>
                {selectedTeam.analysis.strengths.length > 0 ? (
                  <ul className="mt-1 space-y-1 text-slate-300">
                    {selectedTeam.analysis.strengths.map((s) => (
                      <li key={s}>· {s}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-slate-400">Standard balanced roster.</p>
                )}
              </div>

              <div>
                <p className="font-semibold text-amber-400">Weaknesses / Watchouts</p>
                {selectedTeam.analysis.weaknesses.length > 0 ? (
                  <ul className="mt-1 space-y-1 text-slate-400">
                    {selectedTeam.analysis.weaknesses.map((w) => (
                      <li key={w}>· {w}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-emerald-300">All primary role quotas covered.</p>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 text-xs">
              <span className="font-semibold text-white">
                {selectedTeam.name} — Complete Auction Squad ({selectedTeam.squad.length} Players)
              </span>
              <span className="text-slate-400">Exact auction prices & attributes preserved</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Player</th>
                    <th className="px-4 py-2.5 font-medium">Role</th>
                    <th className="px-4 py-2.5 font-medium">Set</th>
                    <th className="px-4 py-2.5 text-right font-medium">Base Price</th>
                    <th className="px-4 py-2.5 text-right font-medium">Purchase Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {[...selectedTeam.squad]
                    .sort((a, b) => b.purchasePriceLakhs - a.purchasePriceLakhs)
                    .map((p) => (
                      <tr key={p.playerId} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5 font-medium text-white">
                          {p.name}
                          <span className="ml-2 text-[11px] font-normal text-slate-400">
                            {p.isOverseas ? 'OS' : 'IND'} · {p.cappedStatus}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{p.role}</td>
                        <td className="px-4 py-2.5 text-slate-400">{p.auctionSet}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-400 tabular-nums">
                          {formatLakhs(p.basePriceLakhs)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-amber-400 tabular-nums">
                          {formatLakhs(p.purchasePriceLakhs)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
