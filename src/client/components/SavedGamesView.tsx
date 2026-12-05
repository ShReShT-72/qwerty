import { ArrowRight, Play, Trash2, Trophy } from 'lucide-react';
import { useState } from 'react';
import type { SavedAuctionMeta, SavedSeasonMeta } from '../../shared/types.ts';
import { formatLakhs } from '../../engine/rules.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';

interface SavedGamesViewProps {
  savedAuctions: SavedAuctionMeta[];
  savedSeasons: SavedSeasonMeta[];
  loading: boolean;
  onStartNewAuction: () => void;
  onResumeAuction: (id: string) => void;
  onDeleteAuction: (id: string) => void;
  onOpenSeason: (id: string) => void;
  onDeleteSeason: (id: string) => void;
  onCreateSeasonFromAuction: (auctionId: string) => void;
}

export function SavedGamesView({
  savedAuctions,
  savedSeasons,
  loading,
  onStartNewAuction,
  onResumeAuction,
  onDeleteAuction,
  onOpenSeason,
  onDeleteSeason,
  onCreateSeasonFromAuction
}: SavedGamesViewProps) {
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            Persistent Career & Snapshot Storage
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            Saved Auctions & Seasons
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Resume any unfinished Mega Auction, inspect completed auction squads, or continue an existing Season Snapshot into Tournament Setup.
          </p>
        </div>

        <button
          type="button"
          onClick={onStartNewAuction}
          className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          Start New Mega Auction
        </button>
      </header>

      {loading ? (
        <p className="py-12 text-center text-sm text-slate-400">Loading saved games...</p>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          {/* Season Snapshots Column */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden h-fit">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-400" />
                <h2 className="font-display text-2xl font-bold text-white">
                  Saved Season Snapshots ({savedSeasons.length})
                </h2>
              </div>
              <span className="text-xs text-slate-400">Auction-derived squads</span>
            </div>

            {savedSeasons.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 space-y-3">
                <p>No finalised Season Snapshots yet. Complete a Mega Auction and click Start IPL Tournament to create one.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {savedSeasons.map((s) => {
                  const delKey = `season_${s.id}`;
                  return (
                    <div
                      key={s.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FranchiseEmblem code={s.userFranchise} size="md" />
                        <div className="min-w-0">
                          <p className="text-xs text-emerald-400 font-semibold">
                            {s.userFranchise} ·{' '}
                            {s.status === 'TOURNAMENT_ACTIVE'
                              ? `League Active · ${s.completedFixtures}/${s.totalFixtures} Matches`
                              : s.status === 'TOURNAMENT_SETUP_READY'
                                ? 'Tournament Configured'
                                : 'Squads Finalised'}
                          </p>
                          <p className="truncate text-sm font-bold text-white">{s.tournamentName}</p>
                          <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                            Squad {s.userSquadCount} · Purse {formatLakhs(s.userPurseRemainingLakhs)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenSeason(s.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                        >
                          <span>Continue</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>

                        {confirmDeleteKey === delKey ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                onDeleteSeason(s.id);
                              }}
                              className="rounded-lg border border-red-500/40 bg-red-500/20 px-2.5 py-2 text-xs font-semibold text-red-200 cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="text-xs text-slate-400 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(delKey)}
                            aria-label={`Delete ${s.tournamentName}`}
                            className="rounded-lg border border-red-500/25 bg-red-500/10 p-2 text-red-300 hover:bg-red-500/20 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Saved Mega Auctions Column */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden h-fit">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <h2 className="font-display text-2xl font-bold text-white">
                Saved Mega Auctions ({savedAuctions.length})
              </h2>
              <span className="text-xs text-slate-400">Live & completed rooms</span>
            </div>

            {savedAuctions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 space-y-3">
                <p>No saved Mega Auctions yet.</p>
                <button
                  type="button"
                  onClick={onStartNewAuction}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  Launch Mega Auction
                </button>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {savedAuctions.map((a) => {
                  const delKey = `auction_${a.id}`;
                  const isDone = a.phase === 'COMPLETED';
                  return (
                    <div
                      key={a.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FranchiseEmblem code={a.userFranchise} size="md" />
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-semibold ${
                              isDone ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {a.userFranchise} · Mega Auction · {a.phase}
                          </p>
                          <p className="truncate text-sm font-bold text-white">{a.auctionName}</p>
                          <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                            Lot {a.lotNumber}/{a.totalLots} · Squad {a.userSquadCount} · Purse{' '}
                            {formatLakhs(a.userPurseRemainingLakhs)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isDone ? (
                          <button
                            type="button"
                            onClick={() => onCreateSeasonFromAuction(a.id)}
                            className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                          >
                            Review Squads & Tournament
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onResumeAuction(a.id)}
                            className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                          >
                            Resume
                          </button>
                        )}

                        {confirmDeleteKey === delKey ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                onDeleteAuction(a.id);
                              }}
                              className="rounded-lg border border-red-500/40 bg-red-500/20 px-2.5 py-2 text-xs font-semibold text-red-200 cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="text-xs text-slate-400 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(delKey)}
                            aria-label={`Delete ${a.auctionName}`}
                            className="rounded-lg border border-red-500/25 bg-red-500/10 p-2 text-red-300 hover:bg-red-500/20 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
