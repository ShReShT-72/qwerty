import {
  ArrowRight,
  BookOpen,
  History,
  Play,
  RotateCcw,
  Shield,
  Trash2,
  Trophy,
  Upload,
  Users,
  X
} from 'lucide-react';
import { useState } from 'react';
import type { SavedAuctionMeta, SavedSeasonMeta } from '../../shared/types.ts';
import { formatLakhs } from '../../engine/rules.ts';
import { formatRelativeSaveTime } from '../portableSaveClient.ts';
import { SaveGameButton } from './PortableSaveModals.tsx';

import type { CatalogSummary } from '../api.ts';

interface HomeViewProps {
  savedAuctions: SavedAuctionMeta[];
  savedSeasons: SavedSeasonMeta[];
  loadingSaves: boolean;
  catalogSummary?: CatalogSummary | null;
  onStartNew: () => void;
  onOpenNewGameModal?: () => void;
  onOpenRestoreModal?: () => void;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  canSaveGame?: boolean;
  savingPortable?: boolean;
  isDirtySinceLastSave?: boolean;
  lastSavedAt?: string | null;
  onOpenSaveHistory?: () => void;
  onContinueLatest: () => void;
  onOpenMyFranchise: () => void;
  onOpenTournament: () => void;
  onOpenSavedGames: () => void;
  onOpenPlayerPool: () => void;
  onOpenVenues: () => void;
  onOpenSimulator: () => void;
  onDeleteAuction: (id: string) => void | boolean | Promise<void | boolean>;
  onDeleteSeason: (id: string) => void | boolean | Promise<void | boolean>;
  onResumeAuction: (id: string) => void;
  onOpenSeason: (id: string) => void;
  onCreateSeasonFromAuction: (auctionId: string) => void;
}

export function HomeView({
  savedAuctions,
  savedSeasons,
  loadingSaves,
  catalogSummary,
  onStartNew,
  onOpenNewGameModal,
  onOpenRestoreModal,
  onSaveGame,
  canSaveGame = false,
  savingPortable = false,
  isDirtySinceLastSave = false,
  lastSavedAt = null,
  onOpenSaveHistory,
  onContinueLatest,
  onOpenMyFranchise,
  onOpenTournament,
  onOpenSavedGames,
  onOpenPlayerPool,
  onOpenVenues,
  onOpenSimulator,
  onDeleteAuction,
  onDeleteSeason,
  onResumeAuction,
  onOpenSeason,
  onCreateSeasonFromAuction
}: HomeViewProps) {
  const [showRules, setShowRules] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleConfirmDelete = async (
    delKey: string,
    label: string,
    action: () => void | boolean | Promise<void | boolean>
  ) => {
    if (deletingKey !== null) return;
    setDeleteError(null);
    setDeletingKey(delKey);
    try {
      const outcome = await action();
      if (outcome === false) {
        setDeleteError(`Unable to delete "${label}". The saved game was not removed.`);
        return;
      }
      setConfirmDeleteKey(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? `Unable to delete "${label}" (${err.message}).`
          : `Unable to delete "${label}".`
      );
    } finally {
      setDeletingKey(null);
    }
  };

  const latestSeason = savedSeasons[0] ?? null;
  const latestAuction = savedAuctions[0] ?? null;
  const hasAnySave = Boolean(latestSeason || latestAuction);

  return (
    <div className="relative overflow-hidden">
      {/* Grand Architectural Stadium Floodlight Arena Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/3 h-[540px] w-[540px] rounded-full bg-amber-500/10 blur-[150px]" />
        <div className="absolute -top-24 right-1/6 h-[460px] w-[460px] rounded-full bg-sky-500/10 blur-[150px]" />
        <svg
          viewBox="0 0 1440 560"
          className="absolute inset-x-0 top-0 w-full opacity-25"
          fill="none"
        >
          <ellipse cx="720" cy="520" rx="710" ry="280" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
          <ellipse cx="720" cy="530" rx="560" ry="215" stroke="rgba(245,158,11,0.22)" strokeWidth="1" />
          <ellipse cx="720" cy="540" rx="360" ry="135" stroke="rgba(16,185,129,0.2)" strokeWidth="1.5" />
          <path d="M160 35L198 175M160 35H220M166 52H214" stroke="rgba(255,255,255,0.28)" strokeWidth="2" />
          <path d="M1280 35L1242 175M1280 35H1220M1274 52H1226" stroke="rgba(255,255,255,0.28)" strokeWidth="2" />
          <polygon points="160,40 540,410 270,440" fill="url(#heroBeamL)" />
          <polygon points="1280,40 900,410 1170,440" fill="url(#heroBeamR)" />
          <defs>
            <linearGradient id="heroBeamL" x1="160" y1="40" x2="470" y2="410" gradientUnits="userSpaceOnUse">
              <stop stopColor="rgba(255,255,255,0.14)" />
              <stop offset="1" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
            <linearGradient id="heroBeamR" x1="1280" y1="40" x2="970" y2="410" gradientUnits="userSpaceOnUse">
              <stop stopColor="rgba(255,255,255,0.14)" />
              <stop offset="1" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      <main className="relative mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:py-16">
        {/* Grand Hero Split */}
        <section className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-stretch">
          <div className="flex flex-col justify-center lg:col-span-7">
            <p className="text-xs font-semibold tracking-widest text-amber-400">
              10 Franchises · 9 Independent AI Agents · Mega Auction to IPL Championship
            </p>

            <h1 className="mt-3 font-display text-5xl font-extrabold tracking-tight text-white sm:text-6xl lg:text-[68px] lg:leading-[0.98] [text-wrap:balance]">
              BUILD YOUR FRANCHISE. MANAGE YOUR TEAM. WIN THE IPL.
            </h1>

            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Command one IPL franchise in the Grand Mega Auction against nine autonomous AI rivals, finalise your ten squads, and step straight into IPL Tournament setup.
            </p>

            {/* Primary Action Cluster */}
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="home-new-game-btn"
                onClick={() => (onOpenNewGameModal ? onOpenNewGameModal() : onStartNew())}
                className="inline-flex items-center gap-2.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3.5 text-sm font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                NEW GAME
              </button>

              {onOpenRestoreModal && (
                <button
                  type="button"
                  data-testid="home-restore-game-btn"
                  onClick={onOpenRestoreModal}
                  className="inline-flex items-center gap-2 rounded-lg border border-sky-400/45 bg-sky-500/15 px-5 py-3.5 text-sm font-bold text-sky-200 hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="h-4 w-4 text-sky-300" />
                  RESTORE GAME
                </button>
              )}

              {canSaveGame && onSaveGame && (
                <SaveGameButton
                  onClick={onSaveGame}
                  busy={savingPortable}
                  variant="primary"
                  label="SAVE GAME"
                />
              )}

              <button
                type="button"
                onClick={hasAnySave ? onContinueLatest : onOpenSavedGames}
                className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#0B111E] px-5 py-3.5 text-sm font-semibold text-white hover:bg-[#131C30] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4 text-amber-400" />
                Continue Existing Game
                {!loadingSaves && savedAuctions.length + savedSeasons.length > 0 && (
                  <span className="font-mono text-xs text-amber-400">
                    ({savedAuctions.length + savedSeasons.length})
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onOpenMyFranchise}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-3.5 text-sm font-semibold text-slate-200 hover:bg-[#131C30] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shield className="h-4 w-4 text-amber-400" />
                View My Franchise
              </button>

              <button
                type="button"
                onClick={onOpenTournament}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-3.5 text-sm font-semibold text-slate-200 hover:bg-[#131C30] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trophy className="h-4 w-4 text-emerald-400" />
                Tournament Dashboard
              </button>

              <button
                type="button"
                onClick={onOpenPlayerPool}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-500/15 px-4 py-3.5 text-sm font-bold text-amber-300 hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Users className="h-4 w-4 text-amber-400" />
                Auction Player Pool
              </button>

              {onOpenSaveHistory && (
                <button
                  type="button"
                  onClick={onOpenSaveHistory}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-3.5 text-sm font-semibold text-slate-200 hover:bg-[#131C30] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <History className="h-4 w-4 text-emerald-400" />
                  <span>
                    {lastSavedAt
                      ? isDirtySinceLastSave
                        ? 'Unsaved Changes'
                        : `Exported ${formatRelativeSaveTime(lastSavedAt)}`
                      : 'Save Status'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowRules(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-transparent px-4 py-3.5 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="h-4 w-4" />
                How to Play
              </button>
            </div>

            {/* Recent Saves & Quick Delete / Manage on Home Page */}
            {(savedSeasons.length > 0 || savedAuctions.length > 0) && (
              <div className="mt-7 border-t border-white/10 pt-5 max-w-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-amber-400">
                    Saved Games & Quick Management ({savedSeasons.length + savedAuctions.length})
                  </span>
                  <button
                    type="button"
                    onClick={onOpenSavedGames}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400 hover:text-amber-300 whitespace-nowrap cursor-pointer"
                  >
                    Manage All
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="space-y-2">
                  {savedSeasons.slice(0, 1).map((s) => {
                    const delKey = `season_${s.id}`;
                    return (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0B111E] p-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-emerald-400 truncate">
                            Season Snapshot: {s.tournamentName}
                          </p>
                          <p className="mt-0.5 text-slate-400 font-mono">
                            {s.userFranchise} · Squad {s.userSquadCount} · Purse {formatLakhs(s.userPurseRemainingLakhs)}
                            {s.totalFixtures > 0 ? ` · ${s.completedFixtures}/${s.totalFixtures} Matches` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onOpenSeason(s.id)}
                            className="rounded bg-amber-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                          >
                            Continue
                          </button>
                          {confirmDeleteKey === delKey ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingKey === delKey}
                                onClick={() =>
                                  void handleConfirmDelete(delKey, s.tournamentName, () =>
                                    onDeleteSeason(s.id)
                                  )
                                }
                                className="rounded bg-red-500/20 border border-red-500/40 px-2 py-1 text-red-200 font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                {deletingKey === delKey ? 'Deleting...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingKey === delKey}
                                onClick={() => setConfirmDeleteKey(null)}
                                className="text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer px-1"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(delKey)}
                              aria-label={`Delete ${s.tournamentName}`}
                              className="rounded border border-red-500/20 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {savedSeasons.length === 0 && savedAuctions.slice(0, 1).map((a) => {
                    const delKey = `auction_${a.id}`;
                    const isDone = a.phase === 'COMPLETED';
                    return (
                      <div
                        key={a.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0B111E] p-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-amber-400 truncate">
                            Mega Auction: {a.auctionName} (
                            {a.phase === 'SET_TRANSITION' ? 'Paused Between Sets' : a.phase})
                          </p>
                          <p className="mt-0.5 text-slate-400 font-mono">
                            {a.userFranchise} · Lot {a.lotNumber}/{a.totalLots} · Purse {formatLakhs(a.userPurseRemainingLakhs)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {isDone ? (
                            <button
                              type="button"
                              onClick={() => onCreateSeasonFromAuction(a.id)}
                              className="rounded bg-amber-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                            >
                              Review Squads
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onResumeAuction(a.id)}
                              className="rounded bg-amber-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                            >
                              Resume
                            </button>
                          )}
                          {confirmDeleteKey === delKey ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingKey === delKey}
                                onClick={() =>
                                  void handleConfirmDelete(delKey, a.auctionName, () =>
                                    onDeleteAuction(a.id)
                                  )
                                }
                                className="rounded bg-red-500/20 border border-red-500/40 px-2 py-1 text-red-200 font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                {deletingKey === delKey ? 'Deleting...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingKey === delKey}
                                onClick={() => setConfirmDeleteKey(null)}
                                className="text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer px-1"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(delKey)}
                              aria-label={`Delete ${a.auctionName}`}
                              className="rounded border border-red-500/20 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {deleteError && (
                  <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                    {deleteError}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right Grand Stage Media Showcase */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="relative flex-1 overflow-hidden rounded-xl border border-white/15 bg-[#0B111E] min-h-[260px]">
              <img
                src="/src/assets/images/auction_gavel_stage_1796347515149.jpg"
                alt="Luxury auctioneer gavel on a dark slate IPL auction stage"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#050811] via-[#050811]/35 to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-amber-400">Mega Auction War Room</p>
                  <p className="mt-0.5 font-display text-2xl font-bold text-white">
                    Championship Broadcast Desk
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenSimulator}
                  className="rounded-lg border border-white/25 bg-[#050811]/85 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  10-AI Simulator
                </button>
              </div>
            </div>

            <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-[#0B111E] p-4">
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#050811]">
                <img
                  src="/src/assets/images/auction_trophy_1796347515200.jpg"
                  alt="Championship cricket trophy illustration"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                  <Trophy className="h-3.5 w-3.5" />
                  <span>Direct Auction-to-Season Continuity</span>
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-white">
                  10 Auction Squads Enter the IPL
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Every player acquired, purchase price, and remaining purse rolls directly into your Season Snapshot without rebuilding squads.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width Architectural Pillars Strip (Interactive Utility Links + Real Stats) */}
        <section className="mt-14 grid grid-cols-1 divide-y divide-white/10 border-y border-white/10 sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
          <div className="py-6 sm:px-6 first:sm:pl-0">
            <p className="font-mono text-3xl font-bold text-white">10 Teams</p>
            <p className="mt-1.5 text-sm font-semibold text-amber-400">9 Independent AI Rivals</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Every rival tracks purse reserves, role quotas, home venue fit, and transparent bid reasoning.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPlayerPool}
            className="py-6 sm:px-6 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
          >
            <p className="font-mono text-3xl font-bold text-white">
              {catalogSummary ? `${catalogSummary.totalPlayers} Players` : 'Full Auction Pool'}
            </p>
            <p className="mt-1.5 text-sm font-semibold text-amber-400">
              {catalogSummary ? `${catalogSummary.totalSets} Ordered Auction Sets →` : 'Ordered Auction Sets →'}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Explore the complete Mega Auction player pool, fair values, ICC T20I rankings, and base prices.
            </p>
          </button>
          <button
            type="button"
            onClick={onOpenVenues}
            className="py-6 sm:px-6 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
          >
            <p className="font-mono text-3xl font-bold text-white">10 Stadiums</p>
            <p className="mt-1.5 text-sm font-semibold text-amber-400">Pitch & Match Conditions →</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Chepauk turn, Wankhede bounce, and simulated evening dew shift role values dynamically.
            </p>
          </button>
          <button
            type="button"
            onClick={onOpenSavedGames}
            className="py-6 sm:px-6 last:lg:pr-0 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
          >
            <p className="font-mono text-3xl font-bold text-white">Save & Continue</p>
            <p className="mt-1.5 text-sm font-semibold text-amber-400">Season Snapshots →</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Pause mid-auction or lock finalised 10-team Season Snapshots ready for Tournament Setup.
            </p>
          </button>
        </section>
      </main>

      {/* How to Play Modal */}
      {showRules && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#0B111E] p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <h2 className="font-display text-2xl font-bold text-white">
                How to Play IPL Franchise Manager
              </h2>
              <button
                type="button"
                onClick={() => setShowRules(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Close rules dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 max-h-[65vh] space-y-4 overflow-y-auto pr-1 text-sm text-slate-300 leading-relaxed">
              <div>
                <h3 className="font-semibold text-white">1. Franchise Selection & Mega Auction</h3>
                <p className="mt-1 text-slate-400">
                  Choose any of the ten IPL franchises under Mega Auction rules (₹120 Cr purse, 24–25 squad, max 8 overseas). The nine rival franchises are operated independently by AI bidders.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-white">2. Bidding Increments & Purse Protection</h3>
                <p className="mt-1 text-slate-400">
                  Bids rise in authentic IPL steps (+₹5L under ₹1 Cr, +₹10L up to ₹2 Cr, +₹20L up to ₹5 Cr, and +₹25L above ₹5 Cr). The engine reserves ₹30L per mandatory unfilled squad slot.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-white">3. Squad Review & Rule Check</h3>
                <p className="mt-1 text-slate-400">
                  Once all sets complete, review all ten auction squads on the confirmation screen, resolve any roster shortfalls from the unsold pool if needed, and lock your Season Snapshot.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-white">4. Direct Entry into IPL Tournament</h3>
                <p className="mt-1 text-slate-400">
                  Proceed to Tournament Setup with your exact auction squads, configure season rules and Manual Control defaults, and compete across the 94-match season (90 league matches + 4 playoffs).
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowRules(false);
                  onStartNew();
                }}
                className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Start Mega Auction
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
