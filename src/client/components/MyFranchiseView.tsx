import { ArrowRight, FolderOpen, Play, Trophy } from 'lucide-react';
import type { AuctionState, SeasonSnapshot } from '../../shared/types.ts';
import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { VENUE_BY_ID } from '../../data/venues.ts';
import { formatLakhs } from '../../engine/rules.ts';
import {
  getSquadCompositionRequirements,
  getSquadRoleCounts
} from '../../engine/squadOptimizer.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';

interface MyFranchiseViewProps {
  season: SeasonSnapshot | null;
  auctionState: AuctionState | null;
  busy?: boolean;
  onStartNewAuction: () => void;
  onOpenSavedGames: () => void;
  onResumeAuctionRoom: () => void;
  onOpenSquadReady: () => void;
  onOpenTournamentSetup: () => void;
  onOpenMyFixtures: () => void;
  onOpenStandings: () => void;
  onPlayMatch: (fixtureId: string) => void;
  onSimulateMatch: (fixtureId: string) => Promise<void>;
  onOpenLiveMatch: (fixtureId: string) => void;
}

export function MyFranchiseView({
  season,
  auctionState,
  busy = false,
  onStartNewAuction,
  onOpenSavedGames,
  onResumeAuctionRoom,
  onOpenSquadReady,
  onOpenTournamentSetup,
  onOpenMyFixtures,
  onOpenStandings,
  onPlayMatch,
  onSimulateMatch,
  onOpenLiveMatch
}: MyFranchiseViewProps) {
  const code = season?.userFranchise ?? auctionState?.config.userFranchise ?? null;
  if (!code) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center space-y-5">
        <p className="text-xs font-semibold tracking-widest text-amber-400">My Franchise</p>
        <h1 className="font-display text-4xl font-extrabold text-white">
          No Active Franchise Loaded
        </h1>
        <p className="text-sm text-slate-400">
          Start a new Mega Auction and select your IPL franchise, or resume an existing saved auction or season snapshot.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onStartNewAuction}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Start New Mega Auction
          </button>
          <button
            type="button"
            onClick={onOpenSavedGames}
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0B111E] px-5 py-3 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            Browse Saved Games
          </button>
        </div>
      </div>
    );
  }

  const info = FRANCHISE_BY_CODE[code];
  const homeVenue = VENUE_BY_ID[info.homeVenueId];
  const teamFromSeason = season?.franchises[code];
  const teamFromAuction = auctionState?.franchises[code];

  const squad = teamFromSeason?.squad ?? teamFromAuction?.squad ?? [];
  const analysis = teamFromSeason?.analysis ?? teamFromAuction!.analysis;
  const roleCounts = getSquadRoleCounts(squad);
  const reqs = getSquadCompositionRequirements(code, season?.auctionConfig ?? auctionState?.config);
  const purseRemaining =
    teamFromSeason?.purseRemainingLakhs ?? teamFromAuction?.purseRemainingLakhs ?? 0;
  const totalSpent =
    teamFromSeason?.totalSpentLakhs ??
    (teamFromAuction ? teamFromAuction.initialPurseLakhs - teamFromAuction.purseRemainingLakhs : 0);

  const teamFixtures = (season?.fixtures ?? []).filter(
    (f) => f.homeFranchise === code || f.awayFranchise === code
  );
  const upcomingTeamFixtures = teamFixtures.filter(
    (f) => f.status === 'UPCOMING' || f.status === 'IN_PROGRESS'
  );

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      <header className="flex flex-col gap-5 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-4">
          <FranchiseEmblem code={code} size="lg" />
          <div>
            <p className="text-xs font-semibold tracking-widest text-amber-400">
              Your Managed Franchise · {info.city}
            </p>
            <h1 className="mt-1 font-display text-4xl font-extrabold text-white sm:text-5xl">
              {info.name}
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              {homeVenue ? `Home Ground: ${homeVenue.name}` : info.city} · {info.titles}{' '}
              {info.titles === 1 ? 'Title' : 'Titles'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {auctionState && auctionState.phase !== 'COMPLETED' && (
            <button
              type="button"
              onClick={onResumeAuctionRoom}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3 text-xs font-extrabold text-slate-950 cursor-pointer"
            >
              <span>Return to Live Auction</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
          {auctionState?.phase === 'COMPLETED' && !season && (
            <button
              type="button"
              onClick={onOpenSquadReady}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3 text-xs font-extrabold text-slate-950 cursor-pointer"
            >
              <span>Review All 10 Squads</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
          {season && season.fixtures.length > 0 && (
            <>
              <button
                type="button"
                onClick={onOpenStandings}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs font-bold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
              >
                <Trophy className="h-3.5 w-3.5" />
                <span>Standings & Caps</span>
              </button>
              <button
                type="button"
                onClick={onOpenMyFixtures}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0B111E] px-5 py-3 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
              >
                <span>My Fixtures ({teamFixtures.length})</span>
                <ArrowRight className="h-3.5 w-3.5 text-amber-400" />
              </button>
            </>
          )}
          {season && (
            <button
              type="button"
              onClick={onOpenTournamentSetup}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3 text-xs font-extrabold text-slate-950 cursor-pointer"
            >
              <Trophy className="h-4 w-4" />
              <span>{season.fixtures.length > 0 ? 'Tournament Dashboard' : 'Tournament Setup'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Financial & Squad KPIs */}
      <section className="grid grid-cols-2 divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#0B111E] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <p className="text-xs text-slate-400">Purse Remaining</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-400 tabular-nums">
            {formatLakhs(purseRemaining)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">Total Spent</p>
          <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
            {formatLakhs(totalSpent)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">Squad Size</p>
          <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
            {squad.length}{' '}
            <span className="text-xs font-normal text-slate-400">
              ({analysis.indianCount} IND · {analysis.overseasCount} OS)
            </span>
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">Balance Index</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {analysis.balanceScore} / 100
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Role & Strategy Summary */}
        <aside className="lg:col-span-4 rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-5 text-xs">
          <div>
            <p className="font-semibold text-amber-400">{info.strategy.philosophyTitle}</p>
            <p className="mt-1 text-slate-300 leading-relaxed">{info.strategy.description}</p>
          </div>

          <div className="border-y border-white/[0.08] py-4 space-y-2">
            <p className="font-semibold text-white">Squad Role Breakdown</p>
            <div className="grid grid-cols-2 gap-2 text-slate-300">
              <div className="flex justify-between">
                <span>Wicketkeepers</span>
                <span className="font-mono text-white tabular-nums">
                  {roleCounts.wicketkeepers}/{reqs.targetWicketkeepers}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Batters</span>
                <span className="font-mono text-white tabular-nums">
                  {roleCounts.batters}/{reqs.minBatters}+
                </span>
              </div>
              <div className="flex justify-between">
                <span>All-rounders</span>
                <span className="font-mono text-white tabular-nums">
                  {roleCounts.allRounders}/{reqs.minAllRounders}+
                </span>
              </div>
              <div className="flex justify-between">
                <span>Pace Bowlers</span>
                <span className="font-mono text-white tabular-nums">
                  {roleCounts.purePaceBowlers}/{reqs.minPaceBowlers}+
                </span>
              </div>
              <div className="flex justify-between">
                <span>Spinners</span>
                <span className="font-mono text-white tabular-nums">
                  {roleCounts.pureSpinBowlers}/{reqs.minSpinBowlers}+
                </span>
              </div>
              <div className="flex justify-between">
                <span>Openers</span>
                <span className="font-mono text-white tabular-nums">{analysis.openers}</span>
              </div>
              <div className="flex justify-between">
                <span>Mid / Finishers</span>
                <span className="font-mono text-white tabular-nums">
                  {analysis.middleOrder} / {analysis.finishers}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Death Bowlers</span>
                <span className="font-mono text-white tabular-nums">{analysis.deathBowlers}</span>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <p className="font-semibold text-emerald-400">Strengths</p>
              {analysis.strengths.length > 0 ? (
                <ul className="mt-1 space-y-1 text-slate-300">
                  {analysis.strengths.map((s) => (
                    <li key={s}>· {s}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-slate-400">Acquire more players in auction.</p>
              )}
            </div>
            <div>
              <p className="font-semibold text-amber-400">Areas to Watch</p>
              {analysis.weaknesses.length > 0 ? (
                <ul className="mt-1 space-y-1 text-slate-400">
                  {analysis.weaknesses.map((w) => (
                    <li key={w}>· {w}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-emerald-300">All key roles covered.</p>
              )}
            </div>
          </div>

          {season && teamFixtures.length > 0 && (
            <div className="border-t border-white/[0.08] pt-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-white">Upcoming Matches ({code})</p>
                <button
                  type="button"
                  onClick={onOpenMyFixtures}
                  className="font-semibold text-amber-400 hover:underline cursor-pointer"
                >
                  All {teamFixtures.length} →
                </button>
              </div>
              <div className="space-y-1.5">
                {upcomingTeamFixtures.slice(0, 5).map((f) => {
                  const isHome = f.homeFranchise === code;
                  const opponent = isHome ? f.awayFranchise : f.homeFranchise;
                  return (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 border-b border-white/[0.05] pb-1.5 text-[11px]"
                    >
                      <span className="text-slate-200 font-medium">
                        {f.playoffLabel ?? `#${f.matchNumber}`} · {isHome ? 'vs' : '@'} {opponent}{' '}
                        <span className="font-mono text-slate-500 tabular-nums">({f.scheduledDate})</span>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {f.status === 'IN_PROGRESS' ? (
                          <button
                            type="button"
                            onClick={() => onOpenLiveMatch(f.id)}
                            className="rounded border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200 cursor-pointer"
                          >
                            Resume
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onPlayMatch(f.id)}
                              className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                            >
                              Play
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onSimulateMatch(f.id)}
                              className="rounded border border-white/15 bg-[#050811] px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                            >
                              Sim
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
                {upcomingTeamFixtures.length === 0 && (
                  <p className="text-slate-400">No upcoming fixtures left for {code}.</p>
                )}
              </div>
            </div>
          )}
        </aside>

        {/* Roster Table */}
        <section className="lg:col-span-8 rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
          <div className="border-b border-white/[0.08] px-5 py-3.5 text-xs font-semibold text-white">
            Acquired Franchise Roster ({squad.length} Players)
          </div>
          {squad.length === 0 ? (
            <p className="p-10 text-center text-xs text-slate-400">
              No players acquired yet. Place winning bids in the Mega Auction room to build your squad.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Player</th>
                    <th className="px-4 py-2.5 font-medium">Role</th>
                    <th className="px-4 py-2.5 font-medium">Tactical Tags</th>
                    <th className="px-4 py-2.5 text-right font-medium">Base</th>
                    <th className="px-4 py-2.5 text-right font-medium">Purchase Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {[...squad]
                    .sort((a, b) => b.purchasePriceLakhs - a.purchasePriceLakhs)
                    .map((p) => (
                      <tr key={p.playerId} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5 font-medium text-white">
                          {p.name}
                          <span className="ml-2 text-[11px] text-slate-400">
                            {p.isOverseas ? 'OS' : 'IND'} · {p.cappedStatus}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{p.role}</td>
                        <td className="px-4 py-2.5 text-slate-400">
                          {p.tacticalTags.slice(0, 2).join(' · ')}
                        </td>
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
          )}
        </section>
      </div>
    </div>
  );
}
